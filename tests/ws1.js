// Workshop Mode API suite. Run against demo mode on port 3300 (tests/fresh.sh); each run creates its own workshop.
const B='http://localhost:3300/__review';const fs=require('fs');
const PW=fs.readFileSync(require('path').join(__dirname,'..','demo-admin-password.txt'),'utf8').trim();
function client(){let ck='';return async(m,u,b)=>{const r=await fetch(B+u,{method:m,headers:Object.assign({'content-type':'application/json'},ck?{cookie:ck}:{}),body:b?JSON.stringify(b):undefined,redirect:'manual'});const sc=r.headers.get('set-cookie');if(sc)ck=sc.split(';')[0];const ct=r.headers.get('content-type')||'';const j=ct.includes('json')?await r.json():await r.arrayBuffer();if(!r.ok)throw new Error(m+' '+u+' '+r.status+' '+JSON.stringify(j));return j}}
const ok=(c,msg)=>{if(!c){console.log('FAIL',msg);process.exitCode=1}else console.log('ok',msg)};
(async()=>{
 const A=client();await A('POST','/api/login',{username:'admin',password:PW});
 const names=['ali','sara','omar','huda','faisal','nora','owner1'];const U={};
 for(const n of names){try{await A('POST','/api/admin/users',{username:n,display_name:n.toUpperCase(),password:'password123',role:'tester'})}catch(e){}
  const c=client();await c('POST','/api/login',{username:n,password:'password123'});
  try{await c('POST','/api/profile',{display_name:n.toUpperCase(),email:n+'@x.sa',designation:'Analyst',department:'Data',organization:'MISA',phone:'0500000000',wants_support:false})}catch(e){console.log('profile',e.message)}
  const me=await c('GET','/api/me');U[n]={c,id:me.user.id}}
 const w=await A('POST','/api/ws',{name:'Testing Day',votes:2,pages:[{title:'Landing Page',path:'/'},{title:'Trips',path:'/trips'}],tables:[{name:'Table A',persona:'EU CFO'},{name:'Table B',persona:'GCC office'}]});
 const W=w.id;let st=await A('GET','/api/ws/'+W+'/setup');ok(st.pages.length===2&&st.tables.length===2,'created');
 const [tA,tB]=st.tables.map(x=>x.id);const [p1,p2]=st.pages.map(x=>x.id);
 await A('POST','/api/ws/'+W+'/members',{user_ids:[U.ali.id,U.sara.id],table_id:tA,role:'participant'});
 await A('POST','/api/ws/'+W+'/members',{user_id:U.omar.id,table_id:tA,role:'leader'});
 await A('POST','/api/ws/'+W+'/members',{user_id:U.huda.id,table_id:tB,role:'leader'});
 await A('POST','/api/ws/'+W+'/members',{user_id:U.owner1.id,table_id:null,role:'owner'});
 // self join
 await U.faisal.c('POST','/api/ws/'+W+'/join',{table_id:tB});
 let e=null;try{await U.omar.c('POST','/api/ws/'+W+'/join',{table_id:tB})}catch(x){e=x};ok(e,'seated leader cannot self-move');
 await A('POST','/api/ws/'+W+'/pages/'+p1+'/figures',{lines:'FDI inflows | SAR 96bn | GASTAT\nLicensed investors\t44,000\tMISA\nGrowth | 12%'});
 st=await A('GET','/api/ws/'+W+'/setup');ok(st.figures.length===3,'figures parsed incl tabs');
 await A('PATCH','/api/ws/'+W,{status:'live',phase:'review'});
 // issues through toolbar API: need session site selected; site 1 default
 for(const [n,txt,el] of [['ali','Wrong headline','Discover the world'],['sara','Headline unclear','Discover the world'],['omar','Button broken','Book now'],['faisal','Headline confusing','Discover the world'],['huda','Missing price','Price']]){
  await U[n].c('POST','/api/issues',{comment:txt,path:'/',title:'Home',selector:'h1',element_text:el,tag:'h1',type:'content',severity:'medium'})}
 let s=await U.omar.c('GET','/api/ws/'+W);ok(s.table_pins&&s.table_pins.length>=1,'leader sees grouped pins: '+JSON.stringify(s.table_pins.map(g=>[g.label,g.count])));
 ok(s.table_pins[0].count===2||s.table_pins.some(g=>g.count===2),'grouping by element merges Table A headline pins');
 let s2=await U.ali.c('GET','/api/ws/'+W);ok(!s2.table_pins,'participant does not get table pins');ok(s2.my_pins.length===1,'my pins');
 // checks
 const figs=s2.figures;
 await U.ali.c('POST','/api/ws/'+W+'/figures/'+figs[0].id+'/check',{verdict:'ok'});
 await U.sara.c('POST','/api/ws/'+W+'/figures/'+figs[0].id+'/check',{verdict:'wrong',note:'Should be SAR 101bn'});
 await U.faisal.c('POST','/api/ws/'+W+'/figures/'+figs[1].id+'/check',{verdict:'nosource'});
 await U.sara.c('POST','/api/ws/'+W+'/figures/'+figs[0].id+'/check',{verdict:'wrong'}); // note kept
 s2=await U.sara.c('GET','/api/ws/'+W);ok(s2.figures[0].mine==='wrong'&&s2.figures[0].mine_note==='Should be SAR 101bn','note kept on re-tap');
 ok(s2.figures[0].n_ok===1&&s2.figures[0].n_wrong===1,'tallies');
 e=null;try{await U.nora.c('POST','/api/ws/'+W+'/figures/'+figs[0].id+'/check',{verdict:'ok'})}catch(x){e=x};ok(e,'non-member blocked');
 // cards
 await A('PATCH','/api/ws/'+W,{phase:'design'});
 s=await U.omar.c('GET','/api/ws/'+W);const g=s.table_pins.find(x=>x.count===2)||s.table_pins[0];
 const img='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
 let c=await U.omar.c('PUT','/api/ws/'+W+'/pages/'+p1+'/card',{first_impression:'A travel site',top:[{label:'Headline',ids:g.ids,severity:'critical'}],fix_before:'Discover the world',fix_after:'Book a trip to Saudi in 3 steps',fix_image:img,score:6});
 ok(c.card.has_image&&!c.card.submitted,'draft saved with image');
 e=null;try{await U.ali.c('PUT','/api/ws/'+W+'/pages/'+p1+'/card',{top:[]})}catch(x){e=x};ok(e,'non-leader cannot write card');
 c=await U.omar.c('PUT','/api/ws/'+W+'/pages/'+p1+'/card',{first_impression:'A travel site',top:[{label:'Headline',ids:g.ids,severity:'critical'}],fix_before:'Discover the world',fix_after:'Book a trip to Saudi in 3 steps',score:6,submit:true});
 ok(c.card.submitted&&c.card.has_image,'published, image kept when not sent');
 const iss=await A('GET','/api/admin/issues/'+g.ids[0]);ok(iss.issue.severity==='critical','severity carried to issue');
 await U.huda.c('PUT','/api/ws/'+W+'/pages/'+p1+'/card',{top:[{label:'Price missing',ids:[],severity:'high'}],fix_after:'Show price',score:4,submit:true});
 // votes
 e=null;try{await U.ali.c('POST','/api/ws/'+W+'/pages/'+p1+'/vote',{card_id:c.card.id})}catch(x){e=x};ok(e,'vote blocked before vote phase');
 await A('PATCH','/api/ws/'+W,{phase:'vote'});
 s=await U.ali.c('GET','/api/ws/'+W);const cardB=s.cards.find(x=>x.table_id===tB),cardA=s.cards.find(x=>x.table_id===tA);
 e=null;try{await U.ali.c('POST','/api/ws/'+W+'/pages/'+p1+'/vote',{card_id:cardA.id})}catch(x){e=x};ok(e,'cannot vote own table');
 await U.ali.c('POST','/api/ws/'+W+'/pages/'+p1+'/vote',{card_id:cardB.id});
 await U.faisal.c('POST','/api/ws/'+W+'/pages/'+p1+'/vote',{card_id:cardA.id});
 await U.owner1.c('POST','/api/ws/'+W+'/pages/'+p1+'/vote',{card_id:cardA.id});
 await U.owner1.c('POST','/api/ws/'+W+'/pages/'+p1+'/vote',{card_id:cardB.id});
 e=null;try{await U.owner1.c('POST','/api/ws/'+W+'/pages/'+p1+'/vote',{card_id:cardB.id})}catch(x){e=x};ok(!e,'re-vote same card is no-op');
 // limit 2: owner has 2 already; parallel spam
 const rs=await Promise.allSettled([1,2,3].map(()=>U.sara.c('POST','/api/ws/'+W+'/pages/'+p1+'/vote',{card_id:cardB.id})));ok(rs.every(r=>r.status==='fulfilled'),'parallel same vote ok');
 s=await U.ali.c('GET','/api/ws/'+W);ok(s.my_votes===1,'my votes count');
 // signoff
 await A('PATCH','/api/ws/'+W,{phase:'signoff'});
 e=null;try{await U.ali.c('POST','/api/ws/'+W+'/figures/'+figs[0].id+'/signoff',{status:'confirmed'})}catch(x){e=x};ok(e,'participant cannot sign off');
 e=null;try{await U.owner1.c('POST','/api/ws/'+W+'/figures/'+figs[0].id+'/signoff',{status:'corrected'})}catch(x){e=x};ok(e,'corrected needs value');
 await U.owner1.c('POST','/api/ws/'+W+'/figures/'+figs[0].id+'/signoff',{status:'corrected',new_value:'SAR 101bn',new_source:'GASTAT 2025'});
 await U.owner1.c('POST','/api/ws/'+W+'/figures/'+figs[1].id+'/signoff',{status:'followup'});
 await U.owner1.c('POST','/api/ws/'+W+'/figures/'+figs[2].id+'/signoff',{status:'confirmed'});
 const room=await U.ali.c('GET','/api/ws/'+W+'/room');ok(room.hotspots[0].count===3&&room.hotspots[0].tables===2,'room hotspot merges across tables: '+JSON.stringify(room.hotspots[0]));
 ok(room.progress.length===2&&room.cards.length===2,'room progress+cards');
 ok(room.summary[0].corrected===1&&room.summary[0].critical===1&&room.summary[0].top_fix,'summary '+JSON.stringify(room.summary[0]));
 const x=await A('GET','/api/ws/'+W+'/export.xlsx');ok(x.byteLength>3000,'xlsx '+x.byteLength);fs.writeFileSync('/tmp/ws-results.xlsx',Buffer.from(x));
 e=null;try{await U.ali.c('GET','/api/ws/'+W+'/export.xlsx')}catch(x){e=x};ok(e,'export admin only');
 const shot=await U.omar.c('GET','/api/ws/'+W+'/cards/'+cardA.id+'/image');ok(shot.byteLength>10,'card image served');
 // next page tags issues by path
 await A('PATCH','/api/ws/'+W,{current_page_id:p2});
 await U.ali.c('POST','/api/issues',{comment:'Trips wrong',path:'/trips?x=1',title:'Trips',selector:'h2',element_text:'Trips',tag:'h2'});
 await U.ali.c('POST','/api/issues',{comment:'Home again',path:'/',title:'Home',selector:'p',element_text:'x',tag:'p'});
 const rr=await A('GET','/api/ws/'+W+'/room');ok(rr.pins_total===1,'page 2 pins by path');
 const r1=await A('GET','/api/ws');ok(r1.workshops.length>=1,'list');
 const nl=await U.nora.c('GET','/api/ws');ok(nl.workshops.length===1,'non-member sees live workshop to join');
 await A('PATCH','/api/ws/'+W,{status:'closed'});
 e=null;try{await U.ali.c('POST','/api/ws/'+W+'/figures/'+figs[0].id+'/check',{verdict:'ok'})}catch(x){e=x};ok(e,'closed blocks changes');
 
 console.log('done');
})().catch(e=>{console.error(e);process.exitCode=1});
