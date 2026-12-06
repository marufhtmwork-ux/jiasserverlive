using System.Text;
using System.Text.Json;
using Org.BouncyCastle.Crypto.Parameters;
using Org.BouncyCastle.Crypto.Signers;
using Org.BouncyCastle.Security;

namespace Jiass.Agent.Security;

public sealed record LeaseVerificationResult(
    bool IsValid,
    string? ErrorReason = null,
    DateTimeOffset? ExpiresAt = null,
    string? SubjectDeviceId = null,
    string? LicenseId = null);

public static class Ed25519SignatureVerifier
{
    public static Ed25519PublicKeyParameters ParseSpkiPublicKey(string publicKeyBase64)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(publicKeyBase64);
        var clean = publicKeyBase64
            .Replace("-----BEGIN PUBLIC KEY-----", string.Empty, StringComparison.Ordinal)
            .Replace("-----END PUBLIC KEY-----", string.Empty, StringComparison.Ordinal)
            .Replace("\r", string.Empty, StringComparison.Ordinal)
            .Replace("\n", string.Empty, StringComparison.Ordinal)
            .Trim();

        var derBytes = Convert.FromBase64String(clean);
        var key = PublicKeyFactory.CreateKey(derBytes);
        if (key is not Ed25519PublicKeyParameters edKey)
        {
            throw new ArgumentException("Provided public key is not an Ed25519 SPKI key.", nameof(publicKeyBase64));
        }

        return edKey;
    }

    public static bool VerifyRawSignature(
        byte[] message,
        string signatureBase64,
        string publicKeyBase64)
    {
        ArgumentNullException.ThrowIfNull(message);
        if (string.IsNullOrWhiteSpace(signatureBase64) || string.IsNullOrWhiteSpace(publicKeyBase64))
        {
            return false;
        }

        try
        {
            var pubKey = ParseSpkiPublicKey(publicKeyBase64);
            var sigBytes = Convert.FromBase64String(signatureBase64.Trim());
            return VerifyBytes(pubKey, message, sigBytes);
        }
        catch (Exception)
        {
            return false;
        }
    }

    public static LeaseVerificationResult VerifyLicenseLeaseJwt(
        string jwt,
        string publicKeyBase64,
        DateTimeOffset? nowOverride = null)
    {
        if (string.IsNullOrWhiteSpace(jwt))
        {
            return new LeaseVerificationResult(false, "Lease JWT is empty.");
        }

        if (string.IsNullOrWhiteSpace(publicKeyBase64))
        {
            return new LeaseVerificationResult(false, "Cloud Lease Ed25519 public key is not configured.");
        }

        var parts = jwt.Split('.');
        if (parts.Length != 3)
        {
            return new LeaseVerificationResult(false, "Malformed JWT structure.");
        }

        try
        {
            var headerJson = Encoding.UTF8.GetString(DecodeBase64Url(parts[0]));
            using var headerDoc = JsonDocument.Parse(headerJson);
            if (!headerDoc.RootElement.TryGetProperty("alg", out var algEl) ||
                !string.Equals(algEl.GetString(), "EdDSA", StringComparison.Ordinal))
            {
                return new LeaseVerificationResult(false, "Unsupported JWT signature algorithm (requires EdDSA).");
            }

            var pubKey = ParseSpkiPublicKey(publicKeyBase64);
            var signingInput = Encoding.UTF8.GetBytes($"{parts[0]}.{parts[1]}");
            var sigBytes = DecodeBase64Url(parts[2]);

            if (!VerifyBytes(pubKey, signingInput, sigBytes))
            {
                return new LeaseVerificationResult(false, "Invalid Ed25519 JWT signature.");
            }

            var payloadJson = Encoding.UTF8.GetString(DecodeBase64Url(parts[1]));
            using var payloadDoc = JsonDocument.Parse(payloadJson);
            var root = payloadDoc.RootElement;
            var now = nowOverride ?? DateTimeOffset.UtcNow;

            DateTimeOffset? exp = null;
            if (root.TryGetProperty("exp", out var expEl) && expEl.TryGetInt64(out var expUnix))
            {
                exp = DateTimeOffset.FromUnixTimeSeconds(expUnix);
                if (now >= exp.Value)
                {
                    return new LeaseVerificationResult(false, "Offline license lease JWT has expired.", exp);
                }
            }

            if (root.TryGetProperty("nbf", out var nbfEl) && nbfEl.TryGetInt64(out var nbfUnix))
            {
                var nbf = DateTimeOffset.FromUnixTimeSeconds(nbfUnix);
                if (now < nbf.AddMinutes(-5))
                {
                    return new LeaseVerificationResult(false, "License lease JWT is not valid yet.");
                }
            }

            var deviceId = root.TryGetProperty("deviceId", out var devEl) ? devEl.GetString() : null;
            var licenseId = root.TryGetProperty("licenseId", out var licEl) ? licEl.GetString() : null;

            return new LeaseVerificationResult(true, null, exp, deviceId, licenseId);
        }
        catch (Exception ex) when (ex is FormatException or JsonException or ArgumentException)
        {
            return new LeaseVerificationResult(false, $"Failed to parse lease JWT: {ex.Message}");
        }
    }

    private static bool VerifyBytes(Ed25519PublicKeyParameters pubKey, byte[] message, byte[] signature)
    {
        var verifier = new Ed25519Signer();
        verifier.Init(false, pubKey);
        verifier.BlockUpdate(message, 0, message.Length);
        return verifier.VerifySignature(signature);
    }

    private static byte[] DecodeBase64Url(string input)
    {
        var padded = input.Replace('-', '+').Replace('_', '/');
        var mod = padded.Length % 4;
        if (mod == 2) padded += "==";
        else if (mod == 3) padded += "=";
        else if (mod == 1) throw new FormatException("Invalid base64url length.");
        return Convert.FromBase64String(padded);
    }
}
