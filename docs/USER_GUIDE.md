# JIASS Emulator Optimizer — User Guide

## 1. Account & License Activation (`https://jiasserver.pages.dev`)

1. Visit **https://jiasserver.pages.dev** and click **Get Started / Register**.
2. Open the single-use verification link sent to your email address (`email_verify`).
3. Log in to the **Customer Portal** (`/dashboard`) to claim or copy your license key (`JIASS-XXXX-XXXX-XXXX`), download the Windows Installer (`/dashboard/download`), and inspect active Windows devices (`/dashboard/devices`).
4. Install JIASS Emulator Optimizer on your Windows PC, open **http://127.0.0.1:4545**, navigate to **License Information**, paste your license key, and click **Activate Key on This PC**.
   - Device credentials (`deviceId`, `deviceSecret`) are protected with Windows DPAPI, and your signed Ed25519 offline lease allows continued validation when temporarily offline.

---

## 2. Connecting & Pairing a Phone or Laptop over LAN

1. On the Windows Host PC (`http://127.0.0.1:4545`), open **Device Management**.
2. Enable **LAN Remote Mode** (ensure you have enabled the Private LAN firewall rule if prompted).
3. Copy one of the displayed **Private LAN** URLs (for example `http://192.168.1.105:4545`) and click **Generate Pairing Code**.
4. Open the LAN URL in your phone/laptop browser (or scan the QR code), type the single-use **6-digit code** + device name, and submit.
5. On the Windows Host PC browser, click **Approve** on the pending approval prompt.
6. Your phone/laptop immediately connects with live CPU/RAM telemetry and read-only optimization previews.
   - To disconnect a device immediately, click **Revoke** on the Windows PC — its live WebSocket closes at once.

---

## 3. Monitoring Emulators & Optimizing Performance

1. Open **Emulator Manager** to verify detected **BlueStacks 5** and **MSI App Player** installations (both disambiguated cleanly even when using `HD-Player.exe`).
2. Before modifying any setting:
   - Ensure the target emulator instance is **Stopped** (the Agent prevents edits while running so `HD-Player.exe` cannot overwrite changes on close).
   - Optionally open **Configuration** -> **Create Backup** to save a manual SHA-256 snapshot.
3. Open **Performance Optimizer** or **Gaming Profiles**, choose **Balanced**, **Performance**, **Low Resource**, or **Custom** settings, inspect the before/after diff preview, and confirm on the Host PC.
   - Every change automatically captures a SHA-256 pre-optimization backup, verifies the written `bluestacks.conf`, preserves unrelated keys/comments/account GUIDs, and rolls back automatically if verification fails.
4. Click **Rollback Last Change** (in Performance Optimizer) or **Restore** (in Configuration) anytime to revert cleanly.
