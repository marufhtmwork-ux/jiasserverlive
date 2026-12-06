using System.ComponentModel;
using System.Diagnostics;
using System.Runtime.InteropServices;

namespace Jiass.Agent.Emulators.Abstractions;

/// <summary>
/// Allows the Windows Service (Session 0, LocalSystem) to launch interactive desktop
/// processes and deliver graceful WM_CLOSE shutdown requests inside the active user session.
/// </summary>
internal static class InteractiveSessionHelper
{
    private const uint InvalidSessionId = 0xFFFFFFFF;
    private const uint TokenMaximumAllowed = 0x02000000;
    private const int TokenElevationTypeClass = 18;
    private const int TokenLinkedTokenClass = 19;
    private const int TokenElevationTypeLimited = 3;
    private const int SecurityImpersonationLevel = 2;
    private const int TokenPrimaryType = 1;

    private const uint CreateUnicodeEnvironment = 0x00000400;
    private const uint CreateNoWindow = 0x08000000;
    private const uint NormalPriorityClass = 0x00000020;

    public static ProcessLaunchOutcome LaunchInActiveUserSession(
        string executablePath,
        string workingDirectory,
        string? arguments = null,
        bool hiddenWindow = false)
    {
        if (!OperatingSystem.IsWindows())
        {
            return new ProcessLaunchOutcome(false, null, "Interactive Windows session launch is only available on Windows.");
        }

        var targetSessionId = FindActiveInteractiveSessionId();
        if (targetSessionId is null)
        {
            return new ProcessLaunchOutcome(
                false,
                null,
                "No signed-in interactive Windows desktop session is currently active.");
        }

        return LaunchInSession(targetSessionId.Value, executablePath, workingDirectory, arguments, hiddenWindow);
    }

    public static ProcessLaunchOutcome LaunchInSession(
        uint sessionId,
        string executablePath,
        string workingDirectory,
        string? arguments = null,
        bool hiddenWindow = false)
    {
        if (!OperatingSystem.IsWindows())
        {
            return new ProcessLaunchOutcome(false, null, "Interactive Windows session launch is only available on Windows.");
        }

        nint userToken = 0;
        nint primaryToken = 0;
        nint envBlock = 0;
        var procInfo = new PROCESS_INFORMATION();

        try
        {
            if (!WTSQueryUserToken(sessionId, out userToken) || userToken == 0)
            {
                var err = Marshal.GetLastWin32Error();
                return new ProcessLaunchOutcome(
                    false,
                    null,
                    $"WTSQueryUserToken failed for session {sessionId} (Win32 error {err}). Ensure you are signed in to Windows and JiassAgentService runs as LocalSystem.");
            }

            primaryToken = ResolvePrimaryDesktopToken(userToken);
            if (primaryToken == 0)
            {
                var err = Marshal.GetLastWin32Error();
                return new ProcessLaunchOutcome(false, null, $"DuplicateTokenEx failed (Win32 error {err}).");
            }

            if (!CreateEnvironmentBlock(out envBlock, primaryToken, false))
            {
                envBlock = 0;
            }

            var startupInfo = new STARTUPINFOW
            {
                cb = Marshal.SizeOf<STARTUPINFOW>(),
                lpDesktop = @"winsta0\default"
            };

            var commandLine = string.IsNullOrWhiteSpace(arguments)
                ? $"\"{executablePath}\""
                : $"\"{executablePath}\" {arguments}";

            var creationFlags = NormalPriorityClass | CreateUnicodeEnvironment;
            if (hiddenWindow)
            {
                creationFlags |= CreateNoWindow;
            }

            var created = CreateProcessAsUserW(
                primaryToken,
                executablePath,
                commandLine,
                0,
                0,
                false,
                creationFlags,
                envBlock,
                workingDirectory,
                ref startupInfo,
                out procInfo);

            if (!created)
            {
                var err = Marshal.GetLastWin32Error();
                return new ProcessLaunchOutcome(
                    false,
                    null,
                    $"CreateProcessAsUser failed for session {sessionId} (Win32 error {err}).");
            }

            return new ProcessLaunchOutcome(true, (int)procInfo.dwProcessId);
        }
        finally
        {
            if (procInfo.hThread != 0)
            {
                CloseHandle(procInfo.hThread);
            }

            if (procInfo.hProcess != 0)
            {
                CloseHandle(procInfo.hProcess);
            }

            if (envBlock != 0)
            {
                DestroyEnvironmentBlock(envBlock);
            }

            if (primaryToken != 0)
            {
                CloseHandle(primaryToken);
            }

            if (userToken != 0)
            {
                CloseHandle(userToken);
            }
        }
    }

    public static async Task<(bool Dispatched, bool AlreadyExited, string? ErrorMessage)> TryCloseMainWindowAcrossSessionAsync(
        int targetPid,
        int targetSessionId,
        string expectedExecutablePath,
        CancellationToken cancellationToken)
    {
        if (!OperatingSystem.IsWindows())
        {
            return (false, false, "Cross-session helper is only available on Windows.");
        }

        var agentExePath = Environment.ProcessPath;
        if (string.IsNullOrWhiteSpace(agentExePath) || !File.Exists(agentExePath))
        {
            return (false, false, "Unable to locate Jiass.Agent.exe for interactive close helper.");
        }

        var workingDir = Path.GetDirectoryName(agentExePath) ?? AppContext.BaseDirectory;
        var args = $"--close-window {targetPid} \"{expectedExecutablePath}\"";

        var helperLaunch = LaunchInSession(
            (uint)targetSessionId,
            agentExePath,
            workingDir,
            args,
            hiddenWindow: true);

        if (!helperLaunch.Started || helperLaunch.ProcessId is null)
        {
            return (false, false, helperLaunch.ErrorMessage ?? "Could not launch interactive close helper.");
        }

        try
        {
            using var helperProc = Process.GetProcessById(helperLaunch.ProcessId.Value);
            using var helperCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            helperCts.CancelAfter(TimeSpan.FromSeconds(5));
            await helperProc.WaitForExitAsync(helperCts.Token);

            return helperProc.ExitCode switch
            {
                0 => (true, false, null),
                3 => (true, true, null),
                _ => (false, false, "Graceful window close is unavailable for this emulator window.")
            };
        }
        catch (ArgumentException)
        {
            return (false, false, "Interactive close helper exited before reporting status.");
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return (false, false, "Timed out waiting for interactive close helper.");
        }
        catch (Win32Exception ex)
        {
            return (false, false, ex.Message);
        }
    }

    /// <summary>
    /// Invoked in the active user session via `--close-window &lt;pid&gt; "&lt;expectedExePath&gt;"`
    /// so WM_CLOSE can be delivered directly to desktop GUI windows.
    /// </summary>
    public static int RunCloseWindowHelper(string[] args)
    {
        if (args.Length < 2 || !int.TryParse(args[1], out var pid) || pid <= 0)
        {
            return 2;
        }

        var expectedPath = args.Length >= 3 ? args[2] : null;

        try
        {
            using var proc = Process.GetProcessById(pid);
            if (proc.HasExited)
            {
                return 3;
            }

            if (!string.IsNullOrWhiteSpace(expectedPath))
            {
                var actualPath = proc.MainModule?.FileName;
                if (string.IsNullOrWhiteSpace(actualPath) ||
                    !string.Equals(Path.GetFullPath(actualPath), Path.GetFullPath(expectedPath), StringComparison.OrdinalIgnoreCase))
                {
                    return 2;
                }
            }

            if (proc.MainWindowHandle == nint.Zero)
            {
                return 2;
            }

            return proc.CloseMainWindow() ? 0 : 2;
        }
        catch (ArgumentException)
        {
            return 3;
        }
        catch (InvalidOperationException)
        {
            return 3;
        }
        catch (Win32Exception)
        {
            return 2;
        }
    }

    private static uint? FindActiveInteractiveSessionId()
    {
        var consoleSessionId = WTSGetActiveConsoleSessionId();
        if (consoleSessionId != InvalidSessionId && consoleSessionId != 0)
        {
            return consoleSessionId;
        }

        nint sessionInfoPtr = 0;
        if (!WTSEnumerateSessionsW(0, 0, 1, out sessionInfoPtr, out var count) || sessionInfoPtr == 0)
        {
            return null;
        }

        try
        {
            var entrySize = Marshal.SizeOf<WTS_SESSION_INFOW>();
            for (var i = 0; i < count; i++)
            {
                var info = Marshal.PtrToStructure<WTS_SESSION_INFOW>(nint.Add(sessionInfoPtr, i * entrySize));
                if (info.SessionId != 0 && info.State == WTS_CONNECTSTATE_CLASS.WTSActive)
                {
                    return info.SessionId;
                }
            }

            return null;
        }
        finally
        {
            WTSFreeMemory(sessionInfoPtr);
        }
    }

    /// <summary>
    /// If the user is an Administrator running with UAC split-token, return the full elevated
    /// linked token so requireAdministrator apps (such as HD-Player.exe) launch without error 740.
    /// </summary>
    private static nint ResolvePrimaryDesktopToken(nint userToken)
    {
        var tokenToDuplicate = userToken;
        nint linkedTokenToClose = 0;

        var elevationBuffer = Marshal.AllocHGlobal(sizeof(int));
        var linkedBuffer = Marshal.AllocHGlobal(nint.Size);
        try
        {
            if (GetTokenInformation(userToken, TokenElevationTypeClass, elevationBuffer, sizeof(int), out _))
            {
                var elevationType = Marshal.ReadInt32(elevationBuffer);
                if (elevationType == TokenElevationTypeLimited &&
                    GetTokenInformation(userToken, TokenLinkedTokenClass, linkedBuffer, (uint)nint.Size, out _))
                {
                    var linked = Marshal.ReadIntPtr(linkedBuffer);
                    if (linked != 0)
                    {
                        linkedTokenToClose = linked;
                        tokenToDuplicate = linked;
                    }
                }
            }

            return DuplicateTokenEx(
                tokenToDuplicate,
                TokenMaximumAllowed,
                0,
                SecurityImpersonationLevel,
                TokenPrimaryType,
                out var primaryToken)
                ? primaryToken
                : 0;
        }
        finally
        {
            Marshal.FreeHGlobal(elevationBuffer);
            Marshal.FreeHGlobal(linkedBuffer);
            if (linkedTokenToClose != 0)
            {
                CloseHandle(linkedTokenToClose);
            }
        }
    }

    private enum WTS_CONNECTSTATE_CLASS
    {
        WTSActive = 0,
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WTS_SESSION_INFOW
    {
        public uint SessionId;
        public string? pWinStationName;
        public WTS_CONNECTSTATE_CLASS State;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct STARTUPINFOW
    {
        public int cb;
        public string? lpReserved;
        public string? lpDesktop;
        public string? lpTitle;
        public uint dwX;
        public uint dwY;
        public uint dwXSize;
        public uint dwYSize;
        public uint dwXCountChars;
        public uint dwYCountChars;
        public uint dwFillAttribute;
        public uint dwFlags;
        public ushort wShowWindow;
        public ushort cbReserved2;
        public nint lpReserved2;
        public nint hStdInput;
        public nint hStdOutput;
        public nint hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PROCESS_INFORMATION
    {
        public nint hProcess;
        public nint hThread;
        public uint dwProcessId;
        public uint dwThreadId;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern uint WTSGetActiveConsoleSessionId();

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CloseHandle(nint hObject);

    [DllImport("wtsapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool WTSQueryUserToken(uint sessionId, out nint phToken);

    [DllImport("wtsapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool WTSEnumerateSessionsW(
        nint hServer,
        uint reserved,
        uint version,
        out nint ppSessionInfo,
        out uint pCount);

    [DllImport("wtsapi32.dll")]
    private static extern void WTSFreeMemory(nint pMemory);

    [DllImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool GetTokenInformation(
        nint tokenHandle,
        int tokenInformationClass,
        nint tokenInformation,
        uint tokenInformationLength,
        out uint returnLength);

    [DllImport("advapi32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DuplicateTokenEx(
        nint hExistingToken,
        uint dwDesiredAccess,
        nint lpTokenAttributes,
        int impersonationLevel,
        int tokenType,
        out nint phNewToken);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CreateProcessAsUserW(
        nint hToken,
        string? lpApplicationName,
        string lpCommandLine,
        nint lpProcessAttributes,
        nint lpThreadAttributes,
        [MarshalAs(UnmanagedType.Bool)] bool bInheritHandles,
        uint dwCreationFlags,
        nint lpEnvironment,
        string? lpCurrentDirectory,
        ref STARTUPINFOW lpStartupInfo,
        out PROCESS_INFORMATION lpProcessInformation);

    [DllImport("userenv.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CreateEnvironmentBlock(
        out nint lpEnvironment,
        nint hToken,
        [MarshalAs(UnmanagedType.Bool)] bool bInherit);

    [DllImport("userenv.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DestroyEnvironmentBlock(nint lpEnvironment);
}
