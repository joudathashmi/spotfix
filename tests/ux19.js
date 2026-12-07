// Browser journey with a separate address per tested website: normal use still works, and a hostile tested page is contained.
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),M='http://spotfix.localhost:3300';
let f=0,n=0;const check=(t,ok,d)=>{ok?n++:f++;console.log((ok?'PASS ':'FAIL ')+t+(!ok&&d!==undefined?' ['+String(d).slice(0,260)+']':''))};
(async()=>{const b=await chromium.launch();const errs=[];const ctx=await b.newContext({viewport:{width:1300,height:850}});const p=await ctx.newPage();p.on('pageerror',e=>{if(!/undefinedFunctionCall/.test(e.message))errs.push(e.message)});
 await p.goto(M+'/__review/login');await p.fill('#u','admin');await p.fill('#p',PW);await p.click('#go');await p.waitForSelector('.go');check('Sign-in works on the main address',p.url().startsWith(M+'/__review/home'),p.url());
 await p.click('#start');await p.waitForSelector('#__review_host',{timeout:20000});const SH=new URL(p.url()).host;check('Start Testing opens the website on its own address, with the toolbar',/^s\d+o1\.spotfix\.localhost:3300$/.test(SH)&&new URL(p.url()).pathname==='/',p.url());
 await p.waitForTimeout(1800);const h=p.locator('#__review_host');await h.getByText('Skip').click().catch(()=>{});
 await h.getByText('Report Issue').click();await p.locator('h1').first().click({force:true});await h.getByText('Save Issue').waitFor({timeout:30000});await h.locator('textarea').nth(1).fill('Reported on the website address');await h.getByText('Save Issue').click();await p.waitForTimeout(3000);
 const pins=await p.evaluate(()=>[...document.getElementById('__review_host').shadowRoot.querySelectorAll('.pin')].filter(x=>x.style.display!=='none').length);check('Reporting an issue works there, and its pin appears',pins===1,pins);
 await h.locator('[data-pin]').first().click();await h.locator('[data-act=comment]').waitFor();check('The Issues panel opens the issue, with its screenshot',(await h.locator('.th img').count())===1&&await p.evaluate(async()=>{const im=document.getElementById('__review_host').shadowRoot.querySelector('.th img');await im.decode().catch(()=>{});return im.naturalWidth>0}));
 // ---- what script running in the tested page can reach
 const probe=await p.evaluate(async M=>{const out={};const t=async(name,fn)=>{try{out[name]=await fn()}catch(e){out[name]='blocked: '+String(e.message||e).slice(0,60)}};
  out.cookie=document.cookie;
  await t('own admin users',async()=>{const r=await fetch('/__review/api/admin/users',{headers:{accept:'application/json'}});return r.status+' '+(await r.text()).slice(0,40)});
  await t('own create admin',async()=>{const r=await fetch('/__review/api/admin/users',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'evil',display_name:'Evil',role:'admin',password:'Evil-123456789'})});return r.status});
  await t('own password',async()=>{const r=await fetch('/__review/api/password',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({current:'x',password:'Evil-123456789'})});return r.status});
  await t('main read users',async()=>{const r=await fetch(M+'/__review/api/admin/users',{credentials:'include'});return r.status+' '+(await r.text()).slice(0,40)});
  await t('main create admin',async()=>{const r=await fetch(M+'/__review/api/admin/users',{method:'POST',credentials:'include',headers:{'content-type':'application/json'},body:JSON.stringify({username:'evil2',display_name:'Evil',role:'admin',password:'Evil-123456789'})});return r.status});
  await t('main plain post',async()=>{const r=await fetch(M+'/__review/api/admin/join-link',{method:'POST',credentials:'include',mode:'no-cors',headers:{'content-type':'text/plain'},body:'{"open":true}'});return 'sent '+r.type});
  await t('main form logout',async()=>{const r=await fetch(M+'/__review/api/logout',{method:'POST',credentials:'include',mode:'no-cors'});return 'sent '+r.type});
  await t('frame admin',()=>new Promise(res=>{const f=document.createElement('iframe');f.src=M+'/__review/admin';f.onload=()=>{try{res('loaded, readable: '+!!f.contentDocument&&f.contentDocument.body.innerText.length)}catch(e){res('not readable')}};f.onerror=()=>res('error');document.body.appendChild(f);setTimeout(()=>res('no load'),2500)}));
  return out},M);
 check('The page cannot read Spotfix cookies',!/review_s/.test(probe.cookie),probe.cookie);
 check('From the website address, admin data does not open',!/^200/.test(probe['own admin users']),probe['own admin users']);
 check('...and an admin account cannot be created',String(probe['own create admin'])!=='200',probe['own create admin']);
 check('...and the password cannot be changed',String(probe['own password'])!=='200',probe['own password']);
 check('Reaching across to the main address to read admin data is blocked by the browser',/blocked/.test(probe['main read users']),probe['main read users']);
 check('...and to create an admin there',/blocked/.test(String(probe['main create admin'])),probe['main create admin']);
 check('The admin panel cannot be shown inside the tested page',/not readable|no load|error/.test(probe['frame admin']),probe['frame admin']);
 const mp=await ctx.newPage();await mp.goto(M+'/__review/admin#users');await mp.waitForSelector('#urows tr');const users=await mp.textContent('#urows');check('After all those attempts: still signed in on the main address, no rogue admin, join link still off',!/evil/i.test(users)&&!(await mp.isChecked('#joinOn')),users.slice(0,80));
 // ---- normal navigation between the two addresses
 await p.evaluate(()=>{const r=document.getElementById('__review_host').shadowRoot;[...r.querySelectorAll('button.s')].find(x=>/Close/.test(x.textContent)).click()});await p.waitForTimeout(300);
 await mp.click('#tabIssues');await mp.waitForSelector('#rows tr');await mp.locator('#rows tr').first().click();await mp.waitForSelector('#detail img');check('The issue reported on the website address shows in the admin panel with its screenshot',/Reported on the website address/.test(await mp.textContent('#detail')));
 await p.goto('http://'+SH+'/__review/admin');await p.waitForURL(M+'/__review/admin**');check('A Spotfix link followed from the website address lands on the main address',true);
 await p.goto(M+'/trips');await p.waitForSelector('#__review_host');check('A tested-page link on the main address is handed over to the website address, same page',new URL(p.url()).host===SH&&new URL(p.url()).pathname==='/trips',p.url());
 const an=await b.newContext();const ap=await an.newPage();await ap.goto('http://'+SH+'/trips');await ap.waitForURL('**/__review/login**');check('A signed-out visitor to the website address is taken to sign in on the main address',ap.url().startsWith(M+'/__review/login'),ap.url());
 await ap.fill('#u','admin');await ap.fill('#p',PW);await ap.click('#go');await ap.waitForSelector('#__review_host',{timeout:20000});check('...and after signing in, lands back on the page they wanted',new URL(ap.url()).host===SH&&new URL(ap.url()).pathname==='/trips',ap.url());
 // toolbar sign out
 await p.waitForTimeout(1500);await p.evaluate(()=>fetch('/__review/api/logout',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}));await mp.goto(M+'/__review/admin');await mp.waitForURL('**/__review/login**');check('Signing out from the toolbar signs out of Spotfix everywhere',true);
 check('No page errors',errs.length===0,errs.join(' | '));console.log('==== '+n+' passed, '+f+' failed ====');await b.close()})().catch(e=>{console.error('ABORT',e.stack.slice(0,700));process.exit(1)});
