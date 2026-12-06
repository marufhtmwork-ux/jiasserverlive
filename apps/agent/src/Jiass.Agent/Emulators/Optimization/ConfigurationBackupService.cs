using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Emulators.Abstractions;
using Jiass.Agent.Emulators.Detection;
using Jiass.Agent.Security;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Emulators.Optimization;

internal sealed class StoredBackupMetadata
{
    public required string BackupId { get; init; }
    public required string EmulatorId { get; init; }
    public required string ProductType { get; init; }
    public required string EmulatorDisplayName { get; init; }
    public string? EmulatorVersion { get; init; }
    public required string InstanceId { get; init; }
    public required string ConfigFileName { get; init; }
    public required string Sha256 { get; init; }
    public required long ByteSize { get; init; }
    public required string Reason { get; init; }
    public required DateTimeOffset CreatedAtUtc { get; init; }
    public DateTimeOffset? RestoredAtUtc { get; set; }
    public required string Notes { get; init; }
}

public sealed partial class ConfigurationBackupService
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { WriteIndented = true };

    [GeneratedRegex(@"^bkp_[A-Za-z0-9_-]{8,64}$", RegexOptions.CultureInvariant)]
    private static partial Regex BackupIdRegex();

    private readonly string _backupDir;
    private readonly IFileContentStore _fileStore;
    private readonly IOptions<AgentOptions> _options;
    private readonly TimeProvider _timeProvider;
    private readonly ILogger<ConfigurationBackupService> _logger;
    private readonly Lock _sync = new();

    public ConfigurationBackupService(
        AgentStoragePaths storagePaths,
        IFileContentStore fileStore,
        IOptions<AgentOptions> options,
        ILogger<ConfigurationBackupService> logger,
        TimeProvider? timeProvider = null)
    {
        _backupDir = Path.Combine(storagePaths.DataDirectory, "backups");
        _fileStore = fileStore;
        _options = options;
        _logger = logger;
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public static bool IsValidBackupId(string? id) =>
        !string.IsNullOrWhiteSpace(id) && BackupIdRegex().IsMatch(id);

    public async Task<ConfigurationBackupDto> CreateBackupAsync(
        DetectedEmulatorDto emulator,
        string instanceId,
        string configFilePath,
        string reason,
        string? notes,
        CancellationToken cancellationToken)
    {
        var rawContent = await _fileStore.ReadAllTextAsync(configFilePath, cancellationToken);
        var bytes = Encoding.UTF8.GetBytes(rawContent);
        var sha256 = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        var now = _timeProvider.GetUtcNow();
        var backupId = $"bkp_{now:yyyyMMddHHmmss}_{ConstantTimeSecurity.GenerateRandomToken(16)[..8]}";

        Directory.CreateDirectory(_backupDir);

        var dataFile = Path.Combine(_backupDir, $"{backupId}.conf");
        var metaFile = Path.Combine(_backupDir, $"{backupId}.meta.json");

        var meta = new StoredBackupMetadata
        {
            BackupId = backupId,
            EmulatorId = emulator.EmulatorId,
            ProductType = emulator.ProductType,
            EmulatorDisplayName = emulator.DisplayName,
            EmulatorVersion = emulator.Version,
            InstanceId = instanceId,
            ConfigFileName = Path.GetFileName(configFilePath),
            Sha256 = sha256,
            ByteSize = bytes.Length,
            Reason = reason,
            CreatedAtUtc = now,
            RestoredAtUtc = null,
            Notes = string.IsNullOrWhiteSpace(notes)
                ? $"Snapshot of {emulator.DisplayName} ({instanceId})"
                : notes.Trim()
        };

        await WriteProtectedBackupFilesAsync(dataFile, rawContent, metaFile, meta, cancellationToken);
        EnforceRetention(emulator.EmulatorId);

        _logger.LogInformation(
            "Created configuration backup | BackupId={BackupId} | EmulatorId={EmulatorId} | Reason={Reason} | Sha256={ShaPrefix}",
            backupId,
            emulator.EmulatorId,
            reason,
            sha256[..12]);

        return ToDto(meta, integrityVerified: true);
    }

    public IReadOnlyList<ConfigurationBackupDto> ListBackups(string? emulatorId = null)
    {
        if (!Directory.Exists(_backupDir))
        {
            return [];
        }

        var list = new List<ConfigurationBackupDto>();
        lock (_sync)
        {
            foreach (var metaPath in Directory.EnumerateFiles(_backupDir, "bkp_*.meta.json"))
            {
                var meta = TryReadMeta(metaPath);
                if (meta is null)
                {
                    continue;
                }

                if (!string.IsNullOrWhiteSpace(emulatorId) &&
                    !string.Equals(meta.EmulatorId, emulatorId, StringComparison.Ordinal))
                {
                    continue;
                }

                var dataPath = Path.Combine(_backupDir, $"{meta.BackupId}.conf");
                var integrityOk = VerifyDiskIntegrity(dataPath, meta.Sha256);
                list.Add(ToDto(meta, integrityOk));
            }
        }

        return list.OrderByDescending(b => b.CreatedAt, StringComparer.Ordinal).ToList();
    }

    public async Task<(bool Success, string? ErrorCode, string? ErrorMessage, ConfigurationBackupDto? Backup)>
        RestoreBackupAsync(
            string backupId,
            DetectedEmulatorDto targetEmulator,
            string targetConfigPath,
            CancellationToken cancellationToken)
    {
        if (!IsValidBackupId(backupId))
        {
            return (false, ApiErrorCodes.ValidationError, "Invalid backup identifier.", null);
        }

        var metaPath = Path.Combine(_backupDir, $"{backupId}.meta.json");
        var dataPath = Path.Combine(_backupDir, $"{backupId}.conf");

        StoredBackupMetadata? meta;
        lock (_sync)
        {
            meta = TryReadMeta(metaPath);
        }

        if (meta is null || !File.Exists(dataPath))
        {
            return (false, ApiErrorCodes.EmuNotFound, $"Backup '{backupId}' was not found.", null);
        }

        // Reject backups from incompatible emulator products or major versions!
        if (!string.Equals(meta.ProductType, targetEmulator.ProductType, StringComparison.OrdinalIgnoreCase))
        {
            return (
                false,
                OptimizationErrorCodes.OptUnsupportedSetting,
                $"Backup product '{meta.ProductType}' does not match target emulator '{targetEmulator.ProductType}'.",
                ToDto(meta, true));
        }

        if (EmulatorDetectionHelpers.TryParseMajorVersion(meta.EmulatorVersion, out var bkpMajor) &&
            EmulatorDetectionHelpers.TryParseMajorVersion(targetEmulator.Version, out var tgtMajor) &&
            bkpMajor != tgtMajor)
        {
            return (
                false,
                OptimizationErrorCodes.OptUnsupportedSetting,
                $"Backup major version ({meta.EmulatorVersion}) is incompatible with target version ({targetEmulator.Version}).",
                ToDto(meta, true));
        }

        var backupContent = await File.ReadAllTextAsync(dataPath, Encoding.UTF8, cancellationToken);
        var actualHash = ComputeSha256Hex(backupContent);
        if (!ConstantTimeSecurity.FixedTimeEquals(actualHash, meta.Sha256))
        {
            return (
                false,
                OptimizationErrorCodes.OptBackupCorrupt,
                $"Backup '{backupId}' failed SHA-256 integrity verification and cannot be restored safely.",
                ToDto(meta, integrityVerified: false));
        }

        // Write verified backup atomically to target bluestacks.conf and re-verify hash on disk!
        await _fileStore.WriteAllTextAtomicAsync(targetConfigPath, backupContent, cancellationToken);
        var verifyWritten = await _fileStore.ReadAllTextAsync(targetConfigPath, cancellationToken);
        var writtenHash = ComputeSha256Hex(verifyWritten);

        if (!ConstantTimeSecurity.FixedTimeEquals(writtenHash, meta.Sha256))
        {
            return (
                false,
                ApiErrorCodes.EmuOperationFailed,
                "Post-restore verification failed: target configuration checksum did not match backup.",
                ToDto(meta, integrityVerified: true));
        }

        meta.RestoredAtUtc = _timeProvider.GetUtcNow();
        lock (_sync)
        {
            var tempMeta = $"{metaPath}.{Guid.NewGuid():N}.tmp";
            File.WriteAllText(tempMeta, JsonSerializer.Serialize(meta, JsonOptions));
            File.Move(tempMeta, metaPath, overwrite: true);
        }

        _logger.LogInformation("Restored verified backup | BackupId={BackupId} | EmulatorId={EmulatorId}", backupId, targetEmulator.EmulatorId);
        return (true, null, null, ToDto(meta, integrityVerified: true));
    }

    public bool DeleteBackup(string backupId)
    {
        if (!IsValidBackupId(backupId))
        {
            return false;
        }

        var metaPath = Path.Combine(_backupDir, $"{backupId}.meta.json");
        var dataPath = Path.Combine(_backupDir, $"{backupId}.conf");

        lock (_sync)
        {
            var existed = File.Exists(metaPath) || File.Exists(dataPath);
            if (File.Exists(metaPath)) File.Delete(metaPath);
            if (File.Exists(dataPath)) File.Delete(dataPath);
            return existed;
        }
    }

    public async Task<string> ReadBackupRawContentAsync(string backupId, CancellationToken ct)
    {
        if (!IsValidBackupId(backupId))
        {
            throw new ArgumentException("Invalid backup ID.", nameof(backupId));
        }
        var dataPath = Path.Combine(_backupDir, $"{backupId}.conf");
        return await File.ReadAllTextAsync(dataPath, Encoding.UTF8, ct);
    }

    private void EnforceRetention(string emulatorId)
    {
        var maxKeep = Math.Clamp(_options.Value.Optimization.MaxBackupsPerEmulator, 3, 200);
        if (!Directory.Exists(_backupDir))
        {
            return;
        }

        lock (_sync)
        {
            var entries = Directory.EnumerateFiles(_backupDir, "bkp_*.meta.json")
                .Select(p => (Path: p, Meta: TryReadMeta(p)))
                .Where(x => x.Meta is not null && string.Equals(x.Meta.EmulatorId, emulatorId, StringComparison.Ordinal))
                .OrderByDescending(x => x.Meta!.CreatedAtUtc)
                .ToList();

            foreach (var stale in entries.Skip(maxKeep))
            {
                try
                {
                    var dataFile = Path.Combine(_backupDir, $"{stale.Meta!.BackupId}.conf");
                    if (File.Exists(stale.Path)) File.Delete(stale.Path);
                    if (File.Exists(dataFile)) File.Delete(dataFile);
                }
                catch (IOException) { }
            }
        }
    }

    private async Task WriteProtectedBackupFilesAsync(
        string dataPath,
        string rawContent,
        string metaPath,
        StoredBackupMetadata meta,
        CancellationToken ct)
    {
        var tmpData = $"{dataPath}.{Guid.NewGuid():N}.tmp";
        var tmpMeta = $"{metaPath}.{Guid.NewGuid():N}.tmp";
        try
        {
            await File.WriteAllTextAsync(tmpData, rawContent, new UTF8Encoding(false), ct);
            await File.WriteAllTextAsync(tmpMeta, JsonSerializer.Serialize(meta, JsonOptions), new UTF8Encoding(false), ct);

            File.Move(tmpData, dataPath, overwrite: true);
            File.Move(tmpMeta, metaPath, overwrite: true);
        }
        finally
        {
            if (File.Exists(tmpData)) try { File.Delete(tmpData); } catch (IOException) { }
            if (File.Exists(tmpMeta)) try { File.Delete(tmpMeta); } catch (IOException) { }
        }
    }

    private static bool VerifyDiskIntegrity(string dataPath, string expectedSha256)
    {
        if (!File.Exists(dataPath))
        {
            return false;
        }

        try
        {
            var actual = ComputeSha256Hex(File.ReadAllText(dataPath, Encoding.UTF8));
            return ConstantTimeSecurity.FixedTimeEquals(actual, expectedSha256);
        }
        catch (IOException)
        {
            return false;
        }
    }

    private static string ComputeSha256Hex(string content) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(content))).ToLowerInvariant();

    private static StoredBackupMetadata? TryReadMeta(string metaPath)
    {
        try
        {
            return JsonSerializer.Deserialize<StoredBackupMetadata>(File.ReadAllText(metaPath), JsonOptions);
        }
        catch (Exception ex) when (ex is IOException or JsonException)
        {
            return null;
        }
    }

    private static ConfigurationBackupDto ToDto(StoredBackupMetadata meta, bool integrityVerified) =>
        new(
            BackupId: meta.BackupId,
            EmulatorId: meta.EmulatorId,
            ProductType: meta.ProductType,
            EmulatorDisplayName: meta.EmulatorDisplayName,
            EmulatorVersion: meta.EmulatorVersion,
            InstanceId: meta.InstanceId,
            ConfigFileName: meta.ConfigFileName,
            Sha256: meta.Sha256,
            ByteSize: meta.ByteSize,
            Reason: meta.Reason,
            CreatedAt: meta.CreatedAtUtc.ToString("O"),
            RestoredAt: meta.RestoredAtUtc?.ToString("O"),
            IntegrityVerified: integrityVerified,
            Notes: meta.Notes);
}
