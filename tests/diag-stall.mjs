// repeats the failing desktop movements; args: port cores builds...
import http from 'node:http';import {readFileSync,existsSync} from 'node:fs';import {join,extname} from 'node:path';import {createRequire} from 'node:module';
const R=process.cwd()+'/';const {chromium,devices}=createRequire(R)('playwright');const {clearAll,clearAuth,allow,putMany,warehouse}=await import(R+'tests/seed.mjs');
const [secs,build,tag]=process.argv.slice(2);await clearAll();await clearAuth();await allow('sam@example.com');await putMany(warehouse());await putMany(Array.from({ length: 30 }, (_, k) => [`items/fload${k}`, { code: "I-F" + String(k).padStart(3, "0"), customer: "Test Builders", job: "Floor " + (5000 + k), po: "", type: k % 3 ? "pallet" : "crate", l: 40 + (k % 4) * 12, w: 48, h: 40, rack: null, floor: "A", stacked: k % 5 === 4 || undefined, flag: k === 7, by: "Lee K.", note: "", t: 1000 + k, status: "stored" }]).map(([id, d]) => [id, Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined))]));
const T={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png'};
import {writeFileSync,mkdirSync} from 'node:fs';import {Worker} from 'node:worker_threads';mkdirSync('diag',{recursive:true});
// The machine watched on its own, apart from the browser: a thread that wakes every 5 ms and notes when it woke late, and the share of time the host took away (steal).
const W=new Worker(`const {parentPort}=require('worker_threads');const fs=require('fs');let l=performance.timeOrigin+performance.now();const g=[],st=[];let ls=0,n=0;setInterval(()=>{const t=performance.timeOrigin+performance.now();if(t-l>30)g.push([t,Math.round(t-l)]);l=t;if(++n%10===0){const s=+fs.readFileSync('/proc/stat','utf8').split('\\n')[0].split(/ +/)[8];if(s-ls>2&&ls)st.push([t,s-ls]);ls=s}},5);parentPort.on('message',()=>parentPort.postMessage([g,st]))`,{eval:true});
const machine=()=>new Promise(o=>{W.once('message',o);W.postMessage(1)});
const D=R+'dist-emu/';const srv=http.createServer((q,r)=>{let f=join(D,new URL(q.url,'http://x').pathname);if(f.endsWith('/'))f+='index.html';if(!existsSync(f)){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':T[extname(f)]||'application/octet-stream'});r.end(readFileSync(f))});await new Promise(o=>srv.listen(4801,o));
const end=Date.now()+secs*1000;let n=0,ev=0;
while(Date.now()<end){n++;const phone=n%2;const br=await chromium.launch({args:['--disable-gpu-vsync=false']});const c=await br.newContext(phone?{...devices['iPhone 13']}:{viewport:{width:1280,height:800}});
 await c.addInitScript(()=>{window.__l=[];new PerformanceObserver(l=>l.getEntries().forEach(e=>window.__l.push([Math.round(e.startTime+performance.timeOrigin),Math.round(e.duration)]))).observe({type:'longtask'})});
 const p=await c.newPage();await p.goto('http://localhost:4801/');await p.waitForFunction(()=>window.__testSignIn);await p.evaluate(()=>window.__testSignIn('sam@example.com','Sam Rivera'));await p.waitForFunction(()=>window.__app?.ready);await p.waitForTimeout(1000);
 const cd=await c.newCDPSession(p);await p.click('#open3d');await p.waitForFunction(()=>window.__app.v3d()&&window.__app.v3d().count()>0);await p.waitForTimeout(500);
 const q=await p.locator('#v3d canvas').boundingBox(),x=q.x+q.width/2,y=q.y+q.height/2,at=k=>({x:x-120+6*k,y:y+30*Math.sin(k/6)});
 await br.startTracing(p,{categories:['devtools.timeline','v8','gpu','toplevel','disabled-by-default-v8.gc','blink.user_timing']});
 const mark=async l=>{const o=await p.evaluate(l=>{performance.mark('M-'+l);const r=window.__l;window.__l=[];return r},l);return o};
 await mark('turn');
 if(phone){await cd.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[at(0)]});for(let k=1;k<=40;k++){await cd.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[at(k)]});await p.waitForTimeout(16)}await cd.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})}
 else{await p.mouse.move(at(0).x,at(0).y);await p.mouse.down();for(let k=1;k<=40;k++){await p.mouse.move(at(k).x,at(k).y);await p.waitForTimeout(16)}await p.mouse.up()}
 await p.waitForTimeout(900);const a=await mark('pre');
 await p.click('#v3dDown');await p.waitForTimeout(400);let r=await p.evaluate(()=>window.__app.v3d().screenOf('face:R4w'));
 if(await p.evaluate(({x,y})=>!document.elementFromPoint(x,y)?.closest('#v3d canvas'),r)){await p.evaluate(y=>scrollBy(0,y-innerHeight/2),r.y);await p.waitForTimeout(300);r=await p.evaluate(()=>window.__app.v3d().screenOf('face:R4w'))}
 await p.mouse.click(r.x,r.y);await p.waitForSelector('#v3dChip:not([hidden])');const b1=await mark('glide');await p.click('#v3dOpen');await p.waitForSelector('#v3d',{state:'hidden'});await p.waitForTimeout(600);const g=await mark('end');
 const tr=(await br.stopTracing()).toString();const mx=l=>Math.max(0,...l.map(e=>e[1]));
 console.log(tag,n,phone?'phone':'desk','turn',mx(a),'pick',mx(b1),'glide',mx(g));
 const hit=[...a,...b1,...g].filter(e=>e[1]>(+process.env.MIN||150));
 if(hit.length){const [gaps,steal]=await machine();const j=JSON.parse(tr).traceEvents;const nm={},pn={};j.forEach(e=>{if(e.name==='thread_name')nm[e.pid+':'+e.tid]=e.args.name;if(e.name==='process_name')pn[e.pid]=e.args.name});
  for(const [t,d] of hit){console.log('  FREEZE',d+'ms','machine woke late:',JSON.stringify(gaps.filter(x=>x[0]>t-50&&x[0]-x[1]<t+d+50).map(x=>[Math.round(x[0]-t),x[1]])),'steal ticks:',JSON.stringify(steal.filter(x=>x[0]>t-50&&x[0]<t+d+100).map(x=>[Math.round(x[0]-t),x[1]])));
   const main=j.filter(e=>e.ph==='X'&&nm[e.pid+':'+e.tid]==='CrRendererMain'&&e.dur>d*700).sort((x,y)=>Math.abs(x.dur/1000-d)-Math.abs(y.dur/1000-d))[0];if(!main)continue;
   const s0=main.ts,s1=main.ts+main.dur;const big=j.filter(e=>e.ph==='X'&&e.dur>8000&&e.ts<s1&&e.ts+e.dur>s0).sort((x,y)=>y.dur-x.dur).slice(0,30);
   for(const e of big)console.log('    @'+((e.ts-s0)/1000).toFixed(0),(e.dur/1000).toFixed(0)+'ms cpu',((e.tdur||0)/1000).toFixed(0),(pn[e.pid]||'')+'/'+(nm[e.pid+':'+e.tid]||''),e.name,JSON.stringify(e.args).slice(0,160))}
  if(++ev<4)writeFileSync(`diag/${tag}_${ev}.json`,tr)}
 await br.close()}
{const [g,st]=await machine();console.log('machine: late wakes over 100 ms',JSON.stringify(g.filter(x=>x[1]>100).map(x=>x[1])),'steal samples',st.length)}
process.exit();
