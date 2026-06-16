# Terminal Bridge watchdog — keeps the bridge reachable from your phone unattended.
# Loops forever: (re)starts the node server if it's not listening on 7820, (re)starts
# the Cloudflare tunnel if it died, and pushes the current public URL to your phone
# (ntfy) whenever it changes. Designed to run hidden at logon via a Scheduled Task,
# so you can turn off the TV/monitor and walk away — the PC stays on and self-heals.
$ErrorActionPreference = "SilentlyContinue"
$dir = "C:\Users\socia\terminal-bridge"
$topic = ((Get-Content (Join-Path $dir "notify-topic.txt") -Raw) + "").Trim()
$lastUrl = ""

function Server-Up { [bool](Get-NetTCPConnection -LocalPort 7820 -State Listen -ErrorAction SilentlyContinue) }
function Tunnel-Up { [bool](Get-Process cloudflared -ErrorAction SilentlyContinue) }
function Current-Url {
  $log = (Get-Content (Join-Path $dir "tunnel.log") -Raw -ErrorAction SilentlyContinue) + ""
  if ($log -match "https://[a-z0-9-]+\.trycloudflare\.com") { return $matches[0] }
  return ""
}
function Push-Url($u) {
  if (-not $topic -or -not $u) { return }
  try { Invoke-RestMethod -Uri "https://ntfy.sh/$topic" -Method Post -Body "Open Terminal Bridge: $u" -Headers @{ Title = "Terminal Bridge link"; Tags = "rocket"; Click = $u } | Out-Null } catch {}
}
function Log($m) { try { Add-Content (Join-Path $dir "watchdog.log") ("{0}  {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $m) } catch {} }

Log "watchdog started"
while ($true) {
  if (-not (Server-Up)) {
    Log "server down -> starting node server.js"
    Start-Process -FilePath "node" -ArgumentList "server.js" -WorkingDirectory $dir -WindowStyle Hidden `
      -RedirectStandardOutput (Join-Path $dir "server.out.log") -RedirectStandardError (Join-Path $dir "server.err.log")
    Start-Sleep -Seconds 3
  }
  if (-not (Tunnel-Up)) {
    Log "tunnel down -> starting cloudflared"
    Remove-Item (Join-Path $dir "tunnel.log") -ErrorAction SilentlyContinue
    Start-Process -FilePath (Join-Path $dir "cloudflared.exe") `
      -ArgumentList @("tunnel", "--url", "http://127.0.0.1:7820", "--logfile", (Join-Path $dir "tunnel.log")) `
      -WorkingDirectory $dir -WindowStyle Hidden
    Start-Sleep -Seconds 7
  }
  $u = Current-Url
  if ($u -and $u -ne $lastUrl) {
    $lastUrl = $u
    Set-Content (Join-Path $dir "current-url.txt") $u
    Log "public URL: $u"
    Push-Url $u
  }
  Start-Sleep -Seconds 20
}
