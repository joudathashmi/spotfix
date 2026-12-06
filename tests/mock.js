// A stand-in "site under test" with the things real workflows use: login form, session cookie,
// absolute redirects, multi-step form, file upload, own API by full address, a second API host, WebSocket.
const http=require('http'),crypto=require('crypto');const O='http://localhost:4100',API='http://localhost:4200';
const page=(t,b)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${t}</title><meta http-equiv="Content-Security-Policy" content="default-src 'self'"></head><body><h1>${t}</h1>${b}</body></html>`;
const body=req=>new Promise(r=>{const c=[];req.on('data',d=>c.push(d));req.on('end',()=>r(Buffer.concat(c)))});
const sess=new Map();
http.createServer(async(req,res)=>{const u=new URL(req.url,O);const ck=Object.fromEntries((req.headers.cookie||'').split(';').map(x=>x.trim().split('=')));const user=sess.get(ck.sess);
 const html=(c,t,b,h)=>{res.writeHead(c,Object.assign({'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'self'",'x-frame-options':'DENY'},h));res.end(page(t,b))};
 if(req.method==='POST'&&req.headers.origin!==O){res.writeHead(403);return res.end('bad origin '+req.headers.origin)}
 if(req.headers.cookie&&req.headers.cookie.includes('__review_sid')){res.writeHead(500);return res.end('tool cookie leaked to site')}
 if(u.pathname==='/')return html(200,'Mock Home',`<p id="who">${user?'Signed in as '+user:'Not signed in'}</p><a id="go" href="${O}/apply">Start Application</a>`);
 if(u.pathname==='/login'&&req.method==='GET')return html(200,'Site Login',`<form method="post" action="${O}/login"><input name="user" id="su"><input name="pass" id="sp" type="password"><button id="sb">Login</button></form>`);
 if(u.pathname==='/login'&&req.method==='POST'){const p=new URLSearchParams((await body(req)).toString());if(p.get('pass')!=='site-pass')return html(401,'Site Login','<p id="err">Wrong</p>');const id=crypto.randomBytes(8).toString('hex');sess.set(id,p.get('user'));res.writeHead(302,{location:O+'/apply','set-cookie':[`sess=${id}; Path=/; HttpOnly; Domain=localhost; SameSite=None; Secure`,'pref=en; Path=/']});return res.end()}
 if(u.pathname.startsWith('/apply')&&!user){res.writeHead(302,{location:O+'/login'});return res.end()}
 if(u.pathname==='/apply'&&req.method==='GET')return html(200,'Application Step 1',`<form method="post" action="/apply"><input name="company" id="company"><select name="sector" id="sector"><option>Mining</option><option>Tourism</option></select><button id="next">Next</button></form>`);
 if(u.pathname==='/apply'&&req.method==='POST'){const p=new URLSearchParams((await body(req)).toString());sess.set(ck.sess+':c',p.get('company')+' / '+p.get('sector'));res.writeHead(303,{location:'/apply/step2'});return res.end()}
 if(u.pathname==='/apply/step2'&&req.method==='GET')return html(200,'Application Step 2',`<p id="carry">${sess.get(ck.sess+':c')}</p><form method="post" action="/apply/step2" enctype="multipart/form-data"><input type="file" name="doc" id="doc"><button id="submit">Submit</button></form>`);
 if(u.pathname==='/apply/step2'&&req.method==='POST'){const b=await body(req);const ok=b.includes('hello-file-content')&&/multipart\/form-data/.test(req.headers['content-type']);
  return html(200,'Application Result',`<p id="result">${ok?'File received':'File missing'} for ${sess.get(ck.sess+':c')}, referer ${req.headers.referer}</p><p id="api1">...</p><p id="api2">...</p><p id="api3">...</p><p id="ws">...</p>
  <script>fetch("${O}/api/me",{credentials:"include"}).then(r=>r.json()).then(j=>{document.getElementById("api1").textContent="own api: "+j.user});
  var x=new XMLHttpRequest();x.open("POST","${API}/data");x.setRequestHeader("content-type","application/json");x.onload=function(){document.getElementById("api2").textContent="api host: "+x.responseText};x.send(JSON.stringify({a:1}));
  fetch(new URL("/data?q=1","${API}")).then(r=>r.text()).then(t=>{document.getElementById("api3").textContent="api host get: "+t});
  var w=new WebSocket("ws://localhost:4100/ws");w.onopen=function(){w.send("ping-123")};w.onmessage=function(e){document.getElementById("ws").textContent="ws: "+e.data};</script>`)}
 if(u.pathname==='/sso'){res.writeHead(302,{location:API+'/authorize?client=site&redirect_uri='+encodeURIComponent(O+'/sso/callback')});return res.end()}
 if(u.pathname==='/sso/callback'){if(u.searchParams.get('code')!=='abc123'){res.writeHead(400);return res.end('bad code')}const id=crypto.randomBytes(8).toString('hex');sess.set(id,'sso-user');res.writeHead(302,{location:'/','set-cookie':`sess=${id}; Path=/; HttpOnly`});return res.end()}
 if(u.pathname==='/api/me'){res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify({user:user||null}))}
 res.writeHead(404);res.end('nf')
}).on('upgrade',(req,sock)=>{ // minimal echo websocket
 if(req.headers.origin!==O){sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');return}
 const acc=crypto.createHash('sha1').update(req.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
 sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+acc+'\r\n\r\n');
 sock.on('data',d=>{if((d[0]&0x0f)!==1)return;const len=d[1]&0x7f,mask=d.slice(2,6),pl=Buffer.alloc(len);for(let i=0;i<len;i++)pl[i]=d[6+i]^mask[i%4];const out=Buffer.concat([Buffer.from([0x81,len+5]),Buffer.from('echo '),pl]);sock.write(out)});sock.on('error',()=>{});
}).listen(4100);
// second host: no CORS headers at all, so a browser on another origin could not read it directly
http.createServer(async(req,res)=>{const b=await body(req);const u=new URL(req.url,API);
 if(u.pathname==='/authorize'){res.writeHead(200,{'content-type':'text/html','x-frame-options':'DENY'});return res.end('<!doctype html><html><head><link rel="stylesheet" href="/idp/style.css"></head><body><h1>Identity Provider</h1><form method="post" action="/idp/login"><input type="hidden" name="redirect_uri" value="'+u.searchParams.get('redirect_uri')+'"><input name="user" id="iu"><input name="pass" type="password" id="ip"><button id="ib">Sign in</button></form></body></html>')}
 if(u.pathname==='/idp/style.css'){res.writeHead(200,{'content-type':'text/css'});return res.end('h1{color:rgb(1,2,3)}')}
 if(u.pathname==='/idp/login'){if(req.headers.origin!==API){res.writeHead(403);return res.end('idp bad origin '+req.headers.origin)}const p=new URLSearchParams(b.toString());if(p.get('pass')!=='idp-pass'){res.writeHead(401);return res.end('idp wrong')}res.writeHead(302,{location:p.get('redirect_uri')+'?code=abc123','set-cookie':'idp=1; Path=/'});return res.end()}
 res.writeHead(200,{'content-type':'text/plain'});res.end(req.method+' ok '+new URL(req.url,API).search+b.toString())}).listen(4200);
console.log('mock up');
