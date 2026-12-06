using Jiass.Agent.Emulators.Abstractions;
using Microsoft.Win32;

namespace Jiass.Agent.Tests;

internal sealed class FakeRegistryReader : IRegistryReader
{
    public int ScanCallCount { get; private set; }
    private readonly Dictionary<(RegistryHive, RegistryView, string), RegistryKeyReadResult> _values = new();
    private readonly Dictionary<(RegistryHive, RegistryView, string), RegistrySubKeyListResult> _subKeys = new();

    public void AddValues(
        RegistryHive hive,
        RegistryView view,
        string subKeyPath,
        IDictionary<string, string?> values,
        bool accessDenied = false)
    {
        var normalizedKey = subKeyPath.ToLowerInvariant();
        _values[(hive, view, normalizedKey)] = new RegistryKeyReadResult(
            !accessDenied,
            accessDenied,
            new Dictionary<string, string?>(values, StringComparer.OrdinalIgnoreCase),
            accessDenied ? "UnauthorizedAccessException" : null);
    }

    public void AddSubKeyNames(
        RegistryHive hive,
        RegistryView view,
        string subKeyPath,
        string[] names,
        bool accessDenied = false)
    {
        _subKeys[(hive, view, subKeyPath.ToLowerInvariant())] = new RegistrySubKeyListResult(
            !accessDenied,
            accessDenied,
            names,
            accessDenied ? "SecurityException" : null);
    }

    public RegistryKeyReadResult ReadValues(RegistryHive hive, RegistryView view, string subKeyPath)
    {
        ScanCallCount++;
        return _values.TryGetValue((hive, view, subKeyPath.ToLowerInvariant()), out var res)
            ? res
            : new RegistryKeyReadResult(false, false, new Dictionary<string, string?>());
    }

    public RegistrySubKeyListResult GetSubKeyNames(RegistryHive hive, RegistryView view, string subKeyPath)
    {
        ScanCallCount++;
        return _subKeys.TryGetValue((hive, view, subKeyPath.ToLowerInvariant()), out var res)
            ? res
            : new RegistrySubKeyListResult(false, false, []);
    }
}

internal sealed class FakeFileSystemReader : IFileSystemReader
{
    private readonly HashSet<string> _directories = new(StringComparer.OrdinalIgnoreCase);
    private readonly HashSet<string> _files = new(StringComparer.OrdinalIgnoreCase);
    private readonly WindowsFileSystemReader _pathHelper = new();

    public void AddDirectory(string path)
    {
        var norm = _pathHelper.TryNormalizeFullPath(path);
        if (norm is not null)
        {
            _directories.Add(norm);
        }
    }

    public void AddFile(string path)
    {
        var norm = _pathHelper.TryNormalizeFullPath(path);
        if (norm is not null)
        {
            _files.Add(norm);
            var parent = Path.GetDirectoryName(norm);
            if (!string.IsNullOrWhiteSpace(parent))
            {
                _directories.Add(parent);
            }
        }
    }

    public bool DirectoryExists(string path)
    {
        var norm = _pathHelper.TryNormalizeFullPath(path);
        return norm is not null && _directories.Contains(norm);
    }

    public bool FileExists(string path)
    {
        var norm = _pathHelper.TryNormalizeFullPath(path);
        return norm is not null && _files.Contains(norm);
    }

    public DirectoryEnumResult TryGetSubDirectories(string path) =>
        new(DirectoryExists(path), false, []);

    public string? TryNormalizeFullPath(string? path) => _pathHelper.TryNormalizeFullPath(path);

    public bool IsPathUnderRoot(string candidatePath, string rootDirectory) =>
        _pathHelper.IsPathUnderRoot(candidatePath, rootDirectory);
}

internal sealed class FakeExecutableMetadataReader : IExecutableMetadataReader
{
    private readonly Dictionary<string, ExecutableMetadataResult> _entries = new(StringComparer.OrdinalIgnoreCase);

    public void SetMetadata(string executablePath, ExecutableMetadataResult metadata) =>
        _entries[Path.GetFullPath(executablePath)] = metadata;

    public ExecutableMetadataResult ReadMetadata(string executablePath)
    {
        if (string.IsNullOrWhiteSpace(executablePath))
        {
            return new ExecutableMetadataResult(false, false, null, null, null, null, null, null, false);
        }

        var full = Path.GetFullPath(executablePath);
        return _entries.TryGetValue(full, out var result)
            ? result
            : new ExecutableMetadataResult(false, false, null, null, null, null, null, null, false);
    }
}

internal sealed class FakeProcessInspector : IProcessInspector
{
    public List<ObservedProcessRecord> Processes { get; } = [];
    public List<string> Warnings { get; } = [];

    public ProcessInspectionSnapshot InspectProcessesByName(string processNameWithoutExtension) =>
        new(Processes.ToList(), Warnings.ToList(), DateTimeOffset.UtcNow);
}

internal sealed class FakeProcessController : IProcessController
{
    public List<(string ExecutablePath, string WorkingDirectory)> StartedCommands { get; } = [];
    public List<int> GracefulShutdownRequests { get; } = [];

    public bool NextStartSucceeds { get; set; } = true;
    public int NextStartedPid { get; set; } = 9001;
    public bool NextShutdownExitsCleanly { get; set; } = true;
    public string? NextShutdownError { get; set; }

    public ProcessLaunchOutcome StartValidatedExecutable(string validatedExecutablePath, string workingDirectory)
    {
        StartedCommands.Add((validatedExecutablePath, workingDirectory));
        return NextStartSucceeds
            ? new ProcessLaunchOutcome(true, NextStartedPid)
            : new ProcessLaunchOutcome(false, null, "Simulated launch failure");
    }

    public Task<ProcessShutdownOutcome> RequestGracefulShutdownAsync(
        int processId,
        string expectedExecutablePath,
        TimeSpan timeout,
        CancellationToken cancellationToken)
    {
        GracefulShutdownRequests.Add(processId);
        return Task.FromResult(
            NextShutdownExitsCleanly
                ? new ProcessShutdownOutcome(true, false, false)
                : new ProcessShutdownOutcome(false, false, false, NextShutdownError ?? "Process did not exit cleanly."));
    }
}

internal sealed class MutableTimeProvider(DateTimeOffset initialUtc) : TimeProvider
{
    private DateTimeOffset _now = initialUtc;
    public void Advance(TimeSpan delta) => _now = _now.Add(delta);
    public override DateTimeOffset GetUtcNow() => _now;
}

internal sealed class FakeFileContentStore : IFileContentStore
{
    private readonly Dictionary<string, string> _files = new(StringComparer.OrdinalIgnoreCase);
    private readonly WindowsFileSystemReader _pathHelper = new();

    public bool CorruptOnVerifyAfterWrite { get; set; }
    public int WriteDelayMs { get; set; }
    private int _writeCount;

    public void SetFile(string path, string content)
    {
        var norm = _pathHelper.TryNormalizeFullPath(path) ?? path;
        _files[norm] = content;
    }

    public string GetFile(string path)
    {
        var norm = _pathHelper.TryNormalizeFullPath(path) ?? path;
        return _files[norm];
    }

    public bool FileExists(string path)
    {
        var norm = _pathHelper.TryNormalizeFullPath(path) ?? path;
        return _files.ContainsKey(norm);
    }

    public Task<string> ReadAllTextAsync(string path, CancellationToken cancellationToken)
    {
        var norm = _pathHelper.TryNormalizeFullPath(path) ?? path;
        return Task.FromResult(_files[norm]);
    }

    public async Task WriteAllTextAtomicAsync(string path, string content, CancellationToken cancellationToken)
    {
        if (WriteDelayMs > 0)
        {
            await Task.Delay(WriteDelayMs, cancellationToken);
        }

        _writeCount++;
        var norm = _pathHelper.TryNormalizeFullPath(path) ?? path;
        if (CorruptOnVerifyAfterWrite && _writeCount == 1)
        {
            // Simulate a corrupt/stalled write where saved values do not match what was requested
            _files[norm] = _files[norm];
            return;
        }

        _files[norm] = content;
    }
}
