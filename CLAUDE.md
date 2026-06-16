# Terminal Bridge — project guide for Claude Code

## What this is
A self-hosted web app that lets the user **drive PC terminal sessions — especially Claude Code — from their phone or a TV-connected PC**, over the internet via a Cloudflare tunnel. Think "ttyd/wetty" but tailored to Claude Code's TUI and to this user's setup.

- **Location:** `C:\Users\socia\terminal-bridge`
- **Platform:** Windows 11, Node.js (the server is **CommonJS** — `server.js`).
- **Two files do everything:** `server.js` (backend) and `public/index.html` (entire client — single file, no build step).

## How to run
- `start.bat` — server only, LAN (`http://192.168.18.4:7820`).
- `start-remote.bat` — **server + Cloudflare quick tunnel**. Writes the current public URL to `tunnel.log` (the tunnel URL changes every launch). This is the normal way it runs; a Startup-folder shortcut auto-launches it on boot.
- **Password:** stored in `bridge-secret.txt` (or override with `BRIDGE_PIN` env). 24-char random; timing-safe check; 5-failed-attempt lockout. This is the only guard on an internet-exposed terminal — treat it as a key to the PC.
- `cloudflared.exe` lives in this folder.

### Editing workflow (important)
- **`index.html` changes go live on a browser reload** — the HTTP server sends `Cache-Control: no-store`, so no caching. No restart needed.
- **`server.js` changes require restarting the node process** (kill node on :7820, relaunch `start-remote.bat`). Restarting drops the live pty sessions (their Claude conversations are saved on disk and can be `claude --resume`d).

## Architecture
- **`server.js`** — `http` static server + `ws` WebSocketServer on port **7820**. Spawns **`node-pty`** PowerShell processes (one per "tab"/session), kept in an in-memory `Map`. Broadcasts pty output to all authed clients; applies input/control messages. Sessions are **server-side**, so they survive client disconnects but **not** a server restart.
- **`public/index.html`** — the whole client: **xterm.js** (loaded from CDN) terminal + fit addon, tab bar, quick-key buttons, reading view, and popup menus. **Detects PC vs mobile** (`matchMedia('(pointer:coarse)')` + UA → `body.pc` / `body.mobile`) and adapts the UI. State kept in module-scope vars (`sessions`, `states`, `projects`, `activeId`, `stickBottom`, …).

### WebSocket message types
- **client → server:** `auth`, `hello` (declares `mobile:true/false`), `attach`, `input`, `resize`, `create`, `kill`, `rename`, `color`, `worktree`, `gitinit`, `gather`, `deploy`, `focus`, `list-resumable`, `resume-open`
- **server → client:** `auth_required`, `auth_ok`, `auth_fail`, `projects`, `sessions`, `snapshot`, `size`, `data`, `state`, `exit`, `created`, `notice`, `error`, `resumable`

### Preset projects (the default tabs)
`PRESETS` in `server.js`: Anpi → `C:\Users\socia\kana-flashcards`, AnpiesPicks → `C:\Users\socia\betlink`, dropship-command → `C:\Users\socia\dropship-command`. Each tab opens a PowerShell there.

## Key subsystems & their quirks
- **Prompt detector** (`feedDetector`/`looksLikeChoice` in server.js): classifies each session as `active` / `choice` (waiting on a 1/2/y/n style prompt) / `idle` (finished). Heuristic over the cleaned output tail, decided only when output goes **quiet** (avoids flicker). Drives the tab dot, the brief banner, and a phone vibration. Tuned to Claude Code's prompts — if it mis-flags, adjust `CHOICE_RE` / `QUIET_MS`.
- **Scrolling** (the big gotcha): Claude Code keeps **mouse-tracking ON and renders its own conversation** (it does *not* emit xterm scrollback). So scrolling xterm's buffer does nothing. The client's `appScroll()` therefore **sends SGR wheel events to the app** (`\x1b[<64;1;1M` up / `65` down, at screen-center coords) so *Claude* scrolls its own history. Wheel is left native (xterm forwards it); the ▲▼⤓ buttons + touch-drag use `appScroll`. At a plain shell (no mouse tracking) it falls back to `term.scrollLines`.
- **Text selection:** because mouse-tracking is on, normal drag goes to the app. Use **Shift+drag** for native selection, or the **📖 reading view** (clean selectable text pulled from the xterm buffer).
- **Shared-size ownership (so phone + PC can be watched at once):** one pty = one `cols×rows`, and a TUI like Claude garbles if a viewer renders at the wrong grid. So the **PC owns the size** and the **phone mirrors it**: clients announce themselves via `hello {mobile}`; the server **ignores `resize` from a mobile client whenever any PC client is connected** (mobile can't shrink the desktop's view), and broadcasts the authoritative grid via `size {cols,rows}` (also on `attach`). On the phone, `applyPtySize()` renders that exact grid but **shrinks the font until all cols fit the screen width** (full terminal, scaled down, no horizontal scroll) — so resizing on the phone never touches the PC. When the **phone is the only client**, its `resize` proposal is honored and it sizes the grid to fit comfortably (~14px). Big text on mobile = the **📖 reader**, which is independent of the grid. Tracked in `ptyCols/ptyRows`.
- **PC vs mobile layout:**
  - **PC:** trimmed buttons (`1` `2` `3`, `✓ yes, continue`), **no bottom text box — the user types directly into the auto-focused terminal**, mouse zoom (Ctrl+wheel / A−A+), scroll buttons.
  - **Mobile:** full quick-key set + a bottom text box that uses `typeAndEnter` (sends text, then Enter ~60ms later, so long messages submit instead of being treated as a paste).
- **Tabs:** double-click / right-click / long-press opens a menu to **rename** and **color** (color = visual grouping; presets auto-colored, worktrees inherit their project's color).
- **Worktrees / parallel agents:** **⑂ Parallel** creates an isolated `git worktree` + `wt/<name>` branch and opens a tab there (so multiple agents edit the same project without clashing). **⇊ Gather** merges all `wt/*` branches into the project's main branch (refuses on uncommitted work; aborts cleanly on conflict). **🚀 Deploy** deploys **only the active tab's project**.

## Deploy targets (confirmed)
- **Anpi** (kana-flashcards): `npx wrangler pages deploy . --project-name=anpi --commit-dirty=true` → anpi.pages.dev (Cloudflare Pages Direct Upload; doesn't hit the Git-build cap). `--commit-dirty=true` is required because kana-flashcards is now a git repo — without it, a dirty working tree makes wrangler prompt for confirmation, which would hang the pty (the shell can't answer an interactive prompt the user may not see). Needs wrangler auth — if the cached OAuth token expired, run `npx wrangler login`.
- **AnpiesPicks** (betlink): `npx wrangler deploy` (Cloudflare Workers → join.anpieo7.workers.dev).
- **dropship-command:** no live target yet.

## Operator workflow (button-only) + recent additions
The user wants to drive everything with buttons, in this order — no typed git/deploy commands:
1. **⑂ Parallel** → spins up an isolated git-worktree agent (own `wt/<name>` branch + copy). Run `claude` in that tab.
2. **⇊ Gather** (project picker; works from ANY tab) → **auto-commits** each agent's current work *and* the main tab's working tree, then merges all `wt/*` branches into the project's main branch. Grabs whatever agents have made so far, even mid-build. Only a same-line conflict stops it (aborts, main untouched, asks the user to ping for help).
3. **🚀 Deploy** → ships the **active tab's** project, so the user clicks the **main project tab** first, then Deploy. Warns if run from a worktree tab.

Other features added since first draft:
- **Tab rename/color** — double-click / right-click / long-press a tab → menu. Color = visual grouping; presets auto-colored, worktrees inherit their project's color.
- **↻ Resume** button → lists saved Claude sessions from `~/.claude/projects` (preview + project + time); tap to reopen one in a tab running `claude --resume <id>` in its cwd. No shell/cd/arrow-keys.
- **Alerts** — 🔔 toggle: sound + browser notification when a session needs you (1/2) or finishes, suppressed for the session you're actively watching.
- **iPhone push (ntfy)** — server POSTs to ntfy on choice/idle ("⚡ <name> needs you" / "✅ <name> is ready"); user subscribes in the ntfy iOS app to the topic in `notify-topic.txt`. Same focus-suppression + a 15s throttle.
- **Installed skills** (global, in `~/.claude/skills`): `frontend-design`, `skill-creator`, `webapp-testing` (Playwright + Chromium installed) — usable in any session here.
- **Keep-awake**: PC set to never sleep on AC so the bridge doesn't drop.

## Orchestration: dispatch prompts to other tabs (for the COORDINATOR session)
The coordinator session (AnpiL) can type prompts/keys straight into the parallel
agent tabs instead of asking the user to copy/paste — using the helper CLI
`tb.mjs` in this folder (talks to the running bridge over WebSocket with the saved
password; no restart needed). Run via the shell:
- `node C:\Users\socia\terminal-bridge\tb.mjs list` — see open tabs (id, state, name).
- `node C:\Users\socia\terminal-bridge\tb.mjs send <tab> "<prompt>"` — type the prompt into that tab and press Enter. `<tab>` matches an id or a case-insensitive substring of the name (e.g. `lessons` → "Anpi ⑂ lessons").
- `node C:\Users\socia\terminal-bridge\tb.mjs key <tab> <enter|esc|ctrl-c|1|2|3|y|n|up|down>` — send a single keystroke (e.g. answer a 1/2 prompt).

So when the user says "dispatch the plan," the coordinator runs `tb.mjs send …`
for each agent from `.agents/PROMPTS.md` rather than printing prompts to copy.
Don't send to your own tab.

**Launch agents in accept-edits mode** so they apply file edits without making the
user approve each one: start the agent with `claude --permission-mode acceptEdits`
(e.g. `tb.mjs send lessons "claude --permission-mode acceptEdits"`, wait a few
seconds for it to boot, then send the task). In this mode file edits auto-apply,
but Claude still pauses before running shell commands — so it's fast without being
blindly auto-everything. (Avoid `bypassPermissions` — it auto-runs commands too,
which is risky over remote access.) (Security: this can inject into any tab via the bridge
password on disk — it's a trusted local tool; keep it in mind for the planned
security pass.)

## The user (tailor around this)
- Runs Claude Code on their projects (main focus: **Anpi** Japanese flashcard app) from **phone** and a **TV-connected PC**. Mostly drives Claude with the keyboard + quick-keys, not by clicking Claude's UI.
- **Readability matters:** one weaker eye + a TV with an odd resolution where glyphs can mesh. The terminal uses **Cascadia Mono**, larger default size, extra line/letter spacing, brighter text. Keep readability a priority in any UI change; don't shrink text.
- Launches Claude from the **home dir** `C:\Users\socia`, so their Claude sessions live under `~/.claude/projects/C--Users-socia` (not the per-project folders).
- **Novice-friendly:** prefer simple, guided UX and plain language over jargon.
- **Don't break mobile** when changing PC behavior — gate changes behind `body.pc` / `isMobile`. Conversely, keep PC minimal.

## Conventions / gotchas
- Client changes: reload (no-store). Server changes: restart node.
- Keep the prompt-detector and scroll behavior in mind — they're the fiddly bits tuned specifically to Claude Code's TUI (mouse tracking, in-place redraw, no scrollback).
- Some features (worktrees, rename, color, gather, deploy) are in the code but only take effect after the next **server restart**.
- This is a personal tool exposed to the internet behind one password — be conservative about anything that weakens that boundary.
