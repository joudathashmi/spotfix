// Websites that redirect: they must stay inside Spotfix.
const fs=require('fs');const B='http://localhost:3300',A='/__review/api';const PW=fs.readFileSync('/tmp/testpw','utf8').trim();
let pass=0,fail=0;const ok=(n,c,d)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n+(!c&&d!==undefined?'  ['+String(typeof d==='string'?d:JSON.stringify(d)).slice(0,260)+']':''))};
(async()=>{let ck='';const c=async(m,p,b,h={})=>{if(ck)h.cookie=ck;if(b)h['content-type']='application/json';const r=await fetch(B+p,{method:m,headers:h,body:b?JSON.stringify(b):undefined,redirect:'manual'});for(const s of r.headers.getSetCookie())if(s.startsWith('__review_sid='))ck=s.split(';')[0];const t=await r.text();let j=null;try{j=JSON.parse(t)}catch{}return{s:r.status,j,t,h:r.headers}};const H={accept:'text/html'};let r;
await c('POST',A+'/login',{username:'admin',password:PW});
for(const [typed,want] of [['wikipedia.org','https://www.wikipedia.org'],['http://github.com','https://github.com'],['https://google.com','https://www.google.com']]){
 r=await c('POST',A+'/sites',{url:typed.includes('://')?typed:'https://'+typed,name:typed});const id=r.j&&r.j.id;const l=await c('GET',A+'/sites');const st=l.j.sites.find(x=>x.id===id);
 ok('"'+typed+'" is saved under its real address '+want,r.s===200&&st&&st.origin===want,st&&st.origin||r.j);
 r=await c('GET','/',null,H);ok('...and opens inside Spotfix with the toolbar, no redirect out',r.s===200&&/__review\/widget\.js/.test(r.t),r.s+' '+(r.h.get('location')||''));
 r=await c('POST',A+'/sites',{url:want+'/some/page',name:'again'});ok('...and adding the real address again reuses the entry',r.s===200&&r.j.existing&&r.j.id===id,r.j);}
r=await c('GET',A+'/sites');const n0=r.j.sites.length;r=await c('POST',A+'/sites',{url:'https://wikipedia.org',name:'dup'});r=await c('GET',A+'/sites');ok('Typing the short address later does not create a second entry',r.j.sites.length===n0,r.j.sites.map(x=>x.origin));
// a saved website whose address changes later
r=await c('POST',A+'/sites',{url:'http://localhost:4001',name:'Mover'});const mv=r.j.id;r=await c('GET','/',null,H);ok('A website at its old address opens',r.s===200&&/Old address/.test(r.t),r.s);
await fetch('http://localhost:4001/flip');r=await c('GET','/trips?a=1',null,H);ok('When it starts redirecting to a new address, Spotfix follows it internally',r.s===302&&r.h.get('location')==='/trips?a=1',r.s+' '+r.h.get('location'));
r=await c('GET','/trips?a=1',null,H);ok('...the page then loads from the new address with the toolbar',r.s===200&&/Trips Leaving Soon/.test(r.t)&&/widget\.js/.test(r.t),r.s);
r=await c('GET',A+'/sites');r=await c('GET',A+'/me');ok('...the person is now on the entry that already had that address',r.j.site.origin==='http://localhost:4000',r.j.site);
// a link that leaves the website
r=await c('GET',A+'/sites');const demo=r.j.sites.find(x=>x.origin==='http://localhost:4000');await c('POST',A+'/sites/'+demo.id+'/select');
r=await c('GET','/out',null,H);ok('A page that jumps to another website shows an explanation instead of leaving silently',r.s===200&&/This Link Leaves /.test(r.t)&&/Add It To My Websites/.test(r.t),r.s+' '+r.t.replace(/<style[\s\S]*?<\/style>/,'').slice(0,400));
ok('...with the address shown safely (no raw HTML from it)',r.t.includes('x=&lt;b&gt;')||r.t.includes('x=%3Cb%3E'),(r.t.match(/<code[^>]*>[^<]*/)||[''])[0]);
ok('...and that page cannot be framed',r.h.get('x-frame-options')==='DENY');
r=await c('GET','/out',null,{accept:'image/png'});ok('A non-page request to that link is passed through as a normal redirect',r.s===302&&/iana\.org/.test(r.h.get('location')),r.s);
r=await c('GET','/',null,H);ok('The website itself still opens normally',r.s===200&&/Slow trips/.test(r.t));
console.log('\n==== '+pass+' passed, '+fail+' failed ====')})().catch(e=>{console.error('ABORT',e.stack.slice(0,600));process.exit(1)});
