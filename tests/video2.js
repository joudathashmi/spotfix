const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300';
const INIT=()=>{ if(window.top!==window.self)return; const mk=()=>{ if(document.getElementById('__vcur'))return;
  const c=document.createElement('div');c.id='__vcur';c.setAttribute('data-html2canvas-ignore','true');c.style.cssText='position:fixed;left:-50px;top:-50px;width:22px;height:22px;z-index:2147483647;pointer-events:none;transition:transform .08s';
  c.innerHTML='<svg viewBox="0 0 24 24" width="22" height="22"><path d="M4 2l0 17 4.6-4 3 7 3-1.3-3-6.9 6.4-.4z" fill="#fff" stroke="#111" stroke-width="1.4" stroke-linejoin="round"/></svg>';
  (document.body||document.documentElement).appendChild(c);
  document.addEventListener('mousemove',e=>{c.style.left=e.clientX+'px';c.style.top=e.clientY+'px'},true);
  document.addEventListener('mousedown',()=>{c.style.transform='scale(.8)'},true);document.addEventListener('mouseup',()=>{c.style.transform='scale(1)'},true);
  };
  if(document.body)mk();else document.addEventListener('DOMContentLoaded',mk);setInterval(mk,700); };
(async()=>{const b=await chromium.launch();const V={width:1280,height:720};
 const c=await b.newContext({viewport:V,recordVideo:{dir:'/tmp/vid2',size:V}});await c.addInitScript(INIT);const p=await c.newPage();const t0=Date.now();const CAPS=[];
 const w=ms=>p.waitForTimeout(ms);
 const cap=async t=>{CAPS.push({t:(Date.now()-t0)/1000,text:t})};
 const mv=async(x,y)=>{await p.mouse.move(x,y,{steps:22})};
 const to=async(loc,dx=0.5,dy=0.5)=>{const r=await loc.boundingBox();await mv(r.x+r.width*dx,r.y+r.height*dy);return r};
 const clk=async(loc)=>{await to(loc);await w(250);await loc.click()};
 const settle=async()=>{await p.waitForLoadState('networkidle',{timeout:40000}).catch(()=>{});await w(1080)};
 // 1 sign in
 await p.goto(B+'/__review/login');await w(432);await cap('UAT Review Desk: a testing platform for any website');await w(1584);
 await clk(p.locator('#u'));await p.type('#u','admin',{delay:70});await p.click('#p');await p.type('#p',PW,{delay:25});await w(288);await clk(p.locator('#go'));
 await p.waitForSelector('.go');await w(576);await cap('Home: test the website, review a file, or open the admin panel');await to(p.locator('.go').nth(1));await w(648);await to(p.locator('#adm'));await w(648);await to(p.locator('.go.main'),0.3,0.75);await w(936);
 // 2 test website
 await p.locator('.go.main').click();await settle();await cap('The real site opens with a testing toolbar on top');await w(864);
 const host=p.locator('#__review_host');await clk(host.getByText('Next'));await w(936);await clk(host.getByText('Next'));await w(936);await clk(host.getByText('Got It'));await w(360);
 await cap('Press Report Issue, then point at what looks wrong');await clk(host.getByText('Report Issue'));await w(360);
 await to(p.locator('a:visible',{hasText:'Explore Sectors'}).first());await w(504);await to(p.locator('input:visible').first());await w(504);
 const h=await to(p.locator('h1:visible').first());await w(648);await p.mouse.click(h.x+h.width/2,h.y+h.height/2);
 await host.getByText('Save Issue').waitFor({timeout:40000});await cap('A screenshot is attached. Describe the problem and save.');await w(648);
 await host.locator('select').nth(1).selectOption('high');await host.locator('textarea').nth(0).click();await p.keyboard.type('Invest In Saudi Arabia Today',{delay:35});await host.locator('textarea').nth(1).click();await p.keyboard.type('Headline should match the approved campaign wording.',{delay:28});await w(504);
 await clk(host.getByText('Save Issue'));await host.getByText(/Saved as ISS-/).waitFor();await cap('Saved with an issue number');await w(1872);
 // 3 another page, a figure
 await p.goto(B+'/investment-competitiveness');await settle();await cap('It works on every page, including figures and rankings');await p.mouse.wheel(0,500);await w(864);
 await clk(host.getByText('Report Issue'));const tgt=await p.evaluate(()=>{const e=[...document.querySelectorAll('p,h2,h3,span')].find(e=>{const r=e.getBoundingClientRect();return r.top>170&&r.bottom<innerHeight-190&&r.left>60&&r.width>60&&r.height>12&&e.children.length===0&&/\d/.test(e.textContent)})||[...document.querySelectorAll('p')].find(e=>{const r=e.getBoundingClientRect();return r.top>170&&r.bottom<innerHeight-190&&r.width>60});const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}});
 await mv(tgt.x,tgt.y);await w(648);await p.mouse.click(tgt.x,tgt.y);await host.getByText('Save Issue').waitFor({timeout:40000});await host.locator('select').nth(0).selectOption('data');await host.locator('textarea').nth(1).click();await p.keyboard.type('Please confirm this figure against the latest report.',{delay:25});await w(360);await clk(host.getByText('Save Issue'));await host.getByText(/Saved as ISS-/).waitFor();await w(1296);
 // 4 files: image
 await cap('Files: upload an image and comment on any part of it');await clk(host.getByText('Files'));await p.waitForSelector('#pickBtn');await w(648);
 await p.setInputFiles('#pick','/tmp/ft/homepage-design.png');await p.waitForSelector('.imgwrap img');await w(720);const ib=await p.locator('.imgwrap img').boundingBox();
 await mv(ib.x+ib.width*0.5,ib.y+ib.height*0.6);await p.mouse.down();await p.mouse.move(ib.x+ib.width*0.9,ib.y+ib.height*0.8,{steps:25});await p.mouse.up();await p.waitForSelector('#noteComment');await p.click('#noteComment');await p.keyboard.type('These buttons are too close together on small screens.',{delay:25});await w(288);await clk(p.locator('#noteSave'));await p.waitForSelector('#side .msg.ok');await w(1152);
 // files: excel
 await cap('Or upload Excel, CSV or text and correct the numbers');await clk(p.locator('#back'));await p.waitForSelector('#pickBtn');await p.setInputFiles('#pick','/tmp/ft/fdi-figures.xlsx');await p.waitForSelector('table.g');await w(720);
 await clk(p.locator('td[data-r="2"][data-c="1"]'));await p.waitForSelector('#newValue');await p.fill('#newValue','');await p.type('#newValue','121.4',{delay:90});await p.click('#noteComment');await p.keyboard.type('Per the Q4 statistical bulletin.',{delay:25});await clk(p.locator('#noteSave'));await p.waitForSelector('#side .msg.ok');await w(648);
 await clk(p.locator('td[data-r="3"][data-c="2"]'));await p.fill('#newValue','');await p.type('#newValue','0.28',{delay:90});await clk(p.locator('#noteSave'));await p.waitForSelector('#side .msg.ok');await cap('The original file is never changed. Every fix is logged.');await w(1584);
 // 5 admin
 await p.goto(B+'/__review/admin');await p.waitForSelector('#rows tr');await cap('Admin panel: every issue, with who, where and when');await w(1080);
 await clk(p.locator('#rows tr',{hasText:'ISS-0001'}));await p.waitForSelector('#detail img');await w(1152);await cap('Review it, set the status, assign it');
 await p.locator('#detail select').nth(0).selectOption('confirmed');await p.locator('#detail input').nth(0).click();await p.keyboard.type('Web team',{delay:40});await p.locator('#detail input').nth(1).click();await p.keyboard.type('Agreed with content owner',{delay:25});await clk(p.getByText('Save Changes'));await w(1296);
 await cap('Export a Word report with screenshots, or an Excel list');await to(p.locator('#xDoc'));await w(648);await to(p.locator('#xXls'));await w(792);
 await cap('Coverage: what each tester opened and logged');await clk(p.locator('#tabCoverage'));await w(1728);
 await cap('Activity log: every sign-in, change and download');await clk(p.locator('#tabActivity'));await w(1872);
 await cap('Users: invite testers by link, and choose the site to test');await clk(p.locator('#tabUsers'));await w(864);await to(p.locator('#siteUrl'));await w(864);await to(p.locator('#urows tr',{hasText:'tester1'}).getByText('Copy Invite Link'));await w(1152);
 await cap('Available in English and Arabic');await clk(p.locator('#lang'));await w(1584);await clk(p.locator('#lang'));await w(432);
 await cap('UAT Review Desk: find it, point at it, get it fixed');await p.goto(B+'/__review/home');await p.waitForSelector('.go');await w(2160);
 CAPS.push({t:(Date.now()-t0)/1000,text:''});fs.writeFileSync('/tmp/vid2/caps.json',JSON.stringify(CAPS));await c.close();
 // phone clip
 const M={width:390,height:720};const mc=await b.newContext({viewport:M,isMobile:true,hasTouch:true,recordVideo:{dir:'/tmp/vidm2',size:M}});const mp=await mc.newPage();
 await mp.goto(B+'/__review/login');await mp.fill('#u','admin');await mp.fill('#p',PW);await mp.tap('#go');await mp.waitForSelector('.go');await mp.waitForTimeout(2200);
 await mp.evaluate(()=>window.scrollTo({top:420,behavior:'smooth'}));await mp.waitForTimeout(1600);await mp.tap('.go.main');await mp.waitForLoadState('networkidle',{timeout:40000}).catch(()=>{});await mp.waitForTimeout(2600);
 const mh=mp.locator('#__review_host');await mh.getByText('Skip').tap();await mp.waitForTimeout(500);await mh.getByText('Report Issue').tap();await mp.waitForTimeout(900);await mp.locator('h1:visible').first().tap({force:true});await mh.getByText('Save Issue').waitFor({timeout:40000});await mp.waitForTimeout(700);
 await mh.locator('textarea').nth(1).fill('Works the same on a phone.');await mp.waitForTimeout(1000);await mh.getByText('Save Issue').tap();await mh.getByText(/Saved as ISS-/).waitFor();await mp.waitForTimeout(2200);
 await mc.close();await b.close();console.log('recorded')})().catch(e=>{console.error('FAIL',e.message.slice(0,500));process.exit(1)});
