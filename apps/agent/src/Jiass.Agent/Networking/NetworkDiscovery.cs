using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using Jiass.Agent.Contracts;

namespace Jiass.Agent.Networking;

public sealed record ObservedNetworkInterface(
    string Name,
    string Description,
    string InterfaceType,
    bool IsUp,
    bool IsLoopback,
    IReadOnlyList<IPAddress> IPv4Addresses,
    bool HasIPv4Gateway);

public interface INetworkInterfaceProvider
{
    IReadOnlyList<ObservedNetworkInterface> GetInterfaces();
    event EventHandler? NetworkChanged;
}

public sealed class WindowsNetworkInterfaceProvider : INetworkInterfaceProvider, IDisposable
{
    public event EventHandler? NetworkChanged;

    public WindowsNetworkInterfaceProvider()
    {
        NetworkChange.NetworkAddressChanged += HandleSystemNetworkChange;
        NetworkChange.NetworkAvailabilityChanged += HandleAvailabilityChange;
    }

    public IReadOnlyList<ObservedNetworkInterface> GetInterfaces()
    {
        var list = new List<ObservedNetworkInterface>();

        NetworkInterface[] all;
        try
        {
            all = NetworkInterface.GetAllNetworkInterfaces();
        }
        catch (NetworkInformationException)
        {
            return list;
        }

        foreach (var nic in all)
        {
            try
            {
                var props = nic.GetIPProperties();
                var ipv4Addrs = props.UnicastAddresses
                    .Where(u => u.Address.AddressFamily == AddressFamily.InterNetwork)
                    .Select(u => u.Address)
                    .ToList();

                var hasGateway = props.GatewayAddresses.Any(g =>
                    g.Address.AddressFamily == AddressFamily.InterNetwork &&
                    !IPAddress.Any.Equals(g.Address));

                var typeName = nic.NetworkInterfaceType switch
                {
                    NetworkInterfaceType.Wireless80211 => "Wi-Fi",
                    NetworkInterfaceType.Ethernet or
                    NetworkInterfaceType.GigabitEthernet or
                    NetworkInterfaceType.FastEthernetT or
                    NetworkInterfaceType.FastEthernetFx => "Ethernet",
                    NetworkInterfaceType.Loopback => "Loopback",
                    NetworkInterfaceType.Tunnel => "Tunnel",
                    NetworkInterfaceType.Ppp => "PPP/VPN",
                    _ => nic.NetworkInterfaceType.ToString()
                };

                list.Add(new ObservedNetworkInterface(
                    Name: nic.Name,
                    Description: nic.Description,
                    InterfaceType: typeName,
                    IsUp: nic.OperationalStatus == OperationalStatus.Up,
                    IsLoopback: nic.NetworkInterfaceType == NetworkInterfaceType.Loopback,
                    IPv4Addresses: ipv4Addrs,
                    HasIPv4Gateway: hasGateway));
            }
            catch (NetworkInformationException)
            {
                // Skip transient disappearing NIC safely.
            }
        }

        return list;
    }

    private void HandleSystemNetworkChange(object? sender, EventArgs e) =>
        NetworkChanged?.Invoke(this, EventArgs.Empty);

    private void HandleAvailabilityChange(object? sender, NetworkAvailabilityEventArgs e) =>
        NetworkChanged?.Invoke(this, EventArgs.Empty);

    public void Dispose()
    {
        NetworkChange.NetworkAddressChanged -= HandleSystemNetworkChange;
        NetworkChange.NetworkAvailabilityChanged -= HandleAvailabilityChange;
    }
}

public static class LanAddressClassifier
{
    private static readonly string[] VirtualOrVpnKeywords =
    [
        "hyper-v",
        "vethernet",
        "vmware",
        "virtualbox",
        "vbox",
        "wsl",
        "loopback",
        "teredo",
        "isatap",
        "wireguard",
        "openvpn",
        "zerotier",
        "tailscale",
        "nordlynx",
        "tap-windows",
        "wintun",
        "docker",
        "hamachi",
        "radmin vpn"
    ];

    public static bool IsPrivateRfc1918IPv4(IPAddress? address)
    {
        if (address is null || address.AddressFamily != AddressFamily.InterNetwork)
        {
            return false;
        }

        var b = address.GetAddressBytes();
        return b[0] == 10 ||
               (b[0] == 172 && b[1] >= 16 && b[1] <= 31) ||
               (b[0] == 192 && b[1] == 168);
    }

    public static bool IsApipaIPv4(IPAddress address)
    {
        if (address.AddressFamily != AddressFamily.InterNetwork)
        {
            return false;
        }

        var b = address.GetAddressBytes();
        return b[0] == 169 && b[1] == 254;
    }

    public static bool IsVirtualOrTunnelAdapter(ObservedNetworkInterface nic)
    {
        if (nic.IsLoopback ||
            string.Equals(nic.InterfaceType, "Loopback", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(nic.InterfaceType, "Tunnel", StringComparison.OrdinalIgnoreCase) ||
            string.Equals(nic.InterfaceType, "PPP/VPN", StringComparison.OrdinalIgnoreCase))
        {
            return true;
        }

        var combined = $"{nic.Name} {nic.Description}";
        return VirtualOrVpnKeywords.Any(k => combined.Contains(k, StringComparison.OrdinalIgnoreCase));
    }

    public static IReadOnlyList<NetworkAddressDto> ClassifyInterfaces(
        IReadOnlyList<ObservedNetworkInterface> interfaces,
        int port)
    {
        var rawRecords = new List<(NetworkAddressDto Dto, bool HasGateway, int Priority)>();

        foreach (var nic in interfaces)
        {
            if (nic.IsLoopback || string.Equals(nic.InterfaceType, "Loopback", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            if (nic.IPv4Addresses.Count == 0)
            {
                if (nic.IsUp && !IsVirtualOrTunnelAdapter(nic))
                {
                    rawRecords.Add((
                        new NetworkAddressDto(
                            nic.Name,
                            nic.InterfaceType,
                            "0.0.0.0",
                            port,
                            "Up (No IPv4)",
                            IsUsableForLan: false,
                            IsPrimary: false,
                            ExcludeReason: "Adapter has no active IPv4 address.",
                            Url: null),
                        false,
                        0));
                }
                continue;
            }

            foreach (var ip in nic.IPv4Addresses)
            {
                string? excludeReason = null;
                var usable = false;

                if (!nic.IsUp)
                {
                    excludeReason = "Adapter is disconnected.";
                }
                else if (IsVirtualOrTunnelAdapter(nic))
                {
                    excludeReason = "Excluded virtual, hypervisor, or VPN tunnel adapter.";
                }
                else if (IPAddress.IsLoopback(ip))
                {
                    excludeReason = "Loopback interface excluded from LAN discovery.";
                }
                else if (IsApipaIPv4(ip))
                {
                    excludeReason = "Link-local APIPA (169.254.x.x) address excluded.";
                }
                else if (!IsPrivateRfc1918IPv4(ip))
                {
                    // Never surface raw public IPv4 addresses or external addresses in LAN list!
                    rawRecords.Add((
                        new NetworkAddressDto(
                            nic.Name,
                            nic.InterfaceType,
                            "[REDACTED_PUBLIC_IP]",
                            port,
                            nic.IsUp ? "Up" : "Down",
                            IsUsableForLan: false,
                            IsPrimary: false,
                            ExcludeReason: "Public / non-RFC1918 IPv4 addresses are never exposed or bound for LAN access.",
                            Url: null),
                        false,
                        0));
                    continue;
                }
                else
                {
                    usable = true;
                }

                var priority = usable
                    ? (nic.HasIPv4Gateway ? 100 : 10) +
                      (string.Equals(nic.InterfaceType, "Ethernet", StringComparison.OrdinalIgnoreCase) ? 20 :
                       string.Equals(nic.InterfaceType, "Wi-Fi", StringComparison.OrdinalIgnoreCase) ? 15 : 5)
                    : 0;

                rawRecords.Add((
                    new NetworkAddressDto(
                        InterfaceName: nic.Name,
                        InterfaceType: nic.InterfaceType,
                        IpAddress: ip.ToString(),
                        Port: port,
                        ConnectionStatus: nic.IsUp ? "Up" : "Down",
                        IsUsableForLan: usable,
                        IsPrimary: false,
                        ExcludeReason: excludeReason,
                        Url: usable ? $"http://{ip}:{port}" : null),
                    nic.HasIPv4Gateway,
                    priority));
            }
        }

        var bestIndex = -1;
        var bestScore = 0;
        for (var i = 0; i < rawRecords.Count; i++)
        {
            if (rawRecords[i].Dto.IsUsableForLan && rawRecords[i].Priority > bestScore)
            {
                bestScore = rawRecords[i].Priority;
                bestIndex = i;
            }
        }

        return rawRecords
            .Select((entry, idx) => idx == bestIndex ? entry.Dto with { IsPrimary = true } : entry.Dto)
            .OrderByDescending(d => d.IsUsableForLan)
            .ThenByDescending(d => d.IsPrimary)
            .ThenBy(d => d.InterfaceName, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }
}
