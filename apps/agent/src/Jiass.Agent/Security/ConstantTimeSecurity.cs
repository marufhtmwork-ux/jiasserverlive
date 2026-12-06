using System.Security.Cryptography;
using System.Text;

namespace Jiass.Agent.Security;

public static class ConstantTimeSecurity
{
    /// <summary>
    /// Constant-time comparison using fixed-length SHA-256 digests so neither string
    /// length nor differing character positions leak timing side channels.
    /// </summary>
    public static bool FixedTimeEquals(string? left, string? right)
    {
        if (left is null || right is null)
        {
            return false;
        }

        Span<byte> leftHash = stackalloc byte[32];
        Span<byte> rightHash = stackalloc byte[32];

        SHA256.HashData(Encoding.UTF8.GetBytes(left), leftHash);
        SHA256.HashData(Encoding.UTF8.GetBytes(right), rightHash);

        return CryptographicOperations.FixedTimeEquals(leftHash, rightHash);
    }

    public static bool FixedTimeEquals(ReadOnlySpan<byte> left, ReadOnlySpan<byte> right) =>
        left.Length == right.Length && CryptographicOperations.FixedTimeEquals(left, right);

    public static string GenerateRandomToken(int byteCount = 32)
    {
        if (byteCount < 16)
        {
            throw new ArgumentOutOfRangeException(nameof(byteCount), "Token must be at least 16 bytes.");
        }

        var bytes = RandomNumberGenerator.GetBytes(byteCount);
        return Convert.ToBase64String(bytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');
    }
}
