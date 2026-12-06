// Stand-in AI service for tests. Speaks both formats. Records what it was sent so tests can check nothing private leaks.
const http=require('http');let last=null,mode='ok';
http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{
 if(q.url==='/last'){r.end(JSON.stringify(last));return} if(q.url.startsWith('/mode/')){mode=q.url.slice(6);r.end('ok');return}
 last={url:q.url,headers:q.headers,body:b};let j={};try{j=JSON.parse(b)}catch{}
 if(mode==='down'){r.writeHead(500,{'content-type':'application/json'});r.end(JSON.stringify({error:{message:'overloaded'}}));return}
 const text=JSON.stringify(j.messages||'');let p={};try{const m=q.url.includes('/v1/messages')?j.messages[0].content.find(c=>c.type==='text').text:(typeof j.messages[1].content==='string'?j.messages[1].content:j.messages[1].content[0].text);p=JSON.parse(m)}catch{}
 const owner=(p.possible_owners||[])[0],dup=(p.earlier_open_issues||[]).find(x=>/login/i.test(x.comment)&&/login/i.test((p.new_issue||{}).comment||''));
 let ans={type:'functional',severity:/does nothing|cannot|crash|wrong figure/i.test(text)?'critical':'low',priority:'high',owner_id:owner?owner.id:null,duplicate_of:dup?dup.id:null,summary:'Clear restatement of the problem.',reason:'Blocks a main task.'};
 if(mode==='evil')ans={type:'hacked',severity:'apocalyptic',priority:'now',owner_id:999999,duplicate_of:424242,summary:'<script>alert(1)</script>'.repeat(50),reason:'x'};
 if(mode==='garbage'){r.writeHead(200,{'content-type':'application/json'});r.end(JSON.stringify(q.url.includes('/v1/messages')?{content:[{type:'text',text:'I cannot help with that.'}]}:{choices:[{message:{content:'no json here'}}]}));return}
 const out='Here you go:\n```json\n'+JSON.stringify(ans)+'\n```';
 r.writeHead(200,{'content-type':'application/json'});r.end(JSON.stringify(q.url.includes('/v1/messages')?{content:[{type:'text',text:out}]}:{choices:[{message:{content:out}}]}))})}).listen(4100,()=>console.log('ai mock on 4100'));
