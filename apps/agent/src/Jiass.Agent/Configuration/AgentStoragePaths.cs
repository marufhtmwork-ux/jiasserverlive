using Microsoft.Extensions.Hosting.WindowsServices;

namespace Jiass.Agent.Configuration;

public sealed class AgentStoragePaths
{
    public string DataDirectory { get; }
    public string LogDirectory { get; }
    public string SecretsDirectory { get; }

    private AgentStoragePaths(string dataDirectory, string logDirectory, string secretsDirectory)
    {
        DataDirectory = dataDirectory;
        LogDirectory = logDirectory;
        SecretsDirectory = secretsDirectory;
    }

    public static AgentStoragePaths Resolve(AgentOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);

        string dataDir;
        if (!string.IsNullOrWhiteSpace(options.DataDirectory))
        {
            dataDir = Path.GetFullPath(options.DataDirectory.Trim());
        }
        else if (WindowsServiceHelpers.IsWindowsService())
        {
            var programData = Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData);
            dataDir = Path.Combine(programData, "JIASS", "Agent");
        }
        else
        {
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var root = string.IsNullOrWhiteSpace(localAppData) ? AppContext.BaseDirectory : localAppData;
            dataDir = Path.Combine(root, "JIASS", "Agent");
        }

        var logDir = string.IsNullOrWhiteSpace(options.Logging.Directory)
            ? Path.Combine(dataDir, "logs")
            : Path.GetFullPath(options.Logging.Directory.Trim());

        var secretsDir = Path.Combine(dataDir, "secrets");

        return new AgentStoragePaths(dataDir, logDir, secretsDir);
    }

    public bool TryEnsureDirectories(out string? failureReason)
    {
        try
        {
            Directory.CreateDirectory(DataDirectory);
            Directory.CreateDirectory(LogDirectory);
            Directory.CreateDirectory(SecretsDirectory);
            failureReason = null;
            return true;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            failureReason = ex.GetType().Name;
            return false;
        }
    }
}
