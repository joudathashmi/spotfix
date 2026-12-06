// Workflow tests: projects, owners, deadlines, role-based status moves, comments, mentions, notifications, board data.
const fs=require('fs'),crypto=require('crypto');const B=process.env.B||'http://localhost:3300',A='/__review/api';
const PW=fs.readFileSync('/tmp/testpw','utf8').trim();const rnd=()=>'T-'+crypto.randomBytes(9).toString('base64url');
let pass=0,fail=0;const fails=[];const sec=n=>console.log('\n## '+n);
const ok=(n,c,d)=>{if(c)pass++;else{fail++;fails.push(n+(d!==undefined?'  ['+String(typeof d==='string'?d:JSON.stringify(d)).slice(0,240)+']':''))}console.log((c?'PASS ':'FAIL ')+n+(!c&&d!==undefined?'  ['+String(typeof d==='string'?d:JSON.stringify(d)).slice(0,240)+']':''))};
function client(){let cookie='';const c=async(method,path,body)=>{const h={};if(cookie)h.cookie=cookie;let b;if(body!==undefined){h['content-type']='application/json';b=JSON.stringify(body)}
  const r=await fetch(B+path,{method,headers:h,body:b,redirect:'manual'});for(const s of (r.headers.getSetCookie?r.headers.getSetCookie():[])){const m=/^__review_sid=([^;]*)/.exec(s);if(m)cookie=m[1]?'__review_sid='+m[1]:''}
  const buf=Buffer.from(await r.arrayBuffer());let j=null;try{j=JSON.parse(buf.toString('utf8'))}catch{}return{s:r.status,j,buf,h:r.headers}};return c}
const PROF=n=>({display_name:n,email:n.toLowerCase().replace(/\W+/g,'.')+'@example.org',designation:'Analyst',department:'Product',organization:'Northbridge Group'});
(async()=>{const adm=client(),dev=client(),dev2=client(),t1=client(),t2=client();let r;const pw={};
await adm('POST',A+'/login',{username:'admin',password:PW});
const mk=async(c,name,full,role)=>{pw[name]=rnd();const x=await adm('POST',A+'/admin/users',{username:name,display_name:full,password:pw[name],role});await c('POST',A+'/login',{username:name,password:pw[name]});await c('POST',A+'/profile',PROF(full));return x.j.id};
sec('Roles');
const dId=await mk(dev,'dev.one','Dev One','developer'),d2Id=await mk(dev2,'dev.two','Dev Two','developer'),t1Id=await mk(t1,'tess','Tess Tester','tester'),t2Id=await mk(t2,'tom','Tom Tester','tester');
r=await adm('GET',A+'/admin/users');ok('Developer role can be created',r.j.users.find(x=>x.username==='dev.one').role==='developer');
r=await dev('GET',A+'/me');ok('A developer signs in and is asked for details like a tester',r.s===200&&r.j.user.role==='developer'&&r.j.profile_needed===false);
r=await dev('GET',A+'/admin/issues');ok('A developer has no admin access',r.s===403);
r=await adm('POST',A+'/admin/users',{username:'weird',password:rnd(),role:'superuser'});r=await adm('GET',A+'/admin/users');ok('An unknown role falls back to tester',r.j.users.find(x=>x.username==='weird').role==='tester');
r=await adm('PATCH',A+'/admin/users/'+t2Id,{role:'developer'});r=await adm('PATCH',A+'/admin/users/'+t2Id,{role:'tester'});ok('Role can be changed to developer and back',r.s===200);

sec('Projects');
r=await adm('GET',A+'/admin/projects');ok('A General project exists and holds the first website',r.s===200&&r.j.projects.length===1&&r.j.projects[0].is_default&&r.j.projects[0].sites===1,r.j);const gen=r.j.projects[0].id;
r=await t1('POST',A+'/admin/projects',{name:'Hack'});ok('A tester cannot create a project',r.s===403);
r=await adm('POST',A+'/admin/projects',{name:''});ok('A project needs a name',r.s===400);
r=await adm('POST',A+'/admin/projects',{name:'Portal Relaunch',description:'New portal UAT',open:false});ok('Admin creates a members-only project',r.s===200&&r.j.id,r.j);const pj=r.j.id;
r=await adm('POST',A+'/admin/projects',{name:'portal relaunch'});r=await adm('POST',A+'/admin/projects',{name:'Portal Relaunch'});ok('Duplicate project name is refused',r.s===400);
r=await adm('POST',A+'/sites',{url:'https://www.iana.org',name:'Portal'});const sP=r.j.id;r=await adm('PATCH',A+'/admin/sites/'+sP,{project_id:pj});ok('Admin moves a website into the project',r.s===200,r.j);
r=await adm('PATCH',A+'/admin/sites/'+sP,{project_id:999999});ok('A website cannot be moved to an unknown project',r.s===400);
r=await adm('GET',A+'/sites');const s1=r.j.sites.find(x=>x.id!==sP).id;await adm('POST',A+'/sites/'+s1+'/select');
r=await t1('GET',A+'/sites');ok('A non-member does not see the members-only website',r.j.sites.length>=1&&!r.j.sites.some(x=>x.id===sP),r.j.sites.map(x=>x.name));
r=await t1('POST',A+'/sites/'+sP+'/select');ok('...and cannot select it',r.s===404);
r=await t1('POST',A+'/sites',{url:'https://www.iana.org/about',name:'x'});r=await t1('GET',A+'/me');ok('...and re-adding its address does not get them in',r.j.site.id!==sP,r.j.site);
r=await adm('PATCH',A+'/admin/projects/'+pj,{members:[t1Id,dId,424242]});ok('Admin sets the members (unknown ids ignored)',r.s===200);
r=await adm('GET',A+'/admin/projects');ok('Members are stored',r.j.projects.find(x=>x.id===pj).members.join()===[dId,t1Id].sort((a,b)=>a-b).join(),r.j.projects.find(x=>x.id===pj).members);
r=await t1('GET',A+'/sites');ok('A member now sees the website',r.j.sites.some(x=>x.id===sP));
r=await t1('POST',A+'/sites/'+sP+'/select');ok('...and can select it',r.s===200);
r=await t2('GET',A+'/projects');ok('A non-member does not see the project in their list',!r.j.projects.some(x=>x.id===pj));r=await t1('GET',A+'/projects');ok('A member does',r.j.projects.some(x=>x.id===pj));
r=await adm('PATCH',A+'/admin/projects/'+gen,{open:false});ok('The General project cannot be closed',r.s===400);r=await adm('DELETE',A+'/admin/projects/'+gen);ok('...or removed',r.s===400);

sec('New issues get a project and a due date');
const mkI=(c,o)=>c('POST',A+'/issues',Object.assign({path:'/',title:'Page',selector:'h1',tag:'h1',element_text:'x',comment:'issue',type:'functional',severity:'medium'},o));
r=await mkI(t1,{comment:'Portal login button does nothing',severity:'critical',path:'/login'});const iP=r.j.id;
await t2('POST',A+'/sites/'+s1+'/select');r=await mkI(t2,{comment:'Typo in footer',severity:'low'});const iG=r.j.id;r=await mkI(t2,{comment:'Wrong figure in table',severity:'high'});const iG2=r.j.id;r=await mkI(t2,{comment:'Image missing',severity:'medium'});const iG3=r.j.id;
r=await adm('GET',A+'/admin/issues/'+iP);const days=x=>(new Date(x.due_at)-new Date(x.created_at))/864e5;ok('Issue on a project website belongs to that project',r.j.issue.project==='Portal Relaunch'&&r.j.issue.project_id===pj,r.j.issue.project);
ok('Critical issue is due in 1 day',Math.abs(days(r.j.issue)-1)<0.01,days(r.j.issue));
r=await adm('GET',A+'/admin/issues/'+iG);ok('Low issue is due in 14 days and sits in General',Math.abs(days(r.j.issue)-14)<0.01&&r.j.issue.project==='General',days(r.j.issue));
r=await adm('PUT',A+'/admin/settings',{sla_days:{critical:0.5,high:2,medium:5,low:10}});r=await adm('GET',A+'/admin/settings');ok('Admin changes the days allowed',r.j.sla_days.high===2&&r.j.sla_days.critical===0.5,r.j.sla_days);
r=await adm('PUT',A+'/admin/settings',{sla_days:{critical:-4,high:'abc',medium:9999,low:10}});r=await adm('GET',A+'/admin/settings');ok('Nonsense day values are ignored',r.j.sla_days.critical===0.5&&r.j.sla_days.high===2&&r.j.sla_days.medium===5,r.j.sla_days);
r=await adm('PATCH',A+'/admin/issues/'+iG,{severity:'high'});r=await adm('GET',A+'/admin/issues/'+iG);ok('Raising the severity pulls the due date in',Math.abs(days(r.j.issue)-2)<0.01,days(r.j.issue));
r=await adm('PATCH',A+'/admin/issues/'+iG,{due_at:'2030-01-15'});r=await adm('PATCH',A+'/admin/issues/'+iG,{severity:'critical'});r=await adm('GET',A+'/admin/issues/'+iG);ok('A date set by hand is kept when severity changes',r.j.issue.due_at.startsWith('2030-01-1'),r.j.issue.due_at);
r=await adm('PATCH',A+'/admin/issues/'+iG,{due_at:'not a date'});ok('A bad date is refused',r.s===400);
r=await adm('PATCH',A+'/admin/issues/'+iG2,{due_at:'2020-01-01'});r=await adm('GET',A+'/admin/issues?overdue=1');ok('An issue past its date is flagged overdue',r.j.issues.length===1&&r.j.issues[0].id===iG2&&r.j.issues[0].overdue===true,r.j.issues.map(x=>x.id));
r=await adm('GET',A+'/admin/dashboard');ok('Dashboard counts overdue issues',r.j.overdue===1,r.j.overdue);

sec('Owners and priority');
r=await adm('PATCH',A+'/admin/issues/'+iP,{assignee_id:dId,priority:'urgent',status:'confirmed'});ok('Admin gives an issue to a developer with a priority',r.s===200,r.j);
r=await adm('GET',A+'/admin/issues/'+iP);ok('Owner and priority are stored',r.j.issue.assignee==='Dev One'&&r.j.issue.assignee_id===dId&&r.j.issue.priority==='urgent'&&r.j.issue.assigned_to==='Dev One',r.j.issue.assignee);
r=await adm('PATCH',A+'/admin/issues/'+iP,{assignee_id:999999});ok('Unknown owner is refused',r.s===400);r=await adm('PATCH',A+'/admin/issues/'+iP,{priority:'mega'});ok('Unknown priority is refused',r.s===400);
r=await adm('GET',A+'/admin/issues?assignee='+dId);ok('Filter by owner',r.j.issues.length===1);r=await adm('GET',A+'/admin/issues?assignee=none');ok('Filter by no owner',r.j.issues.length===3,r.j.issues.length);
r=await adm('GET',A+'/admin/issues?project='+pj);ok('Filter by project',r.j.issues.length===1);r=await adm('GET',A+'/admin/issues?priority=urgent');ok('Filter by priority',r.j.issues.length===1);
r=await dev('GET',A+'/notifications');ok('The developer gets one notification for the assignment',r.j.unread===1&&/given to you/.test(r.j.items[0].text),r.j);
r=await dev('GET',A+'/work');ok('It appears in the developer\'s work list',r.j.assigned.length===1&&r.j.assigned[0].id===iP);

sec('What each role may open');
r=await dev('GET',A+'/work/issues/'+iP);ok('Owner opens the issue',r.s===200&&r.j.issue.comment==='Portal login button does nothing');
r=await dev('GET',A+'/notifications');ok('Opening it marks the notification read',r.j.unread===0);
r=await dev2('GET',A+'/work/issues/'+iP);ok('A developer outside the members-only project cannot open it',r.s===404);
r=await dev2('GET','/__review/shot/'+iP);ok('...nor its screenshot',r.s===403||r.s===404,r.s);
r=await dev2('GET',A+'/work/issues/'+iG3);ok('A developer can open issues in an open project',r.s===200);
r=await t2('GET',A+'/work/issues/'+iP);ok('A tester cannot open someone else\'s issue',r.s===404);
r=await t1('GET',A+'/work/issues/'+iP);ok('The reporter opens their own issue',r.s===200);
r=await adm('PATCH',A+'/admin/issues/'+iP,{admin_note:'Internal: vendor is slow'});r=await t1('GET',A+'/work/issues/'+iP);ok('The reporter does not see the internal note',r.j.issue.admin_note===undefined);
r=await dev('GET',A+'/work/issues/'+iP);ok('The owner does',r.j.issue.admin_note==='Internal: vendor is slow');
r=await t1('GET',A+'/work');ok('Tester work list shows what they reported',r.j.reported.length===1&&r.j.assigned.length===0&&r.j.unowned.length===0);

sec('Status moves by role');
r=await dev('GET',A+'/work/issues/'+iP);ok('Developer is offered only the allowed moves',r.j.moves.sort().join()==='in_progress,needs_clarification',r.j.moves);
r=await dev('POST',A+'/work/issues/'+iP+'/status',{status:'retest_passed'});ok('Developer cannot close an issue as verified',r.s===403);
r=await dev('POST',A+'/work/issues/'+iP+'/status',{status:'rejected'});ok('Developer cannot reject',r.s===403);
r=await dev('POST',A+'/work/issues/'+iP+'/status',{status:'fixed'});ok('Developer cannot jump straight to fixed',r.s===403);
r=await t1('POST',A+'/work/issues/'+iP+'/status',{status:'in_progress'});ok('Reporter cannot start work',r.s===403);
r=await dev2('POST',A+'/work/issues/'+iP+'/status',{status:'in_progress'});ok('Another developer cannot move it',r.s===404);
r=await dev('POST',A+'/work/issues/'+iP+'/status',{status:'needs_clarification'});ok('A question needs its text',r.s===400);
r=await dev('POST',A+'/work/issues/'+iP+'/status',{status:'needs_clarification',note:'Which browser were you using?'});ok('Developer asks the reporter a question',r.s===200);
r=await t1('GET',A+'/notifications');ok('Reporter is notified of the question',r.j.unread>=1&&r.j.items.some(x=>/Which browser/.test(x.text)),r.j.items.map(x=>x.text));
r=await t1('GET',A+'/work/issues/'+iP);ok('Reporter sees the question as a comment and may answer',r.j.comments.some(c=>c.body==='Which browser were you using?')&&r.j.moves.join()==='new',r.j.moves);
r=await t1('POST',A+'/work/issues/'+iP+'/status',{status:'new',note:'Chrome on Windows'});ok('Reporter answers and hands it back',r.s===200);
r=await dev('GET',A+'/notifications');ok('Owner is notified of the answer',r.j.items.some(x=>/Chrome on Windows/.test(x.text)));
r=await dev('POST',A+'/work/issues/'+iP+'/status',{status:'in_progress'});ok('Developer starts work',r.s===200);
r=await dev('POST',A+'/work/issues/'+iP+'/status',{status:'fixed',note:'Deployed in build 41'});ok('Developer marks it fixed',r.s===200);
r=await t1('GET',A+'/retests');ok('It lands in the reporter\'s retest list',r.j.issues.some(x=>x.id===iP));
r=await t1('POST',A+'/retests/'+iP,{result:'fail',note:'Still nothing on click'});r=await dev('GET',A+'/notifications');ok('A failed retest reopens it and tells the owner',r.j.items.some(x=>/failed its retest/.test(x.text)),r.j.items.map(x=>x.text).slice(0,3));
r=await dev('POST',A+'/work/issues/'+iP+'/status',{status:'in_progress'});r=await dev('POST',A+'/work/issues/'+iP+'/status',{status:'fixed'});r=await t1('POST',A+'/retests/'+iP,{result:'pass'});ok('Second fix passes retest',r.s===200&&r.j.status==='retest_passed');
r=await adm('GET',A+'/admin/issues/'+iP);ok('Full history is recorded in order',r.j.history.map(h=>h.to_status).join('>')==='new>confirmed>needs_clarification>new>in_progress>fixed>confirmed>in_progress>fixed>retest_passed',r.j.history.map(h=>h.to_status).join('>'));
// pick up unowned
await adm('PATCH',A+'/admin/issues/'+iG3,{status:'confirmed'});r=await dev2('GET',A+'/work');ok('Confirmed issues with no owner show as ready to pick up',r.j.unowned.some(x=>x.id===iG3));
r=await dev2('POST',A+'/work/issues/'+iG3+'/status',{status:'in_progress'});r=await adm('GET',A+'/admin/issues/'+iG3);ok('Starting work on an unowned issue makes the developer its owner',r.j.issue.assignee==='Dev Two'&&r.j.issue.status==='in_progress',r.j.issue.assignee);
r=await dev('POST',A+'/work/issues/'+iG3+'/status',{status:'fixed'});ok('Another developer cannot finish someone else\'s issue',r.s===403,r.s);
r=await adm('PATCH',A+'/admin/issues/'+iG3,{status:'in_progress'});r=await adm('POST',A+'/work/issues/'+iG3+'/status',{status:'rejected',note:'Not a bug'});ok('Admin can make any move',r.s===200);

sec('Comments and mentions');
r=await dev('POST',A+'/work/issues/'+iG2+'/comments',{body:'  '});ok('Empty comment is refused',r.s===400);
r=await t1('POST',A+'/work/issues/'+iG2+'/comments',{body:'hi'});ok('A tester cannot comment on someone else\'s issue',r.s===404);
r=await dev('POST',A+'/work/issues/'+iG2+'/comments',{body:'@dev.two can you check the source table? cc @tess @nobody.here <script>alert(1)</script>'});ok('Developer comments with mentions',r.s===200);
r=await dev2('GET',A+'/notifications');ok('A mentioned developer is notified',r.j.items.some(x=>x.kind==='mention'&&/Dev One mentioned you/.test(x.text)),r.j.items.map(x=>x.kind));
r=await t1('GET',A+'/notifications');ok('A mentioned person who may not see the issue is not notified',!r.j.items.some(x=>x.kind==='mention'));
r=await t2('GET',A+'/notifications');ok('The reporter is told about the comment',r.j.items.some(x=>x.kind==='comment'));
r=await dev('GET',A+'/notifications');ok('The author is not notified of their own comment',!r.j.items.some(x=>x.kind==='comment'&&/Dev One commented/.test(x.text)));
r=await t2('GET',A+'/work/issues/'+iG2);ok('Comment text comes back as plain text',r.j.comments[0].body.includes('<script>alert(1)</script>')&&r.j.comments[0].by==='Dev One');
r=await adm('GET',A+'/admin/issues?q=footer');ok('Issue list carries the comment count',typeof r.j.issues[0].comments==='number');
r=await t2('POST',A+'/notifications/read',{});r=await t2('GET',A+'/notifications');ok('Mark all read clears the count',r.j.unread===0);
r=await adm('GET',A+'/admin/activity?q=commented');r=await adm('GET',A+'/admin/activity');ok('Comments are in the activity log',r.j.rows.some(x=>x.action==='issue_commented'));

sec('Dashboard and board data');
r=await adm('GET',A+'/admin/dashboard');ok('Dashboard lists open work by owner',Array.isArray(r.j.owners)&&r.j.owners.length>=1,r.j.owners);
r=await adm('PATCH',A+'/admin/issues/'+iG2,{status:'in_progress',assignee_id:dId});r=await adm('GET',A+'/admin/dashboard');ok('In-progress work counts as fixes remaining',r.j.in_progress===1&&r.j.to_fix>=1,{ip:r.j.in_progress,fix:r.j.to_fix});
ok('Owner row shows their overdue count',r.j.owners.some(o=>o.owner==='Dev One'&&o.overdue===1),r.j.owners);
r=await adm('GET',A+'/admin/issues?status=in_progress');ok('Board column data: filter by In Progress',r.j.issues.length===1&&r.j.issues[0].assignee==='Dev One');

sec('Removing a project and membership');
r=await adm('PATCH',A+'/admin/projects/'+pj,{members:[dId]});r=await t1('GET',A+'/me');ok('A removed member is moved off the members-only website at once',r.j.site.id!==sP,r.j.site);
r=await t1('GET',A+'/work/issues/'+iP);ok('...but can still open the issue they reported',r.s===200);
r=await adm('DELETE',A+'/admin/projects/'+pj);ok('Admin removes the project',r.s===200);
r=await adm('GET',A+'/admin/issues/'+iP);ok('Its issues move to General and are kept',r.j.issue.project==='General');
r=await t2('GET',A+'/sites');ok('Its website becomes visible to everyone again',r.j.sites.some(x=>x.id===sP));
console.log('\n==== '+pass+' passed, '+fail+' failed ====');if(fail)console.log(fails.map(x=>' - '+x).join('\n'));
})().catch(e=>{console.error('ABORT',e.stack.slice(0,900));process.exit(1)});
