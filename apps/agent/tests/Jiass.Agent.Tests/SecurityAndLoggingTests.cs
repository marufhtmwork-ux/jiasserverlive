using System.Net;
using System.Security.Cryptography;
using Jiass.Agent.Configuration;
using Jiass.Agent.Contracts;
using Jiass.Agent.Logging;
using Jiass.Agent.Security;
using Microsoft.Extensions.Logging;
using Xunit;

namespace Jiass.Agent.Tests;

public sealed class SecurityAndLoggingTests
{
    [Fact]
    public void RequestSecurityPolicy_RejectsNonLoopbackIpAndUnexpectedHosts()
    {
        var opts = new AgentOptions { Port = 4545 };

        var nonLoopback = RequestSecurityPolicy.ValidateRequest(
            IPAddress.Parse("192.168.1.50"),
            "127.0.0.1:4545",
            null,
            null,
            opts);
        Assert.False(nonLoopback.IsAllowed);
        Assert.Equal(ApiErrorCodes.AuthForbidden, nonLoopback.ErrorCode);

        var wrongPortHost = RequestSecurityPolicy.ValidateRequest(
            IPAddress.Loopback,
            "127.0.0.1:8080",
            null,
            null,
            opts);
        Assert.False(wrongPortHost.IsAllowed);
        Assert.Equal(ApiErrorCodes.AuthInvalidHost, wrongPortHost.ErrorCode);

        var validLoopback = RequestSecurityPolicy.ValidateRequest(
            IPAddress.Loopback,
            "localhost:4545",
            "http://localhost:4545",
            "same-origin",
            opts);
        Assert.True(validLoopback.IsAllowed);
    }

    [Fact]
    public void CsrfGuard_ValidatesConstantTimeTokenAndOrigin()
    {
        var opts = new AgentOptions { Port = 4545 };
        var expected = ConstantTimeSecurity.GenerateRandomToken();

        var missingToken = RequestSecurityPolicy.ValidateStateChangingCsrf(
            "POST",
            expected,
            null,
            "http://127.0.0.1:4545",
            "same-origin",
            opts);
        Assert.False(missingToken.IsAllowed);
        Assert.Equal(ApiErrorCodes.AuthCsrfBlocked, missingToken.ErrorCode);

        var wrongToken = RequestSecurityPolicy.ValidateStateChangingCsrf(
            "POST",
            expected,
            expected + "x",
            "http://127.0.0.1:4545",
            "same-origin",
            opts);
        Assert.False(wrongToken.IsAllowed);

        var validPost = RequestSecurityPolicy.ValidateStateChangingCsrf(
            "POST",
            expected,
            expected,
            "http://127.0.0.1:4545",
            "same-origin",
            opts);
        Assert.True(validPost.IsAllowed);
    }

    [Fact]
    public void DpapiSecretProtectorAndStore_RoundtripAndRejectWrongPurpose()
    {
        var protector = new DpapiSecretProtector(DataProtectionScope.CurrentUser);
        Assert.True(protector.IsSupported);

        const string secret = "super-secret-device-token-987654";
        var cipher = protector.ProtectString(secret, "device-credential");
        Assert.NotEqual(secret, cipher);

        var plain = protector.UnprotectString(cipher, "device-credential");
        Assert.Equal(secret, plain);

        Assert.ThrowsAny<CryptographicException>(() =>
            protector.UnprotectString(cipher, "tampered-purpose"));

        var tempSecrets = Path.Combine(Path.GetTempPath(), "jiass-secrets-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new DpapiSecretStore(tempSecrets, protector);
            store.SaveSecret("agent_device", secret);

            var fileBytes = File.ReadAllText(Path.Combine(tempSecrets, "agent_device.dpapi"));
            Assert.DoesNotContain(secret, fileBytes, StringComparison.Ordinal);

            Assert.True(store.VerifySecret("agent_device", secret));
            Assert.False(store.VerifySecret("agent_device", "wrong"));
            Assert.Throws<ArgumentException>(() => store.SaveSecret("../escape", "bad"));
            Assert.True(store.DeleteSecret("agent_device"));
            Assert.Null(store.TryReadSecret("agent_device"));
        }
        finally
        {
            if (Directory.Exists(tempSecrets))
            {
                Directory.Delete(tempSecrets, recursive: true);
            }
        }
    }

    [Fact]
    public void RollingFileLogger_RedactsSecretsAndEnforcesRetention()
    {
        var tempLogs = Path.Combine(Path.GetTempPath(), "jiass-logs-" + Guid.NewGuid().ToString("N"));
        try
        {
            var options = new RollingFileLoggerOptions
            {
                Directory = tempLogs,
                MaxFileSizeBytes = 1024,
                MaxRetainedFiles = 3,
                MinimumLevel = Microsoft.Extensions.Logging.LogLevel.Information
            };

            using (var provider = new RollingFileLoggerProvider(options))
            {
                var logger = provider.CreateLogger("SecurityAuditTest");
                for (var i = 0; i < 40; i++)
                {
                    logger.LogInformation(
                        "Attempt {Index} with password=MyPassword123 token=secret_abc_999 key=JIASS-ABCD-1234-EFGH Bearer eyJhbGciOiJIUzI1NiJ9.payload",
                        i);
                }
            }

            var logFiles = Directory.GetFiles(tempLogs, "jiass-agent-*.log");
            Assert.InRange(logFiles.Length, 1, 3);

            var combinedContent = string.Join("\n", logFiles.Select(File.ReadAllText));
            Assert.DoesNotContain("MyPassword123", combinedContent, StringComparison.Ordinal);
            Assert.DoesNotContain("secret_abc_999", combinedContent, StringComparison.Ordinal);
            Assert.DoesNotContain("JIASS-ABCD-1234-EFGH", combinedContent, StringComparison.Ordinal);
            Assert.DoesNotContain("eyJhbGciOiJIUzI1NiJ9", combinedContent, StringComparison.Ordinal);
            Assert.Contains("[REDACTED]", combinedContent, StringComparison.Ordinal);
        }
        finally
        {
            if (Directory.Exists(tempLogs))
            {
                Directory.Delete(tempLogs, recursive: true);
            }
        }
    }
}
