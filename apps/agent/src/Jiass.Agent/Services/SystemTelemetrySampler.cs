using System.Runtime.InteropServices;
using Jiass.Agent.Contracts;

namespace Jiass.Agent.Services;

public interface ISystemTelemetrySampler
{
    LiveSystemTelemetryDto Sample();
}

public sealed partial class WindowsSystemTelemetrySampler : ISystemTelemetrySampler
{
    [StructLayout(LayoutKind.Sequential)]
    private struct FileTime
    {
        public uint DwLowDateTime;
        public uint DwHighDateTime;

        public readonly ulong ToUInt64() => ((ulong)DwHighDateTime << 32) | DwLowDateTime;
    }

    [LibraryImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static partial bool GetSystemTimes(
        out FileTime lpIdleTime,
        out FileTime lpKernelTime,
        out FileTime lpUserTime);

    private readonly ISystemInfoProvider _systemInfo;
    private readonly Lock _sync = new();
    private ulong _prevIdle;
    private ulong _prevKernel;
    private ulong _prevUser;
    private bool _hasBaseline;

    public WindowsSystemTelemetrySampler(ISystemInfoProvider systemInfo)
    {
        _systemInfo = systemInfo;
        TryCaptureBaseline();
    }

    public LiveSystemTelemetryDto Sample()
    {
        var sys = _systemInfo.GetSystemInfo();
        var usedRam = Math.Max(0, sys.TotalRamMb - sys.AvailableRamMb);
        var cpuPct = ReadCpuPercentDelta();

        return new LiveSystemTelemetryDto(
            CpuPercent: cpuPct,
            RamUsedMb: usedRam,
            RamTotalMb: sys.TotalRamMb,
            RamAvailableMb: sys.AvailableRamMb,
            MemoryLoadPercent: sys.MemoryLoadPercent,
            GpuSupported: false,
            GpuPercent: null,
            GpuVramUsedMb: null,
            GpuVramTotalMb: null,
            SampledAt: DateTimeOffset.UtcNow.ToString("O"));
    }

    private void TryCaptureBaseline()
    {
        if (OperatingSystem.IsWindows() && GetSystemTimes(out var idle, out var kernel, out var user))
        {
            _prevIdle = idle.ToUInt64();
            _prevKernel = kernel.ToUInt64();
            _prevUser = user.ToUInt64();
            _hasBaseline = true;
        }
    }

    private double ReadCpuPercentDelta()
    {
        if (!OperatingSystem.IsWindows() || !GetSystemTimes(out var idle, out var kernel, out var user))
        {
            return 0.0;
        }

        var idleNow = idle.ToUInt64();
        var kernelNow = kernel.ToUInt64();
        var userNow = user.ToUInt64();

        lock (_sync)
        {
            if (!_hasBaseline)
            {
                _prevIdle = idleNow;
                _prevKernel = kernelNow;
                _prevUser = userNow;
                _hasBaseline = true;
                return 0.0;
            }

            var idleDiff = idleNow - _prevIdle;
            var kernelDiff = kernelNow - _prevKernel;
            var userDiff = userNow - _prevUser;

            _prevIdle = idleNow;
            _prevKernel = kernelNow;
            _prevUser = userNow;

            var total = kernelDiff + userDiff;
            if (total == 0)
            {
                return 0.0;
            }

            // Kernel time includes idle time in Windows GetSystemTimes!
            var busy = total >= idleDiff ? total - idleDiff : 0;
            var pct = (double)busy * 100.0 / total;
            return Math.Round(Math.Clamp(pct, 0.0, 100.0), 1);
        }
    }
}
