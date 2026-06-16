// Terminal Bridge — control your PC terminals from your phone over LAN.
// Sessions are real pseudo-terminals living on the server, so they survive
// phone disconnects. A PIN gates access from other devices on the network.

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { WebSocketServer } = require("ws");
const { execFile } = require("child_process");
const pty = require("node-pty");

const PORT = process.env.PORT || 7820;

// Access secret. This server can be exposed to the internet via a tunnel, where
// it is the ONLY thing guarding full control of the PC — so it must be long and
// unguessable. Order: BRIDGE_PIN env var > saved file > freshly generated.
const SECRET_FILE = path.join(__dirname, "bridge-secret.txt");
function loadSecret() {
  if (process.env.BRIDGE_PIN) return String(process.env.BRIDGE_PIN);
  try { const s = fs.readFileSync(SECRET_FILE, "utf8").trim(); if (s) return s; } catch {}
  const gen = crypto.randomBytes(24).toString("base64").replace(/[^a-zA-Z0-9]/g, "").slice(0, 24);
  try { fs.writeFileSync(SECRET_FILE, gen); } catch {}
  return gen;
}
const SECRET = loadSecret();
function safeEqual(a, b) {
  const ba = Buffer.from(String(a)), bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  try { return crypto.timingSafeEqual(ba, bb); } catch { return false; }
}

const SHELL = process.env.COMSPEC && os.platform() === "win32" ? "powershell.exe" : (process.env.SHELL || "bash");
const SCROLLBACK = 200_000; // chars kept per session for late-joining clients

// --- iPhone push via ntfy (free, no account). Install the ntfy app, subscribe
// to this topic, and the server POSTs a real push when a session needs you. ---
const NTFY_SERVER = process.env.NTFY_SERVER || "https://ntfy.sh";
const NTFY_TOPIC_FILE = path.join(__dirname, "notify-topic.txt");
function loadNtfyTopic() {
  if (process.env.NTFY_TOPIC) return String(process.env.NTFY_TOPIC);
  try { const t = fs.readFileSync(NTFY_TOPIC_FILE, "utf8").trim(); if (t) return t; } catch {}
  const gen = "tb-" + crypto.randomBytes(12).toString("base64").replace(/[^a-zA-Z0-9]/g, "").slice(0, 14);
  try { fs.writeFileSync(NTFY_TOPIC_FILE, gen); } catch {}
  return gen;
}
const NTFY_TOPIC = loadNtfyTopic();
const lastPush = new Map(); // sessionId -> timestamp (throttle)
function pushPhone(sess, state) {
  if (!NTFY_TOPIC) return;
  // Skip if a client is actively watching THIS session (the in-browser alert covers it).
  const watched = [...clients].some((c) => c.authed && c.visible && c.focusId === sess.id);
  if (watched) return;
  const now = Date.now();
  if (now - (lastPush.get(sess.id) || 0) < 15000) return; // don't spam the same session
  lastPush.set(sess.id, now);
  const title = state === "choice" ? "⚡ " + sess.name + " needs you" : "✅ " + sess.name + " is ready";
  const body = state === "choice" ? "Press 1 / 2 (or yes, continue)" : "Ready for your next prompt!";
  try {
    fetch(NTFY_SERVER + "/" + NTFY_TOPIC, {
      method: "POST", body,
      headers: { Title: title, Priority: state === "choice" ? "high" : "default", Tags: state === "choice" ? "warning" : "white_check_mark" },
    }).catch(() => {});
  } catch {}
}

// Predefined projects — "+ New" lets you spawn anything else.
const PRESETS = [
  { name: "Anpi",           cwd: "C:\\Users\\socia\\kana-flashcards" },
  { name: "AnpiesPicks",    cwd: "C:\\Users\\socia\\betlink" },
  { name: "dropship-command", cwd: "C:\\Users\\socia\\dropship-command" },
];

// Group colors. Presets get distinct colors; their worktrees inherit them, so
// related sessions are visually grouped by default. Users can recolor/rename.
const PALETTE = ["#4f8cff", "#2ea043", "#d29922", "#e056fd", "#16b8a6", "#f85149", "#7c5cff", "#ff8c42"];
function colorForCwd(cwd) {
  const i = PRESETS.findIndex((p) => p.cwd === cwd);
  return i >= 0 ? PALETTE[i % PALETTE.length] : null;
}
function projectForCwd(cwd) {
  const p = PRESETS.find((x) => x.cwd === cwd);
  return p ? p.name : null;
}
// Per-project deploy command (run in the project's folder). Confirmed with user.
const DEPLOY = {
  "Anpi": "npx wrangler pages deploy . --project-name=anpi --commit-dirty=true", // Direct Upload to anpi.pages.dev; --commit-dirty avoids a dirty-tree prompt that would hang the pty
  "AnpiesPicks": "npx wrangler deploy",                       // Workers (join.anpieo7.workers.dev)
  // dropship-command: no live target yet
};

// --- Git worktrees: run multiple instances on ONE project without clobbering.
// Each worktree is an isolated checkout on its own branch; merge branches later.
const WORKTREE_ROOT = "C:\\Users\\socia\\worktrees";
function isGitRepo(dir) { try { return fs.existsSync(path.join(dir, ".git")); } catch { return false; } }
function projectList() {
  return PRESETS.map((p) => ({ name: p.name, cwd: p.cwd, git: isGitRepo(p.cwd) }));
}
function safeSlug(s) {
  return String(s || "agent").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "agent";
}
// Is this cwd one of our git worktrees (C:\Users\socia\worktrees\<projslug>-<slug>)?
// If so, resolve the preset project it belongs to + its agent slug, so a resumed
// session can be rebuilt as a proper parallel AGENT (grouped under its project,
// colored, deploy-aware) instead of a stray tab named after the transcript.
function worktreeInfo(cwd) {
  if (!cwd) return null;
  if (path.resolve(path.dirname(cwd)).toLowerCase() !== path.resolve(WORKTREE_ROOT).toLowerCase()) return null;
  const folder = path.basename(cwd); // e.g. "anpi-lessons"
  for (const p of PRESETS) {
    const prefix = safeSlug(p.name) + "-";
    if (folder.toLowerCase().startsWith(prefix)) return { project: p.name, slug: folder.slice(prefix.length), color: colorForCwd(p.cwd) };
  }
  return { project: null, slug: folder, color: null }; // worktree of a non-preset repo
}
function run(cmd, args, opts, cb) {
  execFile(cmd, args, { windowsHide: true, ...opts }, (err, stdout, stderr) =>
    cb(err ? (stderr || err.message).toString().trim() : null, (stdout || "").toString()));
}
// Create a worktree + branch off the repo's current HEAD, then open a tab in it.
function makeWorktree(projectName, name, cb) {
  const p = PRESETS.find((x) => x.name === projectName);
  if (!p) return cb("Unknown project");
  if (!isGitRepo(p.cwd)) return cb("'" + projectName + "' isn't a git repo yet. Use 'Make git-ready' first.");
  const slug = safeSlug(name);
  const branch = "wt/" + slug;
  const wtPath = path.join(WORKTREE_ROOT, safeSlug(projectName) + "-" + slug);
  try { fs.mkdirSync(WORKTREE_ROOT, { recursive: true }); } catch {}
  if (fs.existsSync(wtPath)) return cb("A worktree named '" + slug + "' already exists for this project.");
  run("git", ["-C", p.cwd, "worktree", "add", wtPath, "-b", branch], {}, (err) => {
    if (err) return cb("git worktree failed: " + err);
    const sess = makeSession(p.name + " ⑂ " + slug, wtPath, colorForCwd(p.cwd));
    sess.project = p.name; sess.worktree = true; // track for project-scoped deploy
    cb(null, { id: sess.id, branch, wtPath, project: p.name });
  });
}
// One-time: turn a non-git folder (betlink) into a repo so worktrees work.
function gitInit(projectName, cb) {
  const p = PRESETS.find((x) => x.name === projectName);
  if (!p) return cb("Unknown project");
  if (isGitRepo(p.cwd)) return cb(null, "already a git repo");
  run("git", ["-C", p.cwd, "init"], {}, (e1) => {
    if (e1) return cb("git init failed: " + e1);
    run("git", ["-C", p.cwd, "add", "-A"], {}, (e2) => {
      if (e2) return cb("git add failed: " + e2);
      run("git", ["-C", p.cwd, "commit", "-m", "Initial commit (enable worktrees)"], {}, (e3) =>
        cb(e3 ? "git commit failed: " + e3 : null, "initialized"));
    });
  });
}
// Promise wrapper for `git -C <repo> ...`
function gitP(repo, args) {
  return new Promise((res, rej) => execFile("git", ["-C", repo, ...args], { windowsHide: true },
    (e, so, se) => e ? rej(new Error(((se || e.message) + "").trim())) : res((so || "").toString())));
}
// "Gather": merge every wt/* worktree branch of a project into its main branch.
// AUTO-COMMITS everyone's current work (so you don't type anything), then merges
// each parallel branch into main. Aborts + reports cleanly on a true conflict.
async function autoCommit(dir, msg) {
  if (!(await gitP(dir, ["status", "--porcelain"])).trim()) return false; // nothing to commit
  await gitP(dir, ["add", "-A"]);
  await gitP(dir, ["commit", "-m", msg]);
  return true;
}
async function gatherProject(projectName) {
  const p = PRESETS.find((x) => x.name === projectName);
  if (!p) throw new Error("Unknown project");
  if (!isGitRepo(p.cwd)) throw new Error(projectName + " isn't a git repo");
  const integration = (await gitP(p.cwd, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  // 1) snapshot the main tab's own in-progress work so nothing is lost
  await autoCommit(p.cwd, "auto: snapshot before gather");
  // 2) discover the parallel worktrees
  const wl = await gitP(p.cwd, ["worktree", "list", "--porcelain"]);
  const trees = []; let cur = {};
  for (const line of wl.split(/\r?\n/)) {
    if (line.startsWith("worktree ")) cur = { path: line.slice(9) };
    else if (line.startsWith("branch ")) cur.branch = line.slice(7).replace("refs/heads/", "");
    else if (line.trim() === "") { if (cur.path) trees.push(cur); cur = {}; }
  }
  if (cur.path) trees.push(cur);
  const mainPath = path.resolve(p.cwd).toLowerCase();
  const wts = trees.filter((t) => t.branch && t.branch.startsWith("wt/") && path.resolve(t.path).toLowerCase() !== mainPath);
  if (!wts.length) throw new Error("No parallel agents to gather for " + projectName + ". (Spin one up with ⑂ Parallel first.)");
  // 3) snapshot each agent's current work (committed automatically — grabs whatever they've made so far)
  for (const t of wts) await autoCommit(t.path, "auto: snapshot " + t.branch + " for gather");
  // 4) merge each into main
  const merged = [];
  for (const t of wts) {
    try { await gitP(p.cwd, ["merge", "--no-edit", t.branch]); merged.push(t.branch); }
    catch (e) {
      try { await gitP(p.cwd, ["merge", "--abort"]); } catch {}
      throw new Error("Two agents changed the same lines, so " + t.branch + " couldn't auto-merge (already merged: " +
        (merged.join(", ") || "none") + "). Tell me and I'll help resolve it — your main branch is untouched.");
    }
  }
  return { integration, merged };
}

// --- One-tap resume: list saved Claude Code sessions from ~/.claude/projects ---
// Read only the first chunk of each transcript (first user msg + cwd appear early).
function transcriptMeta(file) {
  let txt;
  try { const fd = fs.openSync(file, "r"); const buf = Buffer.alloc(65536); const n = fs.readSync(fd, buf, 0, 65536, 0); fs.closeSync(fd); txt = buf.toString("utf8", 0, n); }
  catch { return null; }
  let firstUser = null, cwd = null;
  const skip = (t) => !t || /^<|^Caveat|^warmup$|^\[Request interrupted|^This session is being continued/i.test(t) || /^Reply with (exactly )?the single word/i.test(t) || t === "pong";
  for (const line of txt.split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (!cwd && o.cwd) cwd = o.cwd;
    if (firstUser === null && o.type === "user" && o.message) {
      const c = o.message.content;
      const t = typeof c === "string" ? c : Array.isArray(c) ? (c.find((b) => b.type === "text") || {}).text : "";
      if (!skip(t)) firstUser = t;
    }
    if (firstUser && cwd) break;
  }
  return { firstUser, cwd };
}
function listClaudeSessions() {
  const base = path.join(os.homedir(), ".claude", "projects");
  const out = [];
  let dirs = [];
  try { dirs = fs.readdirSync(base); } catch { return out; }
  for (const d of dirs) {
    let files = [];
    try { files = fs.readdirSync(path.join(base, d)).filter((f) => f.endsWith(".jsonl")); } catch { continue; }
    for (const f of files) {
      const full = path.join(base, d, f);
      let st; try { st = fs.statSync(full); } catch { continue; }
      const meta = transcriptMeta(full);
      if (!meta || !meta.firstUser) continue; // skip warmup/empty/test transcripts
      const cwd = meta.cwd || os.homedir();
      const proj = PRESETS.find((p) => p.cwd === cwd);
      const wt = worktreeInfo(cwd);
      out.push({
        sessionId: f.replace(/\.jsonl$/, ""),
        cwd,
        project: wt ? (wt.project || path.basename(cwd)) : (proj ? proj.name : path.basename(cwd)),
        worktree: !!wt,
        agentName: wt ? ((wt.project || path.basename(cwd)) + " ⑂ " + wt.slug) : null,
        preview: meta.firstUser.replace(/\s+/g, " ").slice(0, 90),
        mtime: st.mtimeMs,
      });
    }
  }
  out.sort((a, b) => b.mtime - a.mtime);
  return out.slice(0, 40);
}

let nextId = 1;
const sessions = new Map(); // id -> { id, name, cwd, term, buffer }
const clients = new Set();  // ws connections

function makeSession(name, cwd, color) {
  const id = String(nextId++);
  let startDir = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
  const term = pty.spawn(SHELL, [], {
    name: "xterm-color",
    cols: 100,
    rows: 30,
    cwd: startDir,
    env: process.env,
  });
  const sess = {
    id, name: name || ("Session " + id), cwd: startDir, term, buffer: "",
    state: "active", cleanTail: "", settleTimer: null, choiceTimer: null,
    color: color || colorForCwd(startDir) || null,
    project: projectForCwd(startDir), worktree: false,
    cols: 100, rows: 30, // current shared pty grid; clients render at this size
  };
  term.onData((data) => {
    sess.buffer += data;
    if (sess.buffer.length > SCROLLBACK) sess.buffer = sess.buffer.slice(-SCROLLBACK);
    broadcast({ type: "data", id, data });
    feedDetector(sess, data);
  });
  term.onExit(() => {
    clearTimers(sess);
    broadcast({ type: "exit", id });
    sessions.delete(id);
    broadcastSessions();
  });
  sessions.set(id, sess);
  return sess;
}

// ---- prompt / idle detector ------------------------------------------------
// Heuristic state machine over the terminal output so the phone can highlight
// when a session needs you. Three states:
//   active  — producing output / working (no highlight)
//   choice  — waiting on a quick selection: 1/2/3, y/n, "yes, continue" (amber)
//   idle    — output settled with no pending menu = finished, ready (green)
const ANSI = /[][[\]()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g;
const QUIET_MS = 1800;  // silence before we classify a settled prompt (choice/idle)
const CHOICE_RE = [
  /(?:^|\n)\s*(?:❯|>)?\s*1[.)]\s+\S[\s\S]{0,240}?(?:^|\n)\s*(?:❯|>)?\s*2[.)]\s+\S/, // 1. .. 2. ..
  /\(y\/n\)/i, /\[y\/n\]/i, /\by\s*\/\s*n\b/i,
  /do you want to (?:proceed|continue|create|make|run|trust)/i,
  /\byes,\s*(?:and|continue|proceed)/i,
  /press\s+(?:enter|\d|any key|esc)/i,
  /❯\s*\d/,
];
// HARD prompt markers: when these appear, Claude Code is UNMISTAKABLY parked at a
// permission/selection prompt waiting on input. Unlike CHOICE_RE, we act on these
// immediately (no quiet wait) — because Claude keeps animating a spinner while it
// waits, the stream never goes quiet, so a "wait for silence" detector would keep
// the tab stuck on "active" forever and an auto-approver/monitor never sees it.
// Clean the raw tail for matching: Claude animates a spinner WHILE waiting (so the
// prompt gets buried under redraw lines) and renders many "spaces" as ANSI
// cursor-moves (gone after ANSI-strip → words run together). So drop spinner/status
// noise, collapse consecutive duplicate redraws, and (callers) match SPACE-INSENSITIVELY.
function cleanTailLines(tail) {
  const out = []; let prev = null;
  for (const line of tail.split("\n")) {
    const t = line.replace(/\s+$/, "").trim();
    if (!t) continue;
    if (/^[●✻✶✽✢·↑↓\-─\s]+$/u.test(t)) continue;                       // pure spinner / box-rule
    if (t.length < 150 && /thinking|Channelling|Cascading|Swirling|Cogitat|Crunch|Comput|Baked|Churned|tokens ·|esc to interrupt/i.test(t)) continue;
    const norm = t.replace(/[●✻✶✽✢·]+/g, "").replace(/\s+/g, " ").trim();
    if (!norm || norm === prev) continue;                              // collapse consecutive dupes
    prev = norm; out.push(norm);
  }
  return out;
}
function looksLikeStrongChoice(tail) {
  const lines = cleanTailLines(tail);
  const text = lines.slice(-30).join(" ");
  const compact = text.replace(/\s+/g, "").toLowerCase();
  // Active-prompt FOOTER. Claude shows "Esc to cancel" ONLY while a dialog is open
  // and waiting; when it's merely working it shows "esc to interrupt" instead.
  // Gating on this footer stops Claude's PROSE — e.g. it writing "do you want to
  // proceed…" or a "❯ 1." list in a normal reply — from false-firing a needs-you alert.
  if (!/esctocancel/.test(compact)) return false;
  if (/enterto(?:select|confirm)/.test(compact)) return true;          // menu / select / resume dialog
  if (/doyouwantto(?:proceed|continue|create|make|run|trust)/.test(compact)) return true; // shell permission
  if (/yes,?and(?:you)?don.?taskagain/.test(compact)) return true;     // canonical shell-permission prompt
  if (/requiresapproval/.test(compact)) return true;
  if (/❯1\./.test(compact)) return true;                               // highlighted first menu option
  return false;
}
function clearTimers(sess) {
  if (sess.settleTimer) { clearTimeout(sess.settleTimer); sess.settleTimer = null; }
  if (sess.choiceTimer) { clearTimeout(sess.choiceTimer); sess.choiceTimer = null; }
  if (sess.pushTimer) { clearTimeout(sess.pushTimer); sess.pushTimer = null; }
}
function setState(sess, state) {
  if (sess.state === state) return;
  sess.state = state;
  sess.alertBytes = 0;
  broadcast({ type: "state", id: sess.id, state });
  // Phone push ONLY when the session needs YOU (a "choice" prompt) AND it's STILL
  // waiting ~2.5s later — so prompts the auto-approver clears, and brief flickers,
  // never ping you. "idle" (finished/settled) no longer pushes at all — that was
  // the main "notified when nothing's prompting me" source.
  if (sess.pushTimer) { clearTimeout(sess.pushTimer); sess.pushTimer = null; }
  if (state === "choice") {
    sess.pushTimer = setTimeout(() => { sess.pushTimer = null; if (sess.state === "choice") pushPhone(sess, "choice"); }, 2500);
  }
}
function looksLikeChoice(tail) {
  // Only the bottom of the screen matters — a pending menu/prompt is the most
  // recent output. Looking at the whole tail would keep us stuck on an OLD menu
  // the user already answered.
  const recent = tail.split("\n").map((l) => l.replace(/\s+$/, "")).filter((l) => l.trim() !== "").slice(-12).join("\n");
  return CHOICE_RE.some((re) => re.test(recent));
}
function feedDetector(sess, data) {
  const clean = data.replace(ANSI, "");
  sess.cleanTail = (sess.cleanTail + clean).slice(-4000);
  if (sess.settleTimer) clearTimeout(sess.settleTimer);
  // HARD prompt signal first: if the current screen is unmistakably a
  // permission/selection prompt, flag it as "choice" RIGHT NOW — don't wait for
  // the stream to go quiet. Claude animates a spinner while it waits, so the
  // quiet-based path below would never fire and the tab would sit stuck on
  // "active" (invisible to the monitor/auto-approver, so the agent stalls).
  if (looksLikeStrongChoice(sess.cleanTail)) {
    setState(sess, "choice");
    // Re-arm settle so that once the prompt is answered and the prompt text is
    // gone, we re-evaluate (active/idle) normally.
    sess.settleTimer = setTimeout(() => {
      setState(sess, looksLikeChoice(sess.cleanTail) ? "choice" : "idle");
    }, QUIET_MS);
    return;
  }
  // If a session is already flagged (choice/idle) it's BLOCKED waiting on the
  // user, so it shouldn't emit real output. Tiny cosmetic redraws (a trailing
  // cursor move, a 1-char footer tick) must NOT clear the alert — that's what
  // caused the bolt to pop up and vanish. Only substantial output = real work
  // resuming, so only then drop back to "active".
  if (sess.state === "active") {
    // already working — reclassify when it goes quiet
  } else {
    sess.alertBytes = (sess.alertBytes || 0) + clean.length;
    if (sess.alertBytes >= 160) setState(sess, "active");
  }
  sess.settleTimer = setTimeout(() => {
    setState(sess, looksLikeChoice(sess.cleanTail) ? "choice" : "idle");
  }, QUIET_MS);
}

function sessionList() {
  return [...sessions.values()].map((s) => ({ id: s.id, name: s.name, cwd: s.cwd, state: s.state, color: s.color, project: s.project, worktree: !!s.worktree, deployable: !!(s.project && DEPLOY[s.project]) }));
}
function broadcast(msg) {
  const s = JSON.stringify(msg);
  for (const ws of clients) if (ws.authed && ws.readyState === 1) ws.send(s);
}
function broadcastSessions() {
  broadcast({ type: "sessions", list: sessionList() });
}

// Spin up the preset sessions on boot.
PRESETS.forEach((p) => makeSession(p.name, p.cwd));

// --- HTTP: serve the single-page UI ---
const server = http.createServer((req, res) => {
  let file = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  const full = path.join(__dirname, "public", path.normalize(file).replace(/^(\.\.[\/\\])+/, ""));
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); res.end("Not found"); return; }
    const ext = path.extname(full);
    const ct = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": ct, "Cache-Control": "no-store, must-revalidate" });
    res.end(data);
  });
});

// --- WebSocket: input/output bridge ---
const wss = new WebSocketServer({ server });
wss.on("connection", (ws, req) => {
  ws.authed = false;
  ws.failed = 0;
  ws.focusId = null; ws.visible = true; // which session this client is watching (for push suppression)
  ws.isMobile = false; // set by the client's "hello"; decides who owns the shared terminal size
  ws.ip = (req.headers["cf-connecting-ip"] || req.socket.remoteAddress || "?");
  clients.add(ws);
  ws.send(JSON.stringify({ type: "auth_required" }));

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === "auth") {
      if (ws.authed) return;
      if (safeEqual(msg.pin, SECRET)) {
        ws.authed = true;
        ws.send(JSON.stringify({ type: "auth_ok" }));
        ws.send(JSON.stringify({ type: "projects", list: projectList() }));
        ws.send(JSON.stringify({ type: "sessions", list: sessionList() }));
      } else {
        ws.failed++;
        ws.send(JSON.stringify({ type: "auth_fail" }));
        console.log("  [auth] failed attempt " + ws.failed + " from " + ws.ip);
        if (ws.failed >= 5) { try { ws.close(); } catch {} } // force reconnect — throttles brute force
      }
      return;
    }
    if (!ws.authed) return;

    switch (msg.type) {
      case "hello": {
        ws.isMobile = !!msg.mobile; // mobile clients never own the shared size while a PC is watching
        break;
      }
      case "attach": {
        const s = sessions.get(msg.id);
        if (s) {
          ws.send(JSON.stringify({ type: "snapshot", id: s.id, data: s.buffer, state: s.state }));
          ws.send(JSON.stringify({ type: "size", id: s.id, cols: s.cols, rows: s.rows }));
        }
        break;
      }
      case "input": {
        const s = sessions.get(msg.id);
        if (s) {
          // The user acted → any pending prompt is answered. Forget the old
          // screen text so a stale menu can't keep us flagged as "choice".
          s.cleanTail = "";
          clearTimers(s);
          setState(s, "active");
          s.term.write(msg.data);
        }
        break;
      }
      case "resize": {
        const s = sessions.get(msg.id);
        if (!s) break;
        // The shared pty has ONE grid size. The PC owns it; a phone watching
        // alongside must NOT renegotiate it (that's what garbled the PC view).
        // So: ignore resizes from a mobile client whenever any PC client is
        // connected. Mobile alone still sizes the grid to fit its screen.
        const pcPresent = [...clients].some((c) => c.authed && !c.isMobile);
        if (ws.isMobile && pcPresent) break;
        const cols = Math.max(20, msg.cols | 0), rows = Math.max(6, msg.rows | 0);
        if (cols === s.cols && rows === s.rows) break; // no change → no echo
        try { s.term.resize(cols, rows); s.cols = cols; s.rows = rows; } catch { break; }
        // Tell every client the new grid so non-owners (the phone) can render it.
        broadcast({ type: "size", id: s.id, cols, rows });
        break;
      }
      case "create": {
        const s = makeSession(msg.name, msg.cwd);
        // Optional: let a caller re-tag a recreated worktree tab so it groups under
        // its project and stays deployable (used when reopening a worktree agent
        // after a restart). The UI's normal create omits these → unchanged.
        if (msg.project) s.project = msg.project;
        if (msg.worktree) s.worktree = true;
        broadcastSessions();
        ws.send(JSON.stringify({ type: "created", id: s.id }));
        break;
      }
      case "kill": {
        const s = sessions.get(msg.id);
        if (s) try { s.term.kill(); } catch {}
        break;
      }
      case "rename": {
        const s = sessions.get(msg.id);
        if (s) { s.name = String(msg.name || s.name).slice(0, 40); broadcastSessions(); }
        break;
      }
      case "color": {
        const s = sessions.get(msg.id);
        if (s) { s.color = msg.color || null; broadcastSessions(); }
        break;
      }
      case "worktree": {
        makeWorktree(msg.project, msg.name, (err, info) => {
          if (ws.readyState !== 1) return;
          if (err) { ws.send(JSON.stringify({ type: "error", message: err })); return; }
          broadcastSessions();
          ws.send(JSON.stringify({ type: "created", id: info.id }));
          ws.send(JSON.stringify({ type: "notice",
            message: "New parallel agent ready (isolated copy, branch " + info.branch + "). Run claude in this tab. When you want to ship everyone's work, just hit ⇊ Gather — it commits + merges for you. No commands needed." }));
        });
        break;
      }
      case "focus": {
        ws.focusId = msg.id || null;
        ws.visible = !!msg.visible;
        break;
      }
      case "list-resumable": {
        ws.send(JSON.stringify({ type: "resumable", list: listClaudeSessions() }));
        break;
      }
      case "resume-open": {
        const cwd = msg.cwd && fs.existsSync(msg.cwd) ? msg.cwd : os.homedir();
        const sid = String(msg.sessionId || "").replace(/[^a-zA-Z0-9-]/g, ""); // sanitize → no command injection
        if (!sid) { ws.send(JSON.stringify({ type: "error", message: "Invalid session id." })); break; }
        // If this transcript lives in one of our worktrees, it's a parallel AGENT —
        // rebuild it as one (project group + color + deploy-aware) and resume in
        // accept-edits, instead of a stray tab named after the transcript.
        const wt = worktreeInfo(cwd);
        const rname = wt ? ((wt.project || path.basename(cwd)) + " ⑂ " + wt.slug) : String(msg.name || "resumed").slice(0, 40);
        const ds = makeSession(rname, cwd, wt ? wt.color : undefined);
        if (wt) { ds.worktree = true; if (wt.project) ds.project = wt.project; }
        broadcastSessions();
        ws.send(JSON.stringify({ type: "created", id: ds.id }));
        const rcmd = "claude --resume " + sid + (wt ? " --permission-mode acceptEdits" : "");
        setTimeout(() => { try { ds.term.write(rcmd + "\r"); } catch {} }, 900);
        break;
      }
      case "deploy": {
        const s = sessions.get(msg.id);
        if (!s) break;
        const cmd = s.project && DEPLOY[s.project];
        if (!cmd) { ws.send(JSON.stringify({ type: "error", message: "No deploy command set for this project." })); break; }
        // Run in this session's folder (so a worktree deploys its own code — the
        // client warns about that). Spawn a visible tab so output + any
        // `wrangler login` prompt are interactive.
        const ds = makeSession("🚀 Deploy " + s.project, s.cwd, s.color);
        ds.project = s.project;
        broadcastSessions();
        ws.send(JSON.stringify({ type: "created", id: ds.id }));
        ws.send(JSON.stringify({ type: "notice", message: "Deploying " + s.project + " — watch this tab. If it says the token expired, run:  npx wrangler login" }));
        setTimeout(() => { try { ds.term.write(cmd + "\r"); } catch {} }, 800);
        break;
      }
      case "gather": {
        gatherProject(msg.project)
          .then((r) => {
            if (ws.readyState !== 1) return;
            ws.send(JSON.stringify({ type: "notice",
              message: "✓ Gathered into " + r.integration + ": merged " + r.merged.length + " branch(es) — " + r.merged.join(", ") + ". Now deploy from the main " + msg.project + " tab when ready." }));
          })
          .catch((e) => { if (ws.readyState === 1) ws.send(JSON.stringify({ type: "error", message: e.message })); });
        break;
      }
      case "gitinit": {
        gitInit(msg.project, (err, ok) => {
          if (ws.readyState !== 1) return;
          if (err) { ws.send(JSON.stringify({ type: "error", message: err })); return; }
          ws.send(JSON.stringify({ type: "projects", list: projectList() }));
          ws.send(JSON.stringify({ type: "notice", message: msg.project + " is now git-ready (" + ok + ") — you can create worktrees." }));
        });
        break;
      }
    }
  });

  ws.on("close", () => clients.delete(ws));
});

server.listen(PORT, "0.0.0.0", () => {
  const ifaces = os.networkInterfaces();
  let lan = "localhost";
  for (const list of Object.values(ifaces))
    for (const i of list || [])
      if (i.family === "IPv4" && !i.internal) lan = i.address;
  console.log("\n  Terminal Bridge running");
  console.log("  On this PC:    http://localhost:" + PORT);
  console.log("  On home Wi-Fi: http://" + lan + ":" + PORT);
  console.log("  From anywhere: start the tunnel (start-remote.bat) for an https URL");
  console.log("  ------------------------------------------------------------");
  console.log("  PASSWORD:      " + SECRET);
  console.log("  (saved in bridge-secret.txt — set BRIDGE_PIN env var to override)");
  console.log("  ------------------------------------------------------------");
  console.log("  iPhone push: install the 'ntfy' app, subscribe to topic:");
  console.log("  NTFY TOPIC:    " + NTFY_TOPIC + "   (server: " + NTFY_SERVER + ")\n");
});
