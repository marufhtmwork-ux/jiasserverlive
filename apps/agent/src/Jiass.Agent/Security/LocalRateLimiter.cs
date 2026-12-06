namespace Jiass.Agent.Security;

public sealed class LocalRateLimiter
{
    private sealed class WindowBucket
    {
        public DateTimeOffset WindowStartUtc;
        public int Count;
    }

    private readonly Dictionary<string, WindowBucket> _buckets = new(StringComparer.Ordinal);
    private readonly Lock _sync = new();
    private readonly TimeProvider _timeProvider;

    public LocalRateLimiter(TimeProvider? timeProvider = null)
    {
        _timeProvider = timeProvider ?? TimeProvider.System;
    }

    public (bool Allowed, int RetryAfterSeconds) TryConsume(string bucketKey, int maxRequests, int windowSeconds)
    {
        var now = _timeProvider.GetUtcNow();
        var window = TimeSpan.FromSeconds(Math.Max(1, windowSeconds));

        lock (_sync)
        {
            if (!_buckets.TryGetValue(bucketKey, out var bucket) || (now - bucket.WindowStartUtc) >= window)
            {
                _buckets[bucketKey] = new WindowBucket
                {
                    WindowStartUtc = now,
                    Count = 1
                };
                return (true, 0);
            }

            if (bucket.Count >= maxRequests)
            {
                var remaining = Math.Max(1, (int)Math.Ceiling((bucket.WindowStartUtc + window - now).TotalSeconds));
                return (false, remaining);
            }

            bucket.Count++;
            return (true, 0);
        }
    }
}
