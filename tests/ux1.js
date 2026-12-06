const FP=async pg=>{await pg.waitForTimeout(900);await pg.evaluate(async()=>{const j=await (await fetch('/__review/api/admin/users')).json();for(const u of j.users)if(u.role==='tester'&&!u.profile_done)await fetch('/__review/api/admin/users/'+u.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({email:u.username+'@example.org',designation:'Analyst',department:'Digital',organization:'Test Ministry'})})})};
// Tester journey, as a user would do it.
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',TPW='Tester-'+PW;
const R=[];const check=(n,ok,d)=>{R.push({n,ok:!!ok,d:d||''});console.log((ok?'PASS ':'FAIL ')+n+(d?'  ['+String(d).slice(0,160)+']':''))};
const settle=async p=>{await p.waitForLoadState('networkidle',{timeout:45000}).catch(()=>{});await p.waitForTimeout(1800)};
(async()=>{const b=await chromium.launch();
 // --- admin creates the tester in the Users screen ---
 const actx=await b.newContext({viewport:{width:1440,height:900}});const ap=await actx.newPage();
 await ap.goto(B+'/__review/admin');check('Admin panel asks for sign-in when not signed in',ap.url().includes('/__review/login'));
 await ap.fill('#u','admin');await ap.fill('#p','wrong-password');await ap.click('#go');await ap.waitForTimeout(700);
 check('Wrong password shows a clear error',(await ap.textContent('#msg')).includes('Wrong user name or password'),await ap.textContent('#msg'));
 await ap.fill('#p',PW);await ap.click('#go');await ap.waitForURL(u=>/__review\/(home|admin)/.test(u.href));await ap.goto(B+'/__review/admin');check('Admin signs in and lands on admin panel',true);
 await ap.click('#tabUsers');await ap.fill('#nuName','sara');await ap.fill('#nuDisp','Sara Tester');await ap.fill('#nuPw',TPW);await ap.click('#newUser button[type=submit]');await FP(ap);await ap.waitForTimeout(800);
 check('Admin adds a tester in Users screen',(await ap.textContent('#urows')).includes('sara'),await ap.textContent('#uMsg'));
 await ap.fill('#cycle','UAT Round 1');await ap.click('#saveCycle');await ap.waitForTimeout(500);check('Admin saves test cycle name',(await ap.textContent('#uMsg')).includes('Saved'));

 // --- tester ---
 const ctx=await b.newContext({viewport:{width:1366,height:850}});const p=await ctx.newPage();
 const perr=[];p.on('pageerror',e=>perr.push(e.message.slice(0,120)));
 await p.goto(B+'/sectors');check('Deep link sends an unsigned tester to sign-in',p.url().includes('/__review/login?next=%2Fsectors'),p.url());
 await p.click('#guide');await p.waitForLoadState();check('Guide opens from sign-in page without an account',(await p.textContent('h1')).includes('How Spotfix Works'));
 await p.goBack();await p.fill('#u','SARA');await p.fill('#p',TPW);await p.click('#go');await settle(p);
 check('Tester signs in (user name not case sensitive) and returns to the page they asked for',new URL(p.url()).pathname==='/sectors',p.url());
 const host=p.locator('#__review_host');
 check('Site page renders through the gateway',(await p.locator('h1,h2').first().textContent()).trim().length>0,await p.title());
 check('Report Issue button is visible',await host.getByText('Report Issue').isVisible());
 // site navigation
 const before=p.url();
 const href=await p.evaluate(()=>{const a=[...document.querySelectorAll('a[href]')].find(a=>{const r=a.getBoundingClientRect();const u=new URL(a.href,location.href);return r.width>0&&r.height>0&&r.top>0&&r.top<innerHeight&&u.origin===location.origin&&u.pathname!==location.pathname&&!u.pathname.startsWith('/__review')&&!/\.(pdf|png|jpg)$/.test(u.pathname)});if(a){a.setAttribute('data-uxt','1');return a.getAttribute('href')}return null});
 if(href){await p.locator('[data-uxt="1"]').first().click();await settle(p);check('Clicking a link on the site navigates inside the tool',p.url()!==before&&p.url().startsWith(B),href+' -> '+p.url());}
 else check('Clicking a link on the site navigates inside the tool',false,'no visible internal link found');
 check('Widget survives site navigation',await host.getByText('Report Issue').isVisible());
 await p.goBack();await settle(p);check('Browser Back works',p.url()===before,p.url());
 await p.reload();await settle(p);check('Reload keeps the tester signed in on the same page',p.url()===before&&await host.getByText('Report Issue').isVisible());
 // menus on the site still work (interactive site)
 await p.goto(B+'/');await settle(p);
 const search=p.locator('input[placeholder*="looking"]').first();
 if(await search.count()){await search.fill('mining');check('Tester can type into the site search box',(await search.inputValue())==='mining');}else check('Tester can type into the site search box',false,'search box not found');
 // --- report flow ---
 await host.getByText('Report Issue').click();check('Pick mode shows the instruction',await host.getByText(/Click the part of the page/).isVisible());
 await p.keyboard.press('Escape');check('Esc cancels pick mode',await host.getByText('Report Issue').isVisible());
 await host.getByText('Report Issue').click();
 const urlBeforePick=p.url();await p.locator('a:visible').filter({hasText:/Explore Sectors|E-Services|Contact/}).first().click({force:true});
 await host.getByText('Save Issue').waitFor({timeout:40000});
 check('Clicking a link while picking selects it and does not navigate',p.url()===urlBeforePick);
 check('Screenshot preview appears in the form',await host.locator('img.thumb').count()===1);
 await host.getByText('Save Issue').click();check('Empty comment is refused with a message',await host.getByText('Write a comment before saving.').isVisible());
 await host.getByText('Pick Again').click();await p.locator('h1:visible').first().click({force:true});await host.getByText('Save Issue').waitFor({timeout:40000});
 check('Pick Again selects a different element',(await host.locator('.q').textContent()).includes('Invest in Saudi Arabia'),await host.locator('.q').textContent());
 await host.locator('select').nth(0).selectOption('translation');await host.locator('select').nth(1).selectOption('critical');
 await host.locator('textarea').nth(0).fill('استثمر في السعودية');await host.locator('textarea').nth(1).fill('Arabic and English headings do not match. <script>alert(1)</script> "quotes" & symbols');
 await host.getByText('Save Issue').click();await host.getByText(/Saved as ISS-0001/).waitFor({timeout:15000});check('Issue saves and shows its number',true,'ISS-0001');
 await p.waitForTimeout(2600);check('Widget returns to normal after saving',await host.getByText('Report Issue').isVisible());
 // scrolled-down report on a paragraph
 await p.goto(B+'/investment-competitiveness');await settle(p);await p.mouse.wheel(0,1400);await p.waitForTimeout(1200);
 await host.getByText('Report Issue').click();
 const tgt=await p.evaluate(()=>{const els=[...document.querySelectorAll('p,h2,h3,span')].filter(e=>{const r=e.getBoundingClientRect();return r.top>150&&r.bottom<innerHeight-150&&r.left>50&&r.width>60&&r.height>12&&e.children.length===0&&e.textContent.trim().length>3});const e=els[0];if(!e)return null;const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2,t:e.textContent.trim().slice(0,60)}});
 await p.mouse.click(tgt.x,tgt.y);await host.getByText('Save Issue').waitFor({timeout:40000});
 check('Reporting works after scrolling down',(await host.locator('.q').textContent()).includes(tgt.t.slice(0,20)),tgt.t);
 await host.locator('textarea').nth(1).fill('Ranking figure needs a source check.');await p.screenshot({path:'/tmp/ux/scrolled-form.png'});
 await host.getByText('Save Issue').click();await host.getByText(/Saved as ISS-0002/).waitFor({timeout:15000});await p.waitForTimeout(2500);
 // image element
 await p.goto(B+'/');await settle(p);await host.getByText('Report Issue').click();await p.locator('img:visible').first().click({force:true});await host.getByText('Save Issue').waitFor({timeout:40000});
 check('An image can be selected',(await host.locator('.q').textContent()).length>0,await host.locator('.q').textContent());
 await host.getByText('Cancel').click();check('Cancel closes the form without saving',await host.getByText('Report Issue').isVisible());
 // draft is kept if the form is cancelled by mistake? (comment typed, cancel, reopen)
 // Arabic widget
 await host.getByText('عربي').click();check('Widget switches to Arabic',await host.getByText('تسجيل ملاحظة').isVisible());
 await host.getByText('تسجيل ملاحظة').click();await p.locator('h1:visible').first().click({force:true});await host.getByText('حفظ الملاحظة').waitFor({timeout:40000});
 await host.locator('textarea').nth(1).fill('العنوان يحتاج إلى مراجعة لغوية');await p.screenshot({path:'/tmp/ux/arabic-form.png'});
 await host.getByText('حفظ الملاحظة').click();await host.getByText(/ISS-0003/).waitFor({timeout:15000});check('Issue saves from the Arabic widget',true);await p.waitForTimeout(2500);
 await host.getByText('English').click();
 // menu: tester sees no feedback
 await host.getByText('Menu',{exact:true}).click();const menu=await host.locator('.panel').textContent();
 check('Tester menu shows no logged issues',menu.includes('go to the administrator')&&!menu.includes('ISS-'),menu.slice(0,120));
 check('Tester has no Admin Panel button',!menu.includes('Admin Panel'));
 const st=await p.evaluate(async()=>{const g=async u=>(await fetch(u)).status;return[await g('/__review/api/issues?path=/'),await g('/__review/shot/1'),await g('/__review/api/admin/issues'),await g('/__review/api/admin/issues/1'),await g('/__review/api/admin/export.docx'),await g('/__review/api/admin/users')]});
 check('Tester is refused the issue list, details, reports and users (own screenshot is allowed)',st.filter(s=>s===403).length===st.length-1&&st[1]===200,st.join(','));
 await p.goto(B+'/__review/admin');await p.waitForTimeout(1200);check('Tester opening the admin address sees no data',(await p.textContent('body')).includes('This page is for administrators'),(await p.textContent('body')).slice(0,80));
 // session lost while a form is open
 await p.goto(B+'/');await settle(p);await host.getByText('Report Issue').click();await p.locator('h1:visible').first().click({force:true});await host.getByText('Save Issue').waitFor({timeout:40000});
 await host.locator('textarea').nth(1).fill('Typed before the session ended');await ctx.clearCookies();await host.getByText('Save Issue').click();await p.waitForTimeout(1200);
 check('Session ending mid-form gives a clear message and keeps the text',await host.getByText(/Your session ended/).isVisible()&&(await host.locator('textarea').nth(1).inputValue())==='Typed before the session ended');
 // sign out
 await p.goto(B+'/?t=1');await p.fill('#u','sara');await p.fill('#p',TPW);await p.click('#go');await settle(p);
 await host.getByText('Menu',{exact:true}).click();await host.getByText('Sign Out').click();await p.waitForURL('**/__review/login');check('Sign Out returns to sign-in',true);
 await p.goto(B+'/');check('After sign out the site is closed again',p.url().includes('/__review/login'));
 // open redirect attempt
 await p.goto(B+'/__review/login?next=//evil.example');await p.fill('#u','sara');await p.fill('#p',TPW);await p.click('#go');await p.waitForTimeout(2500);check('Sign-in ignores a redirect to another site',p.url().startsWith(B),p.url());
 // mobile
 const m=await b.newContext({viewport:{width:390,height:800},isMobile:true,hasTouch:true});const mp=await m.newPage();await mp.goto(B+'/?t=1');await mp.fill('#u','sara');await mp.fill('#p',TPW);await mp.click('#go');await settle(mp);
 const mh=mp.locator('#__review_host');await mh.getByText('Report Issue').tap();await mp.locator('h1:visible').first().tap({force:true});
 const mobOk=await mh.getByText('Save Issue').waitFor({timeout:40000}).then(()=>true).catch(()=>false);check('Phone-size screen: pick and form work',mobOk);
 if(mobOk){await mh.locator('textarea').nth(1).fill('Mobile layout check');await mp.screenshot({path:'/tmp/ux/mobile-form.png'});await mh.getByText('Save Issue').tap();check('Phone-size screen: issue saves',await mh.getByText(/Saved as ISS-/).waitFor({timeout:15000}).then(()=>true).catch(()=>false));}
 check('No script errors on the site pages during the session',perr.length===0,perr.slice(0,3).join(' | '));
 fs.writeFileSync('/tmp/ux/r1.json',JSON.stringify(R));await b.close()})().catch(e=>{console.error('ABORT',e.message.slice(0,500));fs.writeFileSync('/tmp/ux/r1.json',JSON.stringify(R));process.exit(1)});
