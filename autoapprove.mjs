// autoapprove.mjs — "auto-accept" for Terminal Bridge. An independent watcher that
// reads EVERY tab's screen and, when a session is parked at a simple yes/no
// permission prompt ("Do you want to proceed / make this edit? 1.Yes … 3.No"),
// sends "1" so file edits and shell steps apply without you tapping anything.
//
// On purpose:
//   • Watches ALL tabs (auto-accept on by default), current and future.
//   • Sends only "1" (yes, this once) — never "2" (don't-ask-again).
//   • SKIPS multi-option "Enter to select / ↑↓ navigate" decision prompts — those
//     are left for you (and the app rings for them).
//   • Auto-reconnects, so it survives bridge restarts. The watchdog keeps it running.
import { WebSocket } from "ws";
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 7820;
const SECRET = (process.env.BRIDGE_PIN || fs.readFileSync(path.join(__dirname, "bridge-secret.txt"), "utf8")).trim();
const MIN_INTERVAL = 1500; // ms: anti-double-tap guard per tab

const ESC = String.fromCharCode(27), BEL = String.fromCharCode(7);
function strip(s) {
  let out = "", i = 0;
  while (i < s.length) {
    if (s[i] === ESC && s[i + 1] === "]") { i += 2; while (i < s.length && s[i] !== BEL && !(s[i] === ESC && s[i + 1] === "\\")) i++; if (s[i] === BEL) i++; else i += 2; continue; }
    out += s[i++];
  }
  return out.replace(new RegExp(ESC + "\\[[0-9;?]*[ -\\/]*[@-~]", "g"), "").replace(/\r/g, "");
}
const ts = () => new Date().toLocaleTimeString();

// Reading a TUI from its raw stream is messy: Claude redraws the same lines many
// times and animates a spinner WHILE waiting, so the prompt gets buried, and many
// "spaces" are actually ANSI cursor-moves (gone after we strip ANSI → words run
// together). So (1) drop spinner/status noise, (2) collapse consecutive duplicate
// redraw lines, then (3) match SPACE-INSENSITIVELY on the recent tail.
function cleanLines(raw) {
  const out = []; let prev = null;
  for (const line of raw.split("\n")) {
    const t = line.replace(/\s+$/, "").trim();
    if (!t) continue;
    if (/^[●✻✶✽✢·↑↓\-─\s]+$/u.test(t)) continue;
    if (t.length < 150 && /thinking|Channelling|Cascading|Swirling|Cogitat|Crunch|Comput|Baked|Churned|tokens ·|esc to interrupt/i.test(t)) continue;
    const norm = t.replace(/[●✻✶✽✢·]+/g, "").replace(/\s+/g, " ").trim();
    if (!norm || norm === prev) continue;
    prev = norm; out.push(norm);
  }
  return out;
}
function isSimpleYesNo(screen) {
  const lines = cleanLines(screen);
  const compact = lines.slice(-30).join("\n").replace(/\s+/g, "").toLowerCase();
  // Skip multi-option DESIGN decisions (navigate widget) — those are yours to answer.
  if (/enterto(select|confirm)/.test(compact) && /(navigate|↑\/↓)/.test(lines.slice(-30).join(" "))) return false;
  const wantsProceed = /doyouwantto(proceed|continue|run|create|make|trust)/.test(compact) || /requiresapproval/.test(compact);
  const hasYesNo = /1\.yes/.test(compact) && /3\.no/.test(compact); // simple yes/no permission/edit prompt
  return wantsProceed && hasYesNo;
}

const bufs = new Map(), lastSentAt = new Map(), names = new Map(), states = new Map();
let ws = null;

// Approve ONLY when the bridge reports this tab is at a live "choice" prompt (a real
// state transition) — never from buffer text alone. While you're typing, the bridge
// marks the tab "active" on every keystroke, so a stale on-screen prompt (or a
// "1. Yes / 3. No" in the conversation) can't make us inject a stray "1".
function onChoice(id) {
  setTimeout(() => {
    if (states.get(id) !== "choice") return;        // you typed (→active) or it cleared
    if (!isSimpleYesNo(bufs.get(id) || "")) return; // multi-option / not yes-no → leave for you
    if (Date.now() - (lastSentAt.get(id) || 0) < MIN_INTERVAL) return;
    lastSentAt.set(id, Date.now());
    try { ws.send(JSON.stringify({ type: "input", id, data: "1" })); } catch {}
    console.log(`${ts()}  auto-accepted → ${names.get(id) || id}`);
  }, 450); // let the prompt finish rendering into the buffer first
}

function connect() {
  ws = new WebSocket("ws://localhost:" + PORT);
  ws.on("open", () => console.log(`${ts()}  connected`));
  ws.on("error", () => {});                                   // handled by close
  ws.on("close", () => { console.log(`${ts()}  disconnected — retrying in 3s`); bufs.clear(); setTimeout(connect, 3000); });
  ws.on("message", (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.type === "auth_required") { ws.send(JSON.stringify({ type: "auth", pin: SECRET })); return; }
    if (m.type === "auth_fail") { console.error("auth failed — check bridge-secret.txt"); process.exit(1); }
    if (m.type === "sessions") {
      for (const s of m.list) {
        names.set(s.id, s.name); states.set(s.id, s.state);
        if (!bufs.has(s.id)) { bufs.set(s.id, ""); ws.send(JSON.stringify({ type: "attach", id: s.id })); } // watch EVERY tab
        if (s.state === "choice") onChoice(s.id);
      }
      return;
    }
    if (m.type === "state") { states.set(m.id, m.state); if (m.state === "choice") onChoice(m.id); return; }
    if (m.type === "snapshot" && bufs.has(m.id)) { bufs.set(m.id, strip(m.data).slice(-6000)); return; }
    if (m.type === "data" && bufs.has(m.id)) { bufs.set(m.id, (bufs.get(m.id) + strip(m.data)).slice(-6000)); return; }
    if (m.type === "exit") { bufs.delete(m.id); states.delete(m.id); }
  });
}
console.log("auto-accept watcher starting (all tabs)…");
connect();
