const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(), B='http://localhost:3300', TPW='tester-'+PW;
(async()=>{const b=await chromium.launch();
 // admin creates a tester through the API
 const actx=await b.newContext({viewport:{width:1440,height:900},acceptDownloads:true});const ap=await actx.newPage();
 await ap.goto(B+'/__review/login');await ap.fill('#u','admin');await ap.fill('#p',PW);await ap.click('#go');await ap.waitForURL('**/__review/admin');
 const mk=await ap.evaluate(async(pw)=>{const r=await fetch('/__review/api/admin/users',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'tester1',display_name:'Test Tester',password:pw,role:'tester'})});return r.status+' '+await r.text()},TPW);
 console.log('create tester:',mk);
 // tester signs in and browses the site through the gateway
 const ctx=await b.newContext({viewport:{width:1366,height:850}});const p=await ctx.newPage();
 const errs=[];p.on('pageerror',e=>errs.push(e.message.slice(0,150)));const bad=[];p.on('response',r=>{if(r.status()>=400)bad.push(r.status()+' '+r.url().slice(0,90))});
 await p.goto(B+'/');await p.fill('#u','tester1');await p.fill('#p',TPW);await p.click('#go');
 await p.waitForLoadState('networkidle',{timeout:60000}).catch(()=>{});await p.waitForTimeout(2500);
 console.log('url',p.url(),'title',await p.title());
 console.log('h1:',await p.locator('h1').first().textContent().catch(()=>'NONE'));
 const btn=p.locator('#__review_host').getByText('Report Issue');await btn.waitFor({timeout:15000});
 await p.screenshot({path:'/tmp/u1.png'});
 // navigate inside the SPA, then report an issue
 await p.goto(B+'/investment-competitiveness');await p.waitForLoadState('networkidle',{timeout:60000}).catch(()=>{});await p.waitForTimeout(2500);
 await p.locator('#__review_host').getByText('Report Issue').click();
 await p.locator('h1,h2').first().click({force:true});
 await p.locator('#__review_host').getByText('Save Issue').waitFor({timeout:40000});
 const host=p.locator('#__review_host');
 await host.locator('textarea').nth(0).fill('Competing At The Top Of The Global League');
 await host.locator('textarea').nth(1).fill('Heading capitalisation is inconsistent with the Arabic page. العنوان غير متطابق');
 await host.locator('select').nth(1).selectOption('high');
 await p.screenshot({path:'/tmp/u2.png'});
 await host.getByText('Save Issue').click();await host.getByText(/Saved as ISS-/).waitFor({timeout:15000});
 console.log('saved toast:',await host.getByText(/Saved as/).textContent());
 console.log('page errors',errs.slice(0,5),'bad',bad.slice(0,8));
 // second issue without interaction detail, to test merge
 await host.getByText('Report Issue').click();await p.locator('p:visible').first().click({force:true});await host.getByText('Save Issue').waitFor({timeout:40000});
 await host.locator('textarea').nth(1).fill('Same heading problem again');await host.getByText('Save Issue').click();await host.getByText(/Saved as ISS-/).waitFor({timeout:15000});
 // admin panel
 await ap.reload();await ap.waitForSelector('#rows tr');await ap.locator('#rows tr').last().click();await ap.waitForSelector('#detail img');await ap.waitForTimeout(800);
 await ap.screenshot({path:'/tmp/u3.png'});
 const r=await ap.evaluate(async()=>{const o={};
  let x=await fetch('/__review/api/admin/merge',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({into:1,ids:[2]})});o.merge=await x.text();
  x=await fetch('/__review/api/admin/issues/1',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({status:'confirmed',note:'Checked with content owner',admin_note:'Fix in next build',assigned_to:'Web team'})});o.patch=await x.text();
  x=await fetch('/__review/api/admin/issues?status=open');const j=await x.json();o.open=j.issues.length;o.counts=j.counts;o.shot=j.issues[0].has_shot+' '+j.issues[0].shot_w+'x'+j.issues[0].shot_h;
  x=await fetch('/__review/api/admin/issues/1');o.detail=(await x.json()).duplicates.length;return o});
 console.log(JSON.stringify(r));
 for(const [f,u] of [['/tmp/report.docx','/__review/api/admin/export.docx'],['/tmp/list.xlsx','/__review/api/admin/export.xlsx']]){const res=await actx.request.get(B+u);fs.writeFileSync(f,await res.body());console.log(f,res.status(),fs.statSync(f).size)}
 // tester must not reach admin API
 console.log('tester admin api:',await p.evaluate(async()=>(await fetch('/__review/api/admin/users')).status));
 await b.close()})().catch(e=>{console.error('E2E FAIL',e.message.slice(0,600));process.exit(1)});
