using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security;
using System.Text;
using Microsoft.Win32;

namespace Jiass.Agent.Emulators.Abstractions;

public sealed class WindowsRegistryReader : IRegistryReader
{
    public RegistryKeyReadResult ReadValues(RegistryHive hive, RegistryView view, string subKeyPath)
    {
        if (!OperatingSystem.IsWindows())
        {
            return new RegistryKeyReadResult(false, false, new Dictionary<string, string?>());
        }

        try
        {
            using var baseKey = RegistryKey.OpenBaseKey(hive, view);
            using var subKey = baseKey.OpenSubKey(subKeyPath, writable: false);
            if (subKey is null)
            {
                return new RegistryKeyReadResult(false, false, new Dictionary<string, string?>());
            }

            var values = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
            foreach (var name in subKey.GetValueNames())
            {
                var raw = subKey.GetValue(name);
                values[name] = raw?.ToString();
            }

            return new RegistryKeyReadResult(true, false, values);
        }
        catch (Exception ex) when (ex is SecurityException or UnauthorizedAccessException)
        {
            return new RegistryKeyReadResult(false, true, new Dictionary<string, string?>(), ex.GetType().Name);
        }
        catch (IOException ex)
        {
            return new RegistryKeyReadResult(false, false, new Dictionary<string, string?>(), ex.GetType().Name);
        }
    }

    public RegistrySubKeyListResult GetSubKeyNames(RegistryHive hive, RegistryView view, string subKeyPath)
    {
        if (!OperatingSystem.IsWindows())
        {
            return new RegistrySubKeyListResult(false, false, []);
        }

        try
        {
            using var baseKey = RegistryKey.OpenBaseKey(hive, view);
            using var subKey = baseKey.OpenSubKey(subKeyPath, writable: false);
            if (subKey is null)
            {
                return new RegistrySubKeyListResult(false, false, []);
            }

            return new RegistrySubKeyListResult(true, false, subKey.GetSubKeyNames());
        }
        catch (Exception ex) when (ex is SecurityException or UnauthorizedAccessException)
        {
            return new RegistrySubKeyListResult(false, true, [], ex.GetType().Name);
        }
        catch (IOException ex)
        {
            return new RegistrySubKeyListResult(false, false, [], ex.GetType().Name);
        }
    }
}

public sealed class WindowsFileSystemReader : IFileSystemReader
{
    public bool DirectoryExists(string path)
    {
        var normalized = TryNormalizeFullPath(path);
        return normalized is not null && Directory.Exists(normalized);
    }

    public bool FileExists(string path)
    {
        var normalized = TryNormalizeFullPath(path);
        return normalized is not null && File.Exists(normalized);
    }

    public DirectoryEnumResult TryGetSubDirectories(string path)
    {
        var normalized = TryNormalizeFullPath(path);
        if (normalized is null || !Directory.Exists(normalized))
        {
            return new DirectoryEnumResult(false, false, []);
        }

        try
        {
            return new DirectoryEnumResult(true, false, Directory.GetDirectories(normalized));
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or SecurityException)
        {
            return new DirectoryEnumResult(true, true, [], ex.GetType().Name);
        }
        catch (IOException ex)
        {
            return new DirectoryEnumResult(true, false, [], ex.GetType().Name);
        }
    }

    public string? TryNormalizeFullPath(string? path)
    {
        if (string.IsNullOrWhiteSpace(path))
        {
            return null;
        }

        var trimmed = path.Trim().Trim('"');
        if (trimmed.StartsWith(@"\\", StringComparison.Ordinal))
        {
            // Never accept UNC network paths as local emulator install or executable paths.
            return null;
        }

        try
        {
            if (!Path.IsPathFullyQualified(trimmed))
            {
                return null;
            }

            return Path.GetFullPath(trimmed).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        }
        catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException)
        {
            return null;
        }
    }

    public bool IsPathUnderRoot(string candidatePath, string rootDirectory)
    {
        var normalizedCandidate = TryNormalizeFullPath(candidatePath);
        var normalizedRoot = TryNormalizeFullPath(rootDirectory);

        if (normalizedCandidate is null || normalizedRoot is null)
        {
            return false;
        }

        if (string.Equals(normalizedCandidate, normalizedRoot, StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        var rootPrefix = normalizedRoot + Path.DirectorySeparatorChar;
        return normalizedCandidate.StartsWith(rootPrefix, StringComparison.OrdinalIgnoreCase);
    }
}

public sealed partial class WindowsExecutableMetadataReader : IExecutableMetadataReader
{
    private const uint CertQueryObjectFile = 1;
    private const uint CertQueryContentFlagPkcs7SignedEmbed = 1u << 10;
    private const uint CertQueryFormatFlagBinary = 1u << 1;
    private const uint CertNameSimpleDisplayType = 4;

    [LibraryImport("crypt32.dll", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CryptQueryObject(
        uint dwObjectType,
        string pvObject,
        uint dwExpectedContentTypeFlags,
        uint dwExpectedFormatTypeFlags,
        uint dwFlags,
        out uint pdwMsgAndCertEncodingType,
        out uint pdwContentType,
        out uint pdwFormatType,
        out nint phCertStore,
        out nint phMsg,
        out nint ppvContext);

    [LibraryImport("crypt32.dll", SetLastError = true)]
    private static partial nint CertEnumCertificatesInStore(nint hCertStore, nint pPrevCertContext);

    [LibraryImport("crypt32.dll", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    private static partial uint CertGetNameStringW(
        nint pCertContext,
        uint dwType,
        uint dwFlags,
        nint pvTypePara,
        [Out] char[]? pszNameString,
        uint cchNameString);

    [LibraryImport("crypt32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CertCloseStore(nint hCertStore, uint dwFlags);

    [LibraryImport("crypt32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CryptMsgClose(nint hCryptMsg);

    public ExecutableMetadataResult ReadMetadata(string executablePath)
    {
        if (string.IsNullOrWhiteSpace(executablePath) || !File.Exists(executablePath))
        {
            return new ExecutableMetadataResult(false, false, null, null, null, null, null, null, false);
        }

        try
        {
            var info = FileVersionInfo.GetVersionInfo(executablePath);
            var (hasSig, publisher) = TryReadEmbeddedSignerName(executablePath);

            return new ExecutableMetadataResult(
                Exists: true,
                AccessDenied: false,
                ProductName: info.ProductName?.Trim(),
                CompanyName: info.CompanyName?.Trim(),
                FileDescription: info.FileDescription?.Trim(),
                FileVersion: info.FileVersion?.Trim(),
                ProductVersion: info.ProductVersion?.Trim(),
                AuthenticodePublisher: publisher,
                HasEmbeddedSignature: hasSig);
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or SecurityException)
        {
            return new ExecutableMetadataResult(true, true, null, null, null, null, null, null, false, ex.GetType().Name);
        }
        catch (IOException ex)
        {
            return new ExecutableMetadataResult(true, false, null, null, null, null, null, null, false, ex.GetType().Name);
        }
    }

    private static (bool HasSignature, string? SignerName) TryReadEmbeddedSignerName(string path)
    {
        if (!OperatingSystem.IsWindows())
        {
            return (false, null);
        }

        nint hStore = 0;
        nint hMsg = 0;
        try
        {
            if (!CryptQueryObject(
                    CertQueryObjectFile,
                    path,
                    CertQueryContentFlagPkcs7SignedEmbed,
                    CertQueryFormatFlagBinary,
                    0,
                    out _,
                    out _,
                    out _,
                    out hStore,
                    out hMsg,
                    out _))
            {
                return (false, null);
            }

            if (hStore == 0)
            {
                return (true, null);
            }

            string? bestSigner = null;
            nint certCtx = 0;
            while ((certCtx = CertEnumCertificatesInStore(hStore, certCtx)) != 0)
            {
                var name = ReadCertDisplayName(certCtx);
                if (!string.IsNullOrWhiteSpace(name))
                {
                    if (name.Contains("Now.gg", StringComparison.OrdinalIgnoreCase) ||
                        name.Contains("BlueStack", StringComparison.OrdinalIgnoreCase) ||
                        name.Contains("Micro-Star", StringComparison.OrdinalIgnoreCase) ||
                        name.Contains("MSI", StringComparison.OrdinalIgnoreCase))
                    {
                        bestSigner = name;
                        break;
                    }

                    bestSigner ??= name;
                }
            }

            return (true, bestSigner);
        }
        finally
        {
            if (hStore != 0)
            {
                CertCloseStore(hStore, 0);
            }

            if (hMsg != 0)
            {
                CryptMsgClose(hMsg);
            }
        }
    }

    private static string? ReadCertDisplayName(nint certContext)
    {
        var len = CertGetNameStringW(certContext, CertNameSimpleDisplayType, 0, 0, null, 0);
        if (len <= 1)
        {
            return null;
        }

        var buffer = new char[len];
        var read = CertGetNameStringW(certContext, CertNameSimpleDisplayType, 0, 0, buffer, len);
        if (read <= 1)
        {
            return null;
        }

        return new string(buffer, 0, (int)read - 1).Trim();
    }
}

public sealed partial class WindowsProcessInspector : IProcessInspector
{
    private const uint ProcessQueryLimitedInformation = 0x1000;

    [LibraryImport("kernel32.dll", SetLastError = true)]
    private static partial nint OpenProcess(uint dwDesiredAccess, [MarshalAs(UnmanagedType.Bool)] bool bInheritHandle, uint dwProcessId);

    [LibraryImport("kernel32.dll", SetLastError = true, StringMarshalling = StringMarshalling.Utf16)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool QueryFullProcessImageNameW(
        nint hProcess,
        uint dwFlags,
        [Out] char[] lpExeName,
        ref uint lpdwSize);

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool CloseHandle(nint hObject);

    public ProcessInspectionSnapshot InspectProcessesByName(string processNameWithoutExtension)
    {
        var results = new List<ObservedProcessRecord>();
        var warnings = new List<string>();
        var now = DateTimeOffset.UtcNow;

        Process[] rawProcesses;
        try
        {
            rawProcesses = Process.GetProcessesByName(processNameWithoutExtension);
        }
        catch (Exception ex) when (ex is Win32Exception or InvalidOperationException)
        {
            warnings.Add($"Unable to enumerate processes '{processNameWithoutExtension}': {ex.GetType().Name}");
            return new ProcessInspectionSnapshot(results, warnings, now);
        }

        foreach (var proc in rawProcesses)
        {
            using (proc)
            {
                var record = InspectSingleProcess(proc);
                if (record is null)
                {
                    // Process exited during inspection; not an error.
                    continue;
                }

                if (record.AccessDenied && !string.IsNullOrWhiteSpace(record.ErrorMessage))
                {
                    warnings.Add($"PID {record.ProcessId}: {record.ErrorMessage}");
                }

                results.Add(record);
            }
        }

        return new ProcessInspectionSnapshot(results, warnings, now);
    }

    private static ObservedProcessRecord? InspectSingleProcess(Process proc)
    {
        int pid;
        string name;
        int sessionId;
        bool hasMainWindow;

        try
        {
            pid = proc.Id;
            name = proc.ProcessName;
            sessionId = proc.SessionId;
            hasMainWindow = proc.MainWindowHandle != nint.Zero;
        }
        catch (Exception ex) when (ex is InvalidOperationException or Win32Exception or NotSupportedException)
        {
            return null;
        }

        DateTimeOffset? startTimeUtc = null;
        string? exePath = null;
        var accessDenied = false;
        string? errorMsg = null;
        var responding = true;

        try
        {
            startTimeUtc = proc.StartTime.ToUniversalTime();
        }
        catch (InvalidOperationException)
        {
            return null;
        }
        catch (Win32Exception ex)
        {
            accessDenied = true;
            errorMsg = $"Process StartTime inaccessible ({ex.GetType().Name}).";
        }
        catch (NotSupportedException)
        {
            // Ignore on unsupported process types.
        }

        try
        {
            responding = proc.Responding;
        }
        catch (Exception ex) when (ex is InvalidOperationException or Win32Exception or NotSupportedException)
        {
            responding = false;
        }

        try
        {
            exePath = proc.MainModule?.FileName;
        }
        catch (InvalidOperationException)
        {
            return null;
        }
        catch (Win32Exception ex)
        {
            exePath = TryQueryLimitedImagePath(pid);
            if (exePath is null)
            {
                accessDenied = true;
                errorMsg = $"Executable path inaccessible ({ex.GetType().Name}).";
            }
        }
        catch (NotSupportedException)
        {
            exePath = TryQueryLimitedImagePath(pid);
        }

        return new ObservedProcessRecord(
            ProcessId: pid,
            ProcessName: name,
            ExecutablePath: exePath,
            StartTimeUtc: startTimeUtc,
            SessionId: sessionId,
            HasMainWindow: hasMainWindow,
            IsResponding: responding,
            AccessDenied: accessDenied,
            ErrorMessage: errorMsg);
    }

    private static string? TryQueryLimitedImagePath(int pid)
    {
        if (!OperatingSystem.IsWindows())
        {
            return null;
        }

        var handle = OpenProcess(ProcessQueryLimitedInformation, false, (uint)pid);
        if (handle == 0)
        {
            return null;
        }

        try
        {
            var buffer = new char[1024];
            var size = (uint)buffer.Length;
            if (QueryFullProcessImageNameW(handle, 0, buffer, ref size) && size > 0)
            {
                return new string(buffer, 0, (int)size);
            }

            return null;
        }
        finally
        {
            CloseHandle(handle);
        }
    }
}

public sealed class WindowsProcessController : IProcessController
{
    public ProcessLaunchOutcome StartValidatedExecutable(string validatedExecutablePath, string workingDirectory)
    {
        if (string.IsNullOrWhiteSpace(validatedExecutablePath) || !File.Exists(validatedExecutablePath))
        {
            return new ProcessLaunchOutcome(false, null, "Validated executable does not exist.");
        }

        if (OperatingSystem.IsWindows() && Process.GetCurrentProcess().SessionId == 0)
        {
            return InteractiveSessionHelper.LaunchInActiveUserSession(validatedExecutablePath, workingDirectory);
        }

        try
        {
            var startInfo = new ProcessStartInfo
            {
                FileName = validatedExecutablePath,
                WorkingDirectory = workingDirectory,
                UseShellExecute = false,
                CreateNoWindow = false
            };

            using var started = Process.Start(startInfo);
            if (started is null)
            {
                return new ProcessLaunchOutcome(false, null, "OS did not spawn a new process handle.");
            }

            return new ProcessLaunchOutcome(true, started.Id);
        }
        catch (Exception ex) when (ex is Win32Exception or InvalidOperationException or IOException)
        {
            return new ProcessLaunchOutcome(false, null, ex.GetType().Name);
        }
    }

    public async Task<ProcessShutdownOutcome> RequestGracefulShutdownAsync(
        int processId,
        string expectedExecutablePath,
        TimeSpan timeout,
        CancellationToken cancellationToken)
    {
        try
        {
            using var proc = Process.GetProcessById(processId);
            if (proc.HasExited)
            {
                return new ProcessShutdownOutcome(true, true, false);
            }

            string? actualPath;
            try
            {
                actualPath = proc.MainModule?.FileName;
            }
            catch (Win32Exception)
            {
                return new ProcessShutdownOutcome(false, false, true, "Access denied reading target process identity.");
            }

            if (actualPath is null ||
                !string.Equals(
                    Path.GetFullPath(actualPath),
                    Path.GetFullPath(expectedExecutablePath),
                    StringComparison.OrdinalIgnoreCase))
            {
                return new ProcessShutdownOutcome(
                    false,
                    false,
                    false,
                    "Live process executable path does not match expected installation.");
            }

            if (OperatingSystem.IsWindows() &&
                Process.GetCurrentProcess().SessionId == 0 &&
                proc.SessionId > 0)
            {
                var crossSession = await InteractiveSessionHelper.TryCloseMainWindowAcrossSessionAsync(
                    processId,
                    proc.SessionId,
                    expectedExecutablePath,
                    cancellationToken);

                if (crossSession.AlreadyExited)
                {
                    return new ProcessShutdownOutcome(true, true, false);
                }

                if (!crossSession.Dispatched)
                {
                    return new ProcessShutdownOutcome(
                        false,
                        false,
                        false,
                        crossSession.ErrorMessage ?? "Graceful window close failed across user session.");
                }
            }
            else if (proc.MainWindowHandle == nint.Zero || !proc.CloseMainWindow())
            {
                return new ProcessShutdownOutcome(
                    false,
                    false,
                    false,
                    "Graceful window close is unavailable for this process from the current session.");
            }

            using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            linkedCts.CancelAfter(timeout);

            try
            {
                await proc.WaitForExitAsync(linkedCts.Token);
                return new ProcessShutdownOutcome(true, false, false);
            }
            catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
            {
                return new ProcessShutdownOutcome(
                    false,
                    false,
                    false,
                    $"Process PID {processId} did not exit cleanly within {(int)timeout.TotalSeconds}s; force-kill is disabled by default.");
            }
        }
        catch (ArgumentException)
        {
            return new ProcessShutdownOutcome(true, true, false);
        }
        catch (InvalidOperationException)
        {
            return new ProcessShutdownOutcome(true, true, false);
        }
        catch (Win32Exception ex)
        {
            return new ProcessShutdownOutcome(false, false, true, ex.GetType().Name);
        }
    }
}

public sealed class WindowsBoosterProcessTuner : IBoosterProcessTuner
{
    public bool TrySetProcessPriority(int processId, string expectedExecutablePath, bool highResponsiveness)
    {
        if (!OperatingSystem.IsWindows() || processId <= 0 || string.IsNullOrWhiteSpace(expectedExecutablePath))
        {
            return false;
        }

        try
        {
            using var proc = Process.GetProcessById(processId);
            if (proc.HasExited)
            {
                return false;
            }

            var actualPath = proc.MainModule?.FileName;
            if (string.IsNullOrWhiteSpace(actualPath) ||
                !string.Equals(
                    Path.GetFullPath(actualPath),
                    Path.GetFullPath(expectedExecutablePath),
                    StringComparison.OrdinalIgnoreCase))
            {
                return false;
            }

            var targetPriority = highResponsiveness ? ProcessPriorityClass.AboveNormal : ProcessPriorityClass.Normal;
            if (proc.PriorityClass != targetPriority)
            {
                proc.PriorityClass = targetPriority;
            }

            proc.PriorityBoostEnabled = true;
            return true;
        }
        catch (Exception ex) when (ex is ArgumentException or InvalidOperationException or Win32Exception or NotSupportedException)
        {
            return false;
        }
    }
}

public sealed class WindowsFileContentStore : IFileContentStore
{
    public bool FileExists(string path) => !string.IsNullOrWhiteSpace(path) && File.Exists(path);

    public async Task<string> ReadAllTextAsync(string path, CancellationToken cancellationToken)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(path);
        return await File.ReadAllTextAsync(path, Encoding.UTF8, cancellationToken);
    }

    public async Task WriteAllTextAtomicAsync(string path, string content, CancellationToken cancellationToken)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(path);
        var fullPath = Path.GetFullPath(path);
        var dir = Path.GetDirectoryName(fullPath)
                  ?? throw new InvalidOperationException("Target file path has no directory.");
        Directory.CreateDirectory(dir);

        var tempPath = Path.Combine(dir, $"{Path.GetFileName(fullPath)}.{Guid.NewGuid():N}.tmp");
        try
        {
            await File.WriteAllTextAsync(tempPath, content, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false), cancellationToken);
            File.Move(tempPath, fullPath, overwrite: true);
        }
        finally
        {
            if (File.Exists(tempPath))
            {
                try { File.Delete(tempPath); } catch (IOException) { }
            }
        }
    }
}
