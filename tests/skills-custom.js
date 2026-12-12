'use strict';
// Unit test of customizable skills on the way to the worker: where your own skills are used (reviews, tasks, books), how a
// run takes the library's own skills and each role's changed list at launch, and what the role results show.
// Run: node tests/skills-custom.js
const path = require('path');
const ROOT = path.join(__dirname, '..');
const SK = require(path.join(ROOT, 'agents/skills'));
const PL = require(path.join(ROOT, 'agents/personas'));
let fails = 0; const check = (name, ok, detail) => { if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (!ok && detail !== undefined ? '  [' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 400) + ']' : '')); };

(async () => {
  const sampling = { id: 'own-sampling', name: 'Sampling', area: 'Accounting', summary: 'Picks a fair sample.', checks: ['Pick at least 25 items.'], use: ['tasks'], own: true };
  const books = { id: 'own-stock', name: 'Stock Count', checks: ['Count every bin twice.'], use: ['books', 'reviews'], own: true };
  const role = { id: 'cfo', skills: ['financial-statements', sampling, books] };
  check('Your own skill used in tasks goes with every task; a built-in skill only with the tasks it names', SK.forTask(role, { id: 'anything' }).map(k => k.id).join() === 'own-sampling' && SK.forTask(role, { id: 'reports-tie' }).map(k => k.id).includes('financial-statements'), SK.forTask(role, { id: 'reports-tie' }).map(k => k.id));
  check('Page reviews leave out your own skills that are not used in reviews', SK.forReview(role).map(k => k.id).join() === 'financial-statements,own-stock', SK.forReview(role).map(k => k.id));
  check('Preparing the books takes your own skills used there', SK.forBooks(role).map(k => k.id).join() === 'own-stock');
  check('A persona keeps references to the library\'s own skills', SK.clean(['double-entry', 'own-sampling', 'not-a-skill', 'own-Bad Id!']).join() === 'double-entry,own-sampling', SK.clean(['double-entry', 'own-sampling', 'not-a-skill', 'own-Bad Id!']));
  check('A skill reference is filled in from the library; one that was deleted is dropped', JSON.stringify(SK.resolve(['vat-ksa', 'own-sampling', 'own-gone'], [sampling])) === JSON.stringify(['vat-ksa', sampling]));

  // At launch: the run takes each changed role list and every own skill whole.
  const rows = {
    agent_keys: [{ id: 1, provider: 'compatible', model: 'm' }],
    agent_personas: [{ slug: 'my-auditor', pack: { id: 'my-auditor', name: 'My Auditor', kind: 'reviewer', skills: ['controls-testing', 'own-sampling'] } }],
    agent_skills: [{ skill: sampling }],
    agent_role_skills: [{ role: 'cfo', skills: ['financial-statements', 'own-sampling'] }, { role: 'cto', skills: ['web-performance'] }],
  };
  const q = async sql => ({ rows: rows[(/FROM (agent_\w+)/.exec(sql) || [])[1]] || [] });
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : v == null ? '' : String(v).slice(0, n);
  const hub = require(path.join(ROOT, 'superbotHub.js'))({ q, json: () => {}, send: () => {}, readJson: async () => ({}), str, audit: () => {}, guard: { privateName: () => false, publicHost: async () => true } });
  const { config } = await hub.cleanSuperbot({ superbot: { enabled: true, key_id: 1, personas: ['cfo', 'accountant', 'my-auditor'] } });
  check('A run takes the CFO\'s changed skills, with your own skill written out whole', JSON.stringify(config.roleSkills) === JSON.stringify({ cfo: ['financial-statements', sampling] }), config.roleSkills);
  check('A role that is not in the run does not carry its changed list', !('cto' in config.roleSkills));
  check('Your own persona\'s skills are filled in too', JSON.stringify(config.customPersonas[0].skills) === JSON.stringify(['controls-testing', sampling]), config.customPersonas[0].skills);

  // The role results show the skills the role worked with in that run.
  const run = { summary: { superbot: { personaList: [{ id: 'cfo', name: 'CFO', kind: 'doer' }, { id: 'accountant', name: 'Accountant', kind: 'doer' }], personas: {} } }, config: { superbot: config } };
  const sum = PL.personaSummary(run, []);
  check('The CFO\'s results list its changed skills, the Accountant its own', sum[0].skills.map(k => k.name).join() === 'Financial Statements (IAS 1),Sampling' && sum[1].skills.some(k => k.name === 'Double-Entry Bookkeeping'), sum.map(s => s.skills.map(k => k.name)));
  console.log(fails ? fails + ' check(s) failed' : 'All checks passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
