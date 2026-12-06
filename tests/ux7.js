const FP=async pg=>{await pg.waitForTimeout(900);await pg.evaluate(async()=>{const j=await (await fetch('/__review/api/admin/users')).json();for(const u of j.users)if(u.role==='tester'&&!u.profile_done)await fetch('/__review/api/admin/users/'+u.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({email:u.username+'@example.org',designation:'Analyst',department:'Digital',organization:'Test Ministry'})})})};
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');const crypto=require('crypto');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',TPW='Invite-'+crypto.randomBytes(8).toString('base64url');
let fails=0;const check=(n,ok,d)=>{if(!ok)fails++;console.log((ok?'PASS ':'FAIL ')+n+(d?'  ['+String(d).slice(0,200)+']':''))};
(async()=>{const b=await chromium.launch();const actx=await b.newContext({viewport:{width:1400,height:860}});await actx.grantPermissions(['clipboard-read','clipboard-write']);const ap=await actx.newPage();const errs=[];ap.on('pageerror',e=>errs.push('admin: '+e.message));
 await ap.goto(B+'/__review/login');await ap.fill('#u','admin');await ap.fill('#p',PW);await ap.click('#go');await ap.waitForSelector('#sl button',{state:'attached'});
 check('Home lists the first website by name, nothing hard-coded',(await ap.textContent('#siteNm'))==='example.com'&&!(await ap.content()).includes('iana'));
 check('Admin sees the four dashboard numbers on Home',await ap.locator('#stats').isVisible());
 // add a website
 await ap.click('#chg');await ap.fill('#siteUrl','www.iana.org/domains');check('Name is suggested from the address',(await ap.inputValue('#siteName'))==='iana.org');
 await ap.fill('#siteName','');await ap.click('#siteGo');await ap.waitForTimeout(700);check('A new website must be given a name',(await ap.textContent('#pmsg')).includes('name')&&(await ap.inputValue('#siteName'))!=='' );
 await ap.fill('#siteName','IANA Portal');await ap.click('#siteGo');await ap.waitForURL(B+'/');await ap.waitForTimeout(2500);
 check('The new website opens through Spotfix with the toolbar',/IANA|Internet Assigned/i.test(await ap.title())&&await ap.locator('#__review_host').getByText('Report Issue').isVisible(),await ap.title());
 check('Toolbar shows which website is being tested',(await ap.locator('#__review_host').locator('.site').textContent().catch(()=>'')).includes('IANA Portal'));
 const host=ap.locator('#__review_host');await host.getByText('Report Issue').click();await ap.locator('h1,h2,p').first().click({force:true});await host.getByText('Save Issue').waitFor({timeout:30000});await host.locator('textarea').nth(1).fill('Heading is wrong on IANA');
 const sevSel=host.locator('select').nth(1);await sevSel.selectOption('critical').catch(()=>{});await host.getByText('Save Issue').click();
 check('An issue is logged on the second website',await host.getByText(/Saved as ISS-/).waitFor({timeout:20000}).then(()=>true).catch(()=>false));
 await ap.goto(B+'/__review/home');await ap.waitForSelector('#sl button',{state:'attached'});check('Home shows both websites, the current one highlighted',(await ap.locator('#sl button').count())===2&&(await ap.textContent('#sl button.cur')).includes('IANA Portal')&&(await ap.textContent('#siteNm'))==='IANA Portal');
 await ap.click('#chg');await ap.fill('#siteUrl','https://www.iana.org/');await ap.fill('#siteName','Another Name');await ap.click('#siteGo');await ap.waitForURL(B+'/');await ap.goto(B+'/__review/home');await ap.waitForSelector('#sl button',{state:'attached'});
 check('Adding the same address again reuses the entry, no duplicate',(await ap.locator('#sl button').count())===2&&!(await ap.textContent('#sl')).includes('Another Name'));
 await ap.click('#chg');await ap.fill('#siteUrl','http://localhost:9999');await ap.fill('#siteName','x');await ap.click('#siteGo');await ap.waitForTimeout(600);check('Internal addresses are refused',/Internal|not allowed|private/i.test(await ap.textContent('#pmsg')),await ap.textContent('#pmsg'));
 // tester on a different site at the same time
 await ap.goto(B+'/__review/admin#users');await ap.waitForSelector('#urows tr');await ap.fill('#nuName','tester9');await ap.fill('#nuDisp','Tester Nine');await ap.click('#newUser button[type=submit]');await FP(ap);await ap.waitForTimeout(900);const link=await ap.inputValue('#invOut');
 await ap.click('#copyAll');await ap.waitForTimeout(400);check('Copy all pending invite links works',/1 invite links copied/.test(await ap.textContent('#uMsg')),await ap.textContent('#uMsg'));
 check('Websites are managed in the admin panel',(await ap.locator('#wrows tr').count())===2);
 const c=await b.newContext({viewport:{width:1300,height:800}});const p=await c.newPage();p.on('pageerror',e=>errs.push('tester: '+e.message));
 await p.goto(link);await p.waitForFunction(()=>!document.getElementById('go').disabled);await p.fill('#p',TPW);await p.fill('#p2',TPW);await p.click('#go');await p.waitForSelector('#sl button',{state:'attached'});
 check('Tester sees the websites, no admin numbers',(await p.locator('#sl button').count())===2&&!(await p.locator('#stats').isVisible()));
 await p.click('#chg');await p.locator('#sl button',{hasText:'example.com'}).first().click();await p.waitForURL(B+'/');await p.waitForTimeout(1500);check('Tester opens example.com',(await p.title())==='Example Domain');
 await ap.goto(B+'/');await ap.waitForTimeout(1500);check('Admin is still on the other website at the same time',/IANA|Internet Assigned/i.test(await ap.title()),await ap.title());
 const th=p.locator('#__review_host');await th.getByText('Report Issue').click();await p.locator('p').first().click({force:true});await th.getByText('Save Issue').waitFor({timeout:30000});await th.locator('textarea').nth(1).fill('Wrong paragraph on example');await th.getByText('Save Issue').click();
 const saved=await th.getByText(/Saved as ISS-/).waitFor({timeout:20000}).then(()=>true).catch(()=>false);check('Tester logs an issue on example.com',saved);
 // dashboard
 await ap.goto(B+'/__review/admin');await ap.waitForSelector('#dItems tr');await ap.waitForTimeout(500);
 check('Dashboard opens first and counts new issues',(await ap.textContent('#dReview'))==='2',await ap.textContent('#dReview'));
 const di=await ap.textContent('#dItems');check('Dashboard splits issues by website',di.includes('IANA Portal')&&di.includes('example.com'));
 check('Critical issue is highlighted',(await ap.textContent('#dHotList')).includes('Heading is wrong on IANA'));
 await ap.locator('#dItems tr',{hasText:'example.com'}).click();await ap.waitForSelector('#rows tr');await ap.waitForTimeout(600);
 check('Clicking a website filters the issue list to it',(await ap.locator('#rows tr').count())===1&&(await ap.textContent('#rows')).includes('Wrong paragraph'));
 // mark fixed via API for both
 const ids=await ap.evaluate(async()=>{const j=await (await fetch('/__review/api/admin/issues?status=')).json();const out=[];for(const i of j.issues){const r=await fetch('/__review/api/admin/issues/'+i.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status:'fixed'})});out.push(r.status)}return out});
 check('Admin marks both issues fixed',ids.length===2&&ids.every(x=>x===200),JSON.stringify(ids));
 await p.goto(B+'/__review/home');await p.waitForSelector('#retest:not([hidden])');check('Tester is told one fix is waiting for retest',await p.locator('#retest').isVisible()&&(await p.textContent('#retestTxt')).startsWith('1 issue'));
 await p.click('#retest');await p.waitForSelector('.it');check('Retest page lists only the tester\'s own fixed issue, with screenshot',(await p.locator('.it').count())===1&&(await p.locator('.it img').count())===1);
 const shotOk=await p.evaluate(async()=>{const r=await fetch(document.querySelector('.it img').src);return r.status});check('Tester can see the screenshot of their own issue',shotOk===200,shotOk);
 await p.getByRole('button',{name:'Still Broken'}).click();await p.getByRole('button',{name:'Send Back To The Team'}).click();await p.waitForTimeout(500);check('Failing a retest needs a reason',(await p.textContent('.it .msg')).includes('still wrong'));
 await p.fill('.it textarea','Paragraph is still the old one');await p.getByRole('button',{name:'Send Back To The Team'}).click();await p.waitForSelector('#none:not([hidden])');check('Failed retest goes back to the team',true);
 await ap.goto(B+'/__review/retest');await ap.waitForSelector('.it');check('Admin sees the remaining fixed issue for retest',(await ap.locator('.it').count())===1);
 await ap.getByRole('button',{name:'Passed, It Is Fixed'}).click();await ap.waitForSelector('#none:not([hidden])');
 await ap.goto(B+'/__review/admin');await ap.waitForSelector('#dItems tr');await ap.waitForTimeout(500);
 check('Dashboard: one fix remaining, one verified, 50% progress',(await ap.textContent('#dFix'))==='1'&&(await ap.textContent('#dClosed'))==='1'&&(await ap.textContent('#dProgT')).startsWith('50%'),await ap.textContent('#dProgT'));
 await ap.click('#tabActivity');await ap.waitForSelector('#aRows tr');const act=await ap.textContent('#aRows');check('Activity log records website added and retests',act.includes('IANA Portal')&&/Passed/.test(act)&&/Failed, reopened/.test(act));
 // files: name + dedupe
 fs.writeFileSync('/tmp/t1.csv','a,b\n1,2\n');fs.writeFileSync('/tmp/t2.csv','a,b\n1,2\n');fs.writeFileSync('/tmp/t3.csv','x,y\n9,9\n');
 await p.goto(B+'/__review/files');await p.waitForSelector('#pickBtn');await p.setInputFiles('#pick','/tmp/t1.csv');await p.waitForSelector('#upName');check('Upload asks for a name, suggested from the file',(await p.inputValue('#upName'))==='t1');
 await p.fill('#upName','Budget Sheet');await p.click('#upGo');await p.waitForFunction(()=>/#f=\d+/.test(location.hash));const f1=await p.evaluate(()=>location.hash);await p.waitForFunction(()=>document.getElementById('title').textContent==='Budget Sheet',null,{timeout:8000}).catch(()=>{});check('File is saved under the given name',(await p.textContent('#title'))==='Budget Sheet');
 await p.goto(B+'/__review/files');await p.waitForSelector('#pickBtn');await p.setInputFiles('#pick','/tmp/t2.csv');await p.waitForSelector('#upName');await p.fill('#upName','Something Else');await p.click('#upGo');await p.waitForFunction(()=>/#f=\d+/.test(location.hash));
 check('Same file again opens the existing entry',(await p.evaluate(()=>location.hash))===f1);
 await p.goto(B+'/__review/files');await p.waitForSelector('#pickBtn');await p.setInputFiles('#pick','/tmp/t3.csv');await p.waitForSelector('#upName');await p.fill('#upName','budget sheet');await p.click('#upGo');await p.waitForFunction(()=>/#f=\d+/.test(location.hash));
 check('Same name again opens the existing entry',(await p.evaluate(()=>location.hash))===f1);
 await p.goto(B+'/__review/files');await p.waitForSelector('#rows tr, #list tr.row');check('Only one file is listed',(await p.locator('tr.row').count())===1,await p.locator('tr.row').count());
 // phone
 const m=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,storageState:await actx.storageState()});const mp=await m.newPage();mp.on('pageerror',e=>errs.push('phone: '+e.message));
 for(const [n,u,w] of [['home','/__review/home','.go'],['admin-dash','/__review/admin','#dItems tr'],['admin-issues','/__review/admin#issues','#rows tr'],['admin-users','/__review/admin#users','#urows tr'],['admin-activity','/__review/admin#activity','#aRows tr'],['retest','/__review/retest','main'],['files','/__review/files','#pickBtn'],['guide','/__review/guide','body'],['login','/__review/login?x=1','body']]){
  await mp.goto(B+u);await mp.waitForSelector(w).catch(()=>{});await mp.waitForTimeout(900);const ov=await mp.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
  check('Phone: '+n+' has no sideways scrolling',ov<=1,'overflow '+ov+'px');await mp.screenshot({path:'/tmp/m-'+n+'.png',fullPage:true})}
 await ap.setViewportSize({width:1400,height:900});for(const [n,u,w] of [['home','/__review/home','.go'],['admin','/__review/admin','#dItems tr'],['login','/__review/login?z=1','body'],['retest','/__review/retest','main']]){await ap.goto(B+u);await ap.waitForSelector(w);await ap.waitForTimeout(1000);if(n==='home'){await ap.click('#chg');await ap.waitForTimeout(400)}await ap.screenshot({path:'/tmp/d-'+n+'.png'})}
 check('No script errors',errs.length===0,errs.join('|'));console.log(fails?fails+' FAILED':'ALL PASSED');await b.close()})().catch(e=>{console.error('ABORT',e.message.slice(0,600));process.exit(1)});
