# Terminal Bridge

Control your PC's terminal sessions from your phone over your home Wi-Fi.
Real pseudo-terminals run on the PC (so Claude Code's `1`/`2` menus work), and
the phone shows the live output plus big quick-action buttons.

## One-time setup

1. **Open the firewall port** (run once, in an **Administrator** PowerShell):
   ```powershell
   New-NetFirewallRule -DisplayName "Terminal Bridge (7820)" -Direction Inbound -Protocol TCP -LocalPort 7820 -Action Allow -Profile Private
   ```

2. **Change the PIN** (default is `4242`). Either set an env var before starting,
   or edit `PIN` near the top of `server.js`.
   ```powershell
   $env:BRIDGE_PIN = "your-pin"; node server.js
   ```

## Daily use

- Start it: double-click **`start.bat`** (or `node server.js`).
- On your phone (same Wi-Fi), open: **http://192.168.18.4:7820**
- Enter the PIN once (it's remembered on that phone).
- Tabs across the top = sessions. Three are pre-created: Anpi, AnpiesPicks,
  dropship-command (each starts in its project folder). `+ New` spawns more.
- Run your Claude Code session **inside a tab** (e.g. type `claude` and Enter),
  then drive it with the quick keys: `1`, `2`, `y/n`, `yes, continue`, `Enter`,
  `↑` for history, `Esc`, `Ctrl-C`. The text box sends a full command + Enter.

Sessions live on the server, so locking your phone or losing Wi-Fi briefly
won't kill them — reconnect and they're still there.

## Notes / security

- **LAN only.** The server binds to your local network; it is not exposed to the
  internet. The PIN keeps other devices on your Wi-Fi out, but anyone with the PIN
  has full control of your PC — treat it like a password.
- Port: `7820` (set `PORT` env var to change).
- To run on PC boot, drop a shortcut to `start.bat` in
  `shell:startup` (Win+R → `shell:startup`).
