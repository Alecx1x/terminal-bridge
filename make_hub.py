# Generates the Claude Projects hub — a single self-contained HTML dashboard.
# Data source: projects_data.py (shared with make_projects_xlsx.py).
import json, os
from projects_data import PROJECTS, SECTIONS

DATA = {"projects": PROJECTS, "sections": [[t, f] for t, f in SECTIONS]}

HTML = r"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Claude Projects</title>
<link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' rx='22' fill='%231f2a44'/><text x='50' y='68' font-size='54' text-anchor='middle' fill='%237c9cff' font-family='Segoe UI,sans-serif' font-weight='700'>C</text></svg>">
<style>
  :root{
    --bg:#0e1018; --panel:#161a26; --panel2:#1d2233; --line:#2a3146;
    --text:#eef1fb; --dim:#aeb6cf; --muted:#7e88a6;
    --accent:#7c9cff; --green:#33b96a; --amber:#e8c46a; --gray:#8c988f;
    --red:#ff5d5d; --link:#8fb4ff;
  }
  *{box-sizing:border-box}
  html,body{margin:0;height:100%}
  body{background:var(--bg);color:var(--text);font:16px/1.6 "Segoe UI",Roboto,system-ui,sans-serif;}
  a{color:var(--link)}
  ::selection{background:#34406b}

  header{position:sticky;top:0;z-index:5;background:linear-gradient(180deg,#11141f,#0e1018);
    border-bottom:1px solid var(--line);padding:16px 24px;}
  .htop{display:flex;align-items:center;gap:16px;flex-wrap:wrap}
  .brand{display:flex;align-items:center;gap:12px;font-size:22px;font-weight:700;letter-spacing:.2px}
  .brand .logo{width:32px;height:32px;border-radius:9px;background:var(--accent);color:#0e1018;
    display:grid;place-items:center;font-weight:800;font-size:20px}
  .count{color:var(--muted);font-size:14px;font-weight:600}
  .grow{flex:1}
  #search{background:var(--panel2);border:1px solid var(--line);color:var(--text);border-radius:10px;
    padding:10px 14px;font-size:16px;min-width:240px;width:min(360px,46vw)}
  #search:focus{outline:none;border-color:var(--accent)}
  .toggle{display:flex;align-items:center;gap:8px;background:var(--panel2);border:1px solid var(--line);
    border-radius:10px;padding:9px 13px;cursor:pointer;user-select:none;font-size:14px;font-weight:600;color:var(--dim)}
  .toggle.on{border-color:var(--red);color:#ffd3d3;background:#2a1820}
  .toggle .pip{width:10px;height:10px;border-radius:50%;background:#444c66}
  .toggle.on .pip{background:var(--red)}
  .toggle.refresh{color:var(--accent);border-color:#33406b;font-weight:700}
  .toggle.refresh:hover{background:#1b2236;border-color:var(--accent);color:#cdd9ff}
  .toggle.refresh:active{transform:scale(.97)}
  .legend{color:var(--muted);font-size:12.5px;margin-top:8px}
  .legend b{color:var(--red)}

  main{padding:24px;max-width:1500px;margin:0 auto}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(330px,1fr));gap:16px}
  .card{background:var(--panel);border:1px solid var(--line);border-left:4px solid var(--accent);
    border-radius:14px;padding:16px 18px;cursor:pointer;transition:.12s;display:flex;flex-direction:column;gap:10px}
  .card:hover{transform:translateY(-2px);border-color:#3b456a;background:var(--panel2);box-shadow:0 8px 26px #0007}
  .crow{display:flex;align-items:flex-start;gap:10px}
  .cname{font-size:19px;font-weight:700;line-height:1.25}
  .ctab{font-size:12px;color:var(--muted);margin-top:2px}
  .pill{margin-left:auto;flex:none;font-size:11px;font-weight:800;letter-spacing:.6px;padding:4px 9px;border-radius:999px;white-space:nowrap}
  .pill.tunnel{background:#3a1620;color:var(--red);border:1px solid #5a2230}
  .meta{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px}
  .chip{background:var(--panel2);border:1px solid var(--line);border-radius:7px;padding:3px 9px;color:var(--dim);font-weight:600}
  .dot{display:inline-flex;align-items:center;gap:6px;color:var(--dim);font-weight:600}
  .dot i{width:9px;height:9px;border-radius:50%}
  .cmd{font-size:12px;font-weight:700;border-radius:7px;padding:3px 9px;border:1px solid}
  .cmd.yes{color:#8fdca8;border-color:#1f3a28;background:#142519}
  .cmd.no{color:#ffb3b3;border-color:#5a2230;background:#2a1820}
  .one{color:var(--dim);font-size:14px}
  .cfoot{margin-top:auto;display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px;padding-top:4px}
  .cfoot a{font-weight:600;text-decoration:none}
  .cfoot a:hover{text-decoration:underline}
  .nolink{color:var(--muted)}
  .open{margin-left:auto;color:var(--muted);font-size:12px}

  .openbtn{display:block;width:100%;text-align:center;text-decoration:none;font-weight:800;font-size:15.5px;
    padding:12px;border-radius:10px;margin-top:4px;border:1px solid;letter-spacing:.3px;font-family:inherit}
  button.openbtn{cursor:pointer}
  .openbtn.up{background:#143a24;color:#9bf0bd;border-color:#1f5a34}
  .openbtn.up:hover{background:#1a4d30}
  .openbtn.local{background:#15294a;color:#bcd3ff;border-color:#27406b}
  .openbtn.local:hover{background:#1c3358}
  .openbtn.warn{background:#3a2e12;color:#f0d79b;border-color:#5a4a1f}
  .openbtn.warn:hover{background:#4a3a18}
  .openbtn.down{background:#2a1820;color:#ff9b9b;border-color:#5a2230;cursor:not-allowed;opacity:.9}
  .linkstat{display:flex;align-items:center;gap:7px;font-size:12.5px;color:var(--muted);margin-top:9px}
  .linkstat i{width:9px;height:9px;border-radius:50%;flex:none}
  .linkstat .host{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .chg{color:var(--amber);font-weight:700;border:1px solid #5a4a1f;border-radius:6px;padding:1px 6px;font-size:11px;flex:none}
  .toggle.refresh.spin{opacity:.55}

  /* detail overlay */
  .scrim{position:fixed;inset:0;background:#0008;backdrop-filter:blur(2px);opacity:0;pointer-events:none;transition:.15s;z-index:10}
  .scrim.show{opacity:1;pointer-events:auto}
  .panel{position:fixed;top:0;right:0;height:100%;width:min(760px,96vw);background:var(--panel);
    border-left:1px solid var(--line);transform:translateX(100%);transition:.18s;z-index:11;
    display:flex;flex-direction:column}
  .panel.show{transform:none;box-shadow:-20px 0 60px #000a}
  .phead{padding:18px 22px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--panel2)}
  .phead h2{margin:0;font-size:24px}
  .phead .sub{color:var(--dim);font-size:14px;margin-top:4px}
  .pbadge{margin-top:10px;font-size:13px;font-weight:700;padding:7px 12px;border-radius:9px;display:inline-block}
  .pbadge.tun{background:#2a1820;color:var(--red);border:1px solid #5a2230}
  .pbadge.notun{background:#142519;color:#8fdca8;border:1px solid #1f3a28}
  .close{position:absolute;top:16px;right:18px;background:var(--panel);border:1px solid var(--line);
    color:var(--text);border-radius:8px;width:34px;height:34px;cursor:pointer;font-size:18px}
  .pbody{overflow:auto;padding:8px 22px 40px}
  .sec{margin-top:22px}
  .sec h3{font-size:13px;text-transform:uppercase;letter-spacing:1px;color:var(--accent);
    border-bottom:1px solid var(--line);padding-bottom:6px;margin:0 0 8px}
  .field{display:grid;grid-template-columns:160px 1fr;gap:14px;padding:7px 0;border-bottom:1px solid #20263a}
  .field:last-child{border-bottom:0}
  .flabel{color:var(--muted);font-size:13px;font-weight:600}
  .fval{font-size:14.5px;color:var(--text);white-space:pre-wrap;word-break:break-word}
  .fval.green{color:#8fdca8;font-weight:600}
  .fval.warn{color:var(--amber);font-weight:600}
  .fval.redv{color:var(--red);font-weight:600}
  .copy{margin-left:8px;font-size:11px;color:var(--muted);background:var(--panel2);border:1px solid var(--line);
    border-radius:6px;padding:1px 7px;cursor:pointer}
  .copy:hover{color:var(--text);border-color:var(--accent)}
  @media(max-width:560px){.field{grid-template-columns:1fr;gap:2px}.flabel{font-size:12px}}
  footer{color:var(--muted);font-size:12.5px;text-align:center;padding:30px 16px 50px}
</style>
</head>
<body>
<header>
  <div class="htop">
    <div class="brand"><span class="logo">C</span> Claude Projects <span class="count" id="count"></span></div>
    <div class="grow"></div>
    <input id="search" type="search" placeholder="Search projects, stacks, status…  ( / )" autocomplete="off">
    <div class="toggle" id="tunToggle"><span class="pip"></span> Tunnels only</div>
    <div class="toggle" id="cmdToggle"><span class="pip"></span> Missing CLAUDE.md</div>
    <button class="toggle refresh" id="refreshBtn" title="Reload the page to pull in the latest changes">⟳ Refresh</button>
  </div>
  <div class="legend">Click a card for full details. <b>TUNNEL</b> = reachable via a TEMPORARY Cloudflare quick-tunnel whose public URL changes every launch.</div>
</header>

<main><div class="grid" id="grid"></div></main>
<footer id="foot"></footer>

<div class="scrim" id="scrim"></div>
<aside class="panel" id="panel" aria-hidden="true"></aside>

<script id="data" type="application/json">__DATA__</script>
<script>
const DB = JSON.parse(document.getElementById("data").textContent);
const PROJECTS = DB.projects, SECTIONS = DB.sections;
const FIELD_LABELS = {}; SECTIONS.forEach(([t,fs])=>fs.forEach(([lab,key])=>FIELD_LABELS[key]=lab));

const ACCENT = {infrastructure:"#7c9cff",learning:"#33b96a",affiliate:"#2dd1c4",commerce:"#b98bff",
  toolkit:"#e8a4c0",media:"#ff6b9d",automation:"#e8a93c",static:"#8c988f"};
function accent(cat){cat=(cat||"").toLowerCase();for(const k in ACCENT)if(cat.includes(k))return ACCENT[k];return "#7c9cff";}
function statusKind(s){s=(s||"").toLowerCase();
  if(/partial|wip|blocked|inferred|scoping|capture built|in progress|on hold/.test(s))return "amber";
  if(/live|working|done|built|daily use|installed/.test(s))return "green";
  return "gray";}
const DOT = {green:"var(--green)",amber:"var(--amber)",gray:"var(--gray)"};
function esc(s){return String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
function linkify(s){return esc(s).replace(/(https?:\/\/[^\s)]+)/g,'<a href="$1" target="_blank" rel="noopener">$1</a>');}

const grid=document.getElementById("grid"), countEl=document.getElementById("count");
let q="", tunOnly=false, noCmdOnly=false;

function visible(){
  return PROJECTS.filter(p=>{
    if(tunOnly && !p.tunnel) return false;
    if(noCmdOnly && String(p.claudemd).startsWith("Yes")) return false;
    if(!q) return true;
    const hay=(p.name+" "+p.tab+" "+p.category+" "+p.status+" "+p.oneliner+" "+p.langs+" "+p.frameworks+" "+p.what).toLowerCase();
    return q.split(/\s+/).every(t=>hay.includes(t));
  });
}
function render(){
  const list=visible();
  countEl.textContent="· "+list.length+" of "+PROJECTS.length+(tunOnly?" (tunnels)":"");
  grid.innerHTML="";
  list.forEach(p=>{
    const k=statusKind(p.status);
    const card=document.createElement("div");
    card.className="card"; card.style.borderLeftColor=accent(p.category);
    card.innerHTML=`
      <div class="crow">
        <div><div class="cname">${esc(p.name)}</div><div class="ctab">tab: ${esc(p.tab)}</div></div>
        ${p.tunnel?'<span class="pill tunnel">● TUNNEL</span>':''}
      </div>
      <div class="meta">
        <span class="chip">${esc(p.category)}</span>
        <span class="dot"><i style="background:${DOT[k]}"></i>${esc(p.status)}</span>
        ${String(p.claudemd).startsWith("Yes")?'<span class="cmd yes">✓ CLAUDE.md</span>':'<span class="cmd no">✕ no CLAUDE.md</span>'}
      </div>
      <div class="one">${esc(p.oneliner)}</div>
      ${linkStat(p)}
      ${openButton(p)}
      <div class="cfoot"><span class="open">click card for full details →</span></div>`;
    card.querySelectorAll("[data-stop]").forEach(a=>a.addEventListener("click",e=>e.stopPropagation()));
    card.querySelectorAll("[data-open]").forEach(btn=>btn.addEventListener("click",e=>{e.stopPropagation();openLocal(btn.getAttribute("data-open"),btn);}));
    card.addEventListener("click",()=>openPanel(p));
    grid.appendChild(card);
  });
}
let LINKS={};                 // sheet -> {type,url,status,changed} from /api/links
let serverMode=(location.protocol.indexOf("http")===0);  // served by the local hub server (vs opened as a file)

function hostOf(u){try{return new URL(u).host+(new URL(u).pathname.replace(/\/$/,"")||"");}catch(e){return u||"";}}
function openInfo(p){
  const L=LINKS[p.sheet];
  if(L) return {type:L.type,url:L.url,status:L.status,changed:!!L.changed};
  // fallback (no server): use the static link baked into the data
  const m=(p.live||"").match(/https?:\/\/[^\s)]+/);
  const url=m?m[0]:null;
  return {type:p.tunnel?"tunnel":(url?"permanent":"local"),url,status:url?"unknown":(p.tunnel?"down":"local"),changed:false};
}
const LDOT={up:"var(--green)",unknown:"var(--green)",permanent:"var(--green)",appdown:"var(--amber)",
  offline:"var(--amber)",local:"var(--accent)",down:"var(--red)"};
const LTXT={up:"reachable",unknown:"link ready",appdown:"tunnel up · app not responding",
  offline:"not responding",local:"local file",down:"tunnel down — not running"};
function linkStat(p){
  const {url,status,changed}=openInfo(p);
  const dot=LDOT[status]||"var(--gray)";
  const host=url?hostOf(url):(LTXT[status]||status);
  return `<div class="linkstat"><i style="background:${dot}"></i>`+
         `<span class="host" title="${esc(url||'')}">${esc(url?host:host)}</span>`+
         `${changed?'<span class="chg">URL changed</span>':''}</div>`;
}
function openButton(p){
  const {type,url,status}=openInfo(p);
  const goHref=serverMode?("/go/"+encodeURIComponent(p.sheet)):(url||"#");
  if(type==="local"){
    if(serverMode) return `<button class="openbtn local" data-stop data-open="${esc(p.sheet)}">Open local ▶</button>`;
    if(url) return `<a class="openbtn local" href="${esc(url)}" target="_blank" rel="noopener" data-stop>Open local ▶</a>`;
    return `<a class="openbtn down" aria-disabled="true" data-stop onclick="return false">No local page</a>`;
  }
  if(status==="down"||!url)
    return `<a class="openbtn down" aria-disabled="true" data-stop onclick="return false">⚠ Tunnel down — start it</a>`;
  if(status==="appdown")
    return `<a class="openbtn warn" href="${esc(goHref)}" target="_blank" rel="noopener" data-stop>Open (app not responding) ▶</a>`;
  if(status==="offline")
    return `<a class="openbtn warn" href="${esc(goHref)}" target="_blank" rel="noopener" data-stop>Open (may be offline) ▶</a>`;
  return `<a class="openbtn up" href="${esc(goHref)}" target="_blank" rel="noopener" data-stop>Open ▶</a>`;
}
async function openLocal(sheet,btn){
  const old=btn.textContent; btn.textContent="Opening…";
  try{const r=await fetch("/open/"+encodeURIComponent(sheet));const j=await r.json();btn.textContent=j.ok?"Opened ✓":"Couldn't open";}
  catch(e){btn.textContent="Couldn't open";}
  setTimeout(()=>{btn.textContent=old;},1600);
}
async function refreshLinks(){
  const btn=document.getElementById("refreshBtn"); btn.classList.add("spin"); btn.textContent="⟳ Checking…";
  try{
    const r=await fetch("/api/links",{cache:"no-store"});
    if(r.ok){LINKS=await r.json(); serverMode=true;}
  }catch(e){ serverMode=false; }
  btn.classList.remove("spin"); btn.textContent="⟳ Refresh";
  render();
}

const VALUE_CLASS={claudemd:v=>String(v).startsWith("Yes")?"green":(v==="No"?"warn":"")};
const panel=document.getElementById("panel"), scrim=document.getElementById("scrim");
function openPanel(p){
  const tun=p.tunnel;
  let html=`<div class="phead">
      <button class="close" id="closeBtn" title="Close (Esc)">✕</button>
      <h2>${esc(p.name)}</h2>
      <div class="sub">${esc(p.category)} · tab: ${esc(p.tab)}</div>
      <div class="pbadge ${tun?'tun':'notun'}">${tun?'⚠ TUNNEL — temporary public URL (rotates every launch)':'No public tunnel — permanent host or local only'}</div>
    </div><div class="pbody">`;
  SECTIONS.forEach(([title,fields],i)=>{
    html+=`<div class="sec"><h3>${i+1} · ${esc(title)}</h3>`;
    fields.forEach(([lab,key])=>{
      let v=p[key]; if(v===undefined||v==="") v="—";
      let cls="fval"; const ck=VALUE_CLASS[key]; if(ck){const c=ck(v); if(c)cls+=" "+c;}
      if(key==="tunnel_detail"&&tun) cls+=" redv";
      const isFolder=(key==="folder");
      const copyBtn=isFolder?` <button class="copy" data-copy="${esc(String(v))}">copy</button>`:"";
      html+=`<div class="field"><div class="flabel">${esc(lab)}</div><div class="${cls}">${linkify(v)}${copyBtn}</div></div>`;
    });
    html+=`</div>`;
  });
  html+=`</div>`;
  panel.innerHTML=html;
  panel.classList.add("show"); scrim.classList.add("show"); panel.setAttribute("aria-hidden","false");
  document.getElementById("closeBtn").onclick=closePanel;
  panel.querySelectorAll("[data-copy]").forEach(b=>b.onclick=()=>copyText(b.getAttribute("data-copy"),b));
}
function closePanel(){panel.classList.remove("show");scrim.classList.remove("show");panel.setAttribute("aria-hidden","true");}
function copyText(t,btn){
  const done=()=>{const o=btn.textContent;btn.textContent="copied!";setTimeout(()=>btn.textContent=o,1200);};
  if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(done,()=>fallback());}
  else fallback();
  function fallback(){const ta=document.createElement("textarea");ta.value=t;document.body.appendChild(ta);ta.select();try{document.execCommand("copy");done();}catch(e){}document.body.removeChild(ta);}
}

document.getElementById("search").addEventListener("input",e=>{q=e.target.value.trim().toLowerCase();render();});
document.getElementById("tunToggle").addEventListener("click",e=>{tunOnly=!tunOnly;e.currentTarget.classList.toggle("on",tunOnly);render();});
document.getElementById("cmdToggle").addEventListener("click",e=>{noCmdOnly=!noCmdOnly;e.currentTarget.classList.toggle("on",noCmdOnly);render();});
document.getElementById("refreshBtn").addEventListener("click",refreshLinks);
scrim.addEventListener("click",closePanel);
document.addEventListener("keydown",e=>{
  if(e.key==="Escape")closePanel();
  if(e.key==="/"&&document.activeElement.id!=="search"){e.preventDefault();document.getElementById("search").focus();}
});
document.getElementById("foot").textContent=
  "Generated from projects_data.py via Terminal Bridge · "+PROJECTS.length+" projects · "+
  PROJECTS.filter(p=>p.tunnel).length+" on temporary tunnels";
render();
refreshLinks();   // pull live url/status from the local server on open
</script>
</body>
</html>
"""

out_dir = r"C:\Users\socia\projects-hub"
os.makedirs(out_dir, exist_ok=True)
path = os.path.join(out_dir, "Claude-Projects.html")
with open(path, "w", encoding="utf-8") as f:
    f.write(HTML.replace("__DATA__", json.dumps(DATA, ensure_ascii=False)))
print("wrote:", path)
