using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Jiass.Agent.Configuration;

namespace Jiass.Agent.Security;

public interface ISecretProtector
{
    bool IsSupported { get; }
    byte[] Protect(ReadOnlySpan<byte> plaintext, string purpose);
    byte[] Unprotect(ReadOnlySpan<byte> protectedBlob, string purpose);
    string ProtectString(string plaintext, string purpose);
    string UnprotectString(string protectedBase64, string purpose);
}

public sealed class DpapiSecretProtector : ISecretProtector
{
    private readonly DataProtectionScope _scope;

    public DpapiSecretProtector(DataProtectionScope scope = DataProtectionScope.CurrentUser)
    {
        _scope = scope;
    }

    public bool IsSupported => OperatingSystem.IsWindows();

    public byte[] Protect(ReadOnlySpan<byte> plaintext, string purpose)
    {
        EnsurePurpose(purpose);
        if (!OperatingSystem.IsWindows())
        {
            throw new PlatformNotSupportedException("Windows DPAPI is supported only on Windows.");
        }

        var entropy = DerivePurposeEntropy(purpose);
        return ProtectedData.Protect(plaintext.ToArray(), entropy, _scope);
    }

    public byte[] Unprotect(ReadOnlySpan<byte> protectedBlob, string purpose)
    {
        EnsurePurpose(purpose);
        if (!OperatingSystem.IsWindows())
        {
            throw new PlatformNotSupportedException("Windows DPAPI is supported only on Windows.");
        }

        var entropy = DerivePurposeEntropy(purpose);
        return ProtectedData.Unprotect(protectedBlob.ToArray(), entropy, _scope);
    }

    public string ProtectString(string plaintext, string purpose)
    {
        ArgumentNullException.ThrowIfNull(plaintext);
        var protectedBytes = Protect(Encoding.UTF8.GetBytes(plaintext), purpose);
        return Convert.ToBase64String(protectedBytes);
    }

    public string UnprotectString(string protectedBase64, string purpose)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(protectedBase64);
        var protectedBytes = Convert.FromBase64String(protectedBase64);
        var plaintextBytes = Unprotect(protectedBytes, purpose);
        try
        {
            return Encoding.UTF8.GetString(plaintextBytes);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plaintextBytes);
        }
    }

    private static void EnsurePurpose(string purpose)
    {
        if (string.IsNullOrWhiteSpace(purpose))
        {
            throw new ArgumentException("DPAPI purpose binding string cannot be empty.", nameof(purpose));
        }
    }

    private static byte[] DerivePurposeEntropy(string purpose) =>
        SHA256.HashData(Encoding.UTF8.GetBytes($"JIASS.Agent.DPAPI.v1:{purpose}"));
}

public sealed partial class DpapiSecretStore
{
    [GeneratedRegex("^[A-Za-z0-9._-]{1,64}$", RegexOptions.CultureInvariant)]
    private static partial Regex SecretNameRegex();

    private readonly string _secretsDirectory;
    private readonly ISecretProtector _protector;

    public DpapiSecretStore(AgentStoragePaths paths, ISecretProtector protector)
    {
        ArgumentNullException.ThrowIfNull(paths);
        _secretsDirectory = paths.SecretsDirectory;
        _protector = protector ?? throw new ArgumentNullException(nameof(protector));
    }

    public DpapiSecretStore(string secretsDirectory, ISecretProtector protector)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(secretsDirectory);
        _secretsDirectory = secretsDirectory;
        _protector = protector ?? throw new ArgumentNullException(nameof(protector));
    }

    public void SaveSecret(string keyName, string plaintextSecret)
    {
        ArgumentNullException.ThrowIfNull(plaintextSecret);
        var path = ResolveSafePath(keyName);
        Directory.CreateDirectory(_secretsDirectory);

        var protectedBytes = _protector.Protect(Encoding.UTF8.GetBytes(plaintextSecret), $"secret:{keyName}");
        var tempPath = Path.Combine(_secretsDirectory, $"{keyName}.{Guid.NewGuid():N}.tmp");

        File.WriteAllBytes(tempPath, protectedBytes);
        File.Move(tempPath, path, overwrite: true);
    }

    public string? TryReadSecret(string keyName)
    {
        var path = ResolveSafePath(keyName);
        if (!File.Exists(path))
        {
            return null;
        }

        var protectedBytes = File.ReadAllBytes(path);
        var plaintextBytes = _protector.Unprotect(protectedBytes, $"secret:{keyName}");
        try
        {
            return Encoding.UTF8.GetString(plaintextBytes);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plaintextBytes);
        }
    }

    public bool DeleteSecret(string keyName)
    {
        var path = ResolveSafePath(keyName);
        if (!File.Exists(path))
        {
            return false;
        }

        File.Delete(path);
        return true;
    }

    public bool VerifySecret(string keyName, string candidateSecret)
    {
        var stored = TryReadSecret(keyName);
        return stored is not null && ConstantTimeSecurity.FixedTimeEquals(stored, candidateSecret);
    }

    private string ResolveSafePath(string keyName)
    {
        if (string.IsNullOrWhiteSpace(keyName) || !SecretNameRegex().IsMatch(keyName))
        {
            throw new ArgumentException("Secret key name contains invalid characters.", nameof(keyName));
        }

        return Path.Combine(_secretsDirectory, $"{keyName}.dpapi");
    }
}
