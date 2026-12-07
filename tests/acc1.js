// Accuracy of picking, screenshots and pins, measured on a lab page with 30 kinds of elements. Prints a table of measurements.
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');const {PNG}=(()=>{try{return require('/opt/npm-tools/node_modules/pngjs')}catch(e){return {}}})();
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300';
let f=0,n=0;const check=(t,ok,d)=>{ok?n++:f++;console.log((ok?'PASS ':'FAIL ')+t+(!ok&&d!==undefined?' ['+String(d).slice(0,300)+']':''))};
const TARGETS=['h1','p','strong','inline-link','nav-link','sticky-brand','button','btn-span','disabled-button','input','select','checkbox','label','img','svg-circle','svg-path','tiny','canvas','td','li5','odd-id','dup-2','testid','hash-class','grid-card','grid-card-5','rotated','hscroll','under','over','rtl','deep','iframe','shadow-host','far','far-p','fixed'];
const SR="document.getElementById('__review_host').shadowRoot";
(async()=>{const b=await chromium.launch();const errs=[];const ctx=await b.newContext({viewport:{width:1280,height:800}});const p=await ctx.newPage();p.on('pageerror',e=>errs.push(e.message));
 await p.goto(B+'/__review/login');await p.fill('#u','admin');await p.fill('#p',PW);await p.click('#go');await p.waitForSelector('.go');
 await p.goto(B+'/lab');await p.waitForSelector('#__review_host');await p.waitForTimeout(1800);const h=p.locator('#__review_host');await h.getByText('Skip').click().catch(()=>{});
 const rows=[];
 for(const name of TARGETS){const row={name};rows.push(row);try{
  const pt=await p.evaluate(async name=>{const e=document.querySelector('[data-lab="'+name+'"]');if(name==='hscroll')e.parentElement.scrollLeft=200;if(!['fixed','sticky-brand','nav-link'].includes(name))e.scrollIntoView({block:'center',inline:'center'});await new Promise(r=>setTimeout(r,250));const r=e.getBoundingClientRect();let x=r.left+r.width/2,y=r.top+r.height/2;if(name==='under'){x=r.left+30}if(name==='svg-path'){const q=e.getPointAtLength(e.getTotalLength()/2),m=e.getScreenCTM();x=q.x*m.a+q.y*m.c+m.e;y=q.x*m.b+q.y*m.d+m.f}const top=document.elementFromPoint(x,y);return {x,y,r:{l:r.left,t:r.top,w:r.width,h:r.height},topIs:top===e,topLab:top&&top.getAttribute&&top.getAttribute('data-lab')}},name);
  await h.getByText('Report Issue').click({timeout:8000});await p.mouse.move(pt.x-3,pt.y-2);await p.mouse.move(pt.x,pt.y,{steps:3});await p.waitForTimeout(230);
  const box=await p.evaluate(SR+".querySelector('.box').getBoundingClientRect().toJSON()").catch(()=>null);
  row.hover=box?Math.max(Math.abs(box.left-pt.r.l),Math.abs(box.top-pt.r.t),Math.abs(box.width-pt.r.w),Math.abs(box.height-pt.r.h)):null;
  await p.mouse.click(pt.x,pt.y);
  const got=await h.getByText('Save Issue').waitFor({timeout:25000}).then(()=>true).catch(()=>false);
  if(!got){row.picked='NOT PICKED';await h.getByText('Cancel',{exact:true}).click({timeout:3000}).catch(()=>{});await p.waitForTimeout(300);console.log('..',name,row.picked);continue}
  await h.locator('textarea').nth(1).fill('lab:'+name);await h.getByText('Save Issue').click();await p.waitForFunction(SR+".querySelector('.hint .ok')",null,{timeout:20000}).catch(()=>{});await p.waitForTimeout(2500);
  const iss=await p.evaluate(async name=>{const j=await (await fetch('/__review/api/page-issues?path=/lab')).json();return j.issues.find(i=>i.comment==='lab:'+name)},name);
  if(!iss){row.picked='NOT SAVED';continue}row.id=iss.id;row.selector=iss.selector;row.shot=iss.has_shot;
  const res=await p.evaluate(([sel,name])=>{let m=[];try{m=[...document.querySelectorAll(sel)]}catch(e){return {err:String(e)}}const e=document.querySelector('[data-lab="'+name+'"]');return {count:m.length,same:m[0]===e,lab:m[0]&&m[0].getAttribute('data-lab'),tag:m[0]&&m[0].tagName}},[iss.selector,name]);
  row.count=res.count;row.picked=res.same?'exact':(res.lab||res.tag||res.err||'none');row.rect=iss.rect;row.view=iss.viewport;row.exp=pt.r;
  // screenshot: is the red box where the element was?
  if(iss.has_shot){row.shotBox=await p.evaluate(async([id,r,vw])=>{const im=new Image();im.src='/__review/shot/'+id;await im.decode();const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;const g=c.getContext('2d');g.drawImage(im,0,0);const k=c.width/vw;const red=(x,y)=>{x=Math.round(x*k);y=Math.round(y*k);if(x<0||y<0||x>=c.width||y>=c.height)return null;const d=g.getImageData(Math.max(0,x-1),Math.max(0,y-1),3,3).data;let hit=false;for(let i=0;i<d.length;i+=4)if(d[i]>150&&d[i+1]<110&&d[i+2]<110)hit=true;return hit};
    const pts=[[r.l+r.w/2,r.t],[r.l+r.w/2,r.t+r.h],[r.l,r.t+r.h/2],[r.l+r.w,r.t+r.h/2]].map(q=>red(q[0],q[1])).filter(v=>v!==null);return {hits:pts.filter(Boolean).length,of:pts.length,w:c.width,h:c.height}},[iss.id,pt.r,1280])}
 }catch(e){row.picked=row.picked||('STUCK: '+e.message.split('\n')[0].slice(0,60));row.state=await p.evaluate(SR+".textContent.replace(/^[\\s\\S]*\\}/,'').slice(0,120)").catch(()=>'');await p.goto(B+'/lab');await p.waitForSelector('#__review_host');await p.waitForTimeout(1800)}
 console.log('..',name,row.picked,row.state||'');}
 // ---- report
 console.log('\nelement              picked            hover-px  selector-matches  shot-box');for(const r of rows)console.log(r.name.padEnd(20),String(r.picked).padEnd(17),String(r.hover==null?'-':r.hover.toFixed(1)).padEnd(9),String(r.count==null?'-':r.count).padEnd(17),r.shotBox?r.shotBox.hits+'/'+r.shotBox.of:'-');
 const saved=rows.filter(r=>r.id),exact=rows.filter(r=>r.picked==='exact');
 console.log('\nSUMMARY picked-exact '+exact.length+'/'+rows.length+' ; saved '+saved.length+'/'+rows.length+' ; unique selector '+saved.filter(r=>r.count===1).length+'/'+saved.length+' ; hover within 1px '+rows.filter(r=>r.hover!=null&&r.hover<=1).length+'/'+rows.length+' ; shot box correct '+saved.filter(r=>r.shotBox&&r.shotBox.of&&r.shotBox.hits===r.shotBox.of).length+'/'+saved.length);
 fs.writeFileSync('/tmp/acc-rows.json',JSON.stringify(rows));
 // ---- pins after reload, at three sizes
 for(const vp of [{width:1280,height:800},{width:900,height:700},{width:390,height:780}]){await p.setViewportSize(vp);await p.goto(B+'/lab');await p.waitForSelector('#__review_host');await p.waitForTimeout(2600);
  const pr=await p.evaluate(async()=>{const r=document.getElementById('__review_host').shadowRoot;const out={total:0,right:0,wrong:[],placed:0,off:[]};for(const b of r.querySelectorAll('.pin')){const i=b._issue;const name=i.comment.replace('lab:','');const e=document.querySelector('[data-lab="'+name+'"]');out.total++;let t=window.__sfFind(i);if(t===e)out.right++;else out.wrong.push(name);
    e.scrollIntoView({block:'center',inline:'center'});await new Promise(z=>setTimeout(z,180));window.dispatchEvent(new Event('scroll'));await new Promise(z=>setTimeout(z,120));if(b.style.display!=='none'&&t===e){const er=e.getBoundingClientRect(),br=b.getBoundingClientRect();const cx=br.left+br.width/2,cy=br.top+br.height/2;const near=cx>=er.left-30&&cx<=er.right+30&&cy>=er.top-30&&cy<=er.bottom+30;if(near)out.placed++;else out.off.push(name+' '+Math.round(cx-er.right)+','+Math.round(cy-er.top))}else if(t===e)out.off.push(name+' hidden')}return out});
  console.log(`PINS at ${vp.width}x${vp.height}: ${pr.total} pins, ${pr.right} resolve to the right element, ${pr.placed} drawn on it; wrong: ${pr.wrong.join(',')||'none'}; misplaced: ${pr.off.join(' | ')||'none'}`);fs.writeFileSync('/tmp/acc-pins-'+vp.width+'.json',JSON.stringify(pr))}
 // ---- after the page changes
 await p.setViewportSize({width:1280,height:800});
 for(const kind of ['banner','list','section','wrap','reorder']){await p.goto(B+'/lab');await p.waitForSelector('#__review_host');await p.waitForTimeout(2200);
  const mr=await p.evaluate(async kind=>{window.labMutate(kind);await new Promise(z=>setTimeout(z,1500));const r=document.getElementById('__review_host').shadowRoot;const out={total:0,right:0,wrong:[]};for(const b of r.querySelectorAll('.pin')){const i=b._issue;const name=i.comment.replace('lab:','');const e=document.querySelector('[data-lab="'+name+'"]');out.total++;const t=b._el&&b._el.isConnected?b._el:null;let q=null;try{q=document.querySelector(i.selector)}catch(x){}if((typeof window.__sfFind==='function'?window.__sfFind(i):q)===e)out.right++;else out.wrong.push(name)}return out},kind);
  console.log(`AFTER CHANGE "${kind}": ${mr.right}/${mr.total} still point at the right element; lost: ${mr.wrong.join(',')||'none'}`);fs.writeFileSync('/tmp/acc-mut-'+kind+'.json',JSON.stringify(mr))}

 // ---- interactivity
 await p.goto(B+'/lab');await p.waitForSelector('#__review_host');await p.waitForTimeout(2000);
 const st=()=>p.evaluate(SR+".querySelector('.hint')?'pick':'other'");
 await h.getByText('Report Issue').click();check('pick mode starts',await st()==='pick');
 const link=await p.evaluate(()=>{const r=document.querySelector('[data-lab="nav-link"]').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}});
 await p.mouse.move(link.x,link.y);await p.waitForTimeout(150);
 check('hint turns see-through when pointing under it, and does not block picking',await p.evaluate(async()=>{const r=document.getElementById('__review_host').shadowRoot;const hn=r.querySelector('.hint');const q=hn.getBoundingClientRect();const x=q.left+30,y=q.top+q.height/2;const under=document.elementFromPoint(x,y);under.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:x,clientY:y}));return hn.classList.contains('thru')&&under.id!=='__review_host'}));
 await p.keyboard.press('Escape');check('Esc cancels',await st()==='other');
 await h.getByText('Report Issue').click();await h.getByText('Cancel',{exact:true}).click();check('Cancel button cancels',await st()==='other');
 check('frames work again after cancel',await p.evaluate(()=>getComputedStyle(document.querySelector('iframe')).pointerEvents)!=='none');
 await h.getByText('Report Issue').click();await p.mouse.click(link.x,link.y);await h.getByText('Save Issue').waitFor({timeout:20000});
 check('a link does not navigate while picking',new URL(p.url()).pathname==='/lab',p.url());
 await p.keyboard.press('Escape');await p.waitForTimeout(300);
 await p.fill('[data-lab="input"]','typed after picking');check('page fields still work afterwards',await p.inputValue('[data-lab="input"]')==='typed after picking');
 await p.click('[data-lab="nav-link"]');await p.waitForTimeout(1200);check('links work again afterwards',new URL(p.url()).pathname!=='/lab',p.url());
 // phone, touch
 const st2=await ctx.storageState();const pc=await b.newContext({viewport:{width:390,height:780},hasTouch:true,isMobile:true,storageState:st2});const m=await pc.newPage();await m.goto(B+'/lab');await m.waitForSelector('#__review_host');await m.waitForTimeout(2200);const mh=m.locator('#__review_host');
 await mh.getByText('Skip').tap().catch(()=>{});await mh.getByText('Report Issue').tap();
 const tp=await m.evaluate(async()=>{const e=document.querySelector('[data-lab="td"]');e.scrollIntoView({block:'center'});await new Promise(r=>setTimeout(r,300));const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}});
 await m.touchscreen.tap(tp.x,tp.y);const ok=await mh.getByText('Save Issue').waitFor({timeout:25000}).then(()=>true).catch(()=>false);check('phone: a tap picks the element',ok);
 if(ok){await mh.locator('textarea').nth(1).fill('lab:phone-td');await mh.getByText('Save Issue').tap();await m.waitForTimeout(3000);
  const pi=await m.evaluate(async()=>{const j=await (await fetch('/__review/api/page-issues?path=/lab')).json();const i=j.issues.find(i=>i.comment==='lab:phone-td');if(!i)return null;const e=document.querySelector('[data-lab="td"]');const im=new Image();im.src='/__review/shot/'+i.id;await im.decode();return {same:window.__sfFind(i)===e,w:im.naturalWidth,h:im.naturalHeight,vw:innerWidth,vh:innerHeight,rect:i.rect}});
  check('phone: saved element is the tapped one',pi&&pi.same,JSON.stringify(pi));check('phone: screenshot has the phone shape',pi&&Math.abs(pi.w/pi.h-pi.vw/pi.vh)<0.02,JSON.stringify(pi))}
 await h.getByText('Report Issue').waitFor({timeout:5000}).catch(()=>{});
 console.log(`\nCHECKS ${n} passed, ${f} failed`);
 console.log('page errors: '+(errs.join(' | ')||'none'));await b.close()})().catch(e=>{console.error('ABORT',e.stack.slice(0,700));process.exit(1)});
