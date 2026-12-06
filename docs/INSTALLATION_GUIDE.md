# JIASS Emulator Optimizer — Windows Installation & Administration Guide

**Product:** JIASS Emulator Optimizer (`v1.0.0`, Windows x64)
**Windows Service Name:** `JiassAgentService` (`JIASS Emulator Optimizer Agent`)
**Default Local Endpoint:** `http://127.0.0.1:4545`

---

## 1. System Requirements

- **OS:** Windows 10 (21H2 / Build 19044+) or Windows 11 (64-bit `x64`)
- **Supported Emulators:**
  - BlueStacks 5 (`v5.x`, `HD-Player.exe` + `bluestacks.conf`)
  - MSI App Player (`v5.x`, `HD-Player.exe` + `bluestacks.conf`)
  - *(Legacy `v4.x` and earlier versions are intentionally rejected as unsupported.)*
- **Runtime:** Included inside `JiassEmulatorOptimizer-1.0.0-win-x64.msi` (self-contained `.NET 10 win-x64` publish).

> [!WARNING]
> **Code Signing Notice:** The MSI artifact generated in staging is currently **Authenticode-unsigned** until signed with a commercial OV/EV certificate via `signtool.exe`. Windows SmartScreen will warn on unsigned builds until signed.

---

## 2. Installing via Windows Installer (`.msi`)

1. Right-click or run `JiassEmulatorOptimizer-1.0.0-win-x64.msi` as **Administrator** (or from an elevated terminal):
   ```powershell
   msiexec /i artifacts\release\JiassEmulatorOptimizer-1.0.0-win-x64.msi /l*v install.log
   ```
2. **What the installer provisions:**
   - Binaries & bundled Local Dashboard (`wwwroot/`): `C:\Program Files\JIASS\Emulator Optimizer\`
   - Admin helper scripts: `C:\Program Files\JIASS\Emulator Optimizer\scripts\`
   - Agent data directory (locked via NTFS ACLs to `SYSTEM` & `Administrators`): `%ProgramData%\JIASS\Agent\` (`logs\`, `secrets\`, `backups\`, `updates\`)
   - Windows Service `JiassAgentService` set to **Automatic** startup with automatic crash recovery (`5s` restart).
   - Start Menu shortcut: **JIASS Local Control Panel** -> `http://127.0.0.1:4545`.
3. Open `http://127.0.0.1:4545` on the Windows PC to connect.

---

## 3. Enabling Optional Private Wi-Fi / LAN Access

By default after install, `JiassAgentService` binds strictly to **`127.0.0.1:4545`** (`loopback_only`). Remote connections are blocked.

To allow phones or laptops on your **same Private home/office Wi-Fi**:
1. Ensure your Windows Wi-Fi/Ethernet network profile is set to **Private** (never enable LAN access on Public hotspots).
2. In an **Administrator PowerShell**, add the narrow `LocalSubnet` firewall rule (`Private`/`Domain` only):
   ```powershell
   powershell -ExecutionPolicy Bypass -File "C:\Program Files\JIASS\Emulator Optimizer\scripts\configure-firewall.ps1" -Action enable -Port 4545
   ```
3. In the desktop Local Dashboard (`http://127.0.0.1:4545`), open **Device Management** -> toggle **Enable LAN Mode**.

To turn off the firewall rule later:
```powershell
powershell -ExecutionPolicy Bypass -File "C:\Program Files\JIASS\Emulator Optimizer\scripts\configure-firewall.ps1" -Action disable -Port 4545
```

---

## 4. Service Lifecycle & Upgrades

- Check service status / restart manually (Administrator PowerShell):
  ```powershell
  powershell -ExecutionPolicy Bypass -File "C:\Program Files\JIASS\Emulator Optimizer\scripts\manage-service.ps1" -Action status
  powershell -ExecutionPolicy Bypass -File "C:\Program Files\JIASS\Emulator Optimizer\scripts\manage-service.ps1" -Action restart
  ```
- **Upgrades:** Running a newer version `.msi` executes `MajorUpgrade`: it gracefully stops `JiassAgentService`, replaces application files under `Program Files`, preserves all user backups & DPAPI state under `%ProgramData%\JIASS\Agent`, and restarts the service.

---

## 5. Uninstalling & Preserving User Backups

- **Standard Uninstall (Preserves Backups & Snapshots):**
  Uninstall from **Windows Settings -> Apps** or run:
  ```powershell
  msiexec /x artifacts\release\JiassEmulatorOptimizer-1.0.0-win-x64.msi
  ```
  All binaries and `JiassAgentService` are removed cleanly; `%ProgramData%\JIASS\Agent\backups\` is **preserved** so emulator backups are never silently lost.
- **Full Clean Wipe (Deletes All User Backups, Logs & DPAPI Secrets):**
  ```powershell
  msiexec /x artifacts\release\JiassEmulatorOptimizer-1.0.0-win-x64.msi PURGE_USER_DATA=1
  ```

---

## 6. Windows Session 0 Restriction Note

Because `JiassAgentService` runs transparently in Windows Session 0 (`LocalSystem`), **starting or restarting interactive GUI emulator windows (`HD-Player.exe`) from Session 0 is intentionally blocked** (`501 EMU_UNSUPPORTED_OPERATION`). Graceful monitoring and shutdown remain available on the Host PC, while optimization changes strictly require the emulator to be stopped first (`EMU_STOP_REQUIRED`). Launch your emulator normally from your Windows Desktop session before playing.
