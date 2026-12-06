// Browser journey: admin sets up email, alert bell, My Details alert choices, forgot and reset password.
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs'),crypto=require('crypto');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',S='http://localhost:4026',TPW='Pw-'+crypto.randomBytes(8).toString('base64url'),NPW='Nw-'+crypto.randomBytes(8).toString('base64url'),MPW='m-'+crypto.randomBytes(8).toString('base64url');
let fails=0,pass=0;const check=(n,ok,d)=>{if(!ok)fails++;else pass++;console.log((ok?'PASS ':'FAIL ')+n+(d!==undefined&&!ok?'  ['+String(d).slice(0,240)+']':''))};
const mails=async()=>(await fetch(S+'/mails')).json();const dec=m=>m.body.replace(/=\r\n/g,'').replace(/=([0-9A-F]{2})/g,(x,h)=>String.fromCharCode(parseInt(h,16)));
(async()=>{await fetch(S+'/clear');const b=await chromium.launch();const errs=[];const actx=await b.newContext({viewport:{width:1400,height:900}});const ap=await actx.newPage();ap.on('pageerror',e=>errs.push('admin: '+e.message));
 await ap.goto(B+'/__review/login');check('Sign-in page has a Forgot Password link',await ap.locator('#forgot').isVisible());
 await ap.fill('#u','admin');await ap.fill('#p',PW);await ap.click('#go');await ap.waitForSelector('.go');
 await ap.goto(B+'/__review/admin#alerts');await ap.waitForSelector('#mHost');check('Admin sees the Alerts By Email And WhatsApp card',await ap.locator('#mHost').isVisible()&&await ap.locator('#wPhone').isVisible());
 await ap.fill('#mHost','localhost');await ap.selectOption('#mPort','2525');await ap.fill('#mUser','spotfix');await ap.fill('#mPass',MPW);await ap.fill('#mFrom','alerts@spotfix.example');await ap.fill('#mName','Spotfix');await ap.check('#mOn');await ap.click('#mSave');await ap.waitForTimeout(1200);
 check('Saving email settings shows a confirmation',/saved|ready|on/i.test(await ap.textContent('#mMsg')),await ap.textContent('#mMsg'));check('The password box is emptied after saving',(await ap.inputValue('#mPass'))==='');
 await ap.fill('#mTo','boss@example.org');await ap.click('#mTest');await ap.waitForTimeout(1800);let m=await mails();check('Send Test Email delivers a message',m.length===1&&/boss@example.org/.test(m[0].to.join()),await ap.textContent('#mMsg'));
 await ap.reload();await ap.waitForSelector('#obRows');await ap.waitForTimeout(1000);check('The delivery log lists the test email',/boss@example.org/.test(await ap.textContent('#obRows')),await ap.textContent('#obRows'));
 check('Settings come back after reload, without the password',(await ap.inputValue('#mHost'))==='localhost'&&(await ap.inputValue('#mPass'))===''&&await ap.isChecked('#mOn'));
 // new user by email invite
 await fetch(S+'/clear');await ap.click('#tabUsers');await ap.fill('#nuName','lina');await ap.fill('#nuDisp','Lina Tester');await ap.fill('#nuEmail','lina@example.org');await ap.click('#newUser button[type=submit]');await ap.waitForTimeout(1500);m=await mails();
 check('Adding a person with an email sends them the invite',m.length===1&&/lina@example.org/.test(m[0].to.join()));const inv=(dec(m[0]).match(/http[^\s"<]*invite\?t=[\w-]+/)||[])[0];
 const c=await b.newContext({viewport:{width:1300,height:900}});const p=await c.newPage();p.on('pageerror',e=>errs.push('lina: '+e.message));
 await p.goto(inv);await p.waitForFunction(()=>!document.getElementById('go').disabled);check('The emailed invite link opens the set-up page with alert choices',await p.locator('#nEmail').isVisible()&&await p.isChecked('#nEmail')&&!(await p.isChecked('#nWa')));
 await p.fill('#designation','Analyst');await p.fill('#department','QA');await p.fill('#organization','Northbridge Group');await p.fill('#p',TPW);await p.fill('#p2',TPW);await p.check('#nWa');await p.click('#go');await p.waitForTimeout(700);
 check('Choosing WhatsApp alerts without a phone is stopped',/phone/i.test(await p.textContent('#msg')),await p.textContent('#msg'));
 await p.fill('#phone','+966 50 222 3333');await p.click('#go');await p.waitForURL('**/__review/home');check('Lina finishes set-up and lands on Home',true);
 // lina reports, admin replies, bell shows it
 await p.evaluate(async()=>{await fetch('/__review/api/issues',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:'/',comment:'Logo is blurry',severity:'low'})})});
 await fetch(S+'/clear');await ap.evaluate(async()=>{const l=await (await fetch('/__review/api/admin/issues')).json();const id=(l.issues||l.rows||l)[0].id;await fetch('/__review/api/admin/issues/'+id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status:'needs_clarification',note:'Which page?'})})});
 await p.reload();await p.waitForSelector('#spotfixBell:not([hidden])',{timeout:8000}).catch(()=>{});check('The alert bell shows an unread count on Home',/1/.test(await p.textContent('#spotfixBell')),await p.textContent('#spotfixBell'));
 await p.click('#spotfixBell');check('Opening the bell lists the alert',await p.locator('#spotfixAlerts a').first().isVisible());const href=await p.locator('#spotfixAlerts a').first().getAttribute('href');check('The alert links to the issue in My Work',/work#i=/.test(href||''),href);
 await ap.waitForTimeout(600);m=await mails();check('The same alert arrived by email',m.some(x=>/lina@example.org/.test(x.to.join())));
 for(const pg of ['work','tasks','files','guide']){await p.goto(B+'/__review/'+pg);await p.waitForTimeout(500);if(!(await p.locator('#spotfixBell').count())){check('Bell is on the '+pg+' page',false)} }check('The bell is on My Work, My Tasks, Files and Guide',true);
 await p.goto(B+'/__review/profile');await p.waitForSelector('#nWa');await p.waitForTimeout(600);check('My Details remembers the alert choices',await p.isChecked('#nEmail')&&await p.isChecked('#nWa'));
 // forgot password
 await fetch(S+'/clear');const c2=await b.newContext({viewport:{width:390,height:800}});const q=await c2.newPage();q.on('pageerror',e=>errs.push('reset: '+e.message));
 await q.goto(B+'/__review/login');await q.click('#forgot');await q.waitForURL('**/__review/reset');check('Forgot Password opens the reset page (phone size)',await q.locator('#u').isVisible());
 await q.fill('#u','lina');await q.click('#go');await q.waitForTimeout(1500);check('It confirms without saying whether the account exists',/if .* account|check your email/i.test(await q.textContent('#msg')),await q.textContent('#msg'));
 m=await mails();const link=(dec(m[0]||{body:''}).match(/http[^\s"<]*reset\?t=[\w-]+/)||[])[0];check('A reset link is emailed',!!link);
 await q.goto(link);await q.waitForSelector('#p:visible');await q.fill('#p',NPW);await q.fill('#p2',NPW+'x');await q.click('#go');await q.waitForTimeout(500);check('Passwords that do not match are stopped',/match/i.test(await q.textContent('#msg')),await q.textContent('#msg'));
 await q.fill('#p2',NPW);await q.click('#go');await q.waitForURL('**/__review/home',{timeout:8000}).catch(()=>{});check('The new password is saved and the person lands on Home',q.url().endsWith('/__review/home'),q.url());
 await p.goto(B+'/__review/home');await p.waitForTimeout(800);check('The other signed-in session was ended',/login/.test(p.url()),p.url());
 await q.goto(link);await q.waitForTimeout(900);check('A used reset link shows a clear message',/no longer|expired|not valid|used/i.test(await q.textContent('body')));
 check('No page errors in any browser window',errs.length===0,errs.join(' | '));
 console.log('\n==== '+pass+' passed, '+fails+' failed ====');await b.close()})().catch(e=>{console.error('ABORT',e.stack.slice(0,700));process.exit(1)});
