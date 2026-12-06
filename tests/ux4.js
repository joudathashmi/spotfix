const FP=async pg=>{await pg.waitForTimeout(900);await pg.evaluate(async()=>{const j=await (await fetch('/__review/api/admin/users')).json();for(const u of j.users)if(u.role==='tester'&&!u.profile_done)await fetch('/__review/api/admin/users/'+u.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({email:u.username+'@example.org',designation:'Analyst',department:'Digital',organization:'Test Ministry'})})})};
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',TPW='Tester-'+PW;
const check=(n,ok,d)=>console.log((ok?'PASS ':'FAIL ')+n+(d?'  ['+String(d).slice(0,200)+']':''));
const settle=async p=>{await p.waitForLoadState('networkidle',{timeout:45000}).catch(()=>{});await p.waitForTimeout(2500)};
(async()=>{const b=await chromium.launch();
 const actx=await b.newContext({viewport:{width:1440,height:900},acceptDownloads:true});const ap=await actx.newPage();const aerr=[];ap.on('pageerror',e=>aerr.push(e.message.slice(0,150)));
 await ap.goto(B+'/__review/login');await ap.fill('#u','admin');await ap.fill('#p','wrong-one');await ap.click('#go');await ap.waitForTimeout(600);
 await ap.fill('#p',PW);await ap.click('#go');await ap.waitForURL(u=>/__review\/(home|admin)/.test(u.href));await ap.goto(B+'/__review/admin#issues');
 await ap.click('#tabUsers');await ap.fill('#nuName','noura');await ap.fill('#nuDisp','Noura Tester');await ap.fill('#nuPw',TPW);await ap.click('#newUser button[type=submit]');await FP(ap);await ap.waitForTimeout(700);
 await ap.fill('#nuName','khalid');await ap.fill('#nuDisp','Khalid Tester');await ap.fill('#nuPw',TPW);await ap.click('#newUser button[type=submit]');await FP(ap);await ap.waitForTimeout(700);
 await ap.fill('#cycle','UAT Round 2');await ap.click('#saveCycle');await ap.waitForTimeout(500);
 check('Tracking switch is on by default',await ap.isChecked('#track'));
 // testers
 for(const [name,pages,report] of [['noura',['/','/sectors','/investment-competitiveness'],true],['khalid',['/','/why-saudi'],false]]){
  const c=await b.newContext({viewport:{width:1366,height:850}});const p=await c.newPage();await p.goto(B+pages[0]);await p.fill('#u',name);await p.fill('#p',TPW);await p.click('#go');await settle(p);await p.goto(B+'/');await settle(p);await p.waitForTimeout(1500);
  for(const pg of pages.slice(1)){await p.goto(B+pg);await settle(p)}
  if(report){const host=p.locator('#__review_host');await host.getByText('Report Issue').click();await p.locator('h1:visible').first().click({force:true});await host.getByText('Save Issue').waitFor({timeout:40000});
   await host.locator('textarea').nth(1).fill('Check this heading');await host.getByText('Save Issue').click();await host.getByText(/Saved as ISS-0001/).waitFor({timeout:15000});await p.waitForTimeout(1000);
   // SPA navigation by clicking a link
   await p.goto(B+'/');await settle(p);
   await host.getByText('Menu',{exact:true}).click();await host.getByText('Sign Out').click();await p.waitForURL('**/__review/login');}
  await c.close();}
 // admin actions
 await ap.click('#tabIssues');await ap.waitForSelector('#rows tr');await ap.locator('#rows tr').first().click();await ap.waitForSelector('#detail img');
 await ap.locator('#detail select').nth(1).selectOption('critical');await ap.locator('#detail select').nth(0).selectOption('confirmed');await ap.locator('#detail input').nth(1).fill('Agreed in review');await ap.locator('#dOwner').selectOption({index:1});await ap.getByText('Save Changes').click();await ap.waitForTimeout(1200);
 let d=await Promise.all([ap.waitForEvent('download'),ap.click('#xXls')]);await d[0].path();
 await ap.uncheck('#xShots');d=await Promise.all([ap.waitForEvent('download'),ap.click('#xDoc')]);await d[0].saveAs('/tmp/ux/noshots.docx');check('Word report without screenshots is small',fs.statSync('/tmp/ux/noshots.docx').size<40000,fs.statSync('/tmp/ux/noshots.docx').size);
 await ap.click('#tabUsers');await ap.waitForTimeout(500);await ap.locator('#urows tr',{hasText:'khalid'}).locator('input').fill('Reset-'+PW);await ap.locator('#urows tr',{hasText:'khalid'}).getByText('Reset Password').click();await ap.waitForTimeout(600);
 await ap.locator('#urows tr',{hasText:'khalid'}).locator('select').selectOption('admin');await ap.waitForTimeout(600);await ap.locator('#urows tr',{hasText:'khalid'}).getByText('Disable').click();await ap.waitForTimeout(600);
 // activity tab
 await ap.click('#tabActivity');await ap.waitForSelector('#aRows tr');await ap.waitForTimeout(500);
 const all=await ap.textContent('#aRows');
 const want={'failed sign-in':'Sign-In Failed','sign-in':'Signed In','sign-out':'Signed Out','user created':'User Created','issue logged':'Issue Logged','issue changed':'Issue Changed','excel download':'Excel List Downloaded','word download':'Word Report Downloaded','password reset':'Password Reset','user changed':'User Changed','setting changed':'Setting Changed'};
 for(const k in want)check('Activity log records: '+k,all.includes(want[k]));
 check('Issue change shows old and new values',all.includes('severity: medium -> critical')&&all.includes('status: new -> confirmed (Agreed in review)')&&all.includes('owner: '),(all.match(/status: new[^W]{0,120}/)||[''])[0]);
 check('User change shows what changed',all.includes('role: tester -> admin')&&all.includes('Account disabled'));
 check('No password appears anywhere in the log',!all.includes(PW)&&!all.includes('wrong-one'));
 check('Network address is recorded',/127\.0\.0\.1|::1/.test(all));
 await ap.screenshot({path:'/tmp/ux/activity.png'});
 await ap.selectOption('#aGroup','signin');await ap.waitForTimeout(600);const si=await ap.textContent('#aRows');check('Kind filter: sign-ins only',si.includes('Signed In')&&!si.includes('Issue Logged'));
 await ap.selectOption('#aGroup','');await ap.selectOption('#aUser','noura');await ap.waitForTimeout(600);const nu=await ap.textContent('#aRows');check('Person filter: one tester only',nu.includes('Issue Logged')&&!nu.includes('User Created'),await ap.textContent('#aCount'));
 await ap.selectOption('#aUser','');await ap.fill('#aFrom','2030-01-01');await ap.dispatchEvent('#aFrom','change');await ap.waitForTimeout(600);check('Date filter with no matches shows a message',await ap.locator('#aEmpty').isVisible());
 await ap.fill('#aFrom','');await ap.dispatchEvent('#aFrom','change');await ap.waitForTimeout(500);
 d=await Promise.all([ap.waitForEvent('download'),ap.click('#aXls')]);await d[0].saveAs('/tmp/ux/activity.xlsx');check('Activity log downloads as Excel',fs.statSync('/tmp/ux/activity.xlsx').size>5000,d[0].suggestedFilename());
 // coverage
 await ap.click('#tabCoverage');await ap.waitForSelector('#covT tr');await ap.waitForTimeout(600);
 const ct=await ap.locator('#covT tr',{hasText:'Noura'}).textContent(),ck=await ap.locator('#covT tr',{hasText:'Khalid'}).textContent();
 check('Coverage by tester: Noura opened 3 pages and logged 1 issue',/Noura Tester3\d+1/.test(ct),ct);
 check('Coverage by tester: Khalid opened 2 pages and logged 0 issues',/Khalid Tester.*?2\d+0/.test(ck),ck);
 const cp=await ap.textContent('#covP');check('Coverage by page lists the pages visited',cp.includes('/sectors')&&cp.includes('/why-saudi')&&cp.includes('/investment-competitiveness'));
 const home=await ap.locator('#covP tr').filter({hasText:/^\/\s/}).first().textContent().catch(()=> '');check('Home page shows 2 testers',/2/.test(home),home);
 await ap.screenshot({path:'/tmp/ux/coverage.png'});
 await ap.locator('#covT tr',{hasText:'Noura'}).click();await ap.waitForTimeout(700);check('Selecting a tester shows only their pages',(await ap.textContent('#covPTitle')).includes('Noura Tester')&&!(await ap.textContent('#covP')).includes('/why-saudi'),await ap.textContent('#covPTitle'));
 // tracking off
 await ap.click('#tabUsers');await ap.uncheck('#track');await ap.waitForTimeout(600);
 const c=await b.newContext();const p=await c.newPage();await p.goto(B+'/saudi-incentives');await p.fill('#u','noura');await p.fill('#p',TPW);await p.click('#go');await settle(p);await c.close();
 await ap.click('#tabCoverage');await ap.waitForTimeout(800);check('With tracking off, new page visits are not recorded',!(await ap.textContent('#covP')).includes('/saudi-incentives')&&(await ap.textContent('#covNote')).includes('turned off'));
 await ap.click('#tabUsers');await ap.check('#track');await ap.waitForTimeout(400);
 await ap.click('#lang');await ap.click('#tabActivity');await ap.waitForTimeout(800);check('Activity log in Arabic',(await ap.textContent('#aRows')).includes('تسجيل ملاحظة'));await ap.click('#lang');
 check('No script errors in admin panel',aerr.length===0,aerr.join('|'));
 await b.close()})().catch(e=>{console.error('ABORT',e.message.slice(0,600));process.exit(1)});
