using System.Text;
using System.Text.Json;

namespace Jiass.Agent.Logging;

public sealed class RollingFileLoggerOptions
{
    public string Directory { get; set; } = string.Empty;
    public long MaxFileSizeBytes { get; set; } = 5 * 1024 * 1024;
    public int MaxRetainedFiles { get; set; } = 14;
    public LogLevel MinimumLevel { get; set; } = LogLevel.Information;
}

[ProviderAlias("JiassRollingFile")]
public sealed class RollingFileLoggerProvider : ILoggerProvider
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly RollingFileLoggerOptions _options;
    private readonly Lock _sync = new();
    private StreamWriter? _writer;
    private string? _currentDateStamp;
    private int _currentSequence;
    private string? _currentFilePath;
    private bool _disposed;

    public bool IsHealthy { get; private set; } = true;

    public RollingFileLoggerProvider(RollingFileLoggerOptions options)
    {
        _options = options ?? throw new ArgumentNullException(nameof(options));

        if (_options.MaxFileSizeBytes < 1024)
        {
            throw new ArgumentOutOfRangeException(nameof(options), "MaxFileSizeBytes must be >= 1024.");
        }

        if (_options.MaxRetainedFiles < 1)
        {
            throw new ArgumentOutOfRangeException(nameof(options), "MaxRetainedFiles must be >= 1.");
        }

        try
        {
            Directory.CreateDirectory(_options.Directory);
            EnforceRetentionLocked();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            IsHealthy = false;
        }
    }

    public ILogger CreateLogger(string categoryName) =>
        new RollingFileLogger(categoryName, this);

    internal bool IsEnabled(LogLevel logLevel) =>
        !_disposed && logLevel != LogLevel.None && logLevel >= _options.MinimumLevel;

    internal void WriteEntry(
        LogLevel logLevel,
        string categoryName,
        EventId eventId,
        string message,
        Exception? exception)
    {
        if (!IsEnabled(logLevel))
        {
            return;
        }

        var safeMessage = LogSecretRedactor.Redact(message);
        var entry = new LogEntryRecord(
            Timestamp: DateTimeOffset.UtcNow.ToString("O"),
            Level: logLevel.ToString(),
            Category: categoryName,
            EventId: eventId.Id,
            Message: safeMessage,
            ExceptionType: exception?.GetType().FullName,
            ExceptionMessage: exception is null ? null : LogSecretRedactor.Redact(exception.Message));

        var line = JsonSerializer.Serialize(entry, JsonOptions);

        lock (_sync)
        {
            if (_disposed)
            {
                return;
            }

            try
            {
                EnsureWriterForCurrentDayLocked();
                if (_writer is null)
                {
                    return;
                }

                var byteCount = Encoding.UTF8.GetByteCount(line) + Encoding.UTF8.GetByteCount(Environment.NewLine);
                if (_writer.BaseStream.Length > 0 &&
                    _writer.BaseStream.Length + byteCount > _options.MaxFileSizeBytes)
                {
                    RotateCurrentDayLocked();
                }

                _writer.WriteLine(line);
                _writer.Flush();
                IsHealthy = true;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ObjectDisposedException)
            {
                IsHealthy = false;
            }
        }
    }

    private void EnsureWriterForCurrentDayLocked()
    {
        var today = DateTimeOffset.UtcNow.ToString("yyyyMMdd");
        if (_writer is not null && string.Equals(_currentDateStamp, today, StringComparison.Ordinal))
        {
            return;
        }

        CloseWriterLocked();
        Directory.CreateDirectory(_options.Directory);

        _currentDateStamp = today;
        _currentSequence = FindHighestExistingSequenceForDay(today);
        if (_currentSequence == 0)
        {
            _currentSequence = 1;
        }

        var candidatePath = BuildLogFilePath(today, _currentSequence);
        if (File.Exists(candidatePath) && new FileInfo(candidatePath).Length >= _options.MaxFileSizeBytes)
        {
            _currentSequence++;
            candidatePath = BuildLogFilePath(today, _currentSequence);
        }

        OpenWriterLocked(candidatePath);
        EnforceRetentionLocked();
    }

    private void RotateCurrentDayLocked()
    {
        CloseWriterLocked();
        _currentSequence++;
        var today = _currentDateStamp ?? DateTimeOffset.UtcNow.ToString("yyyyMMdd");
        var nextPath = BuildLogFilePath(today, _currentSequence);
        OpenWriterLocked(nextPath);
        EnforceRetentionLocked();
    }

    private void OpenWriterLocked(string path)
    {
        _currentFilePath = path;
        var stream = new FileStream(path, FileMode.Append, FileAccess.Write, FileShare.ReadWrite);
        _writer = new StreamWriter(stream, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false))
        {
            AutoFlush = true
        };
    }

    private void CloseWriterLocked()
    {
        _writer?.Dispose();
        _writer = null;
        _currentFilePath = null;
    }

    private int FindHighestExistingSequenceForDay(string dateStamp)
    {
        var prefix = $"jiass-agent-{dateStamp}-";
        var maxSeq = 0;

        foreach (var file in Directory.EnumerateFiles(_options.Directory, $"{prefix}*.log"))
        {
            var name = Path.GetFileNameWithoutExtension(file);
            if (name.Length > prefix.Length &&
                int.TryParse(name[prefix.Length..], out var seq) &&
                seq > maxSeq)
            {
                maxSeq = seq;
            }
        }

        return maxSeq;
    }

    private string BuildLogFilePath(string dateStamp, int sequence) =>
        Path.Combine(_options.Directory, $"jiass-agent-{dateStamp}-{sequence:D4}.log");

    private void EnforceRetentionLocked()
    {
        if (!Directory.Exists(_options.Directory))
        {
            return;
        }

        var files = Directory.EnumerateFiles(_options.Directory, "jiass-agent-*.log")
            .Select(path => new FileInfo(path))
            .OrderByDescending(info => info.Name, StringComparer.Ordinal)
            .ToList();

        if (files.Count <= _options.MaxRetainedFiles)
        {
            return;
        }

        foreach (var stale in files.Skip(_options.MaxRetainedFiles))
        {
            if (string.Equals(stale.FullName, _currentFilePath, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            try
            {
                stale.Delete();
            }
            catch (IOException)
            {
                // Ignore transient file lock on cleanup; retried on next rotation.
            }
            catch (UnauthorizedAccessException)
            {
                // Ignore permission issue on cleanup.
            }
        }
    }

    public void Dispose()
    {
        lock (_sync)
        {
            if (_disposed)
            {
                return;
            }

            _disposed = true;
            CloseWriterLocked();
        }
    }

    private sealed class RollingFileLogger(string categoryName, RollingFileLoggerProvider provider) : ILogger
    {
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => provider.IsEnabled(logLevel);

        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel))
            {
                return;
            }

            var message = formatter(state, exception);
            provider.WriteEntry(logLevel, categoryName, eventId, message, exception);
        }
    }

    private sealed record LogEntryRecord(
        string Timestamp,
        string Level,
        string Category,
        int EventId,
        string Message,
        string? ExceptionType,
        string? ExceptionMessage);
}
