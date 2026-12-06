// A small made-up website used only for guide screenshots. No real brand.
const http=require('http');
const page=(title,body)=>`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} | Lumen Travel</title><style>
*{box-sizing:border-box}body{margin:0;font:16px/1.5 Georgia,"Times New Roman",serif;color:#1d2a26;background:#fbf8f2}
header{display:flex;align-items:center;gap:28px;padding:18px 56px;background:#fbf8f2;border-bottom:1px solid #e6dfd0}
.logo{font:700 22px/1 Georgia,serif;letter-spacing:.02em;color:#0f5a4a;margin-right:auto}.logo span{color:#c9772b}
nav a{font:600 14px Arial,sans-serif;color:#1d2a26;text-decoration:none;margin-left:22px}.cta{background:#0f5a4a;color:#fff!important;padding:10px 18px;border-radius:4px}
.hero{display:grid;grid-template-columns:1.1fr 1fr;gap:48px;padding:70px 56px 60px;align-items:center}
h1{font-size:58px;line-height:1.02;margin:0 0 18px;letter-spacing:-.02em}.hero p{font-size:19px;color:#4b5a55;max-width:44ch;margin:0 0 26px}
.btn{display:inline-block;font:700 15px Arial,sans-serif;background:#c9772b;color:#fff;padding:14px 24px;border-radius:4px;text-decoration:none;margin-right:10px}.btn.o{background:none;color:#0f5a4a;border:1.5px solid #0f5a4a}
.art{height:330px;border-radius:6px;background:linear-gradient(160deg,#0f5a4a 0 46%,#e9b872 46% 62%,#c9772b 62% 100%);position:relative;overflow:hidden}
.art::after{content:"";position:absolute;right:60px;top:54px;width:96px;height:96px;border-radius:50%;background:#fbf8f2}
.row{display:grid;grid-template-columns:repeat(3,1fr);gap:22px;padding:0 56px 60px}
.card{background:#fff;border:1px solid #e6dfd0;border-radius:6px;padding:22px}.card h3{margin:0 0 6px;font-size:22px}.card p{margin:0 0 12px;color:#4b5a55;font:15px/1.5 Arial,sans-serif}
.price{font:700 20px Arial,sans-serif;color:#0f5a4a}
table{border-collapse:collapse;width:calc(100% - 112px);margin:0 56px 60px;font:15px Arial,sans-serif;background:#fff}th,td{border:1px solid #e6dfd0;padding:12px 14px;text-align:left}th{background:#f3eee2}
h2{font-size:34px;margin:0 56px 18px}
</style></head><body><header><div class="logo">Lumen<span>.</span>Travel</div><nav><a href="/">Home</a><a href="/trips">Trips</a><a href="/pricing">Pricing</a><a href="/about">About</a><a class="cta" href="/trips">Book A Trip</a></nav></header>${body}</body></html>`;
const home=page('Home',`<section class="hero"><div><h1>Slow trips for curious people.</h1><p>Small groups, local guides and routes you will not find in a brochure. Twelve departures every month.</p><a class="btn" href="/trips">See All Trips</a><a class="btn o" href="/pricing">How Pricing Works</a></div><div class="art"></div></section>
<section class="row"><div class="card"><h3>Coast And Cliffs</h3><p>Seven days walking the northern coast with two rest days.</p><div class="price">From 1,240</div></div><div class="card"><h3>Old Town Kitchens</h3><p>Five days of markets, home cooks and long lunches.</p><div class="price">From 980</div></div><div class="card"><h3>High Valley Rail</h3><p>Nine days by mountain train with three overnight stops.</p><div class="price">From 1,620</div></div></section>`);
const trips=page('Trips',`<h2 style="margin-top:44px">Trips Leaving Soon</h2><table><tr><th>Trip</th><th>Days</th><th>Departs</th><th>Places Left</th><th>Price</th></tr><tr><td>Coast And Cliffs</td><td>7</td><td>12 March</td><td>4</td><td>1,240</td></tr><tr><td>Old Town Kitchens</td><td>5</td><td>19 March</td><td>9</td><td>980</td></tr><tr><td>High Valley Rail</td><td>9</td><td>2 April</td><td>2</td><td>1,620</td></tr></table>`);
let moved=false;http.createServer((q,r)=>{if(q.url==='/flip'){moved=true;r.end('ok');return}if(moved){r.writeHead(301,{location:'http://localhost:4000'+q.url});r.end();return}r.writeHead(200,{'content-type':'text/html'});r.end('<h1>Old address</h1>')}).listen(4001);
http.createServer((q,r)=>{const u=q.url.split('?')[0];if(u==='/out'){r.writeHead(302,{location:'https://www.iana.org/domains?x=<b>'});r.end();return}r.writeHead(200,{'content-type':'text/html; charset=utf-8'});r.end(u==='/trips'?trips:u==='/'?home:page('Page','<h2 style="margin-top:44px">'+u.slice(1)+'</h2>'))}).listen(4000,()=>console.log('demo site on 4000'));
