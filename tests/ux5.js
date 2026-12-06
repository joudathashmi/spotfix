const FP=async pg=>{await pg.waitForTimeout(900);await pg.evaluate(async()=>{const j=await (await fetch('/__review/api/admin/users')).json();for(const u of j.users)if(u.role==='tester'&&!u.profile_done)await fetch('/__review/api/admin/users/'+u.id,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({email:u.username+'@example.org',designation:'Analyst',department:'Digital',organization:'Test Ministry'})})})};
const {chromium}=require('/opt/npm-tools/node_modules/playwright');const fs=require('fs');const E=require('/home/claude/uat/node_modules/exceljs');
const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',TPW='Files-'+PW,F='/tmp/ft/';
const check=(n,ok,d)=>console.log((ok?'PASS ':'FAIL ')+n+(d?'  ['+String(d).slice(0,200)+']':''));
(async()=>{const b=await chromium.launch();const V={width:1400,height:860};
 const actx=await b.newContext({viewport:V,acceptDownloads:true});const ap=await actx.newPage();const errs=[];ap.on('pageerror',e=>errs.push('admin '+e.message.slice(0,120)));
 await ap.goto(B+'/__review/login');await ap.fill('#u','admin');await ap.fill('#p',PW);await ap.click('#go');await ap.waitForURL(u=>/__review\/(home|admin)/.test(u.href));await ap.goto(B+'/__review/admin#issues');
 for(const [u,n] of [['mona','Mona Tester'],['fahad','Fahad Tester']])await ap.evaluate(async([u,n,pw])=>fetch('/__review/api/admin/users',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:u,display_name:n,password:pw})}),[u,n,TPW]);await FP(ap);
 const login=async(user)=>{const c=await b.newContext({viewport:V});const p=await c.newPage();p.on('pageerror',e=>errs.push(user+' '+e.message.slice(0,120)));await p.goto(B+'/__review/files');await p.fill('#u',user);await p.fill('#p',TPW);await p.click('#go');await p.waitForSelector('#pickBtn');return p};
 const p=await login('mona');
 check('Files page opens after sign-in and starts empty',await p.locator('#empty').isVisible());
 // bad uploads
 await p.setInputFiles('#pick',F+'tool.exe');await p.waitForSelector('#upGo');await p.click('#upGo');await p.waitForTimeout(700);check('Unsupported file type is refused with a clear message',(await p.textContent('#upMsg')).includes('not supported'),await p.textContent('#upMsg'));
 await p.setInputFiles('#pick',F+'fake.png');await p.waitForSelector('#upGo');await p.click('#upGo');await p.waitForTimeout(700);check('A file that only pretends to be an image is refused',(await p.textContent('#upMsg')).includes('not a valid image'),await p.textContent('#upMsg'));
 // image
 await p.setInputFiles('#pick',F+'homepage-design.png');await p.waitForSelector('#upGo');await p.click('#upGo');await p.waitForSelector('.imgwrap img');await p.waitForTimeout(800);
 const ib=await p.locator('.imgwrap img').boundingBox();
 await p.mouse.move(ib.x+ib.width*0.52,ib.y+ib.height*0.6);await p.mouse.down();await p.mouse.move(ib.x+ib.width*0.9,ib.y+ib.height*0.78,{steps:8});await p.mouse.up();
 await p.waitForSelector('#noteComment');await p.click('#noteSave');check('Image comment without text is refused',(await p.textContent('#side .msg')).includes('Write a comment'));
 await p.fill('#noteComment','Tagline wraps badly here, shorten it. النص طويل');await p.click('#noteSave');await p.waitForSelector('#side .msg.ok');
 check('Image area comment saves with an issue number',(await p.textContent('#side .msg.ok')).includes('ISS-0001'));
 check('Numbered box stays on the image',await p.locator('.imgwrap .box b').count()===1);
 await p.mouse.click(ib.x+ib.width*0.1,ib.y+ib.height*0.15);await p.waitForSelector('#noteComment');await p.fill('#noteComment','Logo looks blurry');await p.click('#noteSave');await p.waitForSelector('#side .msg.ok');
 check('Single click on the image also works',await p.locator('.imgwrap .box b').count()===2);await p.screenshot({path:'/tmp/ft/s-image.png'});
 // xlsx
 await p.click('#back');await p.waitForSelector('#pickBtn');await p.setInputFiles('#pick',F+'fdi-figures.xlsx');await p.waitForSelector('#upGo');await p.click('#upGo');await p.waitForSelector('table.g');
 check('Excel file shows its sheets as tabs',(await p.textContent('.tabs')).includes('FDI')&&(await p.textContent('.tabs')).includes('Sectors'));
 check('Excel values display, including a formula result',(await p.textContent('table.g')).includes('119.2')&&(await p.textContent('table.g')).includes('346.7'),(await p.locator('td[data-r="4"][data-c="1"]').textContent()));
 await p.click('td[data-r="2"][data-c="1"]');await p.waitForSelector('#newValue');check('Clicking a cell shows its reference and current value',(await p.textContent('#side h2')).includes('FDI!B3')&&(await p.inputValue('#newValue'))==='119.2',await p.textContent('#side h2'));
 await p.click('#noteSave');check('Saving with no change and no comment is refused',(await p.textContent('#side .msg')).includes('corrected value'));
 await p.fill('#newValue','121.4');await p.fill('#noteComment','Per the Q4 statistical bulletin');await p.click('#noteSave');await p.waitForSelector('#side .msg.ok');
 check('Corrected cell shows the new value, highlighted',(await p.locator('td[data-r="2"][data-c="1"]').textContent())==='121.4'&&(await p.locator('td[data-r="2"][data-c="1"]').getAttribute('class')).includes('fixed'));
 await p.click('td[data-r="3"][data-c="2"]');await p.fill('#newValue','0.28');await p.click('#noteSave');await p.waitForSelector('#side .msg.ok');check('A number can be fixed without writing a comment',(await p.locator('td[data-r="3"][data-c="2"]').textContent())==='0.28');
 await p.locator('.tabs button',{hasText:'Sectors'}).click();await p.click('td[data-r="2"][data-c="1"]');await p.fill('#newValue','1310');await p.click('#noteSave');await p.waitForSelector('#side .msg.ok');
 await p.click('td[data-r="1"][data-c="0"]');await p.fill('#noteComment','Should this be Mining And Metals?');await p.click('#noteSave');await p.waitForSelector('#side .msg.ok');
 check('A comment without a value change marks the cell',(await p.locator('td[data-r="1"][data-c="0"]').getAttribute('class')).includes('noted'));await p.screenshot({path:'/tmp/ft/s-grid.png'});
 // csv
 await p.click('#back');await p.waitForSelector('#pickBtn');await p.setInputFiles('#pick',F+'regions.csv');await p.waitForSelector('#upGo');await p.click('#upGo');await p.waitForSelector('table.g');
 check('CSV parses quoted commas and Arabic',(await p.locator('td[data-r="1"][data-c="2"]').textContent())==='4,500'&&(await p.locator('td[data-r="3"][data-c="0"]').textContent())==='الشرقية'&&(await p.locator('td[data-r="2"][data-c="3"]').textContent())==='said "high"');
 await p.click('td[data-r="2"][data-c="1"]');await p.fill('#newValue','88');await p.click('#noteSave');await p.waitForSelector('#side .msg.ok');
 await p.click('td[data-r="1"][data-c="2"]');await p.fill('#newValue','4,650');await p.click('#noteSave');await p.waitForSelector('#side .msg.ok');
 // txt
 await p.click('#back');await p.waitForSelector('#pickBtn');await p.setInputFiles('#pick',F+'notes.txt');await p.waitForSelector('#upGo');await p.click('#upGo');await p.waitForSelector('table.g');
 await p.click('td[data-r="2"][data-c="0"]');check('Text file: a line opens for editing',(await p.textContent('#side h2')).includes('Line 3'));
 await p.fill('#newValue','Total licences issued: 1265');await p.click('#noteSave');await p.waitForSelector('#side .msg.ok');
 await p.click('#back');await p.waitForSelector('#rows tr');check('File list shows four files with my comment counts',await p.locator('#rows tr').count()===4,(await p.textContent('#rows')).replace(/\s+/g,' ').slice(0,150));
 // other tester: sees nothing until shared
 const q=await login('fahad');check('Another tester cannot see files that are not shared',await q.locator('#empty').isVisible());
 const st=await q.evaluate(async()=>[(await fetch('/__review/api/files/2')).status,(await fetch('/__review/files/raw/1')).status,(await fetch('/__review/api/admin/files/2/corrected')).status,(await fetch('/__review/api/files/2/notes',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sheet:0,row:1,col:1,new_value:'1'})})).status]);
 check('Another tester is refused the file, its image, corrections and the corrected download',st.join(',')==='404,404,403,404',st.join(','));
 // admin
 await ap.goto(B+'/__review/files');await ap.waitForSelector('#rows tr');check('Admin sees all files',await ap.locator('#rows tr').count()===4);
 await ap.locator('#rows tr',{hasText:'fdi-figures'}).getByText('Share With Testers').click();await ap.waitForTimeout(700);
 await q.reload();await q.waitForSelector('#rows tr');check('After sharing, the other tester sees the file',(await q.textContent('#rows')).includes('fdi-figures')&&await q.locator('#rows tr').count()===1);
 await q.locator('#rows tr').first().click();await q.waitForSelector('table.g');check("The other tester does not see the first tester's corrections",(await q.locator('td[data-r="2"][data-c="1"]').textContent())==='119.2'&&(await q.textContent('#side')).includes('Nothing logged'));
 await q.click('td[data-r="1"][data-c="1"]');await q.fill('#newValue','97.1');await q.click('#noteSave');await q.waitForSelector('#side .msg.ok');
 await ap.locator('#rows tr',{hasText:'fdi-figures'}).click();await ap.waitForSelector('table.g');
 const side=await ap.textContent('#side');check('Admin sees corrections from both testers on the file',side.includes('Mona Tester')&&side.includes('Fahad Tester')&&(await ap.locator('td.fixed').count())===3,(await ap.locator('td.fixed').count()));
 // admin issue list + reject one + corrected downloads
 await ap.goto(B+'/__review/admin#issues');await ap.waitForSelector('#rows tr');const rows=await ap.textContent('#rows');
 check('File comments and corrections appear in the admin issue list',rows.includes('file: fdi-figures')&&rows.includes('file: homepage-design')&&await ap.locator('#rows tr').count()===10,await ap.locator('#rows tr').count());
 await ap.locator('#rows tr',{hasText:'ISS-0001'}).click();await ap.waitForSelector('#detail img');await ap.waitForTimeout(500);check('Image comment has a screenshot with the marked area',await ap.evaluate(()=>document.querySelector('#detail img').naturalWidth>400));await ap.locator('#detail img').screenshot({path:'/tmp/ft/s-imgshot.png'});
 await ap.locator('#rows tr',{hasText:'ISS-0004'}).click();await ap.waitForTimeout(800);const d4=await ap.textContent('#detail');check('Cell correction shows old value, new value and cell reference',d4.includes('0.27')&&d4.includes('0.28')&&d4.includes('FDI!C4'),d4.slice(0,160));
 await ap.locator('#detail select').nth(0).selectOption('rejected');await ap.getByText('Save Changes').click();await ap.waitForTimeout(1000);
 const dl=async(u,f)=>{const r=await actx.request.get(B+u);fs.writeFileSync(f,await r.body());return r.status()};
 check('Corrected Excel downloads',await dl('/__review/api/admin/files/2/corrected','/tmp/ft/out.xlsx')===200);
 const wb=new E.Workbook();await wb.xlsx.readFile('/tmp/ft/out.xlsx');const fdi=wb.getWorksheet('FDI'),sec=wb.getWorksheet('Sectors');
 check('Corrected Excel has accepted fixes as numbers',fdi.getCell('B3').value===121.4&&fdi.getCell('B2').value===97.1&&sec.getCell('B3').value===1310,[fdi.getCell('B3').value,fdi.getCell('B2').value,sec.getCell('B3').value].join(' '));
 check('Rejected correction is not applied',fdi.getCell('C4').value===0.27,fdi.getCell('C4').value);
 check('Changed cells carry a note with the old value and who corrected it',JSON.stringify(fdi.getCell('B3').note).includes('119.2')&&JSON.stringify(fdi.getCell('B3').note).includes('Mona Tester'),JSON.stringify(fdi.getCell('B3').note).slice(0,120));
 check('Untouched cells and the formula are kept',fdi.getCell('A5').value==='Total'&&fdi.getCell('B5').value.formula==='SUM(B2:B4)');
 await dl('/__review/api/admin/files/3/corrected','/tmp/ft/out.csv');const csv=fs.readFileSync('/tmp/ft/out.csv','utf8');
 check('Corrected CSV keeps quoting and applies fixes',csv.includes('Makkah,88,"3,150","said ""high"""')&&csv.includes('Riyadh,120,"4,650",ok')&&csv.includes('الشرقية,64,2900,'),csv.replace(/\r?\n/g,' | ').slice(0,200));
 await dl('/__review/api/admin/files/4/corrected','/tmp/ft/out.txt');const txt=fs.readFileSync('/tmp/ft/out.txt','utf8');check('Corrected text file applies the line fix and keeps other lines',txt.includes('Total licences issued: 1265')&&txt.includes('السطر العربي هنا')&&txt.split('\n').length===6,txt.split('\n').length);
 // activity + word report + delete
 await ap.click('#tabActivity');await ap.waitForSelector('#aRows tr');const act=await ap.textContent('#aRows');check('Activity log records uploads, sharing, corrections and downloads',act.includes('File Uploaded')&&act.includes('File Sharing Changed')&&act.includes('File Downloaded')&&act.includes('"119.2" -> "121.4"'));
 const r=await actx.request.get(B+'/__review/api/admin/export.docx?status=');fs.writeFileSync('/tmp/ft/report.docx',await r.body());check('Word report includes file issues',r.status()===200&&fs.statSync('/tmp/ft/report.docx').size>30000,fs.statSync('/tmp/ft/report.docx').size);
 await ap.goto(B+'/__review/files');await ap.waitForSelector('#rows tr');const del=ap.locator('#rows tr',{hasText:'notes'}).locator('button.d');await del.click();check('Delete asks for a second press',(await del.textContent())==='Press Again To Delete');await del.click();await ap.waitForTimeout(800);
 check('File is deleted, its issues stay in the issue list',await ap.locator('#rows tr').count()===3&&await ap.evaluate(async()=>(await (await fetch('/__review/api/admin/issues?status=')).json()).issues.length)===10);
 await ap.click('#lang');await ap.locator('#rows tr',{hasText:'regions'}).click();await ap.waitForSelector('table.g');check('Files area works in Arabic',await ap.evaluate(()=>document.documentElement.dir)==='rtl'&&(await ap.textContent('#side')).includes('انقر على خلية'));await ap.click('#lang');
 // phone size
 const m=await b.newContext({viewport:{width:390,height:800},isMobile:true,hasTouch:true});const mp=await m.newPage();await mp.goto(B+'/__review/files');await mp.fill('#u','mona');await mp.fill('#p',TPW);await mp.click('#go');await mp.waitForSelector('#rows tr');
 await mp.locator('#rows tr',{hasText:'regions'}).tap();await mp.waitForSelector('table.g');await mp.locator('td[data-r="3"][data-c="1"]').tap();await mp.fill('#newValue','66');await mp.tap('#noteSave');check('Phone size: a cell can be corrected',await mp.waitForSelector('#side .msg.ok',{timeout:8000}).then(()=>true).catch(()=>false));
 check('No script errors',errs.length===0,errs.join(' | '));
 await b.close()})().catch(e=>{console.error('ABORT',e.message.slice(0,700));process.exit(1)});
