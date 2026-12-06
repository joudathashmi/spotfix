const fs=require('fs');const PW=fs.readFileSync('/tmp/testpw','utf8').trim(),B='http://localhost:3300',TPW='Load-'+PW;
const shot='data:image/jpeg;base64,'+fs.readFileSync('/tmp/ux/exact.jpg').toString('base64');
const J=(u,m,body,cookie)=>fetch(B+u,{method:m,headers:Object.assign({'content-type':'application/json'},cookie?{cookie}:{}),body:body?JSON.stringify(body):undefined});
const login=async(u,p)=>{const r=await J('/__review/api/login','POST',{username:u,password:p});if(!r.ok)throw new Error('login '+u+' '+r.status);return r.headers.getSetCookie()[0].split(';')[0]};
(async()=>{const admin=await login('admin',PW);
 const before=(await (await J('/__review/api/admin/issues?status=','GET',null,admin)).json()).issues.length;
 const N=25,PER=8;for(let i=1;i<=N;i++)await J('/__review/api/admin/users','POST',{username:'load'+i,display_name:'Load Tester '+i,password:TPW},admin);
 const cookies=await Promise.all(Array.from({length:N},(_,i)=>login('load'+(i+1),TPW)));
 console.log('shot size KB',Math.round(shot.length*0.75/1024));
 const t0=Date.now();const times=[];let fail=0,pageFail=0;
 await Promise.all(cookies.map(async(c,i)=>{for(let k=0;k<PER;k++){const s=Date.now();
   const [r,g]=await Promise.all([J('/__review/api/issues','POST',{path:'/sectors',title:'Load',selector:'body > h1',tag:'h1',element_text:'Heading '+k,expected_text:'',comment:'Load test '+i+'-'+k,type:'content',severity:'low',rect:{x:1,y:1,w:5,h:5},viewport:{w:1366,h:850},screenshot:shot,shot_w:1366,shot_h:850},c),
     fetch(B+'/logo.png',{headers:{cookie:c,'user-agent':'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130 Safari/537.36'}})]);
   if(!r.ok)fail++;else{const j=await r.json();if(!j.screenshot_saved)fail++}if(!g.ok)pageFail++;await g.arrayBuffer();times.push(Date.now()-s)}}));
 times.sort((a,b)=>a-b);const total=Date.now()-t0;
 const list=await (await J('/__review/api/admin/issues?status=','GET',null,admin)).json();
 console.log(JSON.stringify({testers:N,issuesPosted:N*PER,failed:fail,pageFetchFailed:pageFail,totalMs:total,medianMs:times[times.length>>1],p95Ms:times[Math.floor(times.length*.95)],maxMs:times[times.length-1],issuesAdded:list.issues.length-before}));
 const ids=new Set(list.issues.map(i=>i.id));console.log('unique ids',ids.size===list.issues.length);
 let s=Date.now();let r=await fetch(B+'/__review/api/admin/export.docx',{headers:{cookie:admin}});let buf=Buffer.from(await r.arrayBuffer());fs.writeFileSync('/tmp/ux/big.docx',buf);console.log('docx all issues',r.status,Math.round(buf.length/1048576)+' MB',Date.now()-s,'ms');
 s=Date.now();r=await fetch(B+'/__review/api/admin/export.xlsx',{headers:{cookie:admin}});buf=Buffer.from(await r.arrayBuffer());console.log('xlsx',r.status,buf.length,Date.now()-s,'ms');
 // bad input
 const c=cookies[0];
 r=await J('/__review/api/issues','POST',{path:'/',comment:'x'.repeat(20000),screenshot:'data:text/html;base64,PHNjcmlwdD4='},c);let j=await r.json();console.log('long comment + fake screenshot type:',r.status,'shot saved',j.screenshot_saved);
 r=await J('/__review/api/issues','POST',{path:'/',comment:"'); DROP TABLE issues;--"},c);console.log('sql-like text:',r.status);
 r=await fetch(B+'/__review/api/issues',{method:'POST',headers:{cookie:c,'content-type':'application/json'},body:'{bad json'});console.log('bad json:',r.status);
 r=await fetch(B+'/__review/api/issues',{method:'POST',headers:{cookie:c,'content-type':'application/json'},body:JSON.stringify({path:'/',comment:'big',screenshot:'data:image/jpeg;base64,'+'A'.repeat(9e6)})});console.log('oversized upload:',r.status);
 r=await J('/__review/api/issues','POST',{path:'/',comment:'anon'});console.log('anonymous post:',r.status);
 r=await (await J('/__review/api/admin/issues?status=','GET',null,admin)).json();console.log('table still intact, issues:',r.issues.length,'longest comment kept chars:',Math.max(...r.issues.map(i=>i.comment.length)));
})().catch(e=>{console.error('LOAD FAIL',e);process.exit(1)});
