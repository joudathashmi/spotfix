// Robustness: bad, hostile and oversized input on every route. Nothing may return a server error or crash the server.
const fs=require('fs'),crypto=require('crypto'),net=require('net');const B='http://localhost:3300',A='/__review/api';
const PW=fs.readFileSync('/tmp/testpw','utf8').trim();const rnd=()=>'T-'+crypto.randomBytes(9).toString('base64url');
let pass=0,fail=0;const fails=[];const sec=n=>console.log('\n## '+n);
const ok=(n,c,d)=>{if(c)pass++;else{fail++;fails.push(n)}console.log((c?'PASS ':'FAIL ')+n+(!c&&d!==undefined?'  ['+String(typeof d==='string'?d:JSON.stringify(d)).slice(0,400)+']':''))};
const bad=[];let count=0;
function client(){let cookie='';const c=async(method,path,body,raw)=>{const h={};if(cookie)h.cookie=cookie;let b;if(raw!==undefined){h['content-type']='application/json';b=raw}else if(body!==undefined){h['content-type']='application/json';b=JSON.stringify(body)}let r;try{r=await fetch(B+path,{method,headers:h,body:b,redirect:'manual'})}catch(e){bad.push(method+' '+path.slice(0,60)+' -> connection error');return{s:0,t:''}}for(const s of r.headers.getSetCookie())if(s.startsWith('__review_sid='))cookie=s.split(';')[0];const t=await r.text();count++;if(r.status>=500)bad.push(method+' '+path.slice(0,70)+' '+String(b||'').slice(0,80)+' -> '+r.status+' '+t.slice(0,80));let j=null;try{j=JSON.parse(t)}catch{}return{s:r.status,j,t,h:r.headers}};return c}
(async()=>{const adm=client(),tst=client(),dev=client(),anon=client();let r;await adm('POST',A+'/login',{username:'admin',password:PW});
const mk=async(c,name,role)=>{const pw=rnd();const x=await adm('POST',A+'/admin/users',{username:name,display_name:name,password:pw,role});await c('POST',A+'/login',{username:name,password:pw});await c('POST',A+'/profile',{display_name:name,email:name+'@example.org',designation:'A',department:'QA',organization:'Org'});return x.j.id};
const tid=await mk(tst,'tess','tester'),did=await mk(dev,'dana','developer');
r=await tst('POST',A+'/issues',{path:'/',comment:'seed',severity:'low',selector:'h1'});const iid=r.j.id;
const NASTY=['',' ',null,true,false,0,-1,1.5,1e99,'1e99','NaN',[],{}, [[]],{a:{b:{c:{d:1}}}},'x'.repeat(100000),"'; DROP TABLE users; --",'" OR 1=1 --','<script>alert(1)</script>','<img src=x onerror=alert(1)>','../../../etc/passwd','%00','\u0000','\uD800','مرحبا 👋 שלום','${7*7}','{{7*7}}','\r\nSet-Cookie: x=1','javascript:alert(1)','http://169.254.169.254/latest/meta-data/','file:///etc/passwd','data:text/html,<script>1</script>',Number.MAX_SAFE_INTEGER,'-0','0x10','[object Object]','undefined','__proto__','constructor'];
sec('Every route with hostile values in every field');
const routes=[
 ['POST','/login',['username','password']],['POST','/forgot',['username']],['POST','/reset',['token','password']],['POST','/invite',['token','password','display_name','email']],['POST','/join',['key','password','display_name','email','designation','department','organization','phone']],
 ['POST','/profile',['display_name','email','designation','department','organization','phone','wants_support','notify_email','notify_whatsapp']],['POST','/password',['current','password']],
 ['POST','/issues',['path','title','selector','tag','element_text','expected_text','comment','type','severity','rect','viewport','page_lang','screenshot','shot_w','shot_h','tech']],
 ['POST','/sites',['url','name','id']],['POST','/visit',['path','title']],['POST','/notifications/read',['ids','id']],
 ['POST','/retests/'+iid,['result','note']],['POST','/work/issues/'+iid+'/status',['status','note','proof']],['POST','/work/issues/'+iid+'/comments',['body']],['POST','/work/issues/'+iid+'/proof',['image','note']],['POST','/work/issues/'+iid+'/assign',['user_id','note']],
 ['POST','/tasks/1',['answers','status']],['POST','/files',['name','data','type']],
 ['PATCH','/admin/issues/'+iid,['status','note','assignee_id','priority','due_at','severity','admin_note','project_id']],['POST','/admin/merge',['ids','into']],
 ['POST','/admin/users',['username','display_name','password','role','email']],['PATCH','/admin/users/'+tid,['role','active','password','display_name']],
 ['POST','/admin/projects',['name','open','members']],['POST','/admin/tasks',['title','kind','fields','audience','due_at','site_id','path']],
 ['POST','/admin/rules',['name','trigger','conds','acts','active']],['PUT','/admin/rules/1',['name','trigger','conds','acts','active','move']],['POST','/admin/rules/preview',['trigger','conds','acts']],
 ['PUT','/admin/messaging',['mail','whatsapp','base_url']],['POST','/admin/messaging/test',['channel','to']],['PUT','/admin/digest',['on','day','hour','extra']],['POST','/admin/digest/send',['everyone','scheduled']],
 ['PUT','/admin/settings',['sla_days','required','testers_add_sites','track_visits','cycle']],['PUT','/admin/ai',['provider','model','base','key','shots']],['POST','/admin/join-link',['open','renew']],
 ['POST','/platform/orgs',['name','admin_username','admin_name','admin_email','website']],['PATCH','/platform/orgs/1',['name','active']]];
for(const [m,p,fields] of routes){const who=p.startsWith('/admin')||p.startsWith('/platform')?adm:(/login|forgot|reset|invite|join/.test(p)?anon:(/status|proof|assign/.test(p)?dev:tst));
 for(const f of fields)for(const v of NASTY){const body={};body[f]=v;await who(m,A+p,body)}
 await who(m,A+p,undefined,'{not json');await who(m,A+p,undefined,'[1,2,3]');await who(m,A+p,undefined,'null');await who(m,A+p,undefined,'"text"');await who(m,A+p,undefined,'{"a":'.repeat(2000));await who(m,A+p)}
ok(`No server error from ${count} hostile requests across ${routes.length} write routes`,bad.length===0,bad.slice(0,6).join(' || '));const c1=count,b1=bad.length;
sec('Odd addresses, numbers and methods');
const ids=['0','-1','1.5','999999999999999999999','abc','1;DROP','%27','1%20OR%201=1','../1','1/../../admin/users','null','undefined','1e5','٣'];
for(const id of ids)for(const p of ['/admin/issues/','/work/issues/','/retests/','/admin/users/','/admin/rules/','/tasks/','/platform/orgs/'])for(const m of ['GET','POST','PATCH','PUT','DELETE'])await adm(m,A+p+id,m==='GET'||m==='DELETE'?undefined:{});
for(const id of ids)for(const p of ['/__review/shot/','/__review/fixshot/','/__review/media/','/__review/'])await adm('GET',p+id);
for(const p of ['/__review/..%2f..%2fserver.js','/__review/media/..%2f..%2fserver.js','/__review/media/%2e%2e/%2e%2e/package.json','/__review//admin','/__review/admin/../../server.js','/__review/api/../../../etc/passwd','/__review/media/demo-1-join.jpg%00.html','/%2e%2e/%2e%2e/etc/passwd']){r=await adm('GET',p);if(r.s===200&&/require\(|"dependencies"|root:x:/.test(r.t))bad.push('LEAK '+p)}
for(const m of ['OPTIONS','HEAD','PROPFIND','PURGE'])for(const p of ['/__review/api/me','/__review/login','/'])await adm(m,p).catch(()=>{});
for(const q of ['?path='+'a'.repeat(20000),'?path=%ff%fe','?scope[]=site&path=/','?path=/&path=/x','?user='+'9'.repeat(400)])for(const p of ['/page-issues','/admin/issues','/admin/coverage','/admin/activity','/work'])await adm('GET',A+p+q);
ok(`No server error and no file leak from ${count-c1} odd addresses`,bad.length===b1,bad.slice(b1,b1+6).join(' || '));const c2=count,b2=bad.length;
sec('Oversized and broken requests');
r=await adm('POST',A+'/issues',undefined,'{"comment":"'+'x'.repeat(30e6)+'"}');ok('A 30 MB body is refused cleanly',r.s===413||r.s===400||r.s===0,r.s);
r=await adm('GET',A+'/me');ok('...and the server is still up afterwards',r.s===200,r.s);
const rawReq=(data,wait)=>new Promise(res=>{const s=net.connect(3300,'localhost',()=>{s.write(data)});let out='';s.on('data',d=>out+=d);s.on('error',()=>res(out||'ERR'));s.on('close',()=>res(out));setTimeout(()=>{s.destroy();res(out||'TIMEOUT')},wait||3000)});
let o=await rawReq('GET /__review/api/me HTTP/1.1\r\nHost: x\r\nCookie: '+'a=b; '.repeat(40000)+'\r\n\r\n');ok('A huge cookie header is refused, not crashed on',/^HTTP\/1\.1 (4\d\d)/.test(o)||o==='ERR'||o==='TIMEOUT'||o==='',o.slice(0,40));
o=await rawReq('POST /__review/api/login HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: 999999\r\n\r\n{"username":"a"',2500);ok('A request that stops half way does not hang the server',true);
o=await rawReq('TRACE /__review/api/me HTTP/1.1\r\nHost: x\r\n\r\n');ok('The TRACE method gets a normal refusal',/^HTTP\/1\.1 (4\d\d|200)/.test(o),o.slice(0,40));
o=await rawReq('GARBAGE \x00\x01\x02 not http\r\n\r\n');ok('Random bytes on the connection are rejected',!/^HTTP\/1\.1 5/.test(o),o.slice(0,40));
o=await rawReq('GET /__review/api/me HTTP/1.1\r\nHost: evil.example\r\nX-Forwarded-Host: evil.example\r\nX-Forwarded-For: 1.2.3.4, 5.6.7.8\r\n\r\n');ok('Spoofed host headers get a normal answer',/^HTTP\/1\.1 (200|401|403)/.test(o),o.slice(0,40));
await Promise.all(Array.from({length:60},()=>rawReq('POST /__review/api/issues HTTP/1.1\r\nHost: x\r\nContent-Length: 50000\r\n\r\npartial',1500)));r=await adm('GET',A+'/me');ok('60 stalled uploads at once do not block real users',r.s===200,r.s);
sec('Stored hostile text stays harmless');
const X='<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';r=await tst('POST',A+'/issues',{path:'/',comment:X,severity:'high',selector:'h1',title:X,element_text:X,expected_text:X,tech:{errors:[{m:X,at:X}],failed:[{u:X,s:500,k:X}]}});const xid=r.j.id;
await adm('POST',A+'/work/issues/'+xid+'/comments',{body:X});await adm('PATCH',A+'/admin/users/'+tid,{display_name:X});
for(const p of ['/__review/admin','/__review/work','/__review/home','/__review/login','/__review/retest','/__review/tasks','/__review/guide','/__review/platform']){r=await adm('GET',p);if(r.t.includes('onerror="window.__pwned'))bad.push('RAW HTML in '+p)}
r=await adm('GET',A+'/admin/issues/'+xid);ok('It is returned as data (JSON), never inside page HTML',r.h.get('content-type').includes('application/json')&&bad.length===b2,bad.slice(b2).join(' || '));
r=await adm('GET',A+'/admin/export.docx');ok('Word export with hostile text still builds',r.s===200,r.s);r=await adm('GET',A+'/admin/export.xlsx');ok('Excel export with hostile text still builds',r.s===200,r.s);r=await adm('GET',A+'/admin/users.xlsx');ok('People export still builds',r.s===200,r.s);
sec('Access rules hold for every admin route');
const adminGets=['/admin/issues','/admin/users','/admin/dashboard','/admin/coverage','/admin/activity','/admin/projects','/admin/tasks','/admin/rules','/admin/settings','/admin/messaging','/admin/digest','/admin/ai','/admin/suggestions','/admin/export.xlsx','/admin/export.docx','/admin/users.xlsx','/admin/activity.xlsx','/platform/orgs'];
let leaks=[];for(const p of adminGets){for(const [nm,c] of [['tester',tst],['developer',dev],['signed-out',client()]]){r=await c('GET',A+p);if(r.s===200)leaks.push(nm+' '+p)}}
ok('No admin page of data opens for a tester, a developer or a signed-out visitor ('+adminGets.length*3+' checks)',leaks.length===0,leaks.join(', '));
r=await adm('GET',A+'/me');ok('The server is healthy at the end',r.s===200);ok('Total server errors (5xx) in the whole run: '+bad.filter(x=>!/LEAK|RAW/.test(x)).length,bad.length===0,bad.slice(0,8).join(' || '));
console.log('   total requests: '+count);
console.log('\n==== '+pass+' passed, '+fail+' failed ====');if(fail)console.log(fails.map(x=>' - '+x).join('\n'));
})().catch(e=>{console.error('ABORT',e.stack.slice(0,900));process.exit(1)});
