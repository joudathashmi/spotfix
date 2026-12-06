const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',TPW='Tester-'+PW;
(async()=>{const b=await chromium.launch({args:['--auto-accept-this-tab-capture','--use-fake-ui-for-media-stream','--enable-usermedia-screen-capturing']});
 const c=await b.newContext({viewport:{width:1366,height:850}});const p=await c.newPage();await p.goto(B+'/investment-competitiveness');await p.fill('#u','sara');await p.fill('#p',TPW);await p.click('#go');
 await p.waitForLoadState('networkidle',{timeout:45000}).catch(()=>{});await p.waitForTimeout(2000);const host=p.locator('#__review_host');
 await host.getByText('Menu',{exact:true}).click();await host.getByText('Turn On Exact Screenshots').click();
 const on=await host.getByText('Exact Screenshots: On').waitFor({timeout:8000}).then(()=>true).catch(()=>false);console.log('exact mode on:',on);
 if(!on){await b.close();return}
 await host.getByText('Cancel').click();await p.mouse.wheel(0,1400);await p.waitForTimeout(1200);
 await host.getByText('Report Issue').click();
 const tgt=await p.evaluate(()=>{const e=[...document.querySelectorAll('p,h2,h3,span')].find(e=>{const r=e.getBoundingClientRect();return r.top>150&&r.bottom<innerHeight-150&&r.left>50&&r.width>60&&r.height>12&&e.children.length===0&&e.textContent.trim().length>3});const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}});
 await p.mouse.click(tgt.x,tgt.y);await host.getByText('Save Issue').waitFor({timeout:20000});
 const src=await host.locator('img.thumb').getAttribute('src');fs.writeFileSync('/tmp/ux/exact.jpg',Buffer.from(src.split(',')[1],'base64'));
 await host.getByText('Cancel').click();await p.screenshot({path:'/tmp/ux/exact-screen.png'});console.log('saved');await b.close()})().catch(e=>{console.error('FAIL',e.message.slice(0,300));process.exit(1)});
