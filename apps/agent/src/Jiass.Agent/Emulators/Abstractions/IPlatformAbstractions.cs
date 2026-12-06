using Microsoft.Win32;

namespace Jiass.Agent.Emulators.Abstractions;

public sealed record RegistryKeyReadResult(
    bool Exists,
    bool AccessDenied,
    IReadOnlyDictionary<string, string?> Values,
    string? ErrorMessage = null);

public sealed record RegistrySubKeyListResult(
    bool Exists,
    bool AccessDenied,
    IReadOnlyList<string> SubKeyNames,
    string? ErrorMessage = null);

public interface IRegistryReader
{
    RegistryKeyReadResult ReadValues(RegistryHive hive, RegistryView view, string subKeyPath);
    RegistrySubKeyListResult GetSubKeyNames(RegistryHive hive, RegistryView view, string subKeyPath);
}

public sealed record DirectoryEnumResult(
    bool Exists,
    bool AccessDenied,
    IReadOnlyList<string> Directories,
    string? ErrorMessage = null);

public interface IFileSystemReader
{
    bool DirectoryExists(string path);
    bool FileExists(string path);
    DirectoryEnumResult TryGetSubDirectories(string path);
    string? TryNormalizeFullPath(string? path);
    bool IsPathUnderRoot(string candidatePath, string rootDirectory);
}

public sealed record ExecutableMetadataResult(
    bool Exists,
    bool AccessDenied,
    string? ProductName,
    string? CompanyName,
    string? FileDescription,
    string? FileVersion,
    string? ProductVersion,
    string? AuthenticodePublisher,
    bool HasEmbeddedSignature,
    string? ErrorMessage = null);

public interface IExecutableMetadataReader
{
    ExecutableMetadataResult ReadMetadata(string executablePath);
}

public sealed record ObservedProcessRecord(
    int ProcessId,
    string ProcessName,
    string? ExecutablePath,
    DateTimeOffset? StartTimeUtc,
    int SessionId,
    bool HasMainWindow,
    bool IsResponding,
    bool AccessDenied,
    string? ErrorMessage = null);

public sealed record ProcessInspectionSnapshot(
    IReadOnlyList<ObservedProcessRecord> Processes,
    IReadOnlyList<string> Warnings,
    DateTimeOffset CapturedAtUtc);

public interface IProcessInspector
{
    ProcessInspectionSnapshot InspectProcessesByName(string processNameWithoutExtension);
}

public sealed record ProcessLaunchOutcome(
    bool Started,
    int? ProcessId,
    string? ErrorMessage = null);

public sealed record ProcessShutdownOutcome(
    bool ExitedCleanly,
    bool ProcessAlreadyExited,
    bool AccessDenied,
    string? ErrorMessage = null);

public interface IProcessController
{
    ProcessLaunchOutcome StartValidatedExecutable(string validatedExecutablePath, string workingDirectory);
    Task<ProcessShutdownOutcome> RequestGracefulShutdownAsync(
        int processId,
        string expectedExecutablePath,
        TimeSpan timeout,
        CancellationToken cancellationToken);
}

public interface IBoosterProcessTuner
{
    bool TrySetProcessPriority(int processId, string expectedExecutablePath, bool highResponsiveness);
}

public interface IFileContentStore
{
    bool FileExists(string path);
    Task<string> ReadAllTextAsync(string path, CancellationToken cancellationToken);
    Task WriteAllTextAtomicAsync(string path, string content, CancellationToken cancellationToken);
}
