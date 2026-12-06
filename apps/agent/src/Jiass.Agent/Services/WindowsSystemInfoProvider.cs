using System.Runtime.InteropServices;
using Jiass.Agent.Contracts;
using Microsoft.Win32;

namespace Jiass.Agent.Services;

public interface ISystemInfoProvider
{
    AgentSystemInfoResponse GetSystemInfo();
}

public sealed partial class WindowsSystemInfoProvider : ISystemInfoProvider
{
    [StructLayout(LayoutKind.Sequential)]
    private struct MemoryStatusEx
    {
        public uint DwLength;
        public uint DwMemoryLoad;
        public ulong UllTotalPhys;
        public ulong UllAvailPhys;
        public ulong UllTotalPageFile;
        public ulong UllAvailPageFile;
        public ulong UllTotalVirtual;
        public ulong UllAvailVirtual;
        public ulong UllAvailExtendedVirtual;
    }

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GlobalMemoryStatusEx(ref MemoryStatusEx lpBuffer);

    public AgentSystemInfoResponse GetSystemInfo()
    {
        var (totalRamMb, availableRamMb, memoryLoadPercent) = ReadMemoryStatus();
        var processorName = ReadProcessorName();

        return new AgentSystemInfoResponse(
            OsDescription: RuntimeInformation.OSDescription.Trim(),
            OsVersion: Environment.OSVersion.Version.ToString(),
            OsArchitecture: RuntimeInformation.OSArchitecture.ToString(),
            ProcessArchitecture: RuntimeInformation.ProcessArchitecture.ToString(),
            ProcessorName: processorName,
            LogicalProcessorCount: Environment.ProcessorCount,
            TotalRamMb: totalRamMb,
            AvailableRamMb: availableRamMb,
            MemoryLoadPercent: memoryLoadPercent);
    }

    private static (long TotalRamMb, long AvailableRamMb, int MemoryLoadPercent) ReadMemoryStatus()
    {
        if (!OperatingSystem.IsWindows())
        {
            return (0, 0, 0);
        }

        var status = new MemoryStatusEx
        {
            DwLength = (uint)Marshal.SizeOf<MemoryStatusEx>()
        };

        if (!GlobalMemoryStatusEx(ref status))
        {
            return (0, 0, 0);
        }

        const ulong bytesPerMb = 1024UL * 1024UL;
        var totalMb = (long)(status.UllTotalPhys / bytesPerMb);
        var availMb = (long)(status.UllAvailPhys / bytesPerMb);
        var loadPct = (int)Math.Clamp(status.DwMemoryLoad, 0U, 100U);

        return (totalMb, availMb, loadPct);
    }

    private static string ReadProcessorName()
    {
        if (!OperatingSystem.IsWindows())
        {
            return "Unknown Processor";
        }

        try
        {
            using var key = Registry.LocalMachine.OpenSubKey(
                @"HARDWARE\DESCRIPTION\System\CentralProcessor\0",
                writable: false);
            var raw = key?.GetValue("ProcessorNameString")?.ToString()?.Trim();
            return string.IsNullOrWhiteSpace(raw) ? "Unknown Processor" : raw;
        }
        catch (Exception ex) when (ex is System.Security.SecurityException or UnauthorizedAccessException)
        {
            return "Unknown Processor";
        }
    }
}
