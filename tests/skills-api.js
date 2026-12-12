'use strict';
// API test of customizable skills: your own skills (create, edit, copy that replaces a built-in skill, delete), the skills of
// each built-in role (change, reset), and reading a SKILL.md. Starts Spotfix on a scratch Postgres database.
// Run on an empty database: DATABASE_URL=postgres://review:review@localhost:5432/sfskills node tests/skills-api.js (needs the server's packages)
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const ROOT = path.join(__dirname, '..'), PORT = 3311, PW = 'skills-test-pw-' + Date.now(), HOST = 'localhost:' + PORT;
let fails = 0; const check = (name, ok, detail) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (!ok && detail !== undefined ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) + ']' : '')); };
let cookie = '';
const req = (method, p, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const r = http.request({ host: '127.0.0.1', port: PORT, method, path: p, headers: Object.assign({ host: HOST, accept: 'application/json', cookie }, data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}) }, res => {
    let t = ''; res.on('data', d => t += d); res.on('end', () => { for (const c of res.headers['set-cookie'] || []) { const m = /^(__review_sid=[^;]*)/.exec(c); if (m) cookie = m[1]; } let j = null; try { j = JSON.parse(t); } catch {} resolve({ s: res.statusCode, j, t }); });
  }); r.on('error', reject); if (data) r.write(data); r.end();
});
const A = '/__review/api/admin/agents';

(async () => {
  const srv = spawn('node', [path.join(ROOT, 'server.js')], { cwd: ROOT, env: Object.assign({}, process.env, { PORT: String(PORT), ADMIN_USER: 'admin', ADMIN_PASSWORD: PW, TARGET_URL: 'https://example.com', NO_OPEN: '1' }) });
  let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
  try {
    for (let i = 0; i < 60; i++) { const r = await req('GET', '/__review/healthz').catch(() => null); if (r && r.s === 200) break; await new Promise(r => setTimeout(r, 500)); }
    let r = await req('POST', '/__review/api/login', { username: 'admin', password: PW });
    check('Admin signs in', r.s === 200 && !!cookie, r.t + ' ' + log.slice(-400));
    r = await req('GET', A + '/personas');
    check('The skills library lists the built-in skills, and no role has changed skills yet', r.s === 200 && r.j.skills.some(k => k.id === 'double-entry') && Object.keys(r.j.roleSkills).length === 0 && r.j.roleDefaults.accountant.includes('double-entry'), r.t.slice(0, 300));
    // A skill of your own, given to the Accountant.
    r = await req('POST', A + '/skills', { skill: { name: 'Stock Count', area: 'Accounting', summary: 'Counts stock the way an auditor would.', checks: ['Every bin is counted twice by different people.', 'Differences over 2% are investigated before posting.', ''], use: ['tasks', 'books'] }, roles: { accountant: true } });
    check('A skill of your own is saved, with its checks and where it is used', r.s === 200 && r.j.skill.id === 'own-stock-count' && r.j.skill.checks.length === 2 && r.j.skill.use.join() === 'tasks,books', r.t);
    r = await req('GET', A + '/personas');
    const mine = (r.j.skills || []).find(k => k.id === 'own-stock-count') || {};
    check('It is in the library as yours, and the Accountant now uses it alongside its own skills', mine.own === true && mine.dbId > 0 && r.j.roleSkills.accountant.includes('own-stock-count') && r.j.roleSkills.accountant.includes('double-entry'), JSON.stringify(r.j.roleSkills));
    r = await req('POST', A + '/skills', { skill: { name: 'Stock Count', checks: ['A second skill with the same name.'] } });
    check('A second skill with the same name gets its own id', r.s === 200 && r.j.skill.id === 'own-stock-count-2', r.t);
    const second = r.j.skill;
    r = await req('POST', A + '/skills', { db_id: mine.dbId, skill: { id: 'own-renamed-attempt', name: 'Stock Count', area: 'Accounting', summary: 'Updated.', checks: ['Every bin is counted twice by different people.'], use: ['reviews'] } });
    check('Editing keeps the skill\'s id', r.s === 200 && r.j.skill.id === 'own-stock-count' && r.j.skill.summary === 'Updated.' && r.j.skill.use.join() === 'reviews', r.t);
    r = await req('POST', A + '/skills', { skill: { name: '', checks: ['x'] } });
    check('A skill needs a name', r.s === 400 && /name/.test(r.j.error), r.t);
    r = await req('POST', A + '/skills', { skill: { name: 'Empty', checks: [] } });
    check('A skill needs at least one check', r.s === 400 && /at least one/.test(r.j.error), r.t);
    // A copy of a built-in skill replaces it in the roles that take the copy.
    r = await req('POST', A + '/skills', { skill: { name: 'Saudi VAT (Ours)', area: 'Tax', checks: ['Standard rate 15%; zero rated and exempt lines carry no VAT.'] }, roles: { tax: true }, replaces: 'vat-ksa' });
    const copy = r.j.skill; r = await req('GET', A + '/personas');
    check('A copy of a built-in skill replaces it in the role that takes the copy', r.j.roleSkills.tax.includes(copy.id) && !r.j.roleSkills.tax.includes('vat-ksa') && r.j.roleSkills.tax.includes('zatca-qr'), JSON.stringify(r.j.roleSkills.tax));
    // The skills of a built-in role, chosen directly.
    r = await req('POST', A + '/role-skills', { role: 'cfo', skills: ['financial-statements', 'own-stock-count', 'not-a-skill', 'financial-statements'] });
    check('A role\'s skills can be chosen; unknown skills and repeats are dropped', r.s === 200 && r.j.skills.join() === 'financial-statements,own-stock-count', r.t);
    r = await req('POST', A + '/role-skills', { role: 'nobody', skills: [] });
    check('Only built-in roles take a skill list here', r.s === 400, r.t);
    // Deleting a skill takes it off every role.
    r = await req('DELETE', A + '/skills/' + mine.dbId); const after = await req('GET', A + '/personas');
    check('Deleting a skill takes it off every role that used it', r.s === 200 && !after.j.skills.some(k => k.id === 'own-stock-count') && !after.j.roleSkills.accountant.includes('own-stock-count') && !after.j.roleSkills.cfo.includes('own-stock-count'), JSON.stringify(after.j.roleSkills));
    r = await req('POST', A + '/role-skills', { role: 'cfo', reset: true }); const reset = await req('GET', A + '/personas');
    check('Reset brings back a role\'s own list', r.s === 200 && !('cfo' in reset.j.roleSkills), JSON.stringify(reset.j.roleSkills));
    // Reading a SKILL.md.
    r = await req('POST', A + '/skills/import', { text: '---\nname: stock-count\ndescription: Counts stock at the warehouse. Use when stock is counted.\n---\n# Stock Count\n\n## Checks\n- Every bin is counted twice by different people\n- Differences over 2% are investigated before posting\n- Use [X] as a placeholder\n' });
    check('A pasted SKILL.md becomes a draft skill (not saved)', r.s === 200 && r.j.skill.name === 'Stock Count' && r.j.skill.checks.length === 2 && r.j.skill.summary === 'Counts stock at the warehouse. Use when stock is counted.', r.t);
    r = await req('POST', A + '/skills/import', { url: 'https://example.com/SKILL.md' });
    check('Only GitHub addresses are read', r.s === 400 && /GitHub/.test(r.j.error), r.t);
    r = await req('POST', A + '/skills/import', { url: 'https://github.com/owner/repo' });
    check('A GitHub address must point at the file itself', r.s === 400 && /blob/.test(r.j.error), r.t);
    r = await req('POST', A + '/skills/import', { text: 'Just a sentence with nothing to check.' });
    check('A text with no checks is refused with a way forward', r.s === 400 && /write them yourself/.test(r.j.error), r.t);
    { const g = await req('GET', A + '/personas'), k2 = g.j.skills.find(k => k.id === second.id); if (k2) await req('DELETE', A + '/skills/' + k2.dbId); }
    check('Server stayed healthy', !/TypeError|ReferenceError|unhandled/i.test(log), log.slice(-600));
  } finally { srv.kill(); }
  console.log(fails ? fails + ' check(s) failed' : 'All checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
