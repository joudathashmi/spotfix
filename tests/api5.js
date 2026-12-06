// Assignments: tasks given to people, answer forms, audiences, reminders, export.
const fs=require('fs'),crypto=require('crypto');const B='http://localhost:3300',A='/__review/api';
const PW=fs.readFileSync('/tmp/testpw','utf8').trim();const rnd=()=>'T-'+crypto.randomBytes(9).toString('base64url');
let pass=0,fail=0;const fails=[];const sec=n=>console.log('\n## '+n);
const ok=(n,c,d)=>{if(c)pass++;else{fail++;fails.push(n)}console.log((c?'PASS ':'FAIL ')+n+(!c&&d!==undefined?'  ['+String(typeof d==='string'?d:JSON.stringify(d)).slice(0,260)+']':''))};
function client(){let cookie='';return async(method,path,body)=>{const h={};if(cookie)h.cookie=cookie;let b;if(body!==undefined){h['content-type']='application/json';b=JSON.stringify(body)}const r=await fetch(B+path,{method,headers:h,body:b,redirect:'manual'});for(const s of r.headers.getSetCookie())if(s.startsWith('__review_sid='))cookie=s.split(';')[0];const buf=Buffer.from(await r.arrayBuffer());let j=null;try{j=JSON.parse(buf.toString())}catch{}return{s:r.status,j,buf,h:r.headers}}}
(async()=>{const adm=client(),a1=client(),a2=client(),b1=client(),dv=client();let r;
await adm('POST',A+'/login',{username:'admin',password:PW});
const mk=async(c,name,full,role,org,dept)=>{const pw=rnd();const x=await adm('POST',A+'/admin/users',{username:name,display_name:full,password:pw,role});await c('POST',A+'/login',{username:name,password:pw});await c('POST',A+'/profile',{display_name:full,email:name+'@example.org',designation:'Analyst',department:dept,organization:org});return x.j.id};
const A1=await mk(a1,'amal','Amal Finance','tester','Ministry Of Finance','Budget'),A2=await mk(a2,'ali','Ali Finance','tester','ministry of finance','Treasury'),B1=await mk(b1,'badr','Badr Health','tester','Ministry Of Health','Budget'),DV=await mk(dv,'dina','Dina Dev','developer','Vendor Co','Engineering');
r=await adm('GET',A+'/sites');const site=r.j.sites[0].id;
sec('Creating tasks');
r=await a1('POST',A+'/admin/tasks',{title:'x'});ok('A tester cannot create tasks',r.s===403);r=await a1('GET',A+'/admin/tasks');ok('...or list them',r.s===403);
r=await adm('POST',A+'/admin/tasks',{title:'  '});ok('A task needs a title',r.s===400);
r=await adm('POST',A+'/admin/tasks',{title:'KPI',kind:'collect',fields:[]});ok('A data task needs at least one question',r.s===400,r.j);
r=await adm('POST',A+'/admin/tasks',{title:'KPI',kind:'collect',fields:[{label:'Pick',type:'choice',options:['only one']}]});ok('A choice question needs two options',r.s===400);
r=await adm('POST',A+'/admin/tasks',{title:'KPI',kind:'collect',fields:[{label:'V',type:'number'}],audience:{mode:'org',values:[]}});ok('A chosen audience cannot be empty',r.s===400);
r=await adm('POST',A+'/admin/tasks',{title:'KPI',kind:'collect',fields:[{label:'V',type:'number'}],due_at:'tomorrow-ish'});ok('A bad due date is refused',r.s===400);
r=await adm('GET',A+'/admin/task-audience');ok('Audience picker groups ministries regardless of letter case',r.s===200&&r.j.organizations.length>=3&&r.j.departments.some(x=>x.v==='Budget'&&x.n===2),r.j.organizations);
const due=new Date(Date.now()+3*864e5).toISOString().slice(0,10);
r=await adm('POST',A+'/admin/tasks',{title:'Q3 KPI Values',kind:'collect',instructions:'Enter your ministry figures for Q3.',due_at:due,audience:{mode:'org',values:['Ministry Of Finance']},
  fields:[{label:'Q3 Revenue',type:'number',unit:'SAR m',required:true},{label:'Figure Is Audited',type:'yesno',required:true},{label:'Source System',type:'choice',options:['SAP','Oracle','Manual'],required:true},{label:'As Of Date',type:'date',required:false},{label:'Remarks',type:'longtext',required:false},{label:'',type:'text'},{label:'Weird',type:'hologram'}]});
ok('Admin creates a data task for one ministry',r.s===200&&r.j.assigned===2,r.j);const T1=r.j.id;
r=await adm('GET',A+'/admin/tasks/'+T1);ok('It is given to both people of that ministry, matching case-insensitively',r.j.people.length===2&&r.j.people.every(p=>/finance/i.test(p.organization)));
ok('Empty questions are dropped and unknown answer types become short text',r.j.task.fields.length===6&&r.j.task.fields[5].type==='text',r.j.task.fields.map(f=>f.type));
r=await adm('POST',A+'/admin/tasks',{title:'Check The Pricing Page',kind:'test',site_id:site,path:'pricing',due_at:due,audience:{mode:'all'}});ok('Admin creates a test task for everyone with no questions',r.s===200&&r.j.assigned===4,r.j);const T2=r.j.id;
r=await adm('GET',A+'/admin/tasks/'+T2);ok('A test task gets the default Works / Has Problems question, and its page is normalised',r.j.task.fields[0].key==='result'&&r.j.task.path==='/pricing'&&r.j.task.site,r.j.task.path);
ok('Administrators are not given tasks',!r.j.people.some(p=>p.username==='admin'));
r=await adm('POST',A+'/admin/tasks',{title:'Budget Departments Only',kind:'collect',audience:{mode:'dept',values:['budget']},fields:[{label:'Headcount',type:'number'}]});ok('Task for a department reaches that department in every ministry',r.j.assigned===2);const T3=r.j.id;
r=await adm('POST',A+'/admin/tasks',{title:'For Two People',kind:'test',audience:{mode:'users',users:[B1,DV,999999]}});ok('Task for chosen people ignores unknown ids',r.j.assigned===2);const T4=r.j.id;

sec('What each person sees');
r=await a1('GET',A+'/tasks');ok('A finance tester sees the three tasks meant for them',r.s===200&&r.j.tasks.length===3&&r.j.pending===3,r.j.tasks.map(x=>x.title));
r=await b1('GET',A+'/tasks');ok('A health tester does not see the finance task',!r.j.tasks.some(x=>x.id===T1)&&r.j.tasks.length===3,r.j.tasks.map(x=>x.title));
r=await b1('GET',A+'/tasks/'+T1);ok('...and cannot open it by its number',r.s===404);r=await b1('POST',A+'/tasks/'+T1+'/submit',{answers:{f1:5}});ok('...or answer it',r.s===404);
r=await a1('GET',A+'/notifications');ok('Each person is notified of a new task, with a link to it',r.j.items.filter(x=>x.kind==='task').length===3&&r.j.items.some(x=>x.link==='/__review/tasks#t='+T1),r.j.items.map(x=>x.link));
r=await a1('GET',A+'/tasks/'+T1);ok('Task detail carries the instructions and questions',r.j.task.instructions.includes('Q3')&&r.j.task.fields.length===6&&r.j.task.status==='pending');

sec('Answering');
const sub=(c,id,answers,note)=>c('POST',A+'/tasks/'+id+'/submit',{answers,note});
r=await sub(a1,T1,{});ok('Required answers cannot be skipped',r.s===400&&/Q3 Revenue/.test(r.j.error),r.j);
r=await sub(a1,T1,{f1:'lots',f2:'yes',f3:'SAP'});ok('A number question refuses text',r.s===400&&/number/.test(r.j.error));
r=await sub(a1,T1,{f1:10,f2:'maybe',f3:'SAP'});ok('A yes/no question refuses other values',r.s===400);
r=await sub(a1,T1,{f1:10,f2:'yes',f3:'Excel'});ok('A choice question refuses an option not on the list',r.s===400);
r=await sub(a1,T1,{f1:10,f2:'yes',f3:'SAP',f4:'31/12/2026'});ok('A date question refuses a badly formed date',r.s===400);
r=await sub(a1,T1,{f1:'1,250.5',f2:'yes',f3:'SAP',f4:'2026-09-30',f5:'=cmd|calc <script>x</script>',zzz:'ignored'},'Checked with finance');ok('Valid answers are accepted (number with thousands separator)',r.s===200,r.j);
r=await a1('GET',A+'/tasks/'+T1);ok('Answers are stored typed, unknown keys dropped',r.j.task.status==='done'&&r.j.task.answers.f1===1250.5&&r.j.task.answers.f2==='yes'&&r.j.task.answers.zzz===undefined&&r.j.task.note==='Checked with finance',r.j.task.answers);
r=await sub(a1,T1,{f1:1300,f2:'no',f3:'Oracle'});r=await a1('GET',A+'/tasks/'+T1);ok('A person can correct their answers while the task is open',r.j.task.answers.f1===1300&&r.j.task.answers.f3==='Oracle');
r=await a1('GET',A+'/tasks');ok('Pending count drops after answering',r.j.pending===2);
r=await sub(a1,T2,{result:'Has Problems',notes:'Prices missing currency'});ok('A test task is completed with the default question',r.s===200);
r=await sub(dv,T2,{result:'Works As Expected'});ok('A developer can be given and complete tasks too',r.s===200);

sec('Admin follow-up');
r=await adm('GET',A+'/admin/tasks');const t1=r.j.tasks.find(x=>x.id===T1),t2=r.j.tasks.find(x=>x.id===T2);ok('Task list shows progress',t1.done===1&&t1.assigned===2&&t2.done===2&&t2.assigned===4,[t1.done,t1.assigned,t2.done,t2.assigned]);
r=await adm('GET',A+'/admin/tasks/'+T1);const pa=r.j.people.find(p=>p.username==='amal');ok('Admin sees each person and their answers',pa.status==='done'&&pa.answers.f1===1300&&r.j.people.find(p=>p.username==='ali').status==='pending');
r=await adm('PATCH',A+'/admin/tasks/'+T1,{fields:[{label:'Changed',type:'text'}]});ok('Questions cannot be changed once someone has answered',r.s===400);
r=await adm('POST',A+'/admin/tasks/'+T1+'/remind',{});ok('Remind reaches only those who have not answered',r.s===200&&r.j.reminded===1,r.j);r=await a2('GET',A+'/notifications');ok('...and they see the reminder',r.j.items.some(x=>/^Reminder: Q3 KPI/.test(x.text)));r=await a1('GET',A+'/notifications');ok('...those who answered are not bothered',!r.j.items.some(x=>/^Reminder:/.test(x.text)));
r=await adm('GET',A+'/admin/tasks/'+T1+'/export.xlsx');const ExcelJS=require('/home/claude/uat/node_modules/exceljs');const wb=new ExcelJS.Workbook();let okx=false,cellF='';try{await wb.xlsx.load(r.buf);const ws=wb.worksheets[0];const hdr=ws.getRow(1).values;const rowA=ws.getRows(2,2).find(x=>x.getCell(1).value==='Amal Finance');okx=hdr.includes('Q3 Revenue (SAR m)')&&rowA.getCell(8).value===1300&&rowA.getCell(6).value==='Done'&&wb.worksheets.length===2;ws.eachRow(rw=>rw.eachCell(c=>{if(typeof c.value==='string'&&/^[=+\-@]/.test(c.value))cellF=c.value}))}catch(e){okx='ERR '+e.message}
ok('Answers download as Excel: one row per person, a column per question, numbers as numbers',okx===true,okx);ok('No answer can start as a spreadsheet formula',cellF==='',cellF);
r=await a1('GET',A+'/admin/tasks/'+T1+'/export.xlsx');ok('A tester cannot download answers',r.s===403);

sec('New joiners, due dates and reminders');
const n1=client();const N1=await mk(n1,'noor','Noor Finance','tester','Ministry Of Finance','Policy');r=await n1('GET',A+'/tasks');ok('Someone who joins later and matches gets the open tasks',r.j.tasks.some(x=>x.id===T1)&&r.j.tasks.some(x=>x.id===T2)&&!r.j.tasks.some(x=>x.id===T3),r.j.tasks.map(x=>x.title));
r=await adm('PATCH',A+'/admin/tasks/'+T3,{due_at:'2020-01-01'});r=await b1('GET',A+'/tasks');ok('A task past its date shows as overdue for those who have not answered',r.j.tasks.find(x=>x.id===T3).overdue===true);
r=await adm('GET',A+'/admin/tasks');ok('...and the admin list counts them',r.j.tasks.find(x=>x.id===T3).overdue===2,r.j.tasks.find(x=>x.id===T3));
r=await adm('POST',A+'/admin/tasks-remind-now',{});ok('The reminder run sends overdue notices',r.j.sent>=2,r.j);r=await b1('GET',A+'/notifications');ok('...which the person sees',r.j.items.some(x=>x.text==='Overdue: Budget Departments Only'));
r=await adm('POST',A+'/admin/tasks-remind-now',{});ok('...and does not repeat them',r.j.sent===0,r.j);
r=await adm('PATCH',A+'/admin/tasks/'+T4,{due_at:new Date(Date.now()+6*36e5).toISOString()});r=await adm('POST',A+'/admin/tasks-remind-now',{});r=await b1('GET',A+'/notifications');ok('A task due within a day triggers a due-soon notice',r.j.items.some(x=>x.text==='Due within a day: For Two People'));
r=await sub(b1,T3,{f1:42});ok('An overdue task can still be answered',r.s===200);

sec('Closing and deleting');
r=await adm('PATCH',A+'/admin/tasks/'+T1,{active:false});r=await sub(a2,T1,{f1:5,f2:'yes',f3:'SAP'});ok('A closed task refuses new answers',r.s===400);
r=await a2('GET',A+'/tasks');ok('A closed task leaves the to-do list of those who had not answered',!r.j.tasks.some(x=>x.id===T1));r=await a1('GET',A+'/tasks');ok('...but stays visible, read-only, for those who did',r.j.tasks.some(x=>x.id===T1&&x.status==='done'));
r=await adm('POST',A+'/admin/tasks/'+T1+'/remind',{});ok('A closed task cannot send reminders',r.s===400);
r=await adm('PATCH',A+'/admin/users/'+B1,{active:false});r=await adm('POST',A+'/admin/tasks',{title:'After Disable',kind:'test',audience:{mode:'all'}});ok('Disabled users are not given new tasks',r.j.assigned===4,r.j);
r=await adm('DELETE',A+'/admin/tasks/'+T4);r=await dv('GET',A+'/tasks');ok('A deleted task disappears for everyone',r.s===200&&!r.j.tasks.some(x=>x.id===T4));r=await adm('GET',A+'/admin/tasks/'+T4);ok('...and is gone for the admin',r.s===404);
r=await adm('GET',A+'/admin/activity');const acts=new Set(r.j.rows.map(x=>x.action));ok('Activity log records task creation, answers, reminders and changes',['task_created','task_submitted','task_reminded','task_changed','task_deleted'].every(x=>acts.has(x)),[...acts].filter(x=>x.startsWith('task')));
console.log('\n==== '+pass+' passed, '+fail+' failed ====');if(fail)console.log(fails.map(x=>' - '+x).join('\n'));
})().catch(e=>{console.error('ABORT',e.stack.slice(0,900));process.exit(1)});
