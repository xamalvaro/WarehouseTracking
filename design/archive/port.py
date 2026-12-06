# ARCHIVED 2026-12-06 (ADR 0005). Kept for history only: it turned prototype-final.html into
# index.html, src/style.css and src/app.js on 2026-12-05. Those three files are now edited directly,
# so running this would overwrite real work. It stops here on purpose.
raise SystemExit("Archived: edit index.html, src/style.css and src/app.js directly (docs/adr/0005-app-code-source.md).")

"""Turns the Night shift prototype (proto.src.html) into the real app:
index.html (markup), src/style.css (styles) and src/app.js (behaviour, wired to Firestore through src/sync.js).
Every replacement must match exactly once, so a changed prototype fails loudly instead of silently."""
import re, sys
SP = '/tmp/claude-0/s/100881796292/scratchpad/'
REPO = '/home/user/WarehouseTracking/'
src = open(SP + 'proto.src.html').read()

def rep(s, old, new, count=1):
    n = s.count(old)
    if n != count:
        sys.exit(f'expected {count} match(es), found {n}: {old[:90]!r}')
    return s.replace(old, new)

def rex(s, pat, new):
    m = re.findall(pat, s, flags=re.S)
    if len(m) != 1:
        sys.exit(f'regex expected 1 match, found {len(m)}: {pat[:90]!r}')
    return re.sub(pat, lambda m: new.replace('\\1', m.group(1)) if m.re.groups else new, s, flags=re.S)

# ---------- split the prototype ----------
head_end = src.index('<style>')
css = src[head_end + len('<style>'):src.index('</style>')]
body = src[src.index('<body>') + len('<body>'):src.index('<script id="qrgen">')]
js_start = src.index('<script>\n"use strict";')
js = src[js_start + len('<script>\n'):src.rindex('</script>')]

# ---------- markup ----------
body = rep(body, '<span>GK Logistics · prototype with sample data</span>', '<span>GK Logistics</span>')
body = rep(body, '<button class="inhandpill" id="inhand" type="button"></button>',
           '<button class="netpill" id="net" type="button" hidden></button>\n <button class="inhandpill" id="inhand" type="button"></button>')
body = rex(body, r'\n <p class="note">Prototype\..*?</p>', '')
body = rex(body, r'\n <section class="sec" id="system">.*?\n </section>', '''
 <section class="sec" id="data">
  <h2>Data and account</h2>
  <div class="card datacard">
   <p id="who"></p>
   <p class="legend" id="syncNote"></p>
   <div class="btns">
    <button class="btn" id="csvBtn" type="button">Export to Excel (CSV)</button>
    <button class="btn" id="importBtn" type="button" hidden>Bring over boxes from the old map</button>
    <button class="btn" id="signOut" type="button">Sign out</button>
   </div>
   <p class="legend">The export holds every item in the warehouse right now (not shipped ones). Shipped items are deleted from the map 60 days after they ship. The file is a copy you keep, so it does not follow the 60-day delete.</p>
  </div>
 </section>''')
body = rex(body, r'\n  <details class="demo" id="demoBox">.*?</details>', '')
body = rep(body, 'In this preview you can tap a label to pretend you scanned it.',
           'No camera on this computer? Tap a label in the preview to use it as a scan.')
body = rep(body, 'In this preview the camera may be blocked: use <b>Type a code</b> or <b>Try sample labels</b> in the scanner instead.',
           'If the camera stays blocked, use <b>Type a code</b> in the scanner instead.')
body = rep(body, ' (In this preview, codes aren\'t links yet.)', '')
body = rep(body, 'so the map opens like an app.</li>', 'so the map opens like an app and works without signal.</li>')
body = rep(body, '<li>Optional: tap the <b>⋮</b> menu, then <b>Add to Home screen</b> (or <b>Install app</b>).</li>',
           '<li>Optional: tap the <b>⋮</b> menu, then <b>Install app</b> (or <b>Add to Home screen</b>), so the map opens like an app and works without signal.</li>')
body = rep(body, '<p class="tip">The map finds the exact spot inside that section by itself',
           '<p class="tip">No signal in that corner? Keep scanning. Moves are saved on the phone and sent as soon as it\'s back online; the top of the screen says how many are waiting.</p>\n   <p class="tip">The map finds the exact spot inside that section by itself')

head = '''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Warehouse map</title>
<meta name="description" content="GK Logistics warehouse map: racks, items and label scanning.">
<meta name="theme-color" content="#0e1320">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Warehouse map">
<script>try{if(localStorage.getItem("ns-text")==="big")document.documentElement.dataset.text="big"}catch(e){}</script>
<script>(function(){var t=null;try{t=localStorage.getItem("ns-theme")}catch(e){}var d=matchMedia("(prefers-color-scheme: light)").matches?"day":"night";var h=document.documentElement;h.dataset.pref=(t==="day"||t==="night")?t:"auto";h.dataset.theme=h.dataset.pref==="auto"?d:t})()</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Oxanium:wght@500;600;700&family=IBM+Plex+Sans:wght@400;500;600&display=swap">
</head>
<body class="locked">
<div class="gate" id="gate" role="dialog" aria-modal="true" aria-labelledby="gateTitle">
 <div class="gatebox">
  <b class="gatebrand">GK Logistics</b>
  <h1 id="gateTitle">Loading the map…</h1>
  <p id="gateMsg">One moment.</p>
  <div class="btns"><button class="btn go" id="gateBtn" type="button" hidden>Sign in with Google</button><button class="btn" id="gateOut" type="button" hidden>Use a different account</button></div>
 </div>
</div>
<noscript><p style="padding:20px">The warehouse map needs JavaScript turned on.</p></noscript>'''
html = head + body.rstrip() + '\n<script type="module" src="/src/main.js"></script>\n</body>\n</html>\n'
open(REPO + 'index.html', 'w').write(html)

# ---------- styles ----------
css += '''
/* ---- real app: sign-in gate, connection pill, data section ---- */
body.locked{overflow:hidden}
.gate{position:fixed;inset:0;z-index:80;display:grid;place-items:center;padding:20px;background:var(--bg)}
.gate[hidden]{display:none}
.gatebox{max-width:420px;width:100%;background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:22px 22px 18px;box-shadow:0 10px 30px rgba(0,0,0,.25)}
.gatebrand{font:700 14px Oxanium,sans-serif;color:var(--amberT);letter-spacing:.02em}
.gatebox h1{font:600 22px Oxanium,sans-serif;margin:6px 0 8px;color:var(--ink)}
.gatebox p{margin:0 0 14px;color:var(--mist)}
.netpill{border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:999px;padding:6px 12px;font:500 13px "IBM Plex Sans",sans-serif;white-space:nowrap;cursor:pointer;min-height:36px}
.netpill.off{border-color:var(--amber);color:var(--amberT)}
.netpill.err{border-color:var(--bad);color:var(--bad)}
.form .g2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.datacard p{margin:0 0 8px}
.labform label{min-width:0}
.labform select,.labform input{width:100%;min-width:0;text-overflow:ellipsis}
.updbar{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:60;border:1px solid var(--amber);background:var(--panel);color:var(--ink);border-radius:999px;padding:10px 18px;font:600 14px "IBM Plex Sans",sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.3);cursor:pointer}
'''
open(REPO + 'src/style.css', 'w').write(css)

# ---------- behaviour ----------
js = rep(js, '"use strict";\n/* ============ data ============ */\nconst LAYOUT=__LAYOUT__;',
 '''// The warehouse map. Started by main.js once someone on the allowed list is signed in.
// Shared data (items, racks, pick list, counts) lives in Firestore through sync.js;
// what's in your hand, Undo and an unfinished count stay on this device.
import qrcode from "qrcode-generator";
import {LAYOUT} from "./floorplan.js";
import * as Sync from "./sync.js";
import {codeFor,B32} from "./model.js";
import {toCsv} from "./csv.js";
/* ============ data ============ */
const ME=()=>Sync.me();''')
js = rex(js, r'// Demo only: Racks 4 and 5.*?\nObject\.assign\(BY\.R5,\{[^}]*\}\);\n', '')
js = rex(js, r'// Sample stock, generated the same way every time\..*?ITEMS\.forEach\(\(it,k\)=>it\.code=codeFor\(k\)\);\n\}\)\(\);\n', 'let ITEMS=[];\n')
js = rep(js, 'levels:[{id:"bottom",name:"Bottom",clear:90},{id:"middle",name:"Middle",clear:60},{id:"top",name:"Top",clear:75}]});\n',
 'levels:[{id:"bottom",name:"Bottom",clear:90},{id:"middle",name:"Middle",clear:60},{id:"top",name:"Top",clear:75}]});\nSync.setBaseRacks(RACKS);\n')
# place a new item: job number and PO come from the form
js = rep(js, '<h3>Add item here</h3><div class="form"><label>Type',
 '<h3>Add item here</h3><div class="form"><div class="g2"><label>Job number<input id="pJob" inputmode="numeric" autocomplete="off" maxlength="12" placeholder="4521" value="${esc(d.job||"")}"></label><label>PO (optional)<input id="pPO" autocomplete="off" maxlength="40" value="${esc(d.po||"")}"></label></div><label>Type')
js = rep(js, 'if(st.mode==="place"&&["pType","pL","pW","pH"].includes(e.target.id)){const d=st.draft;',
 'if(st.mode==="place"&&["pJob","pPO"].includes(e.target.id)){st.draft.job=$("#pJob").value;st.draft.po=$("#pPO").value;return}\n if(st.mode==="place"&&["pType","pL","pW","pH"].includes(e.target.id)){const d=st.draft;')
js = rep(js, ''' const it={id:"n"+Date.now(),job:"Job "+(nextJob++),po:"PO-new",...st.draft,rack:F.rack,side:F.side,level:q.lv.id,at:q.at,flag:false,by:"You",t:Date.now(),note:""};
 it.code=nextItemCode();ITEMS.push(it);st.dirty=true;saveDemo();''',
 ''' const job=String(st.draft.job||"").trim().replace(/^job\\s*/i,"");
 if(!/^\\d{1,8}$/.test(job)){const m=$("#msg");m.className="msg bad";m.textContent="Type the job number first (digits only), then click the spot.";const j=$("#pJob");if(j)j.focus();return}
 const it={type:st.draft.type,l:st.draft.l,w:st.draft.w,h:st.draft.h,id:Sync.newId(),job:"Job "+job,po:String(st.draft.po||"").trim().slice(0,40)||"None",rack:F.rack,side:F.side,level:q.lv.id,at:q.at,flag:false,by:ME(),t:Date.now(),note:"",addedAt:Date.now()};
 st.draft.job="";st.draft.po="";
 it.code=nextItemCode();ITEMS.push(it);st.dirty=true;persist();''')
js = rep(js, 'by:"You"', 'by:ME()', count=4)
js = rep(js, 'const it={id:"n"+Date.now(),code:SC.view.code,', 'const it={id:Sync.newId(),addedAt:Date.now(),code:SC.view.code,')
js = rep(js, 'SC.view={type:"info",text:`Linked label ${it.code.slice(2)} to ${it.job}.`};changed()});', 'SC.view={type:"info",text:`Linked label ${it.code.slice(2)} to ${it.job}. Now scan where it goes.`,undo:true};changed()});')
js = rep(js, 'Type the code or try a sample label.', 'Type the code instead.', count=2)
js = rep(js, 'v.type==="info")h+=`<div class="scard info pop"><p>${esc(v.text)}</p></div>`;', 'v.type==="info")h+=`<div class="scard info pop"><p>${esc(v.text)}</p>${v.undo?`<div class="btns"><button class="btn" type="button" data-sc="undo">Undo</button></div>`:""}</div>`;')
# codes and saving
js = rep(js, 'let SHIPPED=[],NEWBIES=[],LOG=[],SEQ={item:5000,blank:0};', 'let SHIPPED=[],NEWBIES=[],LOG=[];')
js = rep(js, 'function nextItemCode(){let c;do{c=codeFor(SEQ.item++)}while(byCode(c));return c}',
 '// New labels get numbers handed out by the database, so two phones never print the same code.\nfunction nextItemCode(){return Sync.takeCode(c=>!!byCode(c))}')
js = rex(js, r'// ---- saved demo data \(the real app keeps this in the database\) ----\n.*?location\.reload\(\)\}\);\n',
 '''// ---- saving ----
// Shared data goes to the database (sync.js sends only what changed). In hand, Undo and an
// unfinished count are kept on this device, for this person only.
const LOCAL_KEY="wm-local-v1";
function persist(){Sync.push({items:[...ITEMS,...NEWBIES,...SHIPPED],racks:RACKS,pl:PL,counts:COUNTS});saveLocal()}
function saveLocal(){try{localStorage.setItem(LOCAL_KEY,JSON.stringify({uid:Sync.uid(),log:LOG.slice(-40),carry:SC.carry,ct:CT}))}catch(e){}}
function loadLocal(){let d=null;try{d=JSON.parse(localStorage.getItem(LOCAL_KEY)||"null")}catch(e){}if(!d||d.uid!==Sync.uid())return;
 LOG=Array.isArray(d.log)?d.log:[];SC.carry=(d.carry||[]).filter(id=>findAny(id));CT=d.ct||null}

// ---- changes from the database: someone else's phone, or this one catching up after being offline ----
let started=false,remoteLater=false;
export function fromServer(d){
 if(d.items){const all=new Map([...ITEMS,...NEWBIES,...SHIPPED].map(i=>[i.id,i]));
  d.items.forEach((doc,id)=>{if(!doc){all.delete(id);return}const cur=all.get(id);
   if(cur){Object.keys(cur).forEach(k=>{if(k!=="id"&&!(k in doc))delete cur[k]});Object.assign(cur,doc)}else all.set(id,{...doc,id})});
  ITEMS=[];NEWBIES=[];SHIPPED=[];all.forEach(it=>(it.shippedAt?SHIPPED:!it.rack?NEWBIES:ITEMS).push(it))}
 if(d.racks)Object.entries(d.racks).forEach(([id,r])=>{if(RACKS[id]){RACKS[id].len=r.len;RACKS[id].levels=r.levels}});
 if(d.pl){PL.ids=d.pl.ids.slice();PL.picked=d.pl.picked.filter(id=>PL.ids.includes(id))}
 if(d.counts)COUNTS=d.counts;
 if(started)redrawRemote()}
const typing=el=>{const a=document.activeElement;return a&&el.contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)};
function redrawRemote(){st.dirty=true;
 if(drag&&drag.on){remoteLater=true;return}remoteLater=false;
 if(st.view==="av"){if(st.mode==="item"&&!ITEMS.some(i=>i.id===st.sel)){st.mode="info";st.sel=null}
  drawElev();if(!(st.mode==="place"||st.mode==="edit")||!typing($("#side")))renderSide()}
 else renderOverview();
 renderInHand();if(!$("#scan").hidden&&!typing($("#scanbox")))renderScan();if(!$("#res").hidden)showRes();renderLabels();
 if(!$("#count").hidden&&!typing($("#countbox")))renderCount();if(!$("#pick").hidden&&!typing($("#pickbox")))renderPick()}
''')
js = rep(js, 'saveDemo()', 'persist()', count=js.count('saveDemo()'))
# blank labels: numbers are reserved in the database when you print
js = rep(js, 'if(LB.what==="blank")return Array.from({length:Math.max(1,Math.min(300,LB.count|0))},(_,k)=>{const c=blankCode(SEQ.blank+k);',
 'if(LB.what==="blank"){const b0=BLANK_AT??Sync.blankNext();return Array.from({length:Math.max(1,Math.min(300,LB.count|0))},(_,k)=>{const c=codeFor(b0+k);')
js = rep(js, 'sub:"Scan to set up",sm:"Blank item label"}});', 'sub:"Scan to set up",sm:"Blank item label"}})}')
js = rep(js, 'const LB={what:"rack",', 'let BLANK_AT=null;\nconst LB={what:"rack",')
js = rep(js, '''$("#labPrint").addEventListener("click",()=>{const T=AVERY[LB.tpl],pg=pages();if(!pg.length)return;printNow(pg.map(p=>pageHtml(p,T,false)).join(""));
 if(LB.what==="blank"&&!LB.one){SEQ.blank+=labelList().length;persist();renderLabels();toast("Sent to the printer. If nothing opened, open this page in your browser to print.")}});''',
 '''$("#labPrint").addEventListener("click",async()=>{const T=AVERY[LB.tpl],blank=LB.what==="blank"&&!LB.one;
 // Blank labels: claim their numbers first, so nobody else prints the same ones.
 if(blank){const b=$("#labPrint");b.disabled=true;try{BLANK_AT=await Sync.reserveBlank(labelList().length)}catch(e){toast(e&&e.message?e.message:"Couldn't get label numbers. Try again.");return}finally{b.disabled=false}}
 const pg=pages();if(!pg.length)return;printNow(pg.map(p=>pageHtml(p,T,false)).join(""));
 if(blank){BLANK_AT=null;renderLabels();toast("Sent to the printer. If nothing opened, open this page in your browser to print.")}});''')
js = rep(js, '$("#pgwrap").innerHTML=pg.length?pageHtml(pg[LB.page],T,true):"";', '$("#pgwrap").innerHTML=pg.length?pageHtml(pg[LB.page],T,LB.what!=="blank"||!!LB.one):"";')
js = rep(js, 'aria-label="Pretend to scan ${esc(lab.big)} label"', 'aria-label="Use the ${esc(lab.big)} label as a scan"')
js = rep(js, 'handleCode(l.dataset.code,"demo")', 'handleCode(l.dataset.code,"preview")', count=2)
# no sample labels in the real scanner
js = rex(js, r'function demoLocs\(\)\{.*?\n(?=function renderDemo)', '')
js = rex(js, r'function renderDemo\(\)\{.*?\.join\(""\)\}\n', '')
js = rep(js, '$("#multi").checked=SC.multi;renderDemo();renderScan();', '$("#multi").checked=SC.multi;renderScan();')
js = rep(js, ' const d=t.closest("[data-demo]");if(d){handleCode(d.dataset.demo,"demo");return}\n', '')
# the QR reader for phones without a built-in one is loaded only when needed
js = rep(js, 'if(!Cam.det&&!window.jsQR){const sc=document.createElement("script");sc.textContent=$("#jsqrSrc").textContent;document.head.appendChild(sc)}',
 'if(!Cam.det&&!window.jsQR)import("jsqr").then(m=>{window.jsQR=m.default}).catch(()=>camNote("The code reader couldn\'t load. Check the connection, or type the code."));')
js = rep(js, 'r=jsQR(im.data,N,N,', 'r=window.jsQR(im.data,N,N,')
# keep history short enough for one database record
js = rep(js, 'function addHist(it,from,how){(it.hist=it.hist||[]).push({from,to:whereText(it),by:ME(),t:Date.now(),how})}',
 'function addHist(it,from,how){(it.hist=it.hist||[]).push({from,to:whereText(it),by:ME(),t:Date.now(),how});if(it.hist.length>HIST_MAX)it.hist.splice(0,it.hist.length-HIST_MAX)}\nconst HIST_MAX=50;')
# the design-system swatches are gone from the page
js = rex(js, r'\$\("#swatches"\)\.innerHTML=.*?\.join\(""\);\n', '')
# drags finish before remote changes are drawn
js = rep(js, 'function endDrag(e,drop){const d=drag;', 'function endDrag(e,drop){try{endDrag0(e,drop)}finally{if(remoteLater&&!drag)redrawRemote()}}\nfunction endDrag0(e,drop){const d=drag;')
# startup
js = rex(js, r'\nloadDemo\(\);renderInHand\(\);\n(new IntersectionObserver.*?\);)\nrenderOverview\(\);fromLink\(\);\n$',
 r'''
// ---- data and account section ----
function csvExport(){const rows=[...ITEMS,...NEWBIES].map(it=>{const F=it.rack?faceOfItem(it):null,lv=it.rack?levelOf(it):null;
  return [it.job,it.po,it.code,typeName(it),`${it.l} x ${it.w} x ${it.h}`,F?FACES[F].letter:"",lv?lv.name:"",it.rack?secOf(it):"",whereText(it),needsAttn(it)?"Yes":"",it.note||"",it.by||"",it.t?new Date(it.t).toLocaleString():"",it.addedAt?new Date(it.addedAt).toLocaleDateString():""]});
 const csv=toCsv(["Job","PO","Label","Type","Size (in)","Aisle","Level","Section","Where","Needs attention","Notes","Last moved by","Last moved","Added"],rows);
 const a=document.createElement("a"),d=new Date(),p=n=>String(n).padStart(2,"0");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));
 a.download=`warehouse-${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}.csv`;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},1000)}
$("#csvBtn").addEventListener("click",csvExport);
$("#signOut").addEventListener("click",()=>Sync.signOutNow());
$("#importBtn").addEventListener("click",async()=>{const b=$("#importBtn");if(!confirm(`Copy ${b.dataset.n||"the"} boxes from the old map into this one? The old map's data is left as it was.`))return;
 b.disabled=true;try{const r=await Sync.importOld({racks:RACKS,faces:FACES,sec:SEC});b.hidden=true;toast(`Brought over ${plural(r.placed,"box","boxes")} onto racks${r.waiting?`, and ${r.waiting} waiting for a spot (Scan shows them as new)`:""}.`)}
 catch(e){toast(e&&e.message?e.message:"Couldn't copy the old boxes. Try again.")}finally{b.disabled=false}});
export function showImport(n){const b=$("#importBtn");b.hidden=!n;b.dataset.n=n||"";b.textContent=`Bring over ${plural(n,"box","boxes")} from the old map`}
export const _peek=id=>JSON.parse(JSON.stringify(findAny(id)||null));
export function account(name){$("#who").textContent=`Signed in as ${name}.`}
export function start(){loadLocal();renderInHand();
\1
renderOverview();started=true;fromLink()}
''')
open(REPO + 'src/app.js', 'w').write(js)
print('ok', len(html), len(css), len(js))

import os
if os.environ.get('NOSPEED'): sys.exit(0)
# ================= speed: draw only the visible part of a rack, and pre-draw on press =================
js = open(REPO + 'src/app.js').read()
js = rep(js, ' for(let d=120;d<r.len;d+=240){const x=g.padL+d*g.s;s+=`<ellipse class="e-glow" cx="${x}" cy="8" rx="${150*g.s}" ry="${g.floorY*.95}" fill="url(#lamp)"/><rect class="e-fix" x="${x-16}" y="2" width="32" height="5" rx="2"/>`}',
 ' s+=`<g id="winA">${lampSvg(r,g,win)}</g>`;')
js = rex(js, r'\n r\.levels\.forEach\(\(l,i\)=>\{s\+=`<g class="lvl".*?\n( s\+=`<g id="ghost")',
 '\n s+=`<g id="winB">${itemSvg(f,g,win)}</g>`;\n\\1')
js = rep(js, 'function elevSvg(f){const F=FACES[f],r=RACKS[F.rack],g=geo(r),flip=F.side==="e";',
 '''// ---- drawing only what's near the screen ----
// A rack side can hold a few hundred items. Only the part within about one screen of what you see is drawn;
// more is drawn as you scroll (ensureWin). Lamps are big blurred shapes, so they follow the same rule.
const WIN={f:null,x0:0,x1:0};
let WANT=null,PREP=null,DV=0,LASTCW=0;
const scW=()=>{const w=$("#scroller").clientWidth;if(w)LASTCW=w;return w||LASTCW||Math.max(240,innerWidth-(PHONE.matches?90:420))};
function winAround(left){const cw=scW(),m=Math.max(360,cw*.75);return{x0:left-m,x1:left+cw+m}}
function lampSvg(r,g,win){let s="";for(let d=120;d<r.len;d+=240){const x=g.padL+d*g.s,rx=150*g.s;if(x+rx<win.x0||x-rx>win.x1)continue;
 s+=`<ellipse class="e-glow" cx="${x}" cy="8" rx="${rx}" ry="${g.floorY*.95}" fill="url(#lamp)"/><rect class="e-fix" x="${x-16}" y="2" width="32" height="5" rx="2"/>`}return s}
function itemOne(f,it,i,l,g){const p=problems(it),cls=[it.id===st.sel?"sel":"",it.id===st.found?"found":"",filtering()&&matchF(it)?"match":""].filter(Boolean).join(" ");
 return drawItem(it,xOf(f,it,g),g.base[i],g.s,{probs:p,limitY:it.h>l.clear?g.lim[i]:null,cls})}
const inWin=(win,x,w)=>x+w>=win.x0&&x<=win.x1;
function gapSvg(f,g,win){const F=FACES[f],r=RACKS[F.rack];let s="";
 if(spaceOn())r.levels.forEach((l,i)=>gapsOn(f,l.id).forEach(([a,b])=>{const d=F.side==="w"?a:r.len-b,x=g.padL+d*g.s,w=(b-a)*g.s,y=g.lim[i]+4,h=g.base[i]-g.lim[i]-4;if(!inWin(win,x,w))return;
  s+=`<g class="gap" pointer-events="none"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="4"/>${w>70?`<text x="${(x+w/2).toFixed(1)}" y="${(g.base[i]-10).toFixed(1)}" text-anchor="middle">${b-a} in free</text>`:""}</g>`}));
 return s}
function itemSvg(f,g,win){const r=RACKS[FACES[f].rack];let s="";
 r.levels.forEach((l,i)=>{s+=`<g class="lvl" data-level="${l.id}">`+onFace(f,l.id).filter(it=>it.id===st.sel||inWin(win,xOf(f,it,g),along(it)*g.s)).map(it=>itemOne(f,it,i,l,g)).join("")+`</g>`});
 return s+`<g class="gaps">${gapSvg(f,g,win)}</g>`}
// Draws more of the rack as you scroll near the edge of what's drawn: only the new strip is added,
// and items far behind are removed, so each step is small.
function ensureWin(){if(st.view!=="av"||!st.face||(drag&&drag.on))return;const sc=$("#scroller"),l=sc.scrollLeft,cw=sc.clientWidth,pad=cw*.5;
 if(WIN.f===st.face&&l-pad>=WIN.x0&&l+cw+pad<=WIN.x1)return;
 const A=$("#winA"),B=$("#winB");if(!A||!B)return;const f=st.face,win=winAround(l),r=RACKS[FACES[f].rack],g=geo(r);
 r.levels.forEach((lv,i)=>{const grp=B.querySelector(`.lvl[data-level="${lv.id}"]`);if(!grp)return;const have=new Set();
  for(const el of [...grp.children]){const b=(el.dataset.b||"").split(",").map(Number);if(el.dataset.id!==st.sel&&!inWin(win,b[0],b[2]))el.remove();else have.add(el.dataset.id)}
  const add=onFace(f,lv.id).filter(it=>!have.has(it.id)&&inWin(win,xOf(f,it,g),along(it)*g.s)).map(it=>itemOne(f,it,i,lv,g)).join("");
  if(add)grp.insertAdjacentHTML("beforeend",add)});
 const gp=B.querySelector(".gaps");if(gp&&spaceOn())gp.innerHTML=gapSvg(f,g,win);
 A.innerHTML=lampSvg(r,g,win);Object.assign(WIN,{f},win)}
// Where the view starts when you walk in: at the front (dock end), or centred on a found item.
function itemLeft(f,id){const it=findAny(id);if(!it||!it.rack||it.rack!==FACES[f].rack)return null;const g=geo(RACKS[FACES[f].rack]);return xOf(f,it,g)+along(it)*g.s/2-scW()/2}
function aimAt(f,found){const g=geo(RACKS[FACES[f].rack]),cw=scW(),max=Math.max(0,g.W-cw),l=found?itemLeft(f,found):null;return Math.max(0,Math.min(max,l!=null?l:FACES[f].side==="w"?max:0))}
// Pre-draw on press: the rack is drawn while your finger or mouse button is still down, so the walk-in starts at once.
const verKey=()=>[DV,st.sel,st.found,st.mode,[...st.filters].join(","),scale(),svgCls()].join("|");
function prep(f){if(!FACES[f]||st.view!=="ov"||st.busy)return;const left=aimAt(f,null),win=winAround(left);
 $("#scroller").innerHTML=elevSvg(f,win);PREP={f,ver:verKey(),win}}
let prepT=0,prepAt=null;
document.addEventListener("pointerdown",e=>{const t=e.target.closest&&e.target.closest("[data-face]");if(!t||st.view!=="ov"||st.busy||e.button>0)return;
 prepAt={x:e.clientX,y:e.clientY};clearTimeout(prepT);prepT=setTimeout(()=>{if(prepAt)prep(t.dataset.face)},e.pointerType==="mouse"?0:40)},{capture:true,passive:true});
document.addEventListener("pointermove",e=>{if(prepAt&&Math.hypot(e.clientX-prepAt.x,e.clientY-prepAt.y)>8){prepAt=null;clearTimeout(prepT)}},{passive:true});
document.addEventListener("pointercancel",()=>{prepAt=null;clearTimeout(prepT)},{passive:true});
function elevSvg(f,win){const F=FACES[f],r=RACKS[F.rack],g=geo(r),flip=F.side==="e";''')
js = rep(js, 'function drawElev(){const sc=$("#scroller"),keep=sc.scrollLeft;sc.innerHTML=elevSvg(st.face);',
 '''function drawElev(){const sc=$("#scroller"),f=st.face,keep=WANT!=null?WANT:sc.scrollLeft,cw=scW();WANT=null;
 if(PREP&&PREP.f===f&&PREP.ver===verKey()&&PREP.win.x0<=keep&&keep+cw<=PREP.win.x1&&sc.querySelector("#winB"))Object.assign(WIN,{f},PREP.win);
 else{const win=winAround(keep);sc.innerHTML=elevSvg(f,win);Object.assign(WIN,{f},win)}PREP=null;''')
js = rep(js, 'renderAisle();if(opt.found)scrollToItem(opt.found);else scrollToFront();',
 'WANT=aimAt(f,opt.found);renderAisle();if(opt.found)scrollToItem(opt.found);else scrollToFront();', count=2)
js = rep(js, 'function scrollToItem(id,smooth){const sc=$("#scroller"),el=sc.querySelector(`.it[data-id="${id}"]`);if(!el)return;const bb=el.getBBox();sc.scrollTo({left:bb.x+bb.width/2-sc.clientWidth/2,',
 'function scrollToItem(id,smooth){const sc=$("#scroller"),l=itemLeft(st.face,id);if(l==null)return;sc.scrollTo({left:l,')
js = rep(js, 'requestAnimationFrame(()=>{winQ=false;syncWin()})', 'requestAnimationFrame(()=>{winQ=false;syncWin();ensureWin()})')
js = rep(js, 'function changed(){st.dirty=true;', 'function changed(){st.dirty=true;DV++;')
js = rep(js, 'function redrawRemote(){st.dirty=true;', 'function redrawRemote(){st.dirty=true;DV++;')
js = rep(js, 'function endDrag(e,drop){try{endDrag0(e,drop)}finally{if(remoteLater&&!drag)redrawRemote()}}',
 'function endDrag(e,drop){try{endDrag0(e,drop)}finally{if(remoteLater&&!drag)redrawRemote();else ensureWin()}}')
open(REPO + 'src/app.js', 'w').write(js)
print('speed ok')
