using Jiass.Agent.Configuration;
using Xunit;

namespace Jiass.Agent.Tests;

public sealed class ConfigurationTests
{
    private readonly AgentOptionsValidator _validator = new();

    [Fact]
    public void DefaultAgentOptions_PassesValidation()
    {
        var result = _validator.Validate(null, new AgentOptions());
        Assert.True(result.Succeeded);
    }

    [Theory]
    [InlineData("0.0.0.0")]
    [InlineData("*")]
    [InlineData("192.168.1.100")]
    [InlineData("::")]
    [InlineData("")]
    public void NonLoopbackBindAddress_FailsValidation(string bindAddress)
    {
        var opts = new AgentOptions { BindAddress = bindAddress };
        var result = _validator.Validate(null, opts);
        Assert.True(result.Failed);
    }

    [Theory]
    [InlineData(80)]
    [InlineData(1023)]
    [InlineData(65536)]
    public void InvalidPort_FailsValidation(int port)
    {
        var opts = new AgentOptions { Port = port };
        var result = _validator.Validate(null, opts);
        Assert.True(result.Failed);
    }

    [Fact]
    public void NonLoopbackAdditionalOrigin_FailsValidation()
    {
        var opts = new AgentOptions();
        opts.Security.AdditionalAllowedOrigins = ["https://evil.example"];
        var result = _validator.Validate(null, opts);
        Assert.True(result.Failed);
    }
}
