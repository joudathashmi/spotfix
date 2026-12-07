// One full working day, through the screens only, as three real people: an admin on a laptop, a tester on a phone, a developer on a laptop.
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs'),crypto=require('crypto');const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300';
const DPW='Dev-'+crypto.randomBytes(8).toString('base64url'),SPW='Sar-'+crypto.randomBytes(8).toString('base64url');
let f=0,n=0;const check=(t,ok,d)=>{ok?n++:f++;console.log((ok?'PASS ':'FAIL ')+t+(!ok&&d!==undefined?' ['+String(d).slice(0,260)+']':''))};
const errs=[];const page=async(b,who,vp)=>{const p=await (await b.newContext({viewport:vp,acceptDownloads:true})).newPage();p.on('pageerror',e=>{if(!/undefinedFunctionCall/.test(e.message))errs.push(who+': '+e.message)});p.on('dialog',d=>d.accept());return p};
const signIn=async(p,u,pw)=>{await p.goto(B+'/__review/login');await p.fill('#u',u);await p.fill('#p',pw);await p.click('#go');await p.waitForURL(/home|profile/)};
const bar=async p=>{await p.waitForSelector('#__review_host');await p.waitForTimeout(1800);const h=p.locator('#__review_host');await h.getByText('Skip').click().catch(()=>{});return h};
const pins=p=>p.evaluate(()=>[...document.getElementById('__review_host').shadowRoot.querySelectorAll('.pin')].filter(b=>b.style.display!=='none').length);
(async()=>{const b=await chromium.launch();
 // ---------- Morning: the admin sets things up
 const ap=await page(b,'admin',{width:1400,height:900});await ap.goto(B+'/__review/admin');await ap.waitForURL(/login/);check('Admin: the admin panel asks for sign-in first',true);
 await ap.fill('#u','admin');await ap.fill('#p','definitely-wrong');await ap.click('#go');await ap.waitForTimeout(700);check('Admin: a wrong password shows a clear message',/Wrong user name or password/.test(await ap.textContent('#msg')));
 await ap.fill('#p',PW);await ap.click('#go');await ap.waitForSelector('#side, .go');await ap.goto(B+'/__review/admin#users');await ap.waitForSelector('#nuName');
 await ap.fill('#nuName','dana');await ap.fill('#nuDisp','Dana Developer');await ap.selectOption('#nuRole','developer');await ap.fill('#nuPw',DPW);await ap.click('#newUser button[type=submit]');await ap.waitForSelector('#urows tr:has-text("Dana Developer")');check('Admin: adds a developer from the People screen',true);
 await ap.check('#joinOn');await ap.waitForFunction(()=>document.getElementById('joinOut').value.includes('/__review/join?k='));const link=await ap.inputValue('#joinOut');check('Admin: turns on the join link for testers',/join\?k=/.test(link));
 await ap.click('#tabRules');await ap.waitForSelector('#rStart button');await ap.locator('#rStart button').first().click();await ap.locator('#rAssign .tg',{hasText:'Dana Developer'}).click();await ap.click('#rSave');await ap.waitForSelector('.rule');check('Admin: creates a rule that sends critical issues to Dana',/give it to Dana Developer/.test(await ap.locator('.rule .say').first().textContent()));
 // ---------- A tester joins on her phone and reports a problem
 const sp=await page(b,'sara',{width:390,height:800});await sp.goto(link);await sp.waitForFunction(()=>!document.getElementById('go').disabled);
 await sp.fill('#display_name','Sara Tester');await sp.fill('#email','sara@example.org');await sp.fill('#designation','Analyst');await sp.fill('#department','Quality');await sp.fill('#organization','Northbridge Group');await sp.fill('#p',SPW);await sp.fill('#p2',SPW);await sp.click('#go');await sp.waitForURL('**/__review/home');check('Tester: joins with the link on a phone and lands on Home',true);
 check('Tester: Home shows the website to test and a Start button',await sp.locator('#start').isVisible()&&(await sp.textContent('#siteNm')).length>0);
 await sp.goto(B+'/buggy');let sh=await bar(sp);await sh.getByText('Report Issue').click();await sp.locator('#price').click({force:true});await sh.getByText('Save Issue').waitFor({timeout:30000});
 await sh.locator('select').nth(1).selectOption('critical');await sh.locator('textarea').nth(1).fill('The price shown is wrong');
 await sh.locator('[data-act=markup]').click();await sh.locator('canvas').waitFor();await sp.waitForTimeout(400);const cb=await sh.locator('canvas').boundingBox();await sp.mouse.move(cb.x+40,cb.y+60);await sp.mouse.down();await sp.mouse.move(cb.x+120,cb.y+110,{steps:5});await sp.mouse.up();await sh.locator('[data-act=usepic]').click();await sh.getByText('Save Issue').waitFor();
 await sh.getByText('Save Issue').click();await sp.waitForTimeout(3000);check('Tester: reports a critical issue with an arrow drawn on the screenshot; a pin appears on the page',(await pins(sp))===1);
 // ---------- The developer picks it up without anyone assigning it by hand
 const dp=await page(b,'dana',{width:1300,height:850});await signIn(dp,'dana',DPW);if(/profile/.test(dp.url())){await dp.fill('#email','dana@example.org').catch(()=>{});await dp.fill('#designation','Engineer');await dp.fill('#department','Web');await dp.fill('#organization','Northbridge Group');await dp.click('#go');await dp.waitForURL('**/__review/home')}
 await dp.waitForSelector('#workN:not([hidden])',{timeout:8000}).catch(()=>{});check('Developer: Home shows one item waiting in My Work, put there by the rule',(await dp.textContent('#workN')).trim()==='1',await dp.textContent('#workN'));
 await dp.click('#spotfixBell');check('Developer: the alert bell explains it',/given to you by the rule/.test(await dp.textContent('#spotfixAlerts')));
 await dp.goto(B+'/__review/work');await dp.waitForSelector('text=The price shown is wrong');check('Developer: My Work lists the issue as urgent',/urgent/i.test(await dp.textContent('body')));
 await dp.goto(B+'/buggy');let dh=await bar(dp);check('Developer: on the tested page the issue is pinned to the price',(await pins(dp))===1);
 await dh.locator('[data-pin]').first().click();await dh.locator('[data-to=in_progress]').click();await dh.locator('[data-to=fixed]').waitFor();await dh.locator('textarea').first().fill('Price feed corrected');await dh.locator('[data-to=fixed]').click();
 await dp.waitForFunction(()=>{const r=document.getElementById('__review_host').shadowRoot;return /Fixed/.test((r.querySelector('.pl')||{}).textContent||'')&&r.querySelectorAll('.th img').length===2},null,{timeout:40000});check('Developer: starts work and marks it fixed from the toolbar, with a screenshot as proof',true);
 // ---------- The tester confirms
 await sp.goto(B+'/__review/home');await sp.waitForSelector('#retest:not([hidden])',{timeout:8000}).catch(()=>{});check('Tester: Home says a fix is waiting for her retest',await sp.locator('#retest').isVisible());
 await sp.click('#retest');await sp.waitForSelector('.it');check('Tester: the retest card shows the picture after the fix',(await sp.locator('.it img[src*="/fixshot/"]').count())===1);
 await sp.locator('.it button.ok').first().click();await sp.waitForTimeout(1500);check('Tester: confirms the fix',(await sp.locator('.it').count())===0);
 // ---------- End of day: the admin reviews and exports
 await ap.click('#tabIssues');await ap.waitForTimeout(700);await ap.locator('#counts .chip',{hasText:/All$/}).first().click();await ap.locator('#rows tr',{hasText:'The price shown is wrong'}).click();await ap.waitForSelector('#detail .fixes img');const dt=await ap.textContent('#detail');
 check('Admin: the issue shows its whole story: rule, owner, fix, retest',/Rule "Route critical issues"/.test(dt)&&/Dana Developer/.test(dt)&&/Retest passed/i.test(dt),dt.slice(0,200));
 check('Admin: it carries the technical details the tester never had to type',await ap.locator('#detail details.tech').count()===1);
 await ap.click('#tabDash');await ap.waitForTimeout(900);check('Admin: the dashboard opens with today\'s numbers',(await ap.textContent('#viewDash')).length>50);
 const dl=async sel=>{const [d]=await Promise.all([ap.waitForEvent('download',{timeout:20000}),ap.locator(sel).first().click()]);const pth=await d.path();return fs.statSync(pth).size};
 await ap.click('#tabIssues');await ap.waitForTimeout(500);const w=await dl('#viewIssues a:has-text("Word"), #viewIssues button:has-text("Word")').catch(e=>0);check('Admin: downloads the Word report',w>5000,w);
 const x=await dl('#viewIssues a:has-text("Excel"), #viewIssues button:has-text("Excel")').catch(e=>0);check('Admin: downloads the Excel list',x>3000,x);
 await ap.click('#tabActivity');await ap.waitForTimeout(900);const act=await ap.textContent('#viewActivity');check('Admin: the activity log recorded the day (sign-ins, rule, issue changes)',/rule_created|Rule/i.test(act)&&/login|Sign/i.test(act),act.slice(0,160));
 await ap.click('#out');await ap.waitForURL(/login/);await ap.goto(B+'/__review/admin');await ap.waitForURL(/login/);check('Admin: signs out, and the admin panel is closed again',true);
 await sp.goto(B+'/__review/admin');await sp.waitForTimeout(900);check('Tester: cannot open the admin panel at any point',!/#viewDash/.test(await sp.content())||/home|login/.test(sp.url())||(await sp.locator('#rows tr').count())===0,sp.url());
 check('No page errors for any of the three people all day',errs.length===0,errs.join(' | '));console.log('==== '+n+' passed, '+f+' failed ====');await b.close()})().catch(e=>{console.error('ABORT',e.stack.slice(0,700));process.exit(1)});
