using System.Diagnostics;
using System.Reflection;
using Microsoft.Extensions.Hosting.WindowsServices;

namespace Jiass.Agent.Services;

public sealed class AgentRuntimeState
{
    private readonly Lock _sync = new();
    private bool _isStopping;
    private DateTimeOffset _lastHeartbeatAt;

    public AgentRuntimeState()
        : this(isWindowsServiceOverride: null, sessionIdOverride: null)
    {
    }

    internal AgentRuntimeState(bool? isWindowsServiceOverride, int? sessionIdOverride)
    {
        var now = DateTimeOffset.UtcNow;
        StartedAt = now;
        _lastHeartbeatAt = now;
        ProcessId = Environment.ProcessId;
        using var proc = Process.GetCurrentProcess();
        SessionId = sessionIdOverride ?? proc.SessionId;
        IsWindowsService = isWindowsServiceOverride ?? WindowsServiceHelpers.IsWindowsService();

        var assembly = typeof(AgentRuntimeState).Assembly;
        var infoVersion = assembly
            .GetCustomAttribute<AssemblyInformationalVersionAttribute>()?
            .InformationalVersion;
        AgentVersion = string.IsNullOrWhiteSpace(infoVersion)
            ? assembly.GetName().Version?.ToString() ?? "0.3.0"
            : infoVersion.Split('+')[0];
    }

    public DateTimeOffset StartedAt { get; }
    public int ProcessId { get; }
    public int SessionId { get; }
    public bool IsWindowsService { get; }
    public string AgentVersion { get; }

    public string CurrentState
    {
        get
        {
            lock (_sync)
            {
                return _isStopping ? "stopping" : "running";
            }
        }
    }

    public bool IsStopping
    {
        get
        {
            lock (_sync)
            {
                return _isStopping;
            }
        }
    }

    public DateTimeOffset LastHeartbeatAt
    {
        get
        {
            lock (_sync)
            {
                return _lastHeartbeatAt;
            }
        }
    }

    public long UptimeSeconds =>
        Math.Max(0, (long)(DateTimeOffset.UtcNow - StartedAt).TotalSeconds);

    public void RecordHeartbeat()
    {
        lock (_sync)
        {
            _lastHeartbeatAt = DateTimeOffset.UtcNow;
        }
    }

    public void MarkStopping()
    {
        lock (_sync)
        {
            _isStopping = true;
        }
    }
}
