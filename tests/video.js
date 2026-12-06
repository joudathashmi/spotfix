const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300';
const INIT=()=>{ if(window.top!==window.self)return; const mk=()=>{ if(document.getElementById('__vcur'))return;
  const c=document.createElement('div');c.id='__vcur';c.setAttribute('data-html2canvas-ignore','true');c.style.cssText='position:fixed;left:-50px;top:-50px;width:22px;height:22px;z-index:2147483647;pointer-events:none;transition:transform .08s';
  c.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 2l0 17 4.6-4 3 7 3-1.3-3-6.9 6.4-.4z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  const k=document.createElement('div');k.id='__vcap';k.setAttribute('data-html2canvas-ignore','true');k.style.cssText='position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483646;pointer-events:none;background:rgba(6,24,28,.92);color:#fff;font:600 19px/1.35 "Segoe UI",Arial,sans-serif;padding:11px 20px;border-radius:14px;border:1px solid rgba(101,220,137,.55);box-shadow:0 10px 30px rgba(0,0,0,.45);max-width:86vw;text-align:center;opacity:0;transition:opacity .25s';
  (document.body||document.documentElement).appendChild(c);(document.body||document.documentElement).appendChild(k);
  document.addEventListener('mousemove',e=>{c.style.left=e.clientX+'px';c.style.top=e.clientY+'px'},true);
  document.addEventListener('mousedown',()=>{c.style.transform='scale(.8)'},true);document.addEventListener('mouseup',()=>{c.style.transform='scale(1)'},true);
  const t=sessionStorage.getItem('__vcap');if(t){k.textContent=t;k.style.opacity='1'} };
  if(document.body)mk();else document.addEventListener('DOMContentLoaded',mk);setInterval(mk,700); };
(async()=>{const b=await chromium.launch();const V={width:1280,height:720};
 const c=await b.newContext({viewport:V,recordVideo:{dir:'/tmp/vid',size:V}});await c.addInitScript(INIT);const p=await c.newPage();
 const w=ms=>p.waitForTimeout(ms);
 const cap=async t=>{await p.evaluate(t=>{try{sessionStorage.setItem('__vcap',t)}catch(e){}const k=document.getElementById('__vcap');if(k){k.textContent=t;k.style.opacity=t?'1':'0'}},t).catch(()=>{})};
 const mv=async(x,y)=>{await p.mouse.move(x,y,{steps:22})};
 const to=async(loc,dx=0.5,dy=0.5)=>{const r=await loc.boundingBox();await mv(r.x+r.width*dx,r.y+r.height*dy);return r};
 const clk=async(loc)=>{await to(loc);await w(250);await loc.click()};
 const settle=async()=>{await p.waitForLoadState('networkidle',{timeout:40000}).catch(()=>{});await w(1500)};
 // 1 sign in
 await p.goto(B+'/__review/login');await w(600);await cap('UAT Review Desk: a testing platform for any website');await w(2200);
 await clk(p.locator('#u'));await p.type('#u','admin',{delay:70});await p.click('#p');await p.type('#p',PW,{delay:25});await w(400);await clk(p.locator('#go'));
 await p.waitForSelector('.go');await w(800);await cap('The home page: test the website, review a file, or open the admin panel');await to(p.locator('.go').nth(1));await w(900);await to(p.locator('#adm'));await w(900);await to(p.locator('.go.main'),0.3,0.75);await w(1300);
 // 2 test website
 await p.locator('.go.main').click();await settle();await cap('The real site opens with a testing toolbar on top');await w(1200);
 const host=p.locator('#__review_host');await clk(host.getByText('Next'));await w(1300);await clk(host.getByText('Next'));await w(1300);await clk(host.getByText('Got It'));await w(500);
 await cap('Press Report Issue, then point at anything that looks wrong');await clk(host.getByText('Report Issue'));await w(500);
 await to(p.locator('a:visible',{hasText:'Explore Sectors'}).first());await w(700);await to(p.locator('input:visible').first());await w(700);
 const h=await to(p.locator('h1:visible').first());await w(900);await p.mouse.click(h.x+h.width/2,h.y+h.height/2);
 await host.getByText('Save Issue').waitFor({timeout:40000});await cap('A screenshot is attached automatically. Describe the problem and save.');await w(900);
 await host.locator('select').nth(1).selectOption('high');await host.locator('textarea').nth(0).click();await p.keyboard.type('Invest In Saudi Arabia Today',{delay:35});await host.locator('textarea').nth(1).click();await p.keyboard.type('Headline should match the approved campaign wording.',{delay:28});await w(700);
 await clk(host.getByText('Save Issue'));await host.getByText(/Saved as ISS-/).waitFor();await cap('Saved with an issue number. The tester carries on.');await w(2600);
 // 3 another page, a figure
 await p.goto(B+'/investment-competitiveness');await settle();await cap('It works on every page, including numbers and rankings');await p.mouse.wheel(0,500);await w(1200);
 await clk(host.getByText('Report Issue'));const tgt=await p.evaluate(()=>{const e=[...document.querySelectorAll('p,h2,h3,span')].find(e=>{const r=e.getBoundingClientRect();return r.top>170&&r.bottom<innerHeight-190&&r.left>60&&r.width>60&&r.height>12&&e.children.length===0&&/\d/.test(e.textContent)})||[...document.querySelectorAll('p')].find(e=>{const r=e.getBoundingClientRect();return r.top>170&&r.bottom<innerHeight-190&&r.width>60});const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}});
 await mv(tgt.x,tgt.y);await w(900);await p.mouse.click(tgt.x,tgt.y);await host.getByText('Save Issue').waitFor({timeout:40000});await host.locator('select').nth(0).selectOption('data');await host.locator('textarea').nth(1).click();await p.keyboard.type('Please confirm this figure against the latest report.',{delay:25});await w(500);await clk(host.getByText('Save Issue'));await host.getByText(/Saved as ISS-/).waitFor();await w(1800);
 // 4 files: image
 await cap('Files: upload an image and comment on any part of it');await clk(host.getByText('Files'));await p.waitForSelector('#pickBtn');await w(900);
 await p.setInputFiles('#pick','/tmp/ft/homepage-design.png');await p.waitForSelector('.imgwrap img');await w(1000);const ib=await p.locator('.imgwrap img').boundingBox();
 await mv(ib.x+ib.width*0.5,ib.y+ib.height*0.6);await p.mouse.down();await p.mouse.move(ib.x+ib.width*0.9,ib.y+ib.height*0.8,{steps:25});await p.mouse.up();await p.waitForSelector('#noteComment');await p.click('#noteComment');await p.keyboard.type('These buttons are too close together on small screens.',{delay:25});await w(400);await clk(p.locator('#noteSave'));await p.waitForSelector('#side .msg.ok');await w(1600);
 // files: excel
 await cap('Or upload an Excel, CSV or text file and correct the numbers directly');await clk(p.locator('#back'));await p.waitForSelector('#pickBtn');await p.setInputFiles('#pick','/tmp/ft/fdi-figures.xlsx');await p.waitForSelector('table.g');await w(1000);
 await clk(p.locator('td[data-r="2"][data-c="1"]'));await p.waitForSelector('#newValue');await p.fill('#newValue','');await p.type('#newValue','121.4',{delay:90});await p.click('#noteComment');await p.keyboard.type('Per the Q4 statistical bulletin.',{delay:25});await clk(p.locator('#noteSave'));await p.waitForSelector('#side .msg.ok');await w(900);
 await clk(p.locator('td[data-r="3"][data-c="2"]'));await p.fill('#newValue','');await p.type('#newValue','0.28',{delay:90});await clk(p.locator('#noteSave'));await p.waitForSelector('#side .msg.ok');await cap('The original file is never changed. Every correction is logged.');await w(2200);
 // 5 admin
 await p.goto(B+'/__review/admin');await p.waitForSelector('#rows tr');await cap('Admin panel: every issue in one place, with who, where and when');await w(1500);
 await clk(p.locator('#rows tr',{hasText:'ISS-0001'}));await p.waitForSelector('#detail img');await w(1600);await cap('Review it, set the status, assign it to the developers');
 await p.locator('#detail select').nth(0).selectOption('confirmed');await p.locator('#detail input').nth(0).click();await p.keyboard.type('Web team',{delay:40});await p.locator('#detail input').nth(1).click();await p.keyboard.type('Agreed with content owner',{delay:25});await clk(p.getByText('Save Changes'));await w(1800);
 await cap('Export a Word report with screenshots, or an Excel list');await to(p.locator('#xDoc'));await w(900);await to(p.locator('#xXls'));await w(1100);
 await cap('Coverage: what each tester has opened and logged');await clk(p.locator('#tabCoverage'));await w(2400);
 await cap('Activity log: every sign-in, change and download is recorded');await clk(p.locator('#tabActivity'));await w(2600);
 await cap('Users: invite testers with a link, and choose which site to test');await clk(p.locator('#tabUsers'));await w(1200);await to(p.locator('#siteUrl'));await w(1200);await to(p.locator('#urows tr',{hasText:'tester1'}).getByText('Copy Invite Link'));await w(1600);
 await cap('Available in English and Arabic');await clk(p.locator('#lang'));await w(2200);await clk(p.locator('#lang'));await w(600);
 await cap('UAT Review Desk: find it, point at it, get it fixed');await p.goto(B+'/__review/home');await p.waitForSelector('.go');await w(3000);
 await c.close();
 // phone clip
 const M={width:390,height:720};const mc=await b.newContext({viewport:M,isMobile:true,hasTouch:true,recordVideo:{dir:'/tmp/vidm',size:M}});const mp=await mc.newPage();
 await mp.goto(B+'/__review/login');await mp.fill('#u','admin');await mp.fill('#p',PW);await mp.tap('#go');await mp.waitForSelector('.go');await mp.waitForTimeout(2200);
 await mp.evaluate(()=>window.scrollTo({top:420,behavior:'smooth'}));await mp.waitForTimeout(1600);await mp.tap('.go.main');await mp.waitForLoadState('networkidle',{timeout:40000}).catch(()=>{});await mp.waitForTimeout(2600);
 const mh=mp.locator('#__review_host');await mh.getByText('Skip').tap();await mp.waitForTimeout(500);await mh.getByText('Report Issue').tap();await mp.waitForTimeout(900);await mp.locator('h1:visible').first().tap({force:true});await mh.getByText('Save Issue').waitFor({timeout:40000});await mp.waitForTimeout(700);
 await mh.locator('textarea').nth(1).fill('Works the same on a phone.');await mp.waitForTimeout(1000);await mh.getByText('Save Issue').tap();await mh.getByText(/Saved as ISS-/).waitFor();await mp.waitForTimeout(2200);
 await mc.close();await b.close();console.log('recorded')})().catch(e=>{console.error('FAIL',e.message.slice(0,500));process.exit(1)});
