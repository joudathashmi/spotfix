// Browser journey for the workflow: project, owner, developer work page, question and answer, fix, retest, board drag, overdue.
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');const crypto=require('crypto');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',TPW='Flow-'+crypto.randomBytes(8).toString('base64url');
let fails=0;const check=(n,ok,d)=>{if(!ok)fails++;console.log((ok?'PASS ':'FAIL ')+n+(d!==undefined&&!ok?'  ['+String(d).slice(0,240)+']':''))};
(async()=>{const b=await chromium.launch();const errs=[];const ctx=async()=>{const c=await b.newContext({viewport:{width:1440,height:900}});const p=await c.newPage();p.on('pageerror',e=>errs.push(e.message));return p};
 const ap=await ctx();await ap.goto(B+'/__review/login');await ap.fill('#u','admin');await ap.fill('#p',PW);await ap.click('#go');await ap.waitForSelector('.go');
 // people
 await ap.evaluate(async(pw)=>{const P=(u,b)=>fetch('/__review/api'+u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(r=>r.json());const Q=(u,b)=>fetch('/__review/api'+u,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(b)});
  for(const [u,n,r] of [['dana','Dana Developer','developer'],['tariq','Tariq Tester','tester']]){const j=await P('/admin/users',{username:u,display_name:n,password:pw,role:r});await Q('/admin/users/'+j.id,{email:u+'@example.org',designation:'Analyst',department:'Product',organization:'Northbridge Group'})}},TPW);
 const login=async(u)=>{const p=await ctx();await p.goto(B+'/__review/login');await p.fill('#u',u);await p.fill('#p',TPW);await p.click('#go');await p.waitForSelector('.go');return p};
 const tp=await login('tariq'),dp=await login('dana');
 // admin: project + deadline settings
 await ap.goto(B+'/__review/admin#sites');await ap.waitForSelector('#pjList .pjrow');check('Projects card shows the General project',(await ap.locator('#pjList .pjrow').count())===1);
 await ap.fill('#pjName','Portal Relaunch');await ap.fill('#pjDesc','UAT for the new portal');await ap.selectOption('#pjOpen','0');await ap.click('#newProj button[type=submit]');await ap.waitForFunction(()=>document.querySelectorAll('#pjList .pjrow').length===2);check('Admin adds a members-only project',true);
 await ap.locator('#pjList .pjrow').nth(1).locator('summary').click();await ap.locator('#pjList .pjrow').nth(1).locator('.mem label',{hasText:'Dana Developer'}).locator('input').check();await ap.locator('#pjList .pjrow').nth(1).locator('.mem label',{hasText:'Tariq Tester'}).locator('input').check();await ap.locator('#pjList .pjrow').nth(1).getByText('Save',{exact:true}).click();await ap.waitForTimeout(800);
 check('Members are saved',(await ap.locator('#pjList .pjrow').nth(1).locator('summary').textContent()).includes('(2)'),await ap.locator('#pjList .pjrow').nth(1).locator('summary').textContent());
 check('Days Allowed To Fix shows a value per severity',(await ap.inputValue('#sla_critical'))==='1'&&(await ap.inputValue('#sla_low'))==='14');
 await ap.waitForSelector('#wrows tr');await ap.locator('#wrows tr').first().locator('select').selectOption({label:'Portal Relaunch'});await ap.waitForTimeout(700);check('Website is moved into the project',(await ap.textContent('#wMsg')).includes('Saved'),await ap.textContent('#wMsg'));
 // tester reports
 await tp.goto(B+'/');await tp.waitForTimeout(2500);const host=tp.locator('#__review_host');await host.getByText('Skip').click().catch(()=>{});await host.getByText('Report Issue').click();await tp.locator('h1,p').first().click({force:true});await host.getByText('Save Issue').waitFor({timeout:30000});await host.locator('textarea').nth(1).fill('Main heading is misleading');await host.locator('select').nth(1).selectOption('critical').catch(()=>{});await host.getByText('Save Issue').click();
 check('Tester reports an issue on the project website',await host.getByText(/Saved as ISS-/).waitFor({timeout:20000}).then(()=>true).catch(()=>false));
 await tp.evaluate(async()=>{for(const [c,s] of [['Footer link broken','high'],['Colour contrast too low','medium'],['Wrong date format','low']])await fetch('/__review/api/issues',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({path:'/',title:'Page',selector:'p',tag:'p',element_text:'',comment:c,type:'functional',severity:s})})});
 // admin assigns
 await ap.goto(B+'/__review/admin#issues');await ap.waitForSelector('#rows tr');await ap.locator('#rows tr',{hasText:'Main heading is misleading'}).click();await ap.waitForSelector('#dOwner');
 check('Issue shows a due date from its severity',(await ap.inputValue('#dDue'))!=='');
 await ap.selectOption('#dOwner',{label:'Dana Developer (Developer)'});await ap.selectOption('#dPrio','urgent');await ap.locator('#detail select').first().selectOption('confirmed');await ap.locator('#detail .btn.p').first().click();await ap.waitForTimeout(1200);
 check('Admin sets owner, priority and status; the row shows the owner',(await ap.locator('#rows tr',{hasText:'Main heading is misleading'}).textContent()).includes('Dana Developer'));
 await ap.waitForSelector('#newC');await ap.fill('#newC','@dana please fix before Thursday.');await ap.click('#addC');await ap.waitForFunction(()=>document.querySelectorAll('#cBox .cm').length===1);check('Admin comments on the issue',true);
 // developer
 await dp.goto(B+'/__review/home');await dp.waitForSelector('#workN:not([hidden])');check('Developer sees an unread count on My Work',(await dp.textContent('#workN'))==='2',await dp.textContent('#workN'));
 await dp.click('#workL');await dp.waitForSelector('#list .row');check('My Work lists the assigned issue',(await dp.locator('#list .row').count())===1&&(await dp.textContent('#list')).includes('Main heading is misleading'));
 check('Updates panel shows the assignment and the mention',/given to you/.test(await dp.textContent('#updList'))&&/mentioned you/.test(await dp.textContent('#updList')),(await dp.textContent('#updList')).slice(0,200));
 await dp.locator('#list .row').first().click();await dp.waitForSelector('#detail .acts button[data-to]');
 const tos=await dp.locator('#detail .acts button[data-to]').evaluateAll(n=>n.map(x=>x.getAttribute('data-to')).sort().join());check('Developer is offered Start Work and Ask A Question only',tos==='in_progress,needs_clarification',tos);
 check('Developer sees the screenshot and the admin comment',(await dp.locator('#detail img:visible').count())===1&&(await dp.textContent('#detail')).includes('please fix before Thursday'));
 await dp.locator('#detail button[data-to=needs_clarification]').click();await dp.fill('#detail textarea:not(#newC)','Which wording do you expect?');await dp.locator('#detail button[data-to=needs_clarification]').click();await dp.waitForFunction(()=>/Needs Clarification/.test(document.querySelector('#detail h2').textContent));check('Developer asks a question',true);
 // tester answers
 await tp.goto(B+'/__review/work');await tp.waitForSelector('#list .row');check('Tester work page opens on what they reported',(await tp.getAttribute('.tabs button[data-k=reported]','aria-selected'))==='true'&&(await tp.locator('#list .row').count())===4);
 check('Tester has no Ready To Pick Up tab',await tp.locator('#tabUnowned').isHidden());
 await tp.locator('#list .row',{hasText:'Main heading is misleading'}).click();await tp.waitForSelector('#detail button[data-to=new]');check('Tester sees the question',(await tp.textContent('#detail')).includes('Which wording do you expect?'));
 await tp.locator('#detail button[data-to=new]').click();await tp.fill('#detail textarea:not(#newC)','It should say what kind of trips.');await tp.locator('#detail button[data-to=new]').click();await tp.waitForFunction(()=>/New/.test(document.querySelector('#detail h2').textContent));check('Tester answers and hands it back',true);
 // developer fixes
 await dp.reload();await dp.waitForSelector('#list .row');await dp.locator('#list .row').first().click();await dp.waitForSelector('#detail button[data-to=in_progress]');await dp.locator('#detail button[data-to=in_progress]').click();await dp.waitForSelector('#detail button[data-to=fixed]');await dp.locator('#detail button[data-to=fixed]').click();await dp.waitForFunction(()=>/Fixed/.test(document.querySelector('#detail h2').textContent));check('Developer starts work and marks it fixed',true);
 check('A fixed issue stays in the developer list until verified',(await dp.locator('#list .row').count())===1);
 // tester retests
 await tp.goto(B+'/__review/retest');await tp.waitForSelector('.it');await tp.getByRole('button',{name:'Passed, It Is Fixed'}).click();await tp.waitForSelector('#none:not([hidden])');check('Tester passes the retest',true);
 await dp.reload();await dp.waitForTimeout(1200);check('Verified issue leaves the developer list',(await dp.locator('#list .row').count())===0);
 await dp.click('.tabs button[data-k=unowned]');await dp.waitForTimeout(400);check('Nothing to pick up until an admin confirms issues',(await dp.textContent('#list')).includes('Nothing is waiting'));
 // board
 await ap.goto(B+'/__review/admin#board');await ap.waitForSelector('.bcol .bcard');const colN=async st=>ap.locator('.bcol[data-st='+st+'] .bcard').count();
 check('Board shows a column per status with cards',(await ap.locator('.bcol').count())===7&&(await colN('new'))===3&&(await colN('retest_passed'))===1,[await colN('new'),await colN('retest_passed')]);
 await ap.locator('.bcol[data-st=new] .bcard',{hasText:'Footer link broken'}).dragTo(ap.locator('.bcol[data-st=confirmed] .bbody'));await ap.waitForFunction(()=>document.querySelectorAll('.bcol[data-st=confirmed] .bcard').length===1,null,{timeout:8000}).catch(()=>{});
 check('Dragging a card to Confirmed changes its status',(await colN('confirmed'))===1&&(await colN('new'))===2,[await colN('confirmed'),await colN('new')]);
 await ap.screenshot({path:'/tmp/board.png'});
 await dp.reload();await dp.waitForSelector('.tabs');await dp.click('.tabs button[data-k=unowned]');await dp.waitForSelector('#list .row');check('The confirmed, unowned issue is now ready for the developer to pick up',(await dp.textContent('#list')).includes('Footer link broken'));
 await dp.locator('#list .row').first().click();await dp.waitForSelector('#detail button[data-to=in_progress]');await dp.locator('#detail button[data-to=in_progress]').click();await dp.waitForFunction(()=>/In Progress/.test(document.querySelector('#detail h2').textContent));
 check('Picking it up makes the developer its owner',(await dp.textContent('#detail .kv')).includes('Dana Developer'));await dp.screenshot({path:'/tmp/work.png'});
 // overdue
 await ap.evaluate(async()=>{const j=await (await fetch('/__review/api/admin/issues?q=Footer')).json();await fetch('/__review/api/admin/issues/'+j.issues[0].id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({due_at:'2020-01-01'})})});
 await ap.goto(B+'/__review/admin');await ap.waitForSelector('#dOwners tr');await ap.waitForTimeout(600);check('Dashboard shows one overdue and the owner workload',(await ap.textContent('#dLate'))==='1'&&(await ap.textContent('#dOwners')).includes('Dana Developer'),await ap.textContent('#dOwners'));
 await ap.screenshot({path:'/tmp/dash2.png'});
 await ap.locator('.dk.late').click();await ap.waitForSelector('#rows tr');await ap.waitForTimeout(600);check('Clicking Overdue lists only the overdue issue',(await ap.locator('#rows tr').count())===1&&(await ap.textContent('#rows')).includes('Overdue'));
 // phone
 const m=await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,storageState:await dp.context().storageState()});const mp=await m.newPage();await mp.goto(B+'/__review/work');await mp.waitForSelector('#list .row');await mp.locator('#list .row').first().click();await mp.waitForTimeout(900);
 check('Phone: My Work fits the screen',(await mp.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))<=1);
 const ma=await (await b.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,storageState:await ap.context().storageState()})).newPage();await ma.goto(B+'/__review/admin#sites');await ma.waitForSelector('#pjList .pjrow');await ma.waitForTimeout(600);check('Phone: admin projects and settings fit the screen',(await ma.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth))<=1,await ma.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth));
 check('No script errors',errs.length===0,errs.join('|'));console.log(fails?fails+' FAILED':'ALL PASSED');await b.close()})().catch(e=>{console.error('ABORT',e.message.slice(0,700));process.exit(1)});
