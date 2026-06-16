# Local server for the Claude Projects hub.
# Serves the generated dashboard AND resolves each project's CURRENT url live
# (tunnels rotate every launch), checks if it's reachable, and flags url changes.
# Launch: pythonw hub_server.py   (binds 127.0.0.1:7799; exits quietly if already running)
import http.server, json, os, re, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import unquote
from projects_data import PROJECTS

PORT = 7799
HUB_DIR = r"C:\Users\socia\projects-hub"
HTML = os.path.join(HUB_DIR, "Claude-Projects.html")
LAST = os.path.join(HUB_DIR, "last_urls.json")

# Where each project's CURRENT public/open url comes from.
LIVE = {
    "Terminal Bridge":  {"type": "tunnel", "file": r"C:\Users\socia\terminal-bridge\tunnel.log"},
    # Read the live URL straight from cloudflared's own log (most current), and
    # fall back to the watchdog's current-url.txt if the log isn't there yet.
    "FightSync":        {"type": "tunnel", "file": r"C:\Users\socia\fight-sync\tunnel.log",
                         "fallback": r"C:\Users\socia\fight-sync\current-url.txt"},
    "dropship-command": {"type": "tunnel", "file": r"C:\Users\socia\dropship-command\tunnel.log"},
    "Anpi":             {"type": "permanent", "url": "https://anpi-learning.pages.dev"},
    "AnpiesPicks":      {"type": "permanent", "url": "https://join.anpieo7.workers.dev"},
    "VN Studio":        {"type": "local", "url": "file:///C:/Users/socia/Downloads/vn-studio-hub.html",
                         "path": r"C:\Users\socia\Downloads\vn-studio-hub.html"},
    "RingsideVR":       {"type": "local", "url": "file:///C:/Users/socia/ringsidevr-automation/sample-site/index.html",
                         "path": r"C:\Users\socia\ringsidevr-automation\sample-site\index.html"},
    "anpi-sites":       {"type": "local", "url": "file:///C:/Users/socia/anpi-db-setup/index.html",
                         "path": r"C:\Users\socia\anpi-db-setup\index.html"},
}
TRY = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")


def read_tunnel_url(path):
    try:
        with open(path, "r", encoding="utf-8", errors="ignore") as f:
            found = TRY.findall(f.read())
        return found[-1] if found else None
    except OSError:
        return None


def resolve(sheet):
    cfg = LIVE.get(sheet, {"type": "none"})
    if cfg["type"] == "tunnel":
        url = read_tunnel_url(cfg["file"])
        if not url and cfg.get("fallback"):
            url = read_tunnel_url(cfg["fallback"])
        return "tunnel", url
    return cfg["type"], cfg.get("url")


def ping(url):
    """Return up / appdown / offline for an http(s) url."""
    try:
        req = urllib.request.Request(url, method="GET", headers={"User-Agent": "hub-check"})
        with urllib.request.urlopen(req, timeout=3) as r:
            code = r.status
    except urllib.error.HTTPError as e:
        code = e.code
    except Exception:
        return "offline"
    return "appdown" if code >= 500 else "up"


def _load_last():
    try:
        with open(LAST) as f:
            return json.load(f)
    except Exception:
        return {}


def _save_last(d):
    try:
        with open(LAST, "w") as f:
            json.dump(d, f)
    except Exception:
        pass


def build_links():
    last = _load_last()
    newlast = dict(last)

    def one(p):
        sheet = p["sheet"]
        typ, url = resolve(sheet)
        if typ == "local":
            status = "local"
        elif not url:
            status = "down"          # tunnel not running / no url found
        else:
            status = ping(url)
        changed = bool(url and typ == "tunnel" and last.get(sheet) and last.get(sheet) != url)
        if url and typ == "tunnel":
            newlast[sheet] = url
        return sheet, {"type": typ, "url": url, "status": status, "changed": changed}

    out = {}
    with ThreadPoolExecutor(max_workers=8) as ex:
        for sheet, info in ex.map(one, PROJECTS):
            out[sheet] = info
    _save_last(newlast)
    return out


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="text/html; charset=utf-8", headers=None):
        b = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(b)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path in ("/", "/index.html"):
            try:
                with open(HTML, "rb") as f:
                    self._send(200, f.read())
            except OSError:
                self._send(500, "Hub HTML not found - run make_hub.py")
        elif path == "/health":
            self._send(200, "ok", "text/plain")
        elif path == "/api/links":
            self._send(200, json.dumps(build_links()), "application/json")
        elif path.startswith("/open/"):
            sheet = unquote(path[len("/open/"):])
            cfg = LIVE.get(sheet, {})
            target = cfg.get("path")
            if cfg.get("type") == "local" and target and os.path.exists(target):
                try:
                    os.startfile(target)  # opens with the default handler (browser for .html)
                    self._send(200, json.dumps({"ok": True}), "application/json")
                except Exception as e:
                    self._send(200, json.dumps({"ok": False, "error": str(e)}), "application/json")
            else:
                self._send(200, json.dumps({"ok": False, "error": "not found", "target": target or ""}), "application/json")
        elif path.startswith("/go/"):
            sheet = unquote(path[len("/go/"):])
            typ, url = resolve(sheet)
            if url and typ != "local":
                self._send(302, "", headers={"Location": url})
            elif url:  # local file:// can't be a redirect target from http; show a link
                self._send(200, f'<meta charset=utf-8><body style="background:#0e1018;color:#eee;font:16px sans-serif;padding:40px">'
                                f'<p>This is a local page:</p><p><a style="color:#8fb4ff" href="{url}">{url}</a></p></body>')
            else:
                self._send(200, '<meta charset=utf-8><body style="background:#0e1018;color:#ffb3b3;font:16px sans-serif;padding:40px">'
                                '<h2>Tunnel is down</h2><p>No current URL found - start this project\'s <code>start-remote.bat</code>, '
                                'then click Refresh in the hub.</p></body>')
        else:
            self._send(404, "not found", "text/plain")


def main():
    try:
        srv = http.server.ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        return  # already running
    srv.serve_forever()


if __name__ == "__main__":
    main()
