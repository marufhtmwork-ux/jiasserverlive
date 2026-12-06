using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Microsoft.Extensions.Options;

namespace Jiass.Agent.Services;

public sealed class AgentLifecycleWorker : BackgroundService
{
    private readonly AgentRuntimeState _runtimeState;
    private readonly AgentStoragePaths _paths;
    private readonly IOptions<AgentOptions> _options;
    private readonly IHostEnvironment _environment;
    private readonly ILogger<AgentLifecycleWorker> _logger;

    public AgentLifecycleWorker(
        AgentRuntimeState runtimeState,
        AgentStoragePaths paths,
        IOptions<AgentOptions> options,
        IHostEnvironment environment,
        ILogger<AgentLifecycleWorker> logger)
    {
        _runtimeState = runtimeState;
        _paths = paths;
        _options = options;
        _environment = environment;
        _logger = logger;
    }

    public override Task StartAsync(CancellationToken cancellationToken)
    {
        var opts = _options.Value;
        _logger.LogInformation(
            "Starting {DisplayName} ({ServiceName}) v{Version} [Protocol {ProtocolVersion}] | Env={Environment} | PID={Pid} | SessionId={SessionId} | WindowsService={IsWindowsService} | Bind={BindAddress}:{Port} | DataDir={DataDir}",
            AgentConstants.DisplayName,
            AgentConstants.ServiceName,
            _runtimeState.AgentVersion,
            AgentConstants.ProtocolVersion,
            _environment.EnvironmentName,
            _runtimeState.ProcessId,
            _runtimeState.SessionId,
            _runtimeState.IsWindowsService,
            opts.BindAddress,
            opts.Port,
            _paths.DataDirectory);

        return base.StartAsync(cancellationToken);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var interval = TimeSpan.FromSeconds(Math.Clamp(_options.Value.HeartbeatIntervalSeconds, 5, 3600));
        using var timer = new PeriodicTimer(interval);

        _logger.LogInformation(
            "Agent background worker running with low-overhead {IntervalSeconds}s health cadence.",
            (int)interval.TotalSeconds);

        try
        {
            while (await timer.WaitForNextTickAsync(stoppingToken))
            {
                _runtimeState.RecordHeartbeat();
                _logger.LogDebug(
                    "Agent health heartbeat recorded | UptimeSeconds={UptimeSeconds} | State={State}",
                    _runtimeState.UptimeSeconds,
                    _runtimeState.CurrentState);
            }
        }
        catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
        {
            // Expected on graceful shutdown.
        }
    }

    public override Task StopAsync(CancellationToken cancellationToken)
    {
        _runtimeState.MarkStopping();
        _logger.LogInformation(
            "Stopping {ServiceName} gracefully after {UptimeSeconds}s uptime.",
            AgentConstants.ServiceName,
            _runtimeState.UptimeSeconds);

        return base.StopAsync(cancellationToken);
    }
}
