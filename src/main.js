import "./style.css";
import {requireLogin} from "./firebase.js";
import {watchStored,getShipped,addBox,updateBox,deleteBox,runCleanup,watchLayout,saveLayout} from "./data.js";
import {toCsv} from "./csv.js";
import {RETENTION_DAYS} from "./retention.js";

import {DEFAULT_LAYOUT,KINDS,LEVELS as LVL,normalize,clone,isVert,isSpot,holdsMany,spots,byId,sideName,aisleLabels,boxPoint,placeAt as placeOn,areaName,bounds,makeItem,boxesOn,turn,MIN} from "./layout.js";

const SHAPES=["square","circle","triangle","tall box","hexagon","diamond"],SHAPE_NAME={square:"Pallet",circle:"Un-palletized",triangle:"Needs attention","tall box":"Oversize",hexagon:"Box",diamond:"Stock items"};
// The floor plan. Starts as the built-in layout and is replaced by the saved one (meta/layout) when it loads.
let L=normalize(DEFAULT_LAYOUT),layoutDoc=null,layoutRev=0;
// While someone edits the layout: their working copy, the version they started from, undo steps and the selected item.
let edit=null,frozenView=null;
const cur=()=>edit?edit.L:L;
let items=[],sel=null,view="list",draft=null,placing=null,col=null,shelfSel=null;
// Stored boxes arrive live. Shipped boxes are fetched only when asked for (shipped list, month filter, report).
let live=[],shipLoaded=false,shipLoading=false;const shipMap=new Map();
function rebuild(){items=[...live.filter(i=>!shipMap.has(i.id)),...shipMap.values()].filter(i=>i.spot||typeof i.x==="number")}
function refresh(){
 if(edit){drawMap();return}
 if(sel&&!items.some(i=>i.id===sel)){sel=null;if(view==="detail")view="list"}
 if(view!=="form")render();else drawMap();
 if(document.body.classList.contains("rpt-open")&&$("rp-body"))drawReport();
}
async function ensureShipped(force){
 if(!col||shipLoading||(shipLoaded&&!force))return;
 shipLoading=true;if(force&&document.body.classList.contains("rpt-open")&&$("rp-body"))drawReport();
 try{const l=await getShipped();if(force)shipMap.clear();l.forEach(b=>shipMap.set(b.id,b));shipLoaded=true;rebuild()}
 catch(e){toast("Couldn't load shipped boxes: "+(e&&e.message?e.message:"try again."))}
 finally{shipLoading=false;refresh()}
}
const dueDate=iso=>{const t=Date.parse(iso);return Number.isFinite(t)?new Date(t+RETENTION_DAYS*86400000).toLocaleDateString():""};
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const cap=s=>s?s[0].toUpperCase()+s.slice(1):"";

const at=it=>boxPoint(it,cur());
function where(it){
 if(!it.spot)return areaName(it,cur());
 const s=byId(cur(),it.spot);
 if(!s||!isSpot(s))return "Not on the map (its rack or shelf was removed)";
 if(s.kind==="stage")return s.name;
 return [s.kind==="shelf"?s.name:sideName(s,it.side),cap(it.level||"")+" level"].join(", ");
}
function shape(sh,x,y,k){
 if(sh==="circle")return `<circle class="b" cx="${x}" cy="${y}" r="${k}"/>`;
 if(sh==="triangle")return `<polygon class="b" points="${x},${y-k-1} ${x+k+2},${y+k} ${x-k-2},${y+k}"/>`;
 if(sh==="tall box")return `<rect class="b" x="${x-k*.75}" y="${y-k*1.7}" width="${k*1.5}" height="${k*3.4}" rx="2"/>`;
 if(sh==="diamond")return `<polygon class="b" points="${x},${y-k-3} ${x+k+3},${y} ${x},${y+k+3} ${x-k-3},${y}"/>`;
 if(sh==="hexagon")return `<polygon class="b" points="${[0,1,2,3,4,5].map(i=>{const a=Math.PI/3*i;return (x+(k+2)*Math.cos(a)).toFixed(1)+","+(y+(k+2)*Math.sin(a)).toFixed(1)}).join(" ")}"/>`;
 return `<rect class="b" x="${x-k}" y="${y-k}" width="${k*2}" height="${k*2}" rx="2"/>`;
}
const txt=it=>[it.label,it.po,it.location,it.notes,SHAPE_NAME[it.shape],where(it)].join(" ").toLowerCase();
const terms=()=>$("q").value.toLowerCase().trim().split(/\s+/).filter(Boolean);
const hit=(it,t)=>t.length&&t.every(w=>txt(it).includes(w));
const shipped=it=>it.status==="shipped";
const pad=n=>String(n).padStart(2,"0");
const ym=iso=>{if(!iso)return"";const d=new Date(iso);return isNaN(d)?"":d.getFullYear()+"-"+pad(d.getMonth()+1)};
const ymd=iso=>{if(!iso)return"";const d=new Date(iso);return isNaN(d)?"":d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())};
const mOK=it=>{const v=$("mo").value;if(!v)return true;return $("mm").value==="shipped"?(shipped(it)&&ym(it.shippedAt)===v):ym(it.addedAt)===v};

// Draws one layout item. In edit mode every item is wrapped so it can be picked and dragged.
function itemSvg(p,shHit){
 const cx=p.x+p.w/2,cy=p.y+p.h/2,v=isVert(p);let s="";
 if(p.kind==="building")return `<rect class="wall" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>`;
 if(p.kind==="area")return p.fill?`<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="${esc(p.color)}"/>`:`<rect class="zone" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>`;
 if(p.kind==="dock")return `<rect class="dk" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>`;
 if(p.kind==="label"){const fs=Math.max(10,Math.min(28,Math.min(p.w,p.h)));return `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="transparent"/><text class="lbl" style="font-size:${fs}px" x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central"${v?` transform="rotate(90 ${cx} ${cy})"`:""}>${esc(p.name)}</text>`}
 if(p.kind==="rack"){
  const lines=[1,2].map(i=>v?`<line class="rk" style="stroke-width:2" x1="${p.x+i*p.w/3}" y1="${p.y}" x2="${p.x+i*p.w/3}" y2="${p.y+p.h}"/>`:`<line class="rk" style="stroke-width:2" x1="${p.x}" y1="${p.y+i*p.h/3}" x2="${p.x+p.w}" y2="${p.y+i*p.h/3}"/>`).join("");
  const cols=["B","M","T"].map((l,i)=>v?`<text class="cl" x="${p.x+(i+.5)*p.w/3}" y="${p.y+11}">${l}</text>`:`<text class="cl" x="${p.x+7}" y="${p.y+(i+.5)*p.h/3+3.5}">${l}</text>`).join("");
  return `<rect class="rk" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>${lines}${cols}`;
 }
 if(shHit.has(p.id))s+=`<rect class="ring hit" x="${p.x-6}" y="${p.y-6}" width="${p.w+12}" height="${p.h+12}"/>`;
 const dsp=edit?"":` data-sp="${esc(p.id)}"`;
 if(p.kind==="stage")return s+`<g${dsp} style="cursor:pointer"><rect class="stg" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/><text class="st" style="fill:var(--dock)" x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central"${v?` transform="rotate(-90 ${cx} ${cy})"`:""}>${esc(p.name)}</text></g>`;
 s+=`<rect class="sh"${dsp} x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>`;
 if(!v||p.h<p.w*1.5)return s+`<text class="st" x="${cx}" y="${p.y+p.h+14}" text-anchor="middle">${esc(p.name)}</text>`;
 const lx=p.ls==="e"?p.x+p.w+10:p.x-4;
 return s+`<text class="st" transform="rotate(${p.ls==="e"?90:-90} ${lx} ${cy})" x="${lx}" y="${cy}" text-anchor="middle">${esc(p.name)}</text>`;
}
// Back to front: walls, areas, loading zones, labels, shelves and stage zones, racks.
const LAYER=["building","area","dock","label","shelf","stage","rack"];
function drawMap(){
 const t=terms(),lv=$("lv").value,M=cur();
 const vb=frozenView||bounds(M);$("map").setAttribute("viewBox",`${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
 const shHit=new Set();if(!edit)items.forEach(i=>{if(shipped(i))return;const q=byId(M,i.spot);if(q&&holdsMany(q)&&((hit(i,t)&&mOK(i))||i.id===sel))shHit.add(q.id)});
 let s="";
 for(const k of LAYER){
  for(const p of M.items.filter(i=>i.kind===k)){
   const body=itemSvg(p,shHit);
   s+=edit?`<g class="li${edit.sel===p.id?" on":""}" data-lid="${esc(p.id)}">${body}</g>`:body;
  }
  if(k==="area")M.items.filter(i=>i.kind==="area").forEach(z=>s+=`<text class="${z.fill?"tl":"zt"}" x="${z.x+z.lx*z.w}" y="${z.y+z.ly*z.h}" text-anchor="middle" dominant-baseline="central">${esc(z.name)}</text>`);
 }
 aisleLabels(M).forEach(a=>s+=`<text class="al" x="${a.x}" y="${a.y}" text-anchor="middle">${esc(a.text)}</text>`);
 items.filter(i=>!shipped(i)).forEach(it=>{
  const q=at(it);if(!q||q.shelf)return;const h=!edit&&hit(it,t),lok=lv==="all"||it.level===lv;
  const mo=mOK(it),dim=edit||(t.length&&!h)||!lok||!mo;
  s+=`<g class="box${dim?" dim":""}" data-id="${esc(it.id)}"${edit?"":` tabindex="0" role="button" aria-label="${esc(it.label)}, ${esc(where(it))}"`}>`;
  if(h&&lok&&mo)s+=`<circle class="ring hit" cx="${q.x}" cy="${q.y}" r="${q.k+12}"/>`;
  if(it.id===sel&&!edit)s+=`<circle class="ring sel" cx="${q.x}" cy="${q.y}" r="${q.k+11}" stroke-dasharray="5 4"/>`;
  s+=`${shape(it.shape,q.x,q.y,q.k)}<title>${esc(it.label)}</title></g>`;
 });
 const e=edit&&byId(M,edit.sel);
 if(e){const hs=Math.max(10,vb.w/90);s+=`<rect class="lsel" x="${e.x-3}" y="${e.y-3}" width="${e.w+6}" height="${e.h+6}"/><rect class="hdl" data-h="1" x="${e.x+e.w-hs/2}" y="${e.y+e.h-hs/2}" width="${hs}" height="${hs}"><title>Drag to resize</title></rect>`}
 $("map").innerHTML=s;
 const seen={};M.items.forEach(z=>{if(z.kind==="area"&&z.fill)seen[z.name]=z.color});
 $("legend").innerHTML=Object.entries(seen).map(([n,c])=>`<span><i style="background:${esc(c)}"></i>${esc(n)}</span>`).join("")+`<span class="mute">Shapes:</span>${SHAPES.map(x=>`<span><svg width="18" height="18" viewBox="-12 -12 24 24" style="width:18px;height:18px;flex:none" fill="var(--box)" stroke="var(--boxline)" stroke-width="1.5" aria-hidden="true">${shape(x,0,0,7)}</svg>${SHAPE_NAME[x]}</span>`).join("")}<span><i style="background:var(--field);border:2px solid var(--dock)"></i>Stage zones</span><span><i style="background:var(--rack)"></i>Big racks (columns: bottom, middle, top)</span><span><i style="background:var(--shelf)"></i>Shelves</span><span class="mute">Boxes on shelves and in stage zones aren't drawn. Click one to see its boxes.</span>`;
}

function rowsHtml(l){return l.map(i=>`<button class="row" data-id="${esc(i.id)}">${esc(i.label)}${shipped(i)?" (shipped)":""}<small>${esc([i.po?"PO "+i.po:"",i.location,shipped(i)?"Last: "+(i.lastWhere||""):where(i)].filter(Boolean).join(" · "))}</small></button>`).join("")}
let who="";try{who=localStorage.getItem("wm_name")||""}catch(e){}
function setWho(n){who=n;try{localStorage.setItem("wm_name",n)}catch(e){}}
function askName(cb,why="so you can move this box"){
 const b=$("banner");b.hidden=false;
 b.innerHTML=`<label style="display:flex;gap:8px;align-items:center;margin:0;flex-wrap:wrap">Please enter your name ${esc(why)} <input id="nm" value="${esc(who)}" maxlength="60" style="width:160px;padding:5px;border:2px solid #1c2428;background:#fff;color:#1c2428"></label><span><button id="ng">Continue</button> <button id="nc">Cancel</button></span>`;
 const go=()=>{const v=$("nm").value.trim();if(!v){$("nm").focus();return}setWho(v);b.hidden=true;cb(v)};
 $("ng").onclick=go;$("nm").onkeydown=e=>{if(e.key==="Enter")go()};$("nc").onclick=()=>{b.hidden=true};$("nm").focus();
}
function ask(msg,yes){const b=$("banner");b.hidden=false;b.innerHTML=`<span>${esc(msg)}</span><span><button id="cy">Yes</button> <button id="cn">Cancel</button></span>`;$("cy").onclick=()=>{b.hidden=true;yes()};$("cn").onclick=()=>{b.hidden=true}}
function panel(){
 if(edit){layoutPanel();return}
 const p=$("panel"),t=terms();
  if(view==="form"){
  const d=draft;
  p.innerHTML=`<h2>${d.id?"Edit box":"Add a box"}</h2>
  <form id="f"><label for="fl">Job</label><input id="fl" required maxlength="80" value="${esc(d.label)}" placeholder="e.g. Job 4412">
  <label for="fp">PO</label><input id="fp" maxlength="60" value="${esc(d.po)}">
  <label for="fc">Location (city)</label><input id="fc" maxlength="80" value="${esc(d.location)}" placeholder="e.g. Phoenix"><p class="hint">Where the box is going, broadly. No street addresses or customer names.</p>
  <label for="fv">Level</label><select id="fv">${["top","middle","bottom"].map(x=>`<option value="${x}"${x===d.level?" selected":""}>${cap(x)}</option>`).join("")}</select>
  <p class="hint">Clicking inside a rack column sets this automatically.</p><label for="fs">Shape on map</label><select id="fs">${SHAPES.map(x=>`<option value="${x}"${x===d.shape?" selected":""}>${SHAPE_NAME[x]} (${x})</option>`).join("")}</select>
  <label for="fn">Notes</label><textarea id="fn" rows="3">${esc(d.notes)}</textarea><p class="hint">Don't enter customer names or street addresses.</p>
  <label for="fk">Link to this box's row in the inventory log</label><input id="fk" type="url" value="${esc(d.link)}" placeholder="https://docs.google.com/spreadsheets/..."><p class="hint">In Google Sheets, right-click the row's cell and choose Get link to this cell. Only people with sheet access can open it.</p>
  ${d.id?"":`<label for="fm">Your name</label><input id="fm" required maxlength="60" value="${esc(who)}">`}<div class="acts"><button class="pri" type="submit">${d.id?"Save changes":"Save, then place on map"}</button><button type="button" id="cx">Cancel</button></div></form>`;
  $("f").onsubmit=e=>{e.preventDefault();
   Object.assign(d,{label:$("fl").value.trim(),po:$("fp").value.trim(),location:$("fc").value.trim(),level:$("fv").value,shape:$("fs").value,notes:$("fn").value.trim(),link:$("fk").value.trim()});
   if(!d.id){d.movedBy=$("fm").value.trim();setWho(d.movedBy)}
   if(d.id){write(()=>col.doc(d.id).update({label:d.label,po:d.po,location:d.location,level:d.level,shape:d.shape,notes:d.notes,link:d.link,updatedAt:new Date().toISOString()}),"Saved");view="detail"}
   else{startPlacing({data:d});view="list"}
   render()};
  $("cx").onclick=()=>{view=d.id?"detail":"list";render()};
  return;
 }
 if(view==="shelf"){
  const sh=byId(L,shelfSel),l=items.filter(i=>i.spot===shelfSel&&!shipped(i));
  p.innerHTML=`<button id="bk">Back to list</button><h2 style="margin-top:12px">${esc(sh?sh.name:"Shelf")}</h2><p class="mute">${l.length} box${l.length===1?"":"es"} here. Boxes here aren't drawn on the map.</p>`+rowsHtml(l);
  $("bk").onclick=()=>{view="list";render()};
  p.querySelectorAll(".row").forEach(b=>b.onclick=()=>pick(b.dataset.id));return;
 }
 const it=items.find(i=>i.id===sel);
 if(view==="detail"&&it){
  const ok=/^https:\/\/docs\.google\.com\//i.test(it.link||""),sp=shipped(it);
  p.innerHTML=`<button id="bk">Back to list</button><h2 style="margin-top:12px">${esc(it.label)}</h2>
  <div class="loc">${sp?`Shipped ${it.shippedAt?new Date(it.shippedAt).toLocaleDateString():""}. Last spot: ${esc(it.lastWhere||where(it))}`:esc(where(it))}</div>
  <dl><dt>PO</dt><dd>${esc(it.po)||'<span class="mute">Not set</span>'}</dd>
  <dt>Location (city)</dt><dd>${esc(it.location)||'<span class="mute">Not set</span>'}</dd>
  <dt>Type</dt><dd>${esc(SHAPE_NAME[it.shape]||"Not set")}</dd>
  <dt>Notes</dt><dd>${esc(it.notes)||'<span class="mute">None</span>'}</dd>
  <dt>Inventory log</dt><dd>${ok?`<a href="${esc(it.link)}" target="_blank" rel="noopener noreferrer">Open this box's row</a>`:'<span class="mute">No link</span>'}</dd>
  <dt>Added</dt><dd>${it.addedAt?new Date(it.addedAt).toLocaleDateString():"Not recorded"}</dd>
  <dt>Last moved by</dt><dd>${esc(it.movedBy)||"Not recorded"}${it.movedAt?`, ${new Date(it.movedAt).toLocaleString()}`:""}</dd></dl>
  ${sp&&it.shippedAt?`<p class="hint">This record is deleted automatically on ${esc(dueDate(it.shippedAt))}.</p>`:""}
  <div class="acts">${sp?`<button class="pri" id="rs">Restore to map</button>`:`<button class="pri" id="mv">Move box</button><button id="sp">Mark shipped</button>`}<button id="ed">Edit info</button><button class="warn" id="rm">Remove box</button></div>`;
  $("bk").onclick=()=>{view="list";sel=null;render()};
  if(sp)$("rs").onclick=()=>askName(n=>{const now=new Date().toISOString();write(async()=>{await col.doc(it.id).update({status:"stored",shippedAt:"",movedBy:n,movedAt:now,updatedAt:now});shipMap.delete(it.id);rebuild();refresh()},"Restored. Now place it on the map.");startPlacing({id:it.id,by:n})});
  else{$("mv").onclick=()=>askName(n=>startPlacing({id:it.id,by:n}));
   $("sp").onclick=()=>askName(n=>{const now=new Date().toISOString();const upd={status:"shipped",shippedAt:now,lastWhere:where(it),movedBy:n,movedAt:now,updatedAt:now};
    shipMap.set(it.id,{...it,...upd});rebuild();render();
    write(()=>updateBox(it.id,upd),"Marked shipped").then(ok=>{if(!ok){shipMap.delete(it.id);rebuild();refresh()}})})}
  $("ed").onclick=()=>{draft={...it};view="form";render()};
  $("rm").onclick=()=>ask(`Remove "${it.label}" completely? Use Mark shipped if it just left.`,()=>{write(()=>col.doc(it.id).delete(),"Removed");sel=null;view="list";render()});
  return;
 }
 const mon=$("mo").value,wantSh=$("sh").checked||mon,all=wantSh?items:items.filter(i=>!shipped(i));
 const list=[...all].sort((a,b)=>String(a.label).localeCompare(String(b.label))).filter(i=>(!t.length||hit(i,t))&&mOK(i));
 let h=`<h2>${t.length||mon?`${list.length} match${list.length===1?"":"es"}`:`All boxes (${all.length})`}</h2>`;
 if(mon&&$("mm").value==="added"&&items.some(i=>!i.addedAt))h+=`<p class="hint">Boxes entered before the added date was recorded have no date and are not counted here.</p>`;
 if(wantSh&&shipLoading)h+=`<p class="hint">Loading shipped boxes...</p>`;
 if(!items.length)h+=`<p class="mute">No boxes on the map yet. Use Add box, fill in the job, then click where it sits.</p>`;
 else if(!list.length)h+=`<p class="mute">Nothing matches. Try part of the job, PO or location, or clear the month filter.</p>`;
 h+=rowsHtml(list);
 p.innerHTML=h;
 p.querySelectorAll(".row").forEach(b=>b.onclick=()=>pick(b.dataset.id));
}
function pick(id){sel=id;view="detail";render()}
function startPlacing(pl){
 placing=pl;
 const nm=pl.data?pl.data.label:(items.find(i=>i.id===pl.id)||{}).label;
 const b=$("banner");b.hidden=false;
 b.innerHTML=`<span>Click where "${esc(nm)}" is: inside a rack column, beside a rack, on a shelf or stage zone, or on the floor.</span><button id="pc">Cancel</button>`;
 $("pc").onclick=stopPlacing;$("mapwrap").classList.add("placing");
}
function stopPlacing(){placing=null;$("banner").hidden=true;$("mapwrap").classList.remove("placing")}
const placeAt=(p,lvl)=>placeOn(p,lvl,L);
function svgPt(e){const m=$("map").getScreenCTM().inverse(),q=new DOMPoint(e.clientX,e.clientY).matrixTransform(m);return{x:q.x,y:q.y}}
async function write(fn,msg){try{if(!col)throw 0;await fn();toast(msg);return true}catch(e){toast("Couldn't save: "+(e&&e.message?e.message:"you may have view-only access."));return false}}
let tt;function toast(m){const t=$("toast");t.textContent=m;t.hidden=false;clearTimeout(tt);tt=setTimeout(()=>t.hidden=true,2800)}


function openReport(){
 let w=document.getElementById("reportwrap");
 if(!w){w=document.createElement("div");w.id="reportwrap";w.setAttribute("role","dialog");w.setAttribute("aria-label","Shipped report");document.body.append(w)}
 w.hidden=false;document.body.classList.add("rpt-open");
 w.innerHTML=`<div class="rp-bar noprint"><h2>Shipped report</h2>
  <label for="rp-job">Job<input id="rp-job" type="search"></label>
  <label for="rp-po">PO<input id="rp-po" type="search"></label>
  <label for="rp-from">Shipped from<input id="rp-from" type="date"></label>
  <label for="rp-to">Shipped to<input id="rp-to" type="date"></label>
  <button type="button" class="pri" id="rp-print">Print or save as PDF</button><button type="button" id="rp-close">Close</button></div><div id="rp-body"></div>`;
 ["rp-job","rp-po","rp-from","rp-to"].forEach(id=>$(id).oninput=drawReport);
 $("rp-print").onclick=()=>window.print();$("rp-close").onclick=closeReport;
 ensureShipped(true);drawReport();$("rp-job").focus();
}
function closeReport(){const w=document.getElementById("reportwrap");if(w)w.hidden=true;document.body.classList.remove("rpt-open")}
function drawReport(){
 const j=$("rp-job").value.toLowerCase().trim(),po=$("rp-po").value.toLowerCase().trim(),from=$("rp-from").value,to=$("rp-to").value;
 const rows=items.filter(i=>shipped(i)&&(!j||String(i.label||"").toLowerCase().includes(j))&&(!po||String(i.po||"").toLowerCase().includes(po))&&(!from||ymd(i.shippedAt)>=from)&&(!to||ymd(i.shippedAt)<=to))
  .sort((a,b)=>String(b.shippedAt||"").localeCompare(String(a.shippedAt||"")));
 const fs=[j?`Job contains "${$("rp-job").value.trim()}"`:"",po?`PO contains "${$("rp-po").value.trim()}"`:"",from?`from ${from}`:"",to?`to ${to}`:""].filter(Boolean).join(", ")||"All shipped boxes";
 const d=iso=>iso?new Date(iso).toLocaleDateString():"";
 $("rp-body").innerHTML=`<h1 class="rp-title">Shipped report</h1><p class="rp-sub">${esc(fs)} · ${rows.length} box${rows.length===1?"":"es"} · Printed ${new Date().toLocaleDateString()} · Shipped records are kept ${RETENTION_DAYS} days</p>`+
  (shipLoading?`<p>Loading shipped boxes...</p>`:rows.length?`<table class="rp-table"><thead><tr><th>Job</th><th>PO</th><th>Location (city)</th><th>Added</th><th>Shipped</th><th>Last spot</th><th>Shipped by</th></tr></thead><tbody>${rows.map(i=>`<tr><td>${esc(i.label)}</td><td>${esc(i.po)}</td><td>${esc(i.location)}</td><td>${esc(d(i.addedAt))}</td><td>${esc(d(i.shippedAt))}</td><td>${esc(i.lastWhere)}</td><td>${esc(i.movedBy)}</td></tr>`).join("")}</tbody></table>`:`<p>No shipped boxes match these filters.</p>`);
}
document.addEventListener("keydown",e=>{if(e.key!=="Escape")return;if(document.body.classList.contains("rpt-open"))closeReport()});

const map=$("map");
function commit(pl,loc){
 const{ask,...L}=loc,now=new Date().toISOString();stopPlacing();
 if(pl.data){write(async()=>{const ref=await col.add({...pl.data,...L,status:"stored",addedAt:now,movedAt:now,updatedAt:now});sel=ref.id;view="detail";render()},"Box added")}
 else write(()=>col.doc(pl.id).update({...L,movedBy:pl.by,movedAt:now,updatedAt:now}),"Box moved");
}
map.addEventListener("click",e=>{
 if(edit)return;
 if(placing){
  if(placing.asking)return;
  const pl=placing,lvl=pl.data?pl.data.level:((items.find(i=>i.id===pl.id)||{}).level||"middle");
  const loc=placeAt(svgPt(e),lvl);
  if(loc.ask){
   pl.asking=true;const sp=byId(L,loc.spot);
   $("banner").innerHTML=`<span>Which side of the rack?</span><span>`+Object.entries(sp.sides).map(([k,v])=>`<button data-k="${k}">${esc(v)}</button>`).join(" ")+` <button id="pc">Cancel</button></span>`;
   $("banner").querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>{loc.side=b.dataset.k;commit(pl,loc)});
   $("pc").onclick=stopPlacing;return;
  }
  commit(pl,loc);return;
 }
 const g=e.target.closest(".box");if(g){pick(g.dataset.id);return}
 const z=e.target.closest("[data-sp]");
 if(z&&holdsMany(byId(L,z.dataset.sp)||{})){shelfSel=z.dataset.sp;view="shelf";sel=null;render()}
});
map.addEventListener("keydown",e=>{const g=e.target.closest(".box");if(g&&(e.key==="Enter"||e.key===" ")){e.preventDefault();pick(g.dataset.id)}});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&placing)stopPlacing()});
$("q").addEventListener("input",()=>{if(view!=="form"){view="list";sel=null}render()});
$("lv").onchange=render;
$("sh").onchange=()=>{if($("sh").checked)ensureShipped();render()};
$("mo").onchange=$("mm").onchange=()=>{if(view!=="form"){view="list";sel=null}if($("mo").value)ensureShipped();render()};
$("rpt").onclick=openReport;
$("csv").onclick=()=>{
 const rows=live.filter(i=>!shipped(i)).sort((a,b)=>String(a.label).localeCompare(String(b.label))).map(i=>[i.label,i.po,i.location,where(i),SHAPE_NAME[i.shape]||"",i.notes,ymd(i.addedAt),i.movedBy,i.movedAt?ymd(i.movedAt)+" "+pad(new Date(i.movedAt).getHours())+":"+pad(new Date(i.movedAt).getMinutes()):"",i.link]);
 if(!rows.length){toast("No boxes to export yet.");return}
 const csv=toCsv(["Job","PO","Location (city)","Position","Type","Notes","Added","Last moved by","Last moved","Inventory log link"],rows);
 const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"})),a=document.createElement("a");
 a.href=url;a.download="warehouse-"+ymd(new Date().toISOString())+".csv";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
 toast(`Exported ${rows.length} box${rows.length===1?"":"es"}.`);
};
$("add").onclick=()=>{if(edit)return;draft={label:"",po:"",location:"",level:"middle",shape:"square",notes:"",link:""};view="form";render()};
// ---------- Layout editor ----------
// Anyone on the allowed list can rearrange the floor plan. Changes stay on their screen until they press
// Save layout; then everyone sees them. Boxes on racks and shelves move with them.
const SNAP=2,snap=v=>Math.round(v/SNAP)*SNAP;
const sideWords=r=>isVert(r)?["left","right"]:["top","bottom"];
function startEdit(by){
 stopPlacing();sel=null;
 edit={L:clone(L),baseRev:layoutRev,by,sel:null,undo:[],dirty:false};
 document.body.classList.add("editing");$("editbar").hidden=false;$("mapwrap").querySelector(".bar").hidden=true;
 render();$("ed-save").focus();
}
function endEdit(){
 edit=null;frozenView=null;document.body.classList.remove("editing");$("editbar").hidden=true;$("mapwrap").querySelector(".bar").hidden=false;$("banner").hidden=true;view="list";render();
}
function snapshot(){edit.undo.push(clone(edit.L));if(edit.undo.length>60)edit.undo.shift();edit.dirty=true;$("ed-undo").disabled=false}
function undo(){if(!edit||!edit.undo.length)return;edit.L=edit.undo.pop();if(edit.sel&&!byId(edit.L,edit.sel))edit.sel=null;$("ed-undo").disabled=!edit.undo.length;render()}
function selectItem(id){edit.sel=id;render()}
// Boxes that would end up off the map with this layout (their rack or shelf is gone).
const orphans=M=>live.filter(b=>!shipped(b)&&b.spot&&!isSpot(byId(M,b.spot)||{}));
async function saveEdit(force){
 const lost=orphans(edit.L);
 if(lost.length&&!force&&!edit.okLost){ask(`${lost.length} box${lost.length===1?" is":"es are"} on a rack or shelf this layout removes, so ${lost.length===1?"it":"they"} would show as "Not on the map". Save anyway?`,()=>{edit.okLost=true;saveEdit(false)});return}
 const btn=$("ed-save");btn.disabled=true;
 try{await saveLayout(edit.L.items,edit.baseRev,edit.by,force);toast("Layout saved. Everyone now sees it.");endEdit()}
 catch(e){
  btn.disabled=false;
  if(e&&e.code==="layout/conflict"){
   const b=$("banner");b.hidden=false;
   b.innerHTML=`<span>Someone else saved a layout change while you were editing.</span><span><button id="cf-mine">Save mine over theirs</button> <button id="cf-theirs">Discard mine, show theirs</button></span>`;
   $("cf-mine").onclick=()=>{b.hidden=true;saveEdit(true)};$("cf-theirs").onclick=()=>{b.hidden=true;endEdit()};
  }else toast("Couldn't save the layout: "+(e&&e.message?e.message:"you may have view-only access."));
 }
}
function cancelEdit(){if(edit.dirty)ask("Throw away your layout changes?",endEdit);else endEdit()}
function addItem(kind){
 const M=edit.L,b=bounds(M),c={x:b.x+b.w/2,y:b.y+b.h/2},it=makeItem(kind,M,c);
 it.x=snap(it.x-it.w/2);it.y=snap(it.y-it.h/2);
 snapshot();M.items.push(it);edit.sel=it.id;render();
 toast(`${KINDS[kind]} added in the middle of the map. Drag it into place.`);
}
function removeItem(it){
 const n=boxesOn(it.id,live).length;
 if(n){toast(`${it.name} still has ${n} box${n===1?"":"es"}. Move ${n===1?"it":"them"} first, then delete it.`);return}
 ask(`Delete ${it.name} from the map?`,()=>{snapshot();edit.L.items=edit.L.items.filter(i=>i!==it);edit.sel=null;render()});
}
function changeItem(fn){const it=byId(edit.L,edit.sel);if(!it)return;snapshot();fn(it);drawMap();syncFields()}
function syncFields(){const it=edit&&byId(edit.L,edit.sel);if(!it)return;["x","y","w","h"].forEach(k=>{const f=$("le-"+k);if(f&&document.activeElement!==f)f.value=Math.round(it[k])})}

function layoutPanel(){
 const p=$("panel"),M=edit.L,it=byId(M,edit.sel);
 if(!it){
  const groups=["rack","shelf","stage","area","dock","label","building"].map(k=>[k,M.items.filter(i=>i.kind===k)]).filter(g=>g[1].length);
  p.innerHTML=`<h2>Edit layout</h2>
  <p>Click anything on the map to select it, then drag it to move it. Drag the yellow square to resize. Arrow keys nudge the selected item (hold Shift for bigger steps).</p>
  <p class="hint">Boxes on racks, shelves and stage zones move with them. Nobody else sees your changes until you press Save layout.</p>
  ${groups.map(([k,l])=>`<h3>${esc(k==="building"?"Walls":KINDS[k]+(l.length>1?(k==="shelf"?"ves":"s"):""))}</h3>${l.map(i=>`<button class="row" data-lid="${esc(i.id)}">${esc(i.name)}${i.kind==="rack"?`<small>${esc(Object.values(i.sides).join(" · "))}</small>`:""}</button>`).join("")}`).join("")}
  <h3>Earlier versions</h3>
  ${layoutDoc&&layoutDoc.prev&&layoutDoc.prev.items&&layoutDoc.prev.items.length?`<button id="le-prev">Load the layout from before the last save</button><p class="hint">Saved by ${esc(layoutDoc.prev.updatedBy||"someone")}${layoutDoc.prev.updatedAt?" on "+new Date(layoutDoc.prev.updatedAt).toLocaleString():""}. Press Save layout to keep it.</p>`:`<p class="hint">No earlier saved layout yet.</p>`}
  <button id="le-orig">Load the original map</button><p class="hint">The layout the app first shipped with. Press Save layout to keep it.</p>`;
  p.querySelectorAll("[data-lid]").forEach(b=>b.onclick=()=>selectItem(b.dataset.lid));
  if($("le-prev"))$("le-prev").onclick=()=>{snapshot();edit.L=normalize({items:layoutDoc.prev.items});edit.sel=null;render();toast("Earlier layout loaded. Save layout to keep it.")};
  $("le-orig").onclick=()=>{snapshot();edit.L=normalize(DEFAULT_LAYOUT);edit.sel=null;render();toast("Original map loaded. Save layout to keep it.")};
  return;
 }
 const n=it.kind==="rack"||holdsMany(it)?boxesOn(it.id,live).length:0,sw=it.kind==="rack"?sideWords(it):null;
 const numF=(k,l)=>`<label for="le-${k}">${l}<input id="le-${k}" type="number" step="1" value="${Math.round(it[k])}"></label>`;
 p.innerHTML=`<button id="le-back">Back to all items</button><h2 style="margin-top:12px">${esc(it.name)}</h2>
 <p class="mute">${esc(it.kind==="building"?"The outer walls":KINDS[it.kind])}${n?` · ${n} box${n===1?"":"es"} here`:""}</p>
 <label for="le-name">${it.kind==="label"?"Text":"Name"}</label><input id="le-name" maxlength="60" value="${esc(it.name)}">
 ${it.kind==="rack"?`<label for="le-sw">Aisle on the ${sw[0]} side</label><input id="le-sw" maxlength="60" value="${esc(it.sides.w||"")}">
 <label for="le-se">Aisle on the ${sw[1]} side</label><input id="le-se" maxlength="60" value="${esc(it.sides.e||"")}"><p class="hint">Leave one empty if that side is against a wall.</p>`:""}
 ${it.kind==="shelf"&&isVert(it)?`<label for="le-ls">Name shown on</label><select id="le-ls"><option value="w"${it.ls!=="e"?" selected":""}>Left side</option><option value="e"${it.ls==="e"?" selected":""}>Right side</option></select>`:""}
 ${it.kind==="area"?`<label for="le-col">Color</label><input id="le-col" type="color" value="${esc(it.color)}">
 <label class="chk"><input id="le-fill" type="checkbox"${it.fill?" checked":""}> Filled (a tenant's space)</label><p class="hint">Unfilled areas are drawn as an outline, like Office space.</p>
 <label for="le-lx">Name position, left to right</label><input id="le-lx" type="range" min="0" max="100" value="${Math.round(it.lx*100)}">
 <label for="le-ly">Name position, top to bottom</label><input id="le-ly" type="range" min="0" max="100" value="${Math.round(it.ly*100)}">`:""}
 <div class="grid4">${numF("x","Left")}${numF("y","Top")}${numF("w","Width")}${numF("h","Height")}</div>
 <div class="acts">${["rack","shelf","stage","dock","label"].includes(it.kind)?`<button id="le-turn">Turn 90°</button>`:""}
 ${it.kind!=="building"?`<button id="le-dup">Duplicate</button>`:""}
 ${it.kind==="area"?`<button id="le-front">Bring to front</button><button id="le-backz">Send to back</button>`:""}
 ${it.kind!=="building"?`<button class="warn" id="le-del">Delete</button>`:""}</div>
 ${it.kind==="rack"&&n?`<p class="hint">Turning a rack keeps its boxes at the same spot along it and on the same level.</p>`:""}`;
 $("le-back").onclick=()=>{edit.sel=null;render()};
 const on=(id,fn,ev="change")=>{const f=$(id);if(f)f.addEventListener(ev,()=>changeItem(x=>fn(x,f)))};
 on("le-name",(x,f)=>{x.name=f.value.trim()||KINDS[x.kind];$("panel").querySelector("h2").textContent=x.name});
 on("le-sw",(x,f)=>{setSide(x,"w",f.value)});on("le-se",(x,f)=>{setSide(x,"e",f.value)});
 on("le-ls",(x,f)=>{x.ls=f.value});
 on("le-col",(x,f)=>{x.color=f.value});on("le-fill",(x,f)=>{x.fill=f.checked});
 on("le-lx",(x,f)=>{x.lx=f.value/100});on("le-ly",(x,f)=>{x.ly=f.value/100});
 ["x","y","w","h"].forEach(k=>on("le-"+k,(x,f)=>{const v=Number(f.value);if(Number.isFinite(v))x[k]=k==="w"||k==="h"?Math.max(x.kind==="dock"?3:MIN,v):v}));
 if($("le-turn"))$("le-turn").onclick=()=>{snapshot();Object.assign(it,turn(it));render()};
 if($("le-dup"))$("le-dup").onclick=()=>{const c=makeItem(it.kind,edit.L);const d={...clone(it),id:c.id,name:it.kind==="label"||it.kind==="dock"||it.kind==="area"?it.name:c.name,x:it.x+20,y:it.y+20};snapshot();edit.L.items.push(d);edit.sel=d.id;render()};
 if($("le-front"))$("le-front").onclick=()=>{snapshot();edit.L.items=edit.L.items.filter(i=>i!==it).concat(it);drawMap()};
 if($("le-backz"))$("le-backz").onclick=()=>{snapshot();const r=edit.L.items.filter(i=>i!==it);r.splice(1,0,it);edit.L.items=r;drawMap()};
 if($("le-del"))$("le-del").onclick=()=>removeItem(it);
}
function setSide(r,k,v){
 v=v.trim();
 if(v)r.sides[k]=v;else delete r.sides[k];
 if(!r.sides.w&&!r.sides.e){r.sides[k]="Aisle";toast("A rack needs at least one aisle name.")}
}

// Dragging on the map: press on an item to select and move it, or on the yellow square to resize it.
let drag=null;
map.addEventListener("pointerdown",e=>{
 if(!edit||e.button>0)return;
 const h=e.target.closest(".hdl"),g=e.target.closest("[data-lid]");
 const id=h?edit.sel:g&&g.dataset.lid;if(!id)return;
 const it=byId(edit.L,id),p=svgPt(e);
 e.preventDefault();map.setPointerCapture(e.pointerId);
 frozenView=bounds(edit.L);
 drag={id,mode:h?"size":"move",p,orig:{...it},before:clone(edit.L),moved:false};
 if(edit.sel!==id){edit.sel=id;render()}
});
map.addEventListener("pointermove",e=>{
 if(!drag)return;
 const it=byId(edit.L,drag.id),p=svgPt(e),dx=p.x-drag.p.x,dy=p.y-drag.p.y,o=drag.orig;
 if(!drag.moved&&Math.hypot(dx,dy)<2)return;drag.moved=true;
 const lo=it.kind==="dock"?3:MIN;
 if(drag.mode==="move"){it.x=snap(o.x+dx);it.y=snap(o.y+dy)}
 else{it.w=Math.max(lo,snap(o.w+dx));it.h=Math.max(lo,snap(o.h+dy))}
 drawMap();syncFields();
});
function endDrag(){
 if(!drag)return;
 if(drag.moved){edit.undo.push(drag.before);edit.dirty=true;$("ed-undo").disabled=false}
 drag=null;frozenView=null;drawMap();
}
map.addEventListener("pointerup",endDrag);map.addEventListener("pointercancel",endDrag);
document.addEventListener("keydown",e=>{
 if(!edit)return;
 const typing=/^(INPUT|SELECT|TEXTAREA)$/.test((e.target&&e.target.tagName)||"");
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"&&!typing){e.preventDefault();undo();return}
 if(typing)return;
 if(e.key==="Escape"&&edit.sel&&$("banner").hidden){edit.sel=null;render();return}
 const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
 if(!d||!edit.sel)return;
 e.preventDefault();const k=e.shiftKey?10:1;
 changeItem(it=>{it.x+=d[0]*k;it.y+=d[1]*k});
});
window.addEventListener("beforeunload",e=>{if(edit&&edit.dirty){e.preventDefault();e.returnValue=""}});
$("editlayout").onclick=()=>{if(!col){toast("Sign in first to change the layout.");return}askName(n=>startEdit(n),"to change the layout")};
$("ed-save").onclick=()=>saveEdit(false);$("ed-cancel").onclick=cancelEdit;$("ed-undo").onclick=undo;
$("editbar").querySelectorAll("[data-add]").forEach(b=>b.onclick=()=>addItem(b.dataset.add));

function render(){drawMap();panel()}

render();
requireLogin().then(()=>{
 col={
  add:async d=>({id:await addBox(d)}),
  doc:id=>({
   update:async d=>{await updateBox(id,d);const x=shipMap.get(id);if(x){shipMap.set(id,{...x,...d});rebuild();refresh()}},
   delete:async()=>{await deleteBox(id);shipMap.delete(id);rebuild();refresh()}
  })
 };
 watchStored(l=>{
  live=l;l.forEach(b=>shipMap.delete(b.id));rebuild();
  $("status").textContent="Shared with everyone who opens this page.";
  refresh();
 },()=>{$("status").textContent="Couldn't load boxes. Your Google account may not have access yet. Ask the admin to add it."});
 watchLayout(d=>{
  layoutDoc=d;L=normalize(d);layoutRev=d&&Number.isInteger(d.rev)?d.rev:0;
  if(!edit)refresh();
 },()=>{});
 runCleanup(RETENTION_DAYS).then(n=>{if(n){toast(`Removed ${n} shipped box${n===1?"":"es"} older than ${RETENTION_DAYS} days.`);if(shipLoaded)ensureShipped(true)}}).catch(()=>{});
});
