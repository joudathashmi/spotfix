const FP=async pg=>{await pg.waitForTimeout(900);await pg.evaluate(async()=>{const j=await (await fetch('/__review/api/admin/users')).json();for(const u of j.users)if(u.role==='tester'&&!u.profile_done)await fetch('/__review/api/admin/users/'+u.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({email:u.username+'@example.org',designation:'Analyst',department:'Digital',organization:'Test Ministry'})})})};
// Administrator journey + phone retest.
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',TPW='Tester-'+PW;
const R=[];const check=(n,ok,d)=>{R.push({n,ok:!!ok,d:d||''});console.log((ok?'PASS ':'FAIL ')+n+(d?'  ['+String(d).slice(0,170)+']':''))};
const settle=async p=>{await p.waitForLoadState('networkidle',{timeout:45000}).catch(()=>{});await p.waitForTimeout(1800)};
(async()=>{const b=await chromium.launch();
 // phone
 const m=await b.newContext({viewport:{width:390,height:800},isMobile:true,hasTouch:true});const mp=await m.newPage();await mp.goto(B+'/?t=1');await mp.fill('#u','sara');await mp.fill('#p',TPW);await mp.click('#go');await settle(mp);
 const mh=mp.locator('#__review_host');await mh.getByText('Report Issue').tap();await mp.locator('h1:visible').first().tap({force:true});
 const mobOk=await mh.getByText('Save Issue').waitFor({timeout:40000}).then(()=>true).catch(()=>false);check('Phone-size screen: pick and form work',mobOk);
 if(mobOk){await mh.locator('textarea').nth(1).fill('Mobile layout check');await mp.screenshot({path:'/tmp/ux/mobile-form.png'});await mh.getByText('Save Issue').tap();check('Phone-size screen: issue saves',await mh.getByText(/Saved as ISS-/).waitFor({timeout:15000}).then(()=>true).catch(()=>false));}
 // admin
 const actx=await b.newContext({viewport:{width:1440,height:900},acceptDownloads:true});const ap=await actx.newPage();const aerr=[];ap.on('pageerror',e=>aerr.push(e.message.slice(0,120)));
 await ap.goto(B+'/__review/login');await ap.fill('#u','admin');await ap.fill('#p',PW);await ap.click('#go');await ap.waitForURL(u=>/__review\/(home|admin)/.test(u.href));await ap.goto(B+'/__review/admin#issues');await ap.waitForSelector('#rows tr');
 const n=await ap.locator('#rows tr').count();check('Admin sees the issues testers logged',n>=4,n+' rows');
 check('Status counts show at the top',(await ap.textContent('#counts')).includes('New'),(await ap.textContent('#counts')).replace(/\s+/g,' ').slice(0,90));
 // filters
 await ap.selectOption('#fSev','critical');await ap.waitForTimeout(700);check('Severity filter narrows the list',await ap.locator('#rows tr').count()===1,await ap.locator('#rows tr').count());
 await ap.selectOption('#fSev','');await ap.selectOption('#fType','translation');await ap.waitForTimeout(700);check('Type filter narrows the list',await ap.locator('#rows tr').count()===1);
 await ap.selectOption('#fType','');await ap.fill('#fPath','competitiveness');await ap.waitForTimeout(900);check('Page filter narrows the list',await ap.locator('#rows tr').count()===1);
 await ap.fill('#fPath','');await ap.fill('#fQ','مراجعة لغوية');await ap.waitForTimeout(900);check('Text search finds an Arabic comment',await ap.locator('#rows tr').count()===1);
 await ap.fill('#fQ','zzzz-nothing');await ap.waitForTimeout(900);check('Empty result shows a message',await ap.locator('#empty').isVisible());
 await ap.fill('#fQ','');await ap.waitForTimeout(900);
 // detail
 await ap.locator('#rows tr',{hasText:'ISS-0001'}).click();await ap.waitForSelector('#detail img');await ap.waitForTimeout(600);
 const det=await ap.textContent('#detail');
 check('Detail shows tester, cycle, current text, correct text and comment',det.includes('Sara Tester')&&det.includes('UAT Round 1')&&det.includes('Invest in Saudi Arabia')&&det.includes('استثمر في السعودية'),det.slice(0,140));
 check('Script text in a comment is shown as plain text, not run',det.includes('<script>alert(1)</script>')&&aerr.length===0);
 const imgOk=await ap.evaluate(()=>{const i=document.querySelector('#detail img');return i.complete&&i.naturalWidth>600});check('Screenshot loads in the detail view',imgOk);
 await ap.locator('#detail img').screenshot({path:'/tmp/ux/shot1.png'});
 // status change with note
 await ap.locator('#detail select').nth(0).selectOption('confirmed');await ap.locator('#detail input').nth(1).fill('Checked with content owner');await ap.locator('#detail textarea:not(#newC)').fill('Fix both language versions');await ap.locator('#dOwner').selectOption({index:1});
 await ap.getByText('Save Changes').click();await ap.waitForTimeout(1500);
 const det2=await ap.textContent('#detail');check('Status change is saved and written to history',det2.includes('New → Confirmed')&&det2.includes('Checked with content owner'),det2.slice(-200));
 check('Assignee and reviewer note are kept',await ap.locator('#detail textarea:not(#newC)').inputValue()==='Fix both language versions'&&(await ap.locator('#dOwner').inputValue())!=='');
 // merge through the UI: ISS-0003 into ISS-0001
 await ap.locator('#rows tr',{hasText:'ISS-0003'}).locator('input[type=checkbox]').check();check('Merge button enables when an issue is ticked',await ap.locator('#btnMerge').isEnabled());
 await ap.click('#btnMerge');await ap.locator('#detail input').fill('1');await ap.locator('#detail button',{hasText:'Merge Selected'}).click();await ap.waitForTimeout(1500);
 check('Merged issue is listed under the kept issue',(await ap.textContent('#detail')).includes('ISS-0003'),'');
 await ap.locator('#counts .chip',{hasText:'Duplicate'}).click();await ap.waitForTimeout(700);check('Duplicate chip shows the merged issue',(await ap.textContent('#rows')).includes('ISS-0003'));
 await ap.locator('#counts .chip',{hasText:'Open'}).click();await ap.waitForTimeout(700);check('Open view hides duplicates',!(await ap.textContent('#rows')).includes('ISS-0003'));
 // merge into a missing issue
 await ap.locator('#rows tr',{hasText:'ISS-0002'}).locator('input[type=checkbox]').check();await ap.click('#btnMerge');await ap.locator('#detail input').fill('999');await ap.locator('#detail button',{hasText:'Merge Selected'}).click();await ap.waitForTimeout(800);
 check('Merging into a missing issue gives a clear error',(await ap.textContent('#detail .msg')).includes('does not exist'),await ap.textContent('#detail .msg'));
 await ap.locator('#rows tr',{hasText:'ISS-0002'}).locator('input[type=checkbox]').uncheck();
 // exports via the buttons
 await ap.locator('#counts .chip',{hasText:'All'}).click();await ap.waitForTimeout(700);
 let d=await Promise.all([ap.waitForEvent('download',{timeout:60000}),ap.click('#xDoc')]);await d[0].saveAs('/tmp/ux/report.docx');check('Word Report button downloads a file',fs.statSync('/tmp/ux/report.docx').size>50000,d[0].suggestedFilename()+' '+fs.statSync('/tmp/ux/report.docx').size);
 d=await Promise.all([ap.waitForEvent('download',{timeout:60000}),ap.click('#xXls')]);await d[0].saveAs('/tmp/ux/list.xlsx');check('Excel List button downloads a file',fs.statSync('/tmp/ux/list.xlsx').size>5000,d[0].suggestedFilename());
 // users screen
 await ap.click('#tabUsers');await ap.waitForTimeout(600);
 await ap.fill('#nuName','sara');await ap.fill('#nuPw',TPW);await ap.click('#newUser button[type=submit]');await FP(ap);await ap.waitForTimeout(700);check('Duplicate user name is refused',(await ap.textContent('#uMsg')).includes('already taken'),await ap.textContent('#uMsg'));
 await ap.fill('#nuName','omar');await ap.fill('#nuDisp','عمر المختبر');await ap.fill('#nuPw',TPW);await ap.click('#newUser button[type=submit]');await FP(ap);await ap.waitForTimeout(700);check('Tester with an Arabic name is added',(await ap.textContent('#urows')).includes('عمر المختبر'));
 const row=ap.locator('#urows tr',{hasText:'omar'});
 // omar signs in, then gets disabled
 const octx=await b.newContext();const op=await octx.newPage();await op.goto(B+'/__review/login');await op.fill('#u','omar');await op.fill('#p',TPW);await op.click('#go');await op.waitForTimeout(2500);
 check('New tester can sign in',!op.url().includes('/login'),op.url());
 await row.getByText('Disable').click();await ap.waitForTimeout(800);
 const st=await op.evaluate(async()=>(await fetch('/__review/api/me')).status);check('Disabling a tester ends their session at once',st===401,st);
 await op.goto(B+'/__review/login');await op.fill('#u','omar');await op.fill('#p',TPW);await op.click('#go');await op.waitForTimeout(900);check('Disabled tester cannot sign in',(await op.textContent('#msg')).includes('Wrong user name or password'));
 await ap.locator('#urows tr',{hasText:'omar'}).getByText('Enable').click();await ap.waitForTimeout(700);
 const NPW='Reset-'+PW;await ap.locator('#urows tr',{hasText:'omar'}).locator('input').fill(NPW);await ap.locator('#urows tr',{hasText:'omar'}).getByText('Reset Password').click();await ap.waitForTimeout(800);
 await op.fill('#u','omar');await op.fill('#p',NPW);await op.click('#go');await op.waitForTimeout(2500);check('Re-enabled tester signs in with the reset password',!op.url().includes('/login'),op.url());
 await ap.locator('#urows tr',{hasText:'omar'}).locator('input').fill('short');await ap.locator('#urows tr',{hasText:'omar'}).getByText('Reset Password').click();await ap.waitForTimeout(700);check('Too-short password is refused',(await ap.textContent('#uMsg')).includes('at least 8'),await ap.textContent('#uMsg'));
 await ap.locator('#urows tr',{hasText:'admin'}).first().getByText('Disable').click();await ap.waitForTimeout(700);check('Admin cannot disable their own account',(await ap.textContent('#uMsg')).includes('cannot remove your own'),await ap.textContent('#uMsg'));
 // admin in Arabic
 await ap.click('#tabIssues');await ap.click('#lang');await ap.waitForTimeout(800);check('Admin panel switches to Arabic and right-to-left',await ap.evaluate(()=>document.documentElement.dir)==='rtl'&&(await ap.textContent('h1')).includes('لوحة الإدارة'));
 await ap.locator('#rows tr').first().click();await ap.waitForTimeout(1000);await ap.screenshot({path:'/tmp/ux/admin-ar.png'});await ap.click('#lang');
 // admin sees page issues in widget
 const wp=await actx.newPage();await wp.goto(B+'/');await settle(wp);await wp.locator('#__review_host').getByText('Issues On This Page').click();await wp.waitForTimeout(1200);
 check('Admin sees issues for the current page in the widget',(await wp.locator('#__review_host .panel').textContent()).includes('ISS-0001'));
 // lockout
 const lp=await (await b.newContext()).newPage();await lp.goto(B+'/__review/login');let last='';for(let i=0;i<6;i++){await lp.fill('#u','sara');await lp.fill('#p','bad-'+i);await lp.click('#go');await lp.waitForTimeout(500);last=await lp.textContent('#msg')}
 check('Five wrong passwords lock sign-in for that user for five minutes',last.includes('Too many attempts'),last);
 await ap.click('#out');await ap.waitForURL('**/__review/login');check('Admin Sign Out works',true);
 check('No script errors in the admin panel',aerr.length===0,aerr.join('|'));
 fs.writeFileSync('/tmp/ux/r2.json',JSON.stringify(R));await b.close()})().catch(e=>{console.error('ABORT',e.message.slice(0,600));fs.writeFileSync('/tmp/ux/r2.json',JSON.stringify(R));process.exit(1)});
