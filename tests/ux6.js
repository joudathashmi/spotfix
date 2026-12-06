const FP=async pg=>{await pg.waitForTimeout(900);await pg.evaluate(async()=>{const j=await (await fetch('/__review/api/admin/users')).json();for(const u of j.users)if(u.role==='tester'&&!u.profile_done)await fetch('/__review/api/admin/users/'+u.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({email:u.username+'@example.org',designation:'Analyst',department:'Digital',organization:'Test Ministry'})})})};
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');const crypto=require('crypto');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',TPW='Invite-'+crypto.randomBytes(8).toString('base64url');
const check=(n,ok,d)=>console.log((ok?'PASS ':'FAIL ')+n+(d?'  ['+String(d).slice(0,160)+']':''));
(async()=>{const b=await chromium.launch();const actx=await b.newContext({viewport:{width:1400,height:860}});await actx.grantPermissions(['clipboard-read','clipboard-write']);const ap=await actx.newPage();const errs=[];ap.on('pageerror',e=>errs.push(e.message.slice(0,150)));
 await ap.goto(B+'/__review/login');await ap.fill('#u','admin');await ap.fill('#p',PW);await ap.click('#go');await ap.waitForSelector('.go');await ap.goto(B+'/__review/admin');await ap.click('#tabUsers');await ap.waitForSelector('#urows tr');
 const rows=await ap.textContent('#urows');check('Three seeded testers exist and are waiting for a password',['tester1','tester2','tester3'].every(x=>rows.includes(x))&&(rows.match(/Invited, password not set/g)||[]).length===3);
 await ap.locator('#urows tr',{hasText:'tester1'}).getByText('Copy Invite Link').click();await ap.waitForTimeout(500);const link=await ap.inputValue('#invOut');check('Admin can copy an invite link',/\/__review\/invite\?t=/.test(link));
 const c=await b.newContext({viewport:{width:1300,height:800}});const p=await c.newPage();
 await p.goto(B+'/__review/login');await p.fill('#u','tester1');await p.fill('#p','anything-at-all');await p.click('#go');await p.waitForTimeout(600);check('A user without a password cannot sign in',(await p.textContent('#msg')).includes('Wrong user name'));
 await p.goto(link);await p.waitForFunction(()=>!document.getElementById('go').disabled);check('Invite page greets the user by name',(await p.textContent('#hi')).includes('Tester One')&&(await p.textContent('#hi')).includes('tester1'),await p.textContent('#hi'));
 await p.fill('#p',TPW);await p.fill('#p2',TPW);await p.click('#go');await p.waitForSelector('.go');check('User sets their own password and lands on the home page',p.url().endsWith('/__review/home')&&!(await p.locator('#adm').isVisible()));
 const p2=await (await b.newContext()).newPage();await p2.goto(link);await p2.waitForTimeout(800);check('A used invite link stops working',(await p2.textContent('#hi')).includes('no longer valid'));
 // new user by invite from the form
 await ap.fill('#nuName','reviewer1');await ap.fill('#nuDisp','Reviewer One');await ap.click('#newUser button[type=submit]');await FP(ap);await ap.waitForTimeout(900);check('Adding a user without a password produces an invite link',/invite\?t=/.test(await ap.inputValue('#invOut'))&&(await ap.textContent('#urows')).includes('reviewer1'));
 // change site under test
 check('Site field shows the current site',(await ap.inputValue('#siteUrl'))==='https://www.iana.org');
 await ap.fill('#siteUrl','http://localhost:9999');await ap.click('#saveSite');await ap.waitForTimeout(500);check('An internal address is refused',(await ap.textContent('#uMsg')).includes('Internal network'),await ap.textContent('#uMsg'));
 await ap.fill('#siteUrl','not a url');await ap.click('#saveSite');await ap.waitForTimeout(500);check('A bad address is refused',(await ap.textContent('#uMsg')).includes('not a valid address'));
 await ap.fill('#siteUrl','https://example.com/some/page');await ap.click('#saveSite');await ap.waitForTimeout(700);check('Site can be changed from the admin panel',(await ap.textContent('#uMsg')).includes('https://example.com')&&(await ap.inputValue('#siteUrl'))==='https://example.com');
 await p.goto(B+'/');await p.waitForLoadState('networkidle').catch(()=>{});await p.waitForTimeout(1500);
 check('Tester now sees the new site, with the toolbar',(await p.title())==='Example Domain'&&await p.locator('#__review_host').getByText('Report Issue').isVisible());
 const host=p.locator('#__review_host');await host.getByText('Report Issue').click();await p.locator('p').first().click({force:true});await host.getByText('Save Issue').waitFor({timeout:30000});await host.locator('textarea').nth(1).fill('Check on the second site');await host.getByText('Save Issue').click();
 check('An issue can be logged on the new site',await host.getByText(/Saved as ISS-/).waitFor({timeout:15000}).then(()=>true).catch(()=>false));
 await p.goto(B+'/__review/home');await p.waitForSelector('#site');await p.waitForTimeout(500);check('Home page shows the new site name',(await p.textContent('#site'))==='example.com',await p.textContent('#site'));
 await ap.click('#tabActivity');await ap.waitForSelector('#aRows tr');const act=await ap.textContent('#aRows');check('Site change and invite use are in the activity log',act.includes('https://www.iana.org -> https://example.com')&&act.includes('Password set from an invite link'));
 await ap.click('#tabUsers');await ap.fill('#siteUrl','https://www.iana.org');await ap.click('#saveSite');await ap.waitForTimeout(700);
 check('No script errors',errs.length===0,errs.join('|'));await b.close()})().catch(e=>{console.error('ABORT',e.message.slice(0,500));process.exit(1)});
