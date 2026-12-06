const pw=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300';
const check=(n,ok,d)=>console.log((ok?'PASS ':'FAIL ')+n+(d?'  ['+String(d).slice(0,150)+']':''));
(async()=>{for(const name of process.argv.slice(2)){console.log('=== '+name+' ===');const b=await pw[name].launch();try{
 const c=await b.newContext({viewport:{width:1366,height:850}});const p=await c.newPage();
 await p.goto(B+'/investment-competitiveness');await p.fill('#u','admin');await p.fill('#p',PW);await p.click('#go');await p.waitForLoadState('networkidle',{timeout:60000}).catch(()=>{});await p.waitForTimeout(3000);
 const h=(await p.locator('h1:visible').first().textContent().catch(()=>''))||'';check('Real site renders',h.includes('Competing'),h);
 const host=p.locator('#__review_host');await host.getByText('Report Issue').click();await p.locator('h1:visible').first().click({force:true});
 const ok=await host.getByText('Save Issue').waitFor({timeout:45000}).then(()=>true).catch(()=>false);check('Pick and form',ok);
 const has=await host.locator('img.thumb').count();check('Screenshot taken',has===1);
 if(has){const src=await host.locator('img.thumb').getAttribute('src');fs.writeFileSync('/tmp/ux/'+name+'-shot.jpg',Buffer.from(src.split(',')[1],'base64'));}
 await host.locator('textarea').nth(1).fill('Cross-browser check '+name+' عربي');await host.getByText('Save Issue').click();check('Issue saves',await host.getByText(/Saved as ISS-/).waitFor({timeout:15000}).then(()=>true).catch(()=>false));
 await p.waitForTimeout(2500);await host.getByText('عربي').click();check('Arabic widget',await host.getByText('تسجيل ملاحظة').isVisible());
 await p.goto(B+'/__review/admin');await p.waitForSelector('#rows tr');await p.locator('#rows tr').first().click();await p.waitForSelector('#detail img');await p.waitForTimeout(800);
 check('Admin panel list and detail',(await p.textContent('#detail')).includes('Cross-browser check '+name));await p.screenshot({path:'/tmp/ux/'+name+'-admin.png'});
 await p.goto(B+'/__review/guide');check('Guide page',(await p.locator('.step').count())===5);
 }catch(e){console.log('ABORT '+e.message.slice(0,300))}await b.close()}})();
