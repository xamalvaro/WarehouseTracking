import "./style.css";
import {requireLogin} from "./firebase.js";
import {watchStored,getShipped,addBox,updateBox,deleteBox,runCleanup} from "./data.js";
import {toCsv} from "./csv.js";
import {RETENTION_DAYS} from "./retention.js";

const RACKS=[
{id:"R1",name:"",x:82,y:57,w:48,h:310,v:1,sides:{e:"Aisle A"}},
{id:"R2",name:"",x:214,y:57,w:46,h:260,v:1,sides:{w:"Aisle B",e:"Aisle C"}},
{id:"R3",name:"",x:340,y:58,w:46,h:258,v:1,sides:{w:"Aisle D",e:"Aisle E"}},
{id:"R4",name:"",x:803,y:135,w:48,h:182,v:1,sides:{w:"Aisle F",e:"Aisle G"}},
{id:"R5",name:"",x:966,y:132,w:58,h:184,v:1,sides:{w:"Aisle H"}}];
const DEFSH=[{id:"S1",name:"Shelf 1",x:153,y:437,w:68,h:14},{id:"S2",name:"Shelf 2",x:215,y:334,w:42,h:12},{id:"S3",name:"Shelf 3",x:340,y:334,w:45,h:12},{id:"S5",name:"Shelf 5",x:311,y:432,w:68,h:14},{id:"TS",name:"Shelf 4",x:697,y:453,w:16,h:170,ls:"e"},{id:"SZ1",name:"Stage zone 1",x:430,y:318,w:212,h:28,stage:1},{id:"SZ2",name:"Stage zone 2",x:666,y:451,w:31,h:172,stage:1}];
const shelves=DEFSH;
const SP=()=>RACKS.concat(shelves.map(s=>({...s,v:s.h>s.w?1:0,sides:{c:1}})));
const AISLES=[["A",103,377],["B",204,326],["C",265,327],["D",335,327],["E",393,327],["F",790,327],["G",862,327],["H",958,327]];
const DEF=[{id:"t1",name:"JK",color:"#3d49cc",x:430,y:55,w:286,h:263,lx:627},{id:"t3",name:"24hrOffice",color:"#00a2e8",x:430,y:55,w:107,h:131},{id:"t2a",name:"HumRo",color:"#ff7f27",x:430,y:186,w:107,h:132},{id:"t2b",name:"HumRo",color:"#ff7f27",x:427,y:451,w:239,h:172}];
const OFFICE={x:82,y:455,w:345,h:168},TRUCK={x:718,y:452,w:310,h:175};
const SHAPES=["square","circle","triangle","tall box","hexagon","diamond"],SHAPE_NAME={square:"Pallet",circle:"Un-palletized",triangle:"Needs attention","tall box":"Oversize",hexagon:"Box",diamond:"Stock items"},LVL=["bottom","middle","top"];
const spaces=DEF;
let items=[],sel=null,view="list",draft=null,placing=null,col=null,shelfSel=null;
// Stored boxes arrive live. Shipped boxes are fetched only when asked for (shipped list, month filter, report).
let live=[],shipLoaded=false,shipLoading=false;const shipMap=new Map();
function rebuild(){items=[...live.filter(i=>!shipMap.has(i.id)),...shipMap.values()].filter(i=>i.spot||typeof i.x==="number")}
function refresh(){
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
const inR=(p,r)=>p.x>=r.x&&p.x<=r.x+r.w&&p.y>=r.y&&p.y<=r.y+r.h;
const cap=s=>s?s[0].toUpperCase()+s.slice(1):"";

function at(it){
 const s=SP().find(s=>s.id===it.spot);
 if(!s)return{x:it.x,y:it.y,k:10};
 if(s.sides.c)return{x:0,y:0,k:0,shelf:1};
 const i=Math.max(0,LVL.indexOf(it.level));
 return{x:s.x+(i+.5)*s.w/3,y:s.y+it.pos*s.h+(it.side==="e"?4:it.side==="w"?-4:0),k:5};
}
function area(p){
 for(const s of [...spaces].reverse())if(inR(p,s))return s.name;
 if(inR(p,OFFICE))return "Office space";
 if(inR(p,TRUCK))return "Truck pickup";
 let b="",bd=1e9;
 SP().forEach(s=>{const d=Math.hypot(p.x-s.x-s.w/2,p.y-s.y-s.h/2);if(d<bd){bd=d;b=s.name||Object.values(s.sides)[0]}});
 return "Open floor near "+b;
}
function where(it){
 const s=SP().find(s=>s.id===it.spot);
 if(!s)return area(it);
 if(s.stage)return s.name;
 return [s.sides.c?s.name:s.sides[it.side],cap(it.level||"")+" level"].join(", ");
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

function drawMap(){
 const t=terms(),lv=$("lv").value;
 const shHit=new Set();items.forEach(i=>{if(shipped(i))return;const q=SP().find(q=>q.id===i.spot);if(q&&q.sides.c&&((hit(i,t)&&mOK(i))||i.id===sel))shHit.add(q.id)});
 let s=`<rect class="wall" x="78" y="52" width="950" height="576"/>`;
 s+=`<rect class="zone" x="${OFFICE.x}" y="${OFFICE.y}" width="${OFFICE.w}" height="${OFFICE.h}"/><text class="zt" x="150" y="550">OFFICE SPACE</text>`;
 s+=`<rect class="zone" x="${TRUCK.x}" y="${TRUCK.y}" width="${TRUCK.w}" height="${TRUCK.h}"/><text class="zt" x="830" y="618">TRUCK PICKUP</text>`;
 spaces.forEach(z=>{
  s+=`<rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" fill="${esc(z.color)}" fill-opacity="1"/>`;
 });
 spaces.forEach(z=>{s+=`<text class="tl" x="${z.lx??z.x+z.w/2}" y="${z.y+z.h/2}" text-anchor="middle" dominant-baseline="central">${esc(z.name)}</text>`});
 [[768,447,62],[860,444,62],[950,445,60]].forEach(d=>s+=`<rect class="dk" x="${d[0]}" y="${d[1]}" width="${d[2]}" height="7"/>`);
 s+=`<text class="zt" style="fill:var(--dock)" x="912" y="480" text-anchor="middle">Loading Zones</text><rect class="dk" x="1024" y="70" width="6" height="42"/><text class="st" style="fill:var(--dock)" transform="rotate(90 1042 52)" x="1042" y="52">Loading Zone</text>`;
 SP().forEach(p=>{
  if(p.id[0]==="R"){const c=p.w/3;s+=`<rect class="rk" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>`+[1,2].map(i=>`<line class="rk" style="stroke-width:2" x1="${p.x+i*c}" y1="${p.y}" x2="${p.x+i*c}" y2="${p.y+p.h}"/>`).join("")+["B","M","T"].map((l,i)=>`<text class="cl" x="${p.x+(i+.5)*c}" y="${p.y+11}">${l}</text>`).join("");return}
  if(shHit.has(p.id))s+=`<rect class="ring hit" x="${p.x-6}" y="${p.y-6}" width="${p.w+12}" height="${p.h+12}"/>`;
  if(p.stage){const cx=p.x+p.w/2,cy=p.y+p.h/2;s+=`<g data-sp="${p.id}" style="cursor:pointer"><rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="var(--field)" stroke="var(--dock)" stroke-width="3"/><text class="st" style="fill:var(--dock)" x="${cx}" y="${cy}" text-anchor="middle" dominant-baseline="central"${p.h>p.w?` transform="rotate(-90 ${cx} ${cy})"`:""}>${esc(p.name)}</text></g>`;return}
  s+=`<rect class="sh" data-sp="${p.id}" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}"/>`+(p.v?(p.ls==="e"?`<text class="st" transform="rotate(90 ${p.x+p.w+10} ${p.y+p.h/2})" x="${p.x+p.w+10}" y="${p.y+p.h/2}" text-anchor="middle">${esc(p.name)}</text>`:`<text class="st" transform="rotate(-90 ${p.x-4} ${p.y+p.h/2})" x="${p.x-4}" y="${p.y+p.h/2}" text-anchor="middle">${esc(p.name)}</text>`):`<text class="st" x="${p.x+p.w/2}" y="${p.y+p.h+14}" text-anchor="middle">${esc(p.name)}</text>`);
 });
 AISLES.forEach(a=>s+=`<text class="al" x="${a[1]}" y="${a[2]}" text-anchor="middle">Aisle ${a[0]}</text>`);
 items.filter(i=>!shipped(i)).forEach(it=>{
  const q=at(it);if(q.shelf)return;const h=hit(it,t),lok=lv==="all"||it.level===lv;
  const mo=mOK(it),dim=(t.length&&!h)||!lok||!mo;
  s+=`<g class="box${dim?" dim":""}" data-id="${esc(it.id)}" tabindex="0" role="button" aria-label="${esc(it.label)}, ${esc(where(it))}">`;
  if(h&&lok&&mo)s+=`<circle class="ring hit" cx="${q.x}" cy="${q.y}" r="${q.k+12}"/>`;
  if(it.id===sel)s+=`<circle class="ring sel" cx="${q.x}" cy="${q.y}" r="${q.k+11}" stroke-dasharray="5 4"/>`;
  s+=`${shape(it.shape,q.x,q.y,q.k)}<title>${esc(it.label)}</title></g>`;
 });
 $("map").innerHTML=s;
 const seen={};spaces.forEach(z=>seen[z.name]=z.color);
 $("legend").innerHTML=Object.entries(seen).map(([n,c])=>`<span><i style="background:${esc(c)}"></i>${esc(n)}</span>`).join("")+`<span class="mute">Shapes:</span>${SHAPES.map(x=>`<span><svg width="18" height="18" viewBox="-12 -12 24 24" style="width:18px;height:18px;flex:none" fill="var(--box)" stroke="var(--boxline)" stroke-width="1.5" aria-hidden="true">${shape(x,0,0,7)}</svg>${SHAPE_NAME[x]}</span>`).join("")}<span><i style="background:var(--field);border:2px solid var(--dock)"></i>Stage zones</span><span><i style="background:var(--rack)"></i>Big racks (columns: bottom, middle, top)</span><span><i style="background:var(--shelf)"></i>Shelves</span><span class="mute">Boxes on shelves and in stage zones aren't drawn. Click one to see its boxes.</span>`;
}

function rowsHtml(l){return l.map(i=>`<button class="row" data-id="${esc(i.id)}">${esc(i.label)}${shipped(i)?" (shipped)":""}<small>${esc([i.po?"PO "+i.po:"",i.location,shipped(i)?"Last: "+(i.lastWhere||""):where(i)].filter(Boolean).join(" · "))}</small></button>`).join("")}
let who="";try{who=localStorage.getItem("wm_name")||""}catch(e){}
function setWho(n){who=n;try{localStorage.setItem("wm_name",n)}catch(e){}}
function askName(cb){
 const b=$("banner");b.hidden=false;
 b.innerHTML=`<label style="display:flex;gap:8px;align-items:center;margin:0;flex-wrap:wrap">Please enter your name so you can move this box <input id="nm" value="${esc(who)}" maxlength="60" style="width:160px;padding:5px;border:2px solid #1c2428;background:#fff;color:#1c2428"></label><span><button id="ng">Continue</button> <button id="nc">Cancel</button></span>`;
 const go=()=>{const v=$("nm").value.trim();if(!v){$("nm").focus();return}setWho(v);b.hidden=true;cb(v)};
 $("ng").onclick=go;$("nm").onkeydown=e=>{if(e.key==="Enter")go()};$("nc").onclick=()=>{b.hidden=true};$("nm").focus();
}
function ask(msg,yes){const b=$("banner");b.hidden=false;b.innerHTML=`<span>${esc(msg)}</span><span><button id="cy">Yes</button> <button id="cn">Cancel</button></span>`;$("cy").onclick=()=>{b.hidden=true;yes()};$("cn").onclick=()=>{b.hidden=true}}
function panel(){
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
  const sh=shelves.find(x=>x.id===shelfSel),l=items.filter(i=>i.spot===shelfSel&&!shipped(i));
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
function nearest(p){let b=null,bd=1e9;SP().forEach(s=>{const d=Math.hypot(Math.max(s.x-p.x,0,p.x-s.x-s.w),Math.max(s.y-p.y,0,p.y-s.y-s.h));if(d<bd&&d<=(s.stage?0:36)){bd=d;b=s}});return b}
function placeAt(p,lvl){
 const s=nearest(p);
 if(!s)return{spot:"",side:"",level:lvl,pos:0,x:Math.round(p.x),y:Math.round(p.y)};
 const k=Object.keys(s.sides);let side=k.length===1?k[0]:(p.x>s.x+s.w/2?"e":"w"),level=lvl,ask=false;
 if(s.id[0]==="R"&&inR(p,s)){level=LVL[Math.max(0,Math.min(2,Math.floor((p.x-s.x)/(s.w/3))))];ask=k.length>1}
 const f=s.v?(p.y-s.y)/s.h:(p.x-s.x)/s.w;
 return{spot:s.id,side,level,pos:Math.max(.03,Math.min(.97,+f.toFixed(3))),x:0,y:0,ask};
}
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
 if(placing){
  if(placing.asking)return;
  const pl=placing,lvl=pl.data?pl.data.level:((items.find(i=>i.id===pl.id)||{}).level||"middle");
  const loc=placeAt(svgPt(e),lvl);
  if(loc.ask){
   pl.asking=true;const sp=SP().find(q=>q.id===loc.spot);
   $("banner").innerHTML=`<span>Which side of the rack?</span><span>`+Object.entries(sp.sides).map(([k,v])=>`<button data-k="${k}">${esc(v)}</button>`).join(" ")+` <button id="pc">Cancel</button></span>`;
   $("banner").querySelectorAll("[data-k]").forEach(b=>b.onclick=()=>{loc.side=b.dataset.k;commit(pl,loc)});
   $("pc").onclick=stopPlacing;return;
  }
  commit(pl,loc);return;
 }
 const g=e.target.closest(".box");if(g){pick(g.dataset.id);return}
 const z=e.target.closest("[data-sp]");
 if(z&&shelves.some(q=>q.id===z.dataset.sp)){shelfSel=z.dataset.sp;view="shelf";sel=null;render()}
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
$("add").onclick=()=>{draft={label:"",po:"",location:"",level:"middle",shape:"square",notes:"",link:""};view="form";render()};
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
 runCleanup(RETENTION_DAYS).then(n=>{if(n){toast(`Removed ${n} shipped box${n===1?"":"es"} older than ${RETENTION_DAYS} days.`);if(shipLoaded)ensureShipped(true)}}).catch(()=>{});
});
