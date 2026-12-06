// Browser journey: join link, required details, admin person view.
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');const crypto=require('crypto');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',TPW='Join-'+crypto.randomBytes(8).toString('base64url');
let fails=0;const check=(n,ok,d)=>{if(!ok)fails++;console.log((ok?'PASS ':'FAIL ')+n+(d!==undefined&&!ok?'  ['+String(d).slice(0,220)+']':''))};
(async()=>{const b=await chromium.launch();const actx=await b.newContext({viewport:{width:1400,height:900}});await actx.grantPermissions(['clipboard-read','clipboard-write']);const ap=await actx.newPage();const errs=[];ap.on('pageerror',e=>errs.push('admin: '+e.message));
 await ap.goto(B+'/__review/login');await ap.fill('#u','admin');await ap.fill('#p',PW);await ap.click('#go');await ap.waitForSelector('.go');
 check('Admin is not sent to the details page',ap.url().endsWith('/__review/home'));
 await ap.goto(B+'/__review/admin#users');await ap.waitForSelector('#reqBox input');check('Five sign-up fields are required by default',(await ap.locator('#reqBox input:checked').count())===5);
 check('Join link starts turned off',!(await ap.isChecked('#joinOn'))&&(await ap.inputValue('#joinOut'))==='');
 await ap.check('#joinOn');await ap.waitForFunction(()=>document.getElementById('joinOut').value.includes('/__review/join?k='));const link=await ap.inputValue('#joinOut');check('Turning it on shows the join link',/join\?k=.{20,}/.test(link));
 // a new person joins
 const c=await b.newContext({viewport:{width:1300,height:900}});const p=await c.newPage();p.on('pageerror',e=>errs.push('joiner: '+e.message));
 await p.goto(link);await p.waitForFunction(()=>!document.getElementById('go').disabled);check('Join page opens and asks for details and a password',await p.locator('#organization').isVisible()&&await p.locator('#p').isVisible());
 await p.click('#go');check('Empty form is stopped with a clear message',(await p.textContent('#msg')).includes('Full Name'),await p.textContent('#msg'));
 await p.fill('#display_name','Reem Al-Tester');await p.fill('#email','reem@example.org');await p.fill('#organization','Ministry Of Planning');await p.fill('#department','Digital Transformation');await p.click('#go');
 check('Missing designation is stopped',(await p.textContent('#msg')).includes('Designation'),await p.textContent('#msg'));
 await p.fill('#designation','Business Analyst');await p.check('input[name=sup][value="1"]');await p.fill('#p',TPW);await p.fill('#p2',TPW);await p.click('#go');
 check('Support call without a phone number is stopped',(await p.textContent('#msg')).includes('phone'),await p.textContent('#msg'));
 await p.fill('#phone','+966 55 000 1122');await p.click('#go');await p.waitForURL('**/__review/home');check('Joined and landed on Home, signed in',await p.locator('.go').first().isVisible());
 // the new person tests something
 await p.locator('#start').click();await p.waitForTimeout(2500);const host=p.locator('#__review_host');await host.getByText('Report Issue').click();await p.locator('h1,p').first().click({force:true});await host.getByText('Save Issue').waitFor({timeout:30000});await host.locator('textarea').nth(1).fill('Heading wording is unclear for investors');await host.getByText('Save Issue').click();
 check('New person logs an issue',await host.getByText(/Saved as ISS-/).waitFor({timeout:20000}).then(()=>true).catch(()=>false));
 // a tester created by the admin with a password must fill details first
 await ap.fill('#nuName','omar');await ap.fill('#nuDisp','Omar Tester');await ap.fill('#nuPw',TPW);await ap.click('#newUser button[type=submit]');await ap.waitForTimeout(900);
 const c2=await b.newContext({viewport:{width:1300,height:900}});const p2=await c2.newPage();p2.on('pageerror',e=>errs.push('omar: '+e.message));
 await p2.goto(B+'/__review/login');await p2.fill('#u','omar');await p2.fill('#p',TPW);await p2.click('#go');await p2.waitForURL('**/__review/profile');check('A tester without details is taken to the details page after sign-in',true);
 await p2.goto(B+'/');await p2.waitForTimeout(800);check('...and cannot skip it by opening the website',p2.url().endsWith('/__review/profile'),p2.url());
 await p2.waitForFunction(()=>!document.getElementById('go').disabled);check('Details page does not ask for a password again',!(await p2.locator('#p').isVisible())&&(await p2.inputValue('#display_name'))==='Omar Tester');
 await p2.fill('#email','omar@mof.gov.sa');await p2.fill('#organization','Ministry Of Finance');await p2.fill('#department','Budget');await p2.fill('#designation','Economist');await p2.click('#go');await p2.waitForURL('**/__review/home');check('After saving details the tester reaches Home',true);
 await p2.click('a[href="/__review/profile"]');await p2.waitForFunction(()=>document.getElementById('organization').value==='Ministry Of Finance');check('Tester can reopen and edit their details later',true);
 // admin sees people
 await ap.reload();await ap.waitForSelector('#urows tr');await ap.waitForTimeout(600);const rows=await ap.textContent('#urows');
 check('Users list shows ministry and department',rows.includes('Ministry Of Planning, Digital Transformation')&&rows.includes('Ministry Of Finance, Budget'),rows.slice(0,300));
 await ap.locator('#urows tr',{hasText:'reem@example.org'}).locator('.lnk').click();await ap.waitForSelector('#person:not([hidden]) .prow');
 const prof=await ap.textContent('#pnProfile'),sub=await ap.textContent('#pnSub');
 check('Person view shows who they are',sub.includes('Business Analyst')&&prof.includes('reem@example.org')&&prof.includes('+966 55 000 1122')&&prof.includes('Yes'),prof);
 check('Person view counts what they did',(await ap.textContent('#pnStats')).includes('1Issues Reported'),await ap.textContent('#pnStats'));
 check('Person view lists the issue with its screenshot',(await ap.textContent('#pnList')).includes('Heading wording is unclear')&&(await ap.locator('#pnList img').count())===1);
 await ap.locator('.ptabs button[data-p=pages]').click();await ap.waitForTimeout(300);check('Person view shows pages they opened',(await ap.locator('#pnList .prow').count())>=1,await ap.textContent('#pnList'));
 await ap.locator('.ptabs button[data-p=activity]').click();await ap.waitForTimeout(300);const act=await ap.textContent('#pnList');check('Person view shows their activity, including joining',act.includes('Joined with the shared link')&&act.includes('Issue'),act.slice(0,300));
 await ap.screenshot({path:'/tmp/person.png'});
 await ap.locator('.ptabs button[data-p=issues]').click();await ap.locator('#pnList button.prow').first().click();await ap.waitForSelector('#detail h2');await ap.waitForTimeout(600);
 check('Clicking an issue in the person view opens it in the issue list',(await ap.textContent('#detail')).includes('Heading wording is unclear')&&await ap.locator('#person').isHidden());
 // optional field + join off
 await ap.click('#tabUsers');await ap.waitForSelector('#reqBox input');await ap.locator('#reqBox input[data-f=department]').uncheck();await ap.waitForTimeout(500);
 const p3=await (await b.newContext()).newPage();await p3.goto(link);await p3.waitForFunction(()=>!document.getElementById('go').disabled);check('A field the admin made optional is marked optional on the form',(await p3.textContent('label[for=department]')).includes('optional'));
 await p3.screenshot({path:'/tmp/join.png'});
 await ap.locator('#reqBox input[data-f=department]').check();await ap.uncheck('#joinOn');await ap.waitForTimeout(500);await p3.reload();await p3.waitForTimeout(900);check('With the join link off, the page says it is not active',(await p3.textContent('#hi')).includes('not active'),await p3.textContent('#hi'));
 // phone
 const m=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,storageState:await actx.storageState()});const mp=await m.newPage();await mp.goto(B+'/__review/admin#users');await mp.waitForSelector('#urows tr');await mp.locator('#urows .lnk').nth(1).click();await mp.waitForSelector('#person:not([hidden])');await mp.waitForTimeout(500);
 check('Phone: person view fits the screen',(await mp.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))<=1);await mp.screenshot({path:'/tmp/m-person.png'});
 const mj=await (await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true})).newPage();await mj.goto(B+'/__review/profile');await mj.waitForTimeout(800);check('Details page needs sign-in',/login/.test(mj.url()));
 check('No script errors',errs.length===0,errs.join('|'));console.log(fails?fails+' FAILED':'ALL PASSED');await b.close()})().catch(e=>{console.error('ABORT',e.message.slice(0,600));process.exit(1)});
