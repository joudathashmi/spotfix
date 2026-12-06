const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300';
let f=0,n=0;const check=(t,ok,d)=>{ok?n++:f++;console.log((ok?'PASS ':'FAIL ')+t+(!ok&&d!==undefined?' ['+d+']':''))};
(async()=>{const b=await chromium.launch();const errs=[];const p=await (await b.newContext({viewport:{width:390,height:800}})).newPage();p.on('pageerror',e=>errs.push(e.message));
 await p.goto(B+'/__review/login');await p.waitForTimeout(600);check('Signed out: the sign-in page shows no signed-in box',!(await p.locator('#already').isVisible()));
 await p.goto(B+'/__review/guide');await p.waitForTimeout(800);check('Signed out: the guide has no Sign Out button',(await p.locator('#spotfixOut').count())===0);
 await p.goto(B+'/__review/login');await p.fill('#u','admin');await p.fill('#p',PW);await p.click('#go');await p.waitForSelector('.go');
 for(const pg of ['home','admin','work','tasks','files','guide','retest','platform']){await p.goto(B+'/__review/'+pg);await p.waitForTimeout(900);const c=await p.locator('body>header #out:visible, body>header #spotfixOut:visible, #side #out:visible').count();check('Sign Out is in the header on '+pg+' (phone size)',c===1,c)}
 await p.goto(B+'/__review/login');await p.waitForSelector('#already:not([hidden])');check('Signed in: the sign-in page says who is signed in, with Go To Home and Sign Out',/signed in as/.test(await p.textContent('#alreadyT')));
 await p.click('#alreadyOut');await p.waitForTimeout(1000);check('Sign Out there signs out and shows the form',!(await p.locator('#already').isVisible())&&await p.locator('#u').isVisible());
 await p.fill('#u','admin');await p.fill('#p',PW);await p.click('#go');await p.waitForSelector('.go');await p.goto(B+'/__review/work');await p.waitForSelector('#spotfixOut');await p.click('#spotfixOut');await p.waitForURL('**/__review/login');check('Sign Out on My Work returns to the sign-in page',true);
 await p.goto(B+'/__review/work');await p.waitForTimeout(700);check('...and the session is really ended',/login/.test(p.url()),p.url());
 check('No page errors',errs.length===0,errs.join('|'));console.log('==== '+n+' passed, '+f+' failed ====');await b.close()})().catch(e=>{console.error('ABORT',e.stack.slice(0,500));process.exit(1)});
