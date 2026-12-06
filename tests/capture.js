// Usage: node capture.js <outDir> <slug>=<url> ...
const {chromium}=require('/opt/npm-tools/node_modules/playwright');
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const out=process.argv[2], jobs=process.argv.slice(3).map(a=>{const i=a.indexOf('=');return{slug:a.slice(0,i),url:a.slice(i+1)}});
const AGENT_CSS="*{cursor:pointer!important}*:hover{outline:1px dashed #5b7083!important;outline-offset:2px}*:has(:hover){outline:none!important}"+
"[data-rv=validated]{box-shadow:inset 0 0 0 2px #2e9b5b,inset 0 -0.5em 0 rgba(46,155,91,.25)!important}"+
"[data-rv=update]{box-shadow:inset 0 0 0 2px #d08a00,inset 0 -0.5em 0 rgba(208,138,0,.28)!important}"+
"[data-rv=question]{box-shadow:inset 0 0 0 2px #3a74d0,inset 0 -0.5em 0 rgba(58,116,208,.25)!important}"+
"[data-sel]{outline:3px solid #1f5a3a!important;outline-offset:2px}";
const AGENT_JS=`(function(){var root=document.body,sel=null;
function pathOf(el){var p=[];while(el&&el!==root){p.unshift(Array.prototype.indexOf.call(el.parentNode.children,el));el=el.parentNode}return p}
function elAt(p){var el=root;for(var i=0;i<p.length&&el;i++)el=el.children[p[i]];return el||null}
function textOf(el){return (el.textContent||"").replace(/\\s+/g," ").trim()}
function send(m){parent.postMessage(m,"*")}
function pick(el){if(sel)sel.removeAttribute("data-sel");sel=el;if(!el){return}el.setAttribute("data-sel","");
 send({t:"sel",path:pathOf(el),tag:el.tagName.toLowerCase(),text:textOf(el).slice(0,4000),leaf:el.children.length===0,top:el.parentNode===root})}
document.addEventListener("click",function(e){e.preventDefault();e.stopPropagation();var t=e.target;if(!(t instanceof Element)||t===root||t===document.documentElement)return;pick(t)},true);
window.addEventListener("message",function(e){var m=e.data||{};
 if(m.t==="parent"&&sel&&sel.parentNode!==root)pick(sel.parentNode);
 else if(m.t==="show"){var el=elAt(m.path);if(el){pick(el);el.scrollIntoView({block:"center"})}}
 else if(m.t==="clear"){if(sel)sel.removeAttribute("data-sel");sel=null}
 else if(m.t==="revert"){var r=elAt(m.path);if(r&&r.children.length===0)r.textContent=m.oldValue}
 else if(m.t==="marks"){document.querySelectorAll("[data-rv]").forEach(function(n){n.removeAttribute("data-rv")});
  m.list.forEach(function(r){var el=elAt(r.path);if(!el)return;el.setAttribute("data-rv",r.status);if(r.applied&&el.children.length===0&&textOf(el)!==r.newValue)el.textContent=r.newValue})}
});send({t:"ready"})})();`;
(async()=>{
 const browser=await chromium.launch(); const ctx=await browser.newContext({viewport:{width:1366,height:900}});
 const assetMap=new Map(); const meta=[]; let links=new Set();
 for(const job of jobs){
  const page=await ctx.newPage();
  await page.goto(job.url,{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
  await page.evaluate(async()=>{for(let y=0;y<document.body.scrollHeight;y+=600){window.scrollTo(0,y);await new Promise(r=>setTimeout(r,200))}window.scrollTo(0,0)}).catch(()=>{});
  await page.waitForTimeout(1500);
  const info=await page.evaluate(()=>{
   const abs=(u,b)=>{try{return new URL(u,b||location.href).href}catch{return u}};
   const fixCss=(css,b)=>css.replace(/url\(\s*(["']?)(?!data:|#)([^"')]+)\1\s*\)/g,(m,q,u)=>'url("'+abs(u,b)+'")');
   for(const sheet of [...document.styleSheets]){const node=sheet.ownerNode;if(!node)continue;
    if(node.tagName==='LINK'){let css='';try{css=[...sheet.cssRules].map(r=>r.cssText).join('\n')}catch{continue}
     const st=document.createElement('style');if(node.media&&node.media!=='all')st.media=node.media;st.textContent=fixCss(css,sheet.href);node.replaceWith(st)}
    else if(node.tagName==='STYLE'){let css=node.textContent;if(!css.trim()){try{css=[...sheet.cssRules].map(r=>r.cssText).join('\n')}catch{}}node.textContent=fixCss(css)}}
   document.querySelectorAll('[style]').forEach(n=>{const s=n.getAttribute('style');if(/url\(/.test(s))n.setAttribute('style',fixCss(s))});
   document.querySelectorAll('img').forEach(n=>{const u=n.currentSrc||n.src;if(u)n.setAttribute('src',abs(u));n.removeAttribute('srcset');n.removeAttribute('loading');n.removeAttribute('sizes')});
   document.querySelectorAll('picture source').forEach(n=>n.remove());
   document.querySelectorAll('video').forEach(n=>{if(n.poster)n.setAttribute('poster',abs(n.poster));n.removeAttribute('src');n.removeAttribute('autoplay');n.querySelectorAll('source').forEach(s=>s.remove())});
   document.querySelectorAll('script,iframe,noscript,base,object,embed,link[rel=preload],link[rel=modulepreload],link[rel=prefetch],link[rel=manifest],link[rel~=icon],link[rel=apple-touch-icon],meta[http-equiv]').forEach(n=>n.remove());
   document.querySelectorAll('*').forEach(n=>{[...n.attributes].forEach(a=>{if(/^on/i.test(a.name)||a.name==='crossorigin')n.removeAttribute(a.name)})});
   const links=[...document.querySelectorAll('a[href]')].map(a=>a.href).filter(h=>h.startsWith(location.origin));
   return{title:document.title.trim(),links,finalUrl:location.href};
  });
  info.links.forEach(l=>links.add(l.split('#')[0]));
  let html=await page.content();
  const urls=new Set();
  for(const m of html.matchAll(/url\((?:"|&quot;|')?(https?:\/\/[^"')&]+(?:&amp;[^"')&]+)*)/g))urls.add(m[1]);
  for(const m of html.matchAll(/\s(?:src|poster)="(https?:\/\/[^"]+)"/g))urls.add(m[1]);
  for(const raw of urls){
   const u=raw.replace(/&amp;/g,'&'); let rel=assetMap.get(u);
   if(rel===undefined){rel=null;
    try{const r=await ctx.request.get(u,{timeout:20000});const ct=(r.headers()['content-type']||'').split(';')[0];const buf=await r.body();
     const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif','image/svg+xml':'svg','font/woff2':'woff2','font/woff':'woff','application/font-woff2':'woff2','font/ttf':'ttf'}[ct]||(/\.woff2(\?|$)/.test(u)?'woff2':null);
     if(r.ok()&&ext&&buf.length<=1.5e6&&assetMap.size<520){rel='assets/'+crypto.createHash('sha1').update(u).digest('hex').slice(0,12)+'.'+ext;fs.writeFileSync(path.join(out,rel),buf)}
    }catch{}
    assetMap.set(u,rel)}
   html=html.split(raw).join(rel||'data:,');
  }
  html=html.replace(/<\/head>/i,'<style>'+AGENT_CSS+'</style></head>').replace(/<\/body>/i,'<script>'+AGENT_JS+'</scr'+'ipt></body>');
  fs.writeFileSync(path.join(out,job.slug+'.html'),html);
  meta.push({file:job.slug+'.html',title:info.title,url:info.finalUrl,taken:new Date().toISOString(),bytes:html.length});
  await page.close();
 }
 fs.writeFileSync(path.join(out,'pages.json'),JSON.stringify(meta));
 console.log(JSON.stringify(meta,null,1));console.log('assets',[...assetMap.values()].filter(Boolean).length,'skipped',[...assetMap.values()].filter(v=>!v).length);
 console.log([...links].slice(0,60).join('\n'));
 await browser.close();
})();
