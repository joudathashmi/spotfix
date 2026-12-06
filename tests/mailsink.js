// Stand-in mail server and stand-in WhatsApp service for tests. Records everything it is sent.
const net=require('net'),http=require('http');const mails=[];let wa=[],waMode='ok',mailMode='ok';
const onMail=s=>{let buf='',data=false,cur={from:'',to:[],body:'',auth:''};s.write('220 sink ESMTP\r\n');s.on('error',()=>{});
 s.on('data',d=>{buf+=d.toString('utf8');let i;
  while(true){ if(data){const e=buf.indexOf('\r\n.\r\n');if(e<0)break;cur.body=buf.slice(0,e);buf=buf.slice(e+5);data=false;if(mailMode==='reject'){s.write('554 Mailbox refused\r\n')}else{mails.push(cur);s.write('250 queued\r\n')}cur={from:'',to:[],body:'',auth:cur.auth};continue}
   i=buf.indexOf('\r\n');if(i<0)break;const line=buf.slice(0,i);buf=buf.slice(i+2);const up=line.toUpperCase();
   if(up.startsWith('EHLO')||up.startsWith('HELO'))s.write('250-sink\r\n250-AUTH PLAIN LOGIN\r\n250 SIZE 10000000\r\n');
   else if(up.startsWith('AUTH PLAIN')){cur.auth=Buffer.from(line.slice(11),'base64').toString();s.write(/wrong/.test(cur.auth)?'535 bad credentials\r\n':'235 ok\r\n')}
   else if(up.startsWith('MAIL FROM')){cur.from=line;s.write('250 ok\r\n')}else if(up.startsWith('RCPT TO')){cur.to.push(line);s.write('250 ok\r\n')}
   else if(up==='DATA'){data=true;s.write('354 go\r\n')}else if(up==='QUIT'){s.write('221 bye\r\n');s.end()}else s.write('250 ok\r\n')}})};net.createServer(onMail).listen(4025);net.createServer(onMail).listen(2525);
http.createServer((q,r)=>{let b='';q.on('data',d=>b+=d);q.on('end',()=>{
 if(q.url==='/mails'){r.end(JSON.stringify(mails));return} if(q.url==='/wa'){r.end(JSON.stringify(wa));return} if(q.url==='/clear'){mails.length=0;wa=[];r.end('ok');return}
 if(q.url.startsWith('/wamode/')){waMode=q.url.slice(8);r.end('ok');return} if(q.url.startsWith('/mailmode/')){mailMode=q.url.slice(10);r.end('ok');return}
 if(waMode==='down'){r.writeHead(400,{'content-type':'application/json'});r.end(JSON.stringify({error:{message:'Template name does not exist'}}));return}
 wa.push({url:q.url,auth:q.headers.authorization,body:b});r.writeHead(200,{'content-type':'application/json'});r.end(JSON.stringify({messages:[{id:'wamid.x'}]}))})}).listen(4026,()=>console.log('mail sink 4025, whatsapp sink 4026'));
