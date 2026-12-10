// PDF and video files: upload (raw and JSON), signature and size checks, range requests, page and moment comments. Needs demo mode on port 3300 with testers ali and sara (see tests/ws1.js).
const B='http://localhost:3300/__review';const fs=require('fs');
const PW=fs.readFileSync(require('path').join(__dirname,'..','demo-admin-password.txt'),'utf8').trim();
function client(){let ck='';return async(m,u,b,raw)=>{const h=Object.assign({},ck?{cookie:ck}:{});let body;if(raw){body=raw.body;Object.assign(h,raw.headers||{})}else if(b){h['content-type']='application/json';body=JSON.stringify(b)}
 const r=await fetch(B+u,{method:m,headers:h,body,redirect:'manual'});const sc=r.headers.get('set-cookie');if(sc)ck=sc.split(';')[0];const ct=r.headers.get('content-type')||'';const j=ct.includes('json')?await r.json():Buffer.from(await r.arrayBuffer());return {s:r.status,j,h:r.headers}}}
const ok=(c,msg)=>{if(!c){console.log('FAIL',msg);process.exitCode=1}else console.log('ok',msg)};
(async()=>{
 const A=client();await A('POST','/api/login',{username:'admin',password:PW});
 const T=client();await T('POST','/api/login',{username:'ali',password:'password123'});
 const pdf=fs.readFileSync(require('path').join(__dirname,'fixtures','report.pdf')),mp4=fs.readFileSync(require('path').join(__dirname,'fixtures','demo.mp4'));
 const oct={'content-type':'application/octet-stream'};
 let r=await T('POST','/api/files/upload?name=report.pdf&title=Sector%20Report%20'+Date.now(),null,{body:pdf,headers:oct});ok(r.s===200&&(r.j.kind==='pdf'||r.j.existing),'pdf upload '+JSON.stringify(r.j));const P=r.j.id;
 r=await T('POST','/api/files/upload?name=demo.mp4&title=Walkthrough%20'+Date.now(),null,{body:mp4,headers:oct});ok(r.s===200&&(r.j.kind==='video'||r.j.existing),'video upload '+JSON.stringify(r.j));const V=r.j.id;
 r=await T('POST','/api/files/upload?name=fake.pdf',null,{body:Buffer.from('hello world not a pdf'),headers:oct});ok(r.s===400,'fake pdf rejected: '+r.j.error);
 r=await T('POST','/api/files/upload?name=fake.mp4',null,{body:Buffer.from('xxxxxxxxxxxxxxxxxxxx'),headers:oct});ok(r.s===400,'fake video rejected');
 r=await T('POST','/api/files/upload?name=big.mp4',null,{body:Buffer.alloc(16),headers:Object.assign({},oct)});ok(r.s===400,'tiny invalid');
 // oversize by content-length header for pdf (41MB)
 const big=Buffer.alloc(41e6);big.write('%PDF-1.4');r=await T('POST','/api/files/upload?name=big.pdf',null,{body:big,headers:oct});ok(r.s===413,'oversize pdf 413: '+JSON.stringify(r.j));
 // json path still blocks pdf over 15MB? json path limit 15MB*1.4 -> fine
 r=await T('POST','/api/files',{name:'small.pdf',title:'Small PDF '+Date.now(),data:pdf.toString('base64')});ok(r.s===200&&(r.j.kind==='pdf'||r.j.existing),'pdf via json path (same file opens the existing entry)');
 // range requests
 r=await T('GET','/files/raw/'+V,null,{headers:{range:'bytes=0-99'}});ok(r.s===206&&r.j.length===100&&r.h.get('content-range')==='bytes 0-99/'+mp4.length,'video range 206');
 ok(Buffer.compare(r.j,mp4.subarray(0,100))===0,'range bytes match');
 r=await T('GET','/files/raw/'+V,null,{headers:{range:'bytes=-50'}});ok(r.s===206&&Buffer.compare(r.j,mp4.subarray(mp4.length-50))===0,'suffix range');
 r=await T('GET','/files/raw/'+V,null,{headers:{range:'bytes=99999999-'}});ok(r.s===416,'416 beyond end');
 r=await T('GET','/files/raw/'+V);ok(r.s===200&&r.j.length===mp4.length&&r.h.get('accept-ranges')==='bytes','full video');
 r=await T('GET','/files/raw/'+P);ok(r.s===200&&r.h.get('content-type')==='application/pdf'&&/attachment/.test(r.h.get('content-disposition')),'pdf served as attachment');
 // notes
 const shot='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
 r=await T('POST','/api/files/'+P+'/notes',{comment:'Figure on page 2 is wrong',rect:{x:.1,y:.1,w:.3,h:.1,page:2},screenshot:shot,shot_w:1,shot_h:1});ok(r.s===200,'pdf note '+JSON.stringify(r.j));
 r=await T('POST','/api/files/'+V+'/notes',{comment:'Logo flickers here',rect:{x:0,y:0,w:0,h:0,t:4.56}});ok(r.s===200,'video note no box');
 r=await T('POST','/api/files/'+V+'/notes',{comment:'Wrong caption',rect:{x:.2,y:.7,w:.5,h:.2,t:7.2}});ok(r.s===200,'video note with box');
 r=await T('POST','/api/files/'+V+'/notes',{comment:'',rect:{t:1}});ok(r.s===400,'empty comment rejected');
 r=await T('GET','/api/files/'+P);ok(r.j.notes[0].selector==='Page 2'&&r.j.notes[0].rect.page===2&&r.j.notes[0].type==='content','pdf note fields');
 r=await T('GET','/api/files/'+V);ok(r.j.notes[0].selector==='At 0:04'&&r.j.notes[0].rect.t===4.6,'video note fields '+JSON.stringify(r.j.notes[0].rect));
 r=await A('GET','/api/admin/files/'+V+'/corrected');ok(r.s===404,'no corrected version for video');
 r=await A('GET','/api/files');ok(r.j.files.some(f=>f.kind==='video')&&r.j.files.some(f=>f.kind==='pdf'),'listed');
 // other user cannot see unshared
 const S=client();await S('POST','/api/login',{username:'sara',password:'password123'});r=await S('GET','/files/raw/'+V,null,{headers:{range:'bytes=0-9'}});ok(r.s===404,'other tester blocked from raw');
 // image path still works
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64');
 r=await T('POST','/api/files',{name:'p.png',title:'P '+Date.now(),data:png.toString('base64')});ok(r.s===200&&(r.j.kind==='image'||r.j.existing),'image still ok');

})().catch(e=>{console.error(e);process.exitCode=1});
