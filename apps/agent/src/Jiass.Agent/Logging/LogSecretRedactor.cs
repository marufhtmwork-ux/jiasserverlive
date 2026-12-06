using System.Text.RegularExpressions;

namespace Jiass.Agent.Logging;

public static partial class LogSecretRedactor
{
    public const string RedactedPlaceholder = "[REDACTED]";

    [GeneratedRegex(
        @"(?i)\b(password|passcode|pairing[_-]?code|token|secret|license[_-]?key|api[_-]?key|authorization|cookie|x-csrf-token|deviceSecret)\s*([:=])\s*([^\s,;""'}]+|""[^""]*"")",
        RegexOptions.CultureInvariant)]
    private static partial Regex KeyValueSecretRegex();

    [GeneratedRegex(
        @"(?i)\b(Bearer|Agent)\s+[A-Za-z0-9._:/+\-=]{8,}",
        RegexOptions.CultureInvariant)]
    private static partial Regex AuthHeaderRegex();

    [GeneratedRegex(
        @"\bJIASS-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}\b",
        RegexOptions.CultureInvariant)]
    private static partial Regex LicenseKeyRegex();

    public static string Redact(string? input)
    {
        if (string.IsNullOrEmpty(input))
        {
            return string.Empty;
        }

        var result = KeyValueSecretRegex().Replace(input, match => $"{match.Groups[1].Value}{match.Groups[2].Value}{RedactedPlaceholder}");
        result = AuthHeaderRegex().Replace(result, match => $"{match.Groups[1].Value} {RedactedPlaceholder}");
        result = LicenseKeyRegex().Replace(result, "JIASS-****-****-****");
        return result;
    }
}
