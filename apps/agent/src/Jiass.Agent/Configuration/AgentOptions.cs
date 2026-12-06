using Jiass.Agent.Contracts;

namespace Jiass.Agent.Configuration;

public sealed class AgentOptions
{
    public const string SectionName = "Agent";

    public string BindAddress { get; set; } = AgentConstants.LoopbackBindAddress;
    public int Port { get; set; } = AgentConstants.DefaultPort;
    public int HeartbeatIntervalSeconds { get; set; } = 30;
    public int RequestBodyLimitBytes { get; set; } = AgentConstants.MaxRequestBodyBytes;
    public string DataDirectory { get; set; } = string.Empty;

    public AgentLoggingOptions Logging { get; set; } = new();
    public AgentSecurityOptions Security { get; set; } = new();
    public AgentEmulatorDetectionOptions Emulators { get; set; } = new();
    public AgentNetworkOptions Network { get; set; } = new();
    public AgentOptimizationOptions Optimization { get; set; } = new();
    public AgentCloudOptions Cloud { get; set; } = new();
}

public sealed class AgentCloudOptions
{
    public string CloudBaseUrl { get; set; } = "https://jiasserver.pages.dev";
    public string UpdateChannel { get; set; } = "stable";
    public string LeaseEd25519PublicKeyBase64 { get; set; } = string.Empty;
    public string ReleaseEd25519PublicKeyBase64 { get; set; } = string.Empty;
    public int HttpTimeoutSeconds { get; set; } = 15;
}

public sealed class AgentOptimizationOptions
{
    public int MaxBackupsPerEmulator { get; set; } = 20;
    public int MaxHistoryEntries { get; set; } = 100;
}

public sealed class AgentNetworkOptions
{
    public bool LanEnabled { get; set; }
    public int PairingCodeTtlSeconds { get; set; } = 120;
    public int PairingApprovalTtlSeconds { get; set; } = 120;
    public int MaxPairingAttempts { get; set; } = 5;
    public int RateLimitWindowSeconds { get; set; } = 60;
    public int MaxPairingRequestsPerWindow { get; set; } = 10;
    public int SessionTtlHours { get; set; } = 24;
    public int TelemetryPushIntervalMs { get; set; } = 1000;
    public int WebSocketMaxMessageBytes { get; set; } = 4096;
}

public sealed class AgentEmulatorDetectionOptions
{
    public int CacheRefreshIntervalSeconds { get; set; } = 30;
    public int ManualRefreshCooldownSeconds { get; set; } = 2;
    public int GracefulShutdownTimeoutSeconds { get; set; } = 10;
    public bool EnableAuthenticatedProcessControl { get; set; }
}

public sealed class AgentLoggingOptions
{
    public bool Enabled { get; set; } = true;
    public string Directory { get; set; } = string.Empty;
    public long MaxFileSizeBytes { get; set; } = 5 * 1024 * 1024;
    public int MaxRetainedFiles { get; set; } = 14;
    public LogLevel MinimumLevel { get; set; } = LogLevel.Information;
}

public sealed class AgentSecurityOptions
{
    public bool ValidateHostHeader { get; set; } = true;
    public bool ValidateOriginHeader { get; set; } = true;
    public string[] AdditionalAllowedOrigins { get; set; } = [];

    /// <summary>
    /// Internal test-harness flag so in-memory TestServer requests using Host: localhost
    /// (without an explicit TCP port) can run integration tests safely without weakening
    /// real Kestrel port validation in production.
    /// </summary>
    public bool AllowPortlessLocalhostInTests { get; set; }
}
