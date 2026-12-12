'use strict';
// Role skills: every built-in role has skills, every built-in task uses at least one, custom roles keep theirs,
// and a role's page review is done with its skills (the reply names the skill behind each problem).
const assert = require('assert');
const P = require('../agents/personas'), SK = require('../agents/skills'), llm = require('../agents/llm');
let ok = 0; const check = (name, cond, info) => { console.log((cond ? 'PASS ' : 'FAIL ') + name + (info ? '  [' + info + ']' : '')); if (cond) ok++; else process.exitCode = 1; };
const ids = new Set(SK.SKILLS.map(k => k.id));
check('Skill ids are unique', ids.size === SK.SKILLS.length, SK.SKILLS.length + ' skills');
check('Every skill has a name, an area, a summary and what it checks', SK.SKILLS.every(k => k.name && k.area && k.summary && (k.checks || []).length >= 2));
check('No dashes used as punctuation in skill text', SK.SKILLS.every(k => !/—|–/.test(k.name + k.summary + (k.checks || []).join(' '))));
check('Every built-in role has skills from the library', P.BUILT_IN.every(p => (p.skills || []).length >= 3 && p.skills.every(id => ids.has(id))), P.BUILT_IN.map(p => p.id + ' ' + p.skills.length).join(', '));
const orphan = []; P.BUILT_IN.forEach(p => (p.tasks || []).forEach(t => { if (!SK.forTask(p, t).length) orphan.push(p.id + '/' + t.id); }));
// A skill is put to use: in the role's page reviews, or in at least one of its tasks. Roles with neither (Cybersecurity, Developer)
// are judged by fixed-rule findings only, so their skills describe those checks.
const idle = []; P.BUILT_IN.forEach(p => { const reviews = (p.rubric || []).length && !['none', 'tasks'].includes(p.pages); if (!reviews && !(p.tasks || []).length) return;
  SK.forRole(p).forEach(k => { if (!reviews && !(p.tasks || []).some(t => (k.tasks || []).includes(t.id))) idle.push(p.id + '/' + k.id); }); });
check('Every built-in task uses at least one of its role\'s skills', !orphan.length, orphan.join(', ') || 'all mapped');
check('Every skill of a role that reviews pages or does tasks is put to use', !idle.length, idle.join(', ') || 'all used');
const aud = P.byId('auditor');
check('The Internal Auditor role reviews pages with audit skills', aud && aud.kind === 'reviewer' && aud.rubric.length >= 3 && ['controls-testing', 'journal-anomalies', 'audit-trail'].every(id => aud.skills.includes(id)));
const v = P.validatePack({ name: 'Internal Auditor', kind: 'reviewer', rubric: ['Is every change traceable?'], skills: ['audit-trail', 'period-close', 'no-such-skill', 'audit-trail', { name: 'Sampling', checks: 'Pick at least 25 items; Cover every month' }, { name: '' }] });
check('A custom role keeps library skills and its own, drops unknown and empty ones', JSON.stringify(v.pack.skills.map(x => typeof x === 'string' ? x : x.name + ':' + x.checks.length)) === JSON.stringify(['audit-trail', 'period-close', 'Sampling:2']), JSON.stringify(v.pack.skills));
const brief = SK.brief(SK.forRole(v.pack));
check('The skills text names each skill with what it checks', /- Audit Trail: .*Checks: /.test(brief) && /- Sampling: .*Pick at least 25 items/.test(brief));
const sum = P.personaSummary({ summary: { superbot: { personaList: [{ id: 'cfo', name: 'CFO', kind: 'doer' }], personas: { cfo: { tasks: [{ id: 'closed-period', name: 'Posting into a closed period is refused', skills: ['Period Close'], status: 'done', check: { pass: true, checks: [] } }] } } } }, config: { superbot: {} } }, []);
const sum2 = P.personaSummary({ summary: { superbot: { personaList: [{ id: 'accountant', name: 'Accountant', kind: 'doer' }], personas: { accountant: { tasks: [] } } } }, config: { superbot: {} } },
  [{ id: 1, rule: 'acct-zatca', severity: 'high', state: 'open', evidence: { persona: 'accountant', skills: ['Saudi VAT', 'ZATCA E-Invoicing'] } }, { id: 2, rule: 'acct-wrong', severity: 'high', state: 'open', evidence: { persona: 'accountant', skills: ['Saudi VAT'] } }]);
const fc = Object.fromEntries((sum2[0].skills || []).map(k => [k.name, k.found]));
check('Each skill counts the role\'s findings it found', fc['Saudi VAT'] === 2 && fc['ZATCA E-Invoicing'] === 1 && fc['Reconciliation'] === 0, JSON.stringify(fc));
check('The role summary lists its skills and each task the skills it used', (sum[0].skills || []).map(k => k.name).includes('Period Close') && sum[0].tasks[0].skills[0] === 'Period Close', JSON.stringify(sum[0].skills.map(k => k.name)));
(async () => {
  let sys = '';
  llm.chat = async (ai, o) => { sys = o.system; return JSON.stringify({ score: 6, verdict: 'Figures need sources.', problems: [{ title: 'Revenue figure has no date', detail: 'The 2.1 billion figure on the home page has no date or source.', question: 2, skill: 'investor-grade figures', severity: 'medium', confidence: 0.9 }] }); };
  const judge = require('../agents/judge');
  const cfo = P.byId('cfo'), r = await judge.personaReview({}, cfo, { url: 'https://example.test/', lang: 'en', heads: ['Home'], text: 'Revenue 2.1 billion', shot: null });
  check('A role\'s page review carries its skills', /Your professional skills/.test(sys) && /- Period Close: /.test(sys) && /- Investor-Grade Figures: /.test(sys));
  check('Each problem says which skill found it', r.problems[0] && r.problems[0].skill === 'Investor-Grade Figures', JSON.stringify(r.problems[0] && r.problems[0].skill));
  console.log(process.exitCode ? 'Some checks failed' : 'All checks passed');
})();
