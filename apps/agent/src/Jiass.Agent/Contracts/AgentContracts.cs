namespace Jiass.Agent.Contracts;

public static class AgentConstants
{
    public const string ServiceName = "JiassAgentService";
    public const string DisplayName = "JIASS Emulator Optimizer Agent";
    public const string ServiceDescription =
        "Transparent local background service for JIASS Emulator Optimizer managing verified emulator detection, safe optimization, and LAN pairing.";

    public const string ProtocolVersion = "1.0.0";
    public const string MinSupportedProtocolVersion = "1.0.0";
    public const int DefaultPort = 4545;
    public const string LoopbackBindAddress = "127.0.0.1";
    public const int MaxRequestBodyBytes = 65_536;
}

public static class ApiErrorCodes
{
    public const string AuthUnauthorized = "AUTH_UNAUTHORIZED";
    public const string AuthForbidden = "AUTH_FORBIDDEN";
    public const string AuthCsrfBlocked = "AUTH_CSRF_BLOCKED";
    public const string AuthInvalidHost = "AUTH_INVALID_HOST";
    public const string EmuNotFound = "EMU_NOT_FOUND";
    public const string EmuOperationFailed = "EMU_OPERATION_FAILED";
    public const string EmuUnsupportedOperation = "EMU_UNSUPPORTED_OPERATION";
    public const string EmuAccessDenied = "EMU_ACCESS_DENIED";
    public const string ValidationError = "VALIDATION_ERROR";
    public const string InternalError = "INTERNAL_ERROR";
}

public sealed record ApiErrorDetail(
    string Code,
    string Message,
    IReadOnlyDictionary<string, object?>? Details = null);

public sealed record ApiEnvelope<TData>(
    bool Ok,
    TData? Data,
    ApiErrorDetail? Error,
    string RequestId,
    string Timestamp)
{
    public static ApiEnvelope<TData> Success(TData data, string requestId) =>
        new(
            Ok: true,
            Data: data,
            Error: null,
            RequestId: requestId,
            Timestamp: DateTimeOffset.UtcNow.ToString("O"));

    public static ApiEnvelope<TData> Failure(
        string code,
        string message,
        string requestId,
        IReadOnlyDictionary<string, object?>? details = null) =>
        new(
            Ok: false,
            Data: default,
            Error: new ApiErrorDetail(code, message, details),
            RequestId: requestId,
            Timestamp: DateTimeOffset.UtcNow.ToString("O"));
}

public sealed record AgentHealthChecks(
    string Kestrel,
    string Configuration,
    string Dpapi,
    string Logging);

public sealed record AgentHealthResponse(
    string Status,
    bool Ready,
    string ServiceName,
    string DisplayName,
    string AgentVersion,
    string ProtocolVersion,
    bool IsWindowsService,
    AgentHealthChecks Checks);

public sealed record AgentStatusResponse(
    string State,
    string ServiceName,
    string DisplayName,
    int ProcessId,
    int SessionId,
    bool IsWindowsService,
    string StartedAt,
    long UptimeSeconds,
    string BindAddress,
    int Port,
    bool LanRemoteEnabled,
    bool PairingEnabled,
    string LastHeartbeatAt);

public sealed record AgentVersionResponse(
    string ServiceName,
    string DisplayName,
    string AgentVersion,
    string ProtocolVersion,
    string MinSupportedProtocolVersion,
    string TargetFramework,
    string RuntimeVersion,
    string OsPlatform);

public sealed record AgentSystemInfoResponse(
    string OsDescription,
    string OsVersion,
    string OsArchitecture,
    string ProcessArchitecture,
    string ProcessorName,
    int LogicalProcessorCount,
    long TotalRamMb,
    long AvailableRamMb,
    int MemoryLoadPercent);
