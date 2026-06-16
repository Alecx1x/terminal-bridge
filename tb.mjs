// tb.mjs — Terminal Bridge control CLI for the COORDINATOR session (e.g. AnpiL).
// Lets one Claude session dispatch prompts / keypresses into other bridge tabs,
// so you don't hand-relay. Talks to the running bridge over its WebSocket using
// the saved password — no server restart needed.
//
// Usage (run from anywhere):
//   node C:\Users\socia\terminal-bridge\tb.mjs list
//   node C:\Users\socia\terminal-bridge\tb.mjs send <tab-name> "your prompt here"
//   node C:\Users\socia\terminal-bridge\tb.mjs key  <tab-name> <enter|esc|ctrl-c|1|2|3|up|down|y|n>
//
// <tab-name> matches by exact id or a case-insensitive substring of the tab name
// (e.g. "lessons" matches "Anpi ⑂ lessons"). "send" types the text then presses
// Enter as a separate keystroke (so long prompts submit instead of pasting).

import { WebSocket } from "ws";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 7820;
let SECRET = process.env.BRIDGE_PIN;
try { if (!SECRET) SECRET = fs.readFileSync(path.join(__dirname, "bridge-secret.txt"), "utf8").trim(); } catch {}

const [cmd, ...rest] = process.argv.slice(2);
const KEYMAP = { enter: "\r", "return": "\r", esc: "\x1b", escape: "\x1b", "ctrl-c": "\x03", ctrlc: "\x03", up: "\x1b[A", down: "\x1b[B", tab: "\t" };
const die = (m, code = 1) => { console.error(m); process.exit(code); };
function find(list, name) {
  const q = String(name || "").toLowerCase();
  return list.find((s) => s.id === name) || list.find((s) => (s.name || "").toLowerCase().includes(q));
}

if (!cmd) die('usage: tb.mjs list | send <tab> "<text>" | key <tab> <enter|esc|ctrl-c|1|2|3|...>');

const ws = new WebSocket("ws://localhost:" + PORT);
ws.on("error", (e) => die("Can't reach the bridge on :" + PORT + " (" + e.message + "). Is it running?"));
setTimeout(() => die("timed out talking to the bridge"), 8000);

ws.on("message", (raw) => {
  let m; try { m = JSON.parse(raw); } catch { return; }
  if (m.type === "auth_required") { ws.send(JSON.stringify({ type: "auth", pin: SECRET })); return; }
  if (m.type === "auth_fail") return die("auth failed — check bridge-secret.txt or $BRIDGE_PIN");
  if (m.type !== "sessions") return; // wait for the session list (sent right after auth_ok)
  const list = m.list;

  if (cmd === "list") {
    if (!list.length) console.log("(no tabs open)");
    list.forEach((s) => console.log(`${s.id}\t[${s.state || "?"}]\t${s.name}`));
    return process.exit(0);
  }
  if (cmd === "send") {
    const s = find(list, rest[0]); if (!s) return die(`no tab matching "${rest[0]}". Run: tb.mjs list`);
    const text = rest.slice(1).join(" ");
    if (!text) return die('nothing to send. Usage: tb.mjs send <tab> "<text>"');
    ws.send(JSON.stringify({ type: "input", id: s.id, data: text }));
    setTimeout(() => {
      ws.send(JSON.stringify({ type: "input", id: s.id, data: "\r" })); // Enter as its own keystroke
      console.log(`sent to "${s.name}": ${text.slice(0, 60)}${text.length > 60 ? "…" : ""}`);
      setTimeout(() => process.exit(0), 150);
    }, 80);
    return;
  }
  if (cmd === "key") {
    const s = find(list, rest[0]); if (!s) return die(`no tab matching "${rest[0]}". Run: tb.mjs list`);
    const k = (rest[1] || "enter").toLowerCase();
    const data = KEYMAP[k] !== undefined ? KEYMAP[k] : rest[1]; // unknown → send literally (e.g. "1","y")
    ws.send(JSON.stringify({ type: "input", id: s.id, data }));
    setTimeout(() => { console.log(`key "${rest[1] || "enter"}" → "${s.name}"`); process.exit(0); }, 150);
    return;
  }
  die(`unknown command "${cmd}". Use: list | send | key`);
});
