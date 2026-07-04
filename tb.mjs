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

if (!cmd) die('usage: tb.mjs list | send <tab> "<text>" | key <tab> <enter|esc|ctrl-c|1|2|3|...> | rename <tab> "<new name>"');

let acted = false; // one-shot guard so a post-create sessions broadcast doesn't re-run the command
const ws = new WebSocket("ws://localhost:" + PORT);
ws.on("error", (e) => die("Can't reach the bridge on :" + PORT + " (" + e.message + "). Is it running?"));
setTimeout(() => die("timed out talking to the bridge"), 8000);

ws.on("message", (raw) => {
  let m; try { m = JSON.parse(raw); } catch { return; }
  if (m.type === "auth_required") { ws.send(JSON.stringify({ type: "auth", pin: SECRET })); return; }
  if (m.type === "auth_fail") return die("auth failed — check bridge-secret.txt or $BRIDGE_PIN");
  if (m.type === "created" && cmd === "open") { // new tab made → boot claude in it
    const id = m.id;
    setTimeout(() => {
      ws.send(JSON.stringify({ type: "input", id, data: "claude\r" }));
      console.log("opened new tab " + id + " and started claude");
      setTimeout(() => process.exit(0), 250);
    }, 450);
    return;
  }
  if (m.type !== "sessions") return; // wait for the session list (sent right after auth_ok)
  if (acted) return; // a 'create' triggers a 2nd sessions broadcast — only act on the first list
  acted = true;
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
  if (cmd === "rename") {
    const s = find(list, rest[0]); if (!s) return die(`no tab matching "${rest[0]}". Run: tb.mjs list`);
    const name = rest.slice(1).join(" ");
    if (!name) return die('nothing to rename to. Usage: tb.mjs rename <tab> "<new name>"');
    ws.send(JSON.stringify({ type: "rename", id: s.id, name }));
    setTimeout(() => { console.log(`renamed "${s.name}" → "${name}"`); process.exit(0); }, 200);
    return;
  }
  if (cmd === "open") { // open <cwd> [name] — reuse a tab at that folder, else create one + run claude
    const cwd = rest[0];
    if (!cwd) return die('usage: tb.mjs open "<cwd>" ["<name>"]');
    const name = rest.slice(1).join(" ") || cwd.split(/[\\/]/).filter(Boolean).pop();
    const existing = list.find((s) => (s.cwd || "").toLowerCase() === cwd.toLowerCase());
    if (existing) {
      ws.send(JSON.stringify({ type: "focus", id: existing.id }));
      console.log("reused existing tab " + existing.id + " (" + existing.name + ")");
      return setTimeout(() => process.exit(0), 200);
    }
    ws.send(JSON.stringify({ type: "create", name, cwd })); // 'created' handler above runs claude
    return;
  }
  if (cmd === "kill") {
    const s = find(list, rest[0]); if (!s) return die(`no tab matching "${rest[0]}". Run: tb.mjs list`);
    ws.send(JSON.stringify({ type: "kill", id: s.id }));
    setTimeout(() => { console.log(`killed "${s.name}" (${s.id})`); process.exit(0); }, 200);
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
