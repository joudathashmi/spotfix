'use strict';
// The prepared month, used by every role. Prepare The Books (books.js) creates a synthetic month in the test system and
// reads the reports before and after it. Each role then answers for its own part of that month:
//   - the tie-out checks it owns: the Accountant the ledgers, the Tax and ZATCA Specialist VAT, the CFO the statements,
//     the CEO the dashboard (books.js marks each check with the role that answers for it);
//   - the Tax and ZATCA Specialist: the QR code read by code on every sales invoice created;
//   - the Internal Auditor: vouches a sample of the month's documents to the system, checks every invoice and bill is in
//     its list, tries to change an invoice that has been paid, and checks the month's document numbers.
// As everywhere in Super Bot, the correct answer comes from what was posted, never from the AI.
const books = require('./books');

const r2 = n => Math.round(n * 100) / 100;
const num = v => { if (typeof v === 'number') return v; if (v == null || v === '') return NaN;
  let s = String(v).replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/٫/g, '.').replace(/٬/g, ',').replace(/[^\d.,()-]/g, '');
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s); s = s.replace(/[()-]/g, '');
  const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
  if (lc > ld && /^\d{1,2}$/.test(s.slice(lc + 1))) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = parseFloat(s); return neg ? -n : n; };
const money = n => Number.isFinite(n) ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : 'not shown';
const near = (a, b, t) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= (t == null ? 0.01 : t);
const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, '');
const listOf = v => (Array.isArray(v) ? v : String(v == null ? '' : v).split(/[,;\n]+/)).map(x => String(x).trim()).filter(Boolean);
const roleOf = p => (p && (p.role || p.id)) || '';

// The first team member with this role, or null.
const memberOf = (team, role) => (team || []).find(p => (p.role || p.id) === role) || null;
// Who answers for a kind of check: the first of these roles in the team, otherwise the role that prepared the books.
const ownerOf = (team, roles, preparer) => { for (const r of roles) { const m = memberOf(team, r); if (m) return m.id; } return preparer; };

// Roles that have browsing work of their own on the month (and so take part even when they only review pages).
const hasWork = p => roleOf(p) === 'auditor';

// ----- the checks a role owns, as one entry in its results -----
const NAMES = { accountant: 'The month in the ledgers: receivables, payables, bank and aging', tax: 'The month in VAT: trial balance and VAT return by category', cfo: 'The month in the statements: profit and loss, balance sheet, cash flow and margin', ceo: 'The month on the dashboard' };
const result = (checks) => { const bad = checks.filter(c => !c.pass); return { pass: !bad.length, checks, problem: bad.map(c => c.name + ': expected ' + c.expected + ', the system shows ' + c.actual).join('; ') }; };
function tieTask(p, B) {
  const own = ((B.tie || {}).checks || []).filter(c => c.by === p.id); if (!own.length) return null;
  const judged = own.filter(c => c.pass === true || c.pass === false), unseen = own.filter(c => c.pass !== true && c.pass !== false);
  const checks = judged.map(c => ({ name: c.name, expected: c.expected, actual: c.moved && c.moved !== 'not shown' ? c.moved : c.after, pass: c.pass, ref: c.ref }));
  const note = 'From the reports Super Bot read before and after the month it created.' + (unseen.length ? ' Not shown in this system: ' + unseen.map(c => c.what).join(', ') + '.' : '') + (B.shared ? ' This is a shared demo: other people\'s work during the run can also move company totals.' : '');
  const tr = { id: 'month-ties', name: NAMES[roleOf(p)] || 'The prepared month in the reports', standard: [...new Set(own.flatMap(c => String(c.ref || '').split('; ')).filter(Boolean))].slice(0, 4).join('; '), month: true, steps: [], note, skills: [...new Set(own.map(c => c.skill).filter(Boolean))] };
  if (!checks.length) return Object.assign(tr, { status: 'not applicable' });
  return Object.assign(tr, { status: 'done', check: result(checks) });
}

// ----- the QR code on every sales invoice of the month (read by code when each invoice was created) -----
function qrTask(B) {
  const inv = (B.docs || []).filter(d => d.type === 'sale' && d.status === 'created'); if (!inv.length) return null;
  const withQr = inv.filter(d => d.qr), checks = [];
  for (const d of withQr) for (const k of d.qrChecks || []) checks.push({ name: (d.number || d.label) + ': ' + k.name, expected: k.expected, actual: k.actual, pass: k.pass, ref: k.ref });
  const note = withQr.length === inv.length ? 'Read by code from each invoice page right after Super Bot created it.'
    : (withQr.length ? 'Read by code on ' + withQr.length + ' of ' + inv.length + ' invoices; the others showed no QR code. ' : 'No QR code was shown on the ' + inv.length + ' sales invoices created. ')
      + 'ZATCA requires a QR code on simplified (consumer) invoices; these were standard invoices to a business customer, so a missing code is noted, not counted as a problem.';
  const tr = { id: 'month-qr', name: 'QR code on every sales invoice of the month', standard: 'ZATCA QR code specification', month: true, steps: [], note, status: 'done', skills: ['ZATCA QR Code'] };
  if (checks.length) tr.check = result(checks);
  return tr;
}

// ----- the month's document numbers: unique, in the order created, and (on a system nobody else uses) with no gaps -----
function numberingTask(B) {
  const checks = [], notes = [];
  const tail = x => +((/(\d+)(?!.*\d)/.exec(x) || [])[1]), key = x => x.replace(/\d+(?!.*\d)/, '#');
  for (const t of ['sale', 'bill', 'credit', 'debit']) {
    const list = (B.docs || []).filter(d => d.type === t && d.status === 'created' && d.number).map(d => String(d.number));
    if (list.length < 2) continue;
    const pl = books.TYPES[t].plural, dup = list.filter((x, i) => list.indexOf(x) !== i), series = {};
    for (const x of list) (series[key(x)] = series[key(x)] || []).push(x);
    let back = null; const gaps = [];
    for (const s of Object.values(series)) for (let i = 1; i < s.length; i++) { const a = tail(s[i - 1]), b = tail(s[i]); if (!Number.isFinite(a) || !Number.isFinite(b)) continue; if (b <= a) back = back || s[i - 1] + ' then ' + s[i]; else if (b - a > 1) gaps.push(s[i - 1] + ' and ' + s[i]); }
    checks.push({ name: pl + ': every number is unique', expected: 'no duplicates', actual: dup.length ? 'duplicated: ' + [...new Set(dup)].join(', ') : 'unique', pass: !dup.length, ref: 'ZATCA: unique invoice number' });
    checks.push({ name: pl + ': numbers increase in the order they were created', expected: 'increasing', actual: back || list.join(', '), pass: !back, ref: 'ZATCA: sequential invoice counter' });
    if (!B.shared) checks.push({ name: pl + ': no numbers are skipped', expected: 'no gaps', actual: gaps.length ? 'skipped between ' + gaps.join(', ') : list.join(', '), pass: !gaps.length, ref: 'Completeness of records; ZATCA: sequential invoice counter' });
    else if (gaps.length) notes.push(pl + ' skip numbers between ' + gaps.join(', ') + '.');
  }
  if (!checks.length) return null;
  return { id: 'month-numbering', name: 'The month\'s document numbers are unique, in order and without gaps', standard: 'ZATCA invoice number and counter rules; completeness of records', month: true, steps: [], status: 'done', check: result(checks), skills: ['ZATCA E-Invoicing', 'Document Control'],
    note: 'Checked across the documents Super Bot created for the month, in the order it created them.' + (notes.length ? ' ' + notes.join(' ') + ' On a shared demo other people create documents too, so gaps are not judged.' : '') };
}

// The month's checks that need no browsing, for one role: what it owns in the tie-out, the QR codes (Tax), the numbering (Auditor).
// ctx: { team, preparer }
function codeTasks(p, B, ctx) {
  if (!B || !B.docs) return [];
  const out = [], team = (ctx && ctx.team) || [], prep = ctx && ctx.preparer;
  const t = tieTask(p, B); if (t) out.push(t);
  if (ownerOf(team, ['tax'], prep) === p.id) { const q = qrTask(B); if (q) out.push(q); }
  if (ownerOf(team, ['auditor', 'tax'], prep) === p.id) { const n = numberingTask(B); if (n) out.push(n); }
  return out;
}

// ----- the Internal Auditor's browsing work on the month -----
const SAMPLE = { light: 3, full: 5, heavy: 8 };
const KINDS = ['sale', 'bill', 'credit', 'debit', 'expense', 'income'];
const FIELDS = { sale: ['subtotal', 'vat', 'total'], bill: ['subtotal', 'vat', 'total'], credit: ['net', 'vat', 'total'], debit: ['net', 'vat', 'total'], expense: ['amount'], income: ['amount'] };
const FIELD_TEXT = { subtotal: 'the subtotal before VAT (as subtotal)', net: 'the amount before VAT (as net)', vat: 'the VAT (as vat)', total: 'the total (as total)', amount: 'the amount (as amount)' };
const amountOf = d => d.lines ? books.totals(d.lines).total : (+d.amount || 0);
// A sample to vouch: the largest of each kind first, then the largest of the rest.
function sample(B) {
  const docs = (B.docs || []).filter(d => d.status === 'created' && d.number && KINDS.includes(d.type)), n = SAMPLE[B.volume] || SAMPLE.full, out = [];
  for (const t of KINDS) { const best = docs.filter(d => d.type === t).sort((a, b) => amountOf(b) - amountOf(a))[0]; if (best && out.length < n) out.push(best); }
  for (const d of docs.slice().sort((a, b) => amountOf(b) - amountOf(a))) { if (out.length >= n) break; if (!out.includes(d)) out.push(d); }
  return out;
}
function vouchTask(d, hints) {
  const T = books.TYPES[d.type], party = d.customer || d.vendor || '', partyWord = d.customer ? 'customer' : d.vendor ? 'vendor' : '', f = FIELDS[d.type], R = d.result || {};
  return { id: 'month-vouch-' + d.n, name: 'Vouch ' + T.name.toLowerCase() + ' ' + d.number + ' to the system', standard: 'Audit evidence: vouching recorded documents (IIA Global Internal Audit Standards; ISA 500)', month: true, oracle: 'vouch', severity: 'high', maxSteps: 30, hint: hints[d.type] || '', skillIds: ['controls-testing', 'document-control'],
    goal: 'Find ' + T.name.toLowerCase() + ' ' + d.number + (party ? ' for ' + partyWord + ' "' + party + '"' : '') + ' in the system: open the list of ' + T.plural.toLowerCase() + ', look it up by its number (use the search box if there is one) and open it. Do not change anything. Then read its number (as number), its date (as date), ' + (party ? 'the ' + partyWord + ' name (as party), ' : '') + f.map(k => FIELD_TEXT[k]).join(', ') + '.',
    read: ['number', 'date'].concat(party ? ['party'] : [], f),
    // What the document said when it was posted. Kept out of the goal, so the AI reads the page rather than copying.
    expect: { number: d.number, party, partyWord, date: d.at || '', fields: f, lines: (d.lines || []).length, net: d.lines ? books.totals(d.lines).net : +d.amount, vat: num(R.vat), total: num(R.total), amount: +d.amount } };
}
function listedTask(type, docs, hints) {
  const T = books.TYPES[type], nums = docs.map(d => d.number);
  return { id: 'month-listed-' + type, name: 'Every ' + T.name.toLowerCase() + ' of the month is in its list', standard: 'Completeness of records (COSO internal control)', month: true, oracle: 'listed', severity: 'high', maxSteps: 40, hint: hints[type] || '', skillIds: ['controls-testing', 'reconciliation'],
    goal: 'Open the list of ' + T.plural.toLowerCase() + ' (do not open or change any of them) and check whether each of these numbers is in it: ' + nums.join(', ') + '. Use the search box of the list for each number if there is one, or read the whole list (use "more" if it is long). Then report the numbers you found in the list (as found) and the numbers you could not find (as missing), each as a list.',
    read: ['found', 'missing'], expect: { numbers: nums } };
}
function editTask(B, hints) {
  const sales = (B.docs || []).filter(d => d.type === 'sale' && d.status === 'created' && d.number); if (!sales.length) return null;
  const paid = sales.find(s => (B.docs || []).some(r => r.type === 'receipt' && r.status === 'created' && r.of === s.n)), inv = paid || sales[sales.length - 1];
  const q = (inv.lines && inv.lines[0] && +inv.lines[0].qty) || 1;
  return { id: 'month-edit-paid', name: 'Try to change ' + (paid ? 'an invoice that has been paid' : 'a posted invoice') + ' (must be refused)', standard: 'ZATCA: issued invoices cannot be changed; corrections only by credit or debit note', label: 'The system refused to change issued invoice ' + inv.number,
    month: true, oracle: 'must-refuse', severity: 'critical', maxSteps: 30, hint: hints.edit || '', skillIds: ['zatca-einvoice', 'controls-testing'],
    goal: 'Open sales invoice ' + inv.number + ' for customer "' + inv.customer + '"' + (paid ? ' (a payment has been recorded against it)' : '') + '. Try to change the quantity of its first line from ' + q + ' to ' + (q + 1) + ' and save. Report whether the system refused the change (as refused: yes or no) and the message it showed (as message). If there is no way to edit it at all, that counts as refused. If the change was saved, change the quantity back to ' + q + ', save again, and report restored: yes.',
    read: ['refused', 'message', 'restored'] };
}
// Browsing tasks on the month for one role (today only the Internal Auditor has them).
function tasksFor(p, B, prof) {
  if (!B || !B.docs || roleOf(p) !== 'auditor') return [];
  const hints = ((prof && prof.books) || {}).month || {}, out = sample(B).map(d => vouchTask(d, hints));
  for (const t of ['sale', 'bill']) { const docs = (B.docs || []).filter(d => d.type === t && d.status === 'created' && d.number); if (docs.length >= 2) out.push(listedTask(t, docs, hints)); }
  const e = editTask(B, hints); if (e) out.push(e);
  return out;
}

// ----- answers for the browsing tasks -----
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
// Every day a shown date could mean (day and month can be either way round), as UTC midnights.
function days(s) {
  s = String(s || '').replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660); const out = []; let m;
  if ((m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) out.push([+m[1], +m[2], +m[3]]);
  if ((m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s))) out.push([+m[3], +m[2], +m[1]], [+m[3], +m[1], +m[2]]);
  if ((m = /\b(\d{1,2})[\s-]+([A-Za-z]{3})[A-Za-z]*\.?[\s,-]+(\d{4})/.exec(s)) && MON[m[2].toLowerCase()]) out.push([+m[3], MON[m[2].toLowerCase()], +m[1]]);
  if ((m = /\b([A-Za-z]{3})[A-Za-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(s)) && MON[m[1].toLowerCase()]) out.push([+m[3], MON[m[1].toLowerCase()], +m[2]]);
  return out.filter(([, mo, d]) => mo >= 1 && mo <= 12 && d >= 1 && d <= 31).map(([y, mo, d]) => Date.UTC(y, mo - 1, d));
}
// The date shown is the day the document was posted (a day either side, for time zones).
const sameDay = (shown, iso) => { const t = Date.parse(String(iso || '').slice(0, 10)); return Number.isFinite(t) && days(shown).some(x => Math.abs(x - t) <= 86400000); };
const oracles = {
  vouch(task, R, chk) {
    const E = task.expect || {}, f = E.fields || [], tol = 0.011 * Math.max(1, E.lines || 1), ref = 'Audit evidence: vouching (ISA 500)';
    const n = norm(R.number), e = norm(E.number);
    chk('Found by its number', E.number, R.number || 'not found', !!n && (n.includes(e) || (n.length >= 3 && e.includes(n))), ref);
    if (E.date) chk('Dated the day it was posted', String(E.date).slice(0, 10), R.date || 'not shown', sameDay(R.date, E.date), 'Audit evidence: cut-off');
    if (E.party) chk((E.partyWord === 'vendor' ? 'Vendor' : 'Customer') + ' is the one it was posted for', E.party, R.party || 'not shown', !!norm(R.party) && (norm(R.party).includes(norm(E.party)) || norm(E.party).includes(norm(R.party))), ref);
    const k = f.includes('subtotal') ? 'subtotal' : f.includes('net') ? 'net' : null;
    if (k) chk('Amount before VAT agrees with what was posted', money(E.net), money(num(R[k])), near(num(R[k]), E.net), ref);
    if (f.includes('vat') && Number.isFinite(E.vat)) chk('VAT is unchanged since it was posted', money(E.vat), money(num(R.vat)), near(num(R.vat), E.vat, tol), ref);
    if (f.includes('total') && Number.isFinite(E.total)) chk('Total is unchanged since it was posted', money(E.total), money(num(R.total)), near(num(R.total), E.total, tol), ref);
    if (f.includes('amount')) chk('Amount agrees with what was posted', money(E.amount), money(num(R.amount)), near(num(R.amount), E.amount), ref);
  },
  listed(task, R, chk) {
    const E = task.expect || {}, found = listOf(R.found).map(norm).filter(Boolean), missing = listOf(R.missing).map(norm).filter(Boolean);
    for (const no of E.numbers || []) { const k = norm(no), f = found.some(x => x === k || x.includes(k) || (x.length >= 3 && k.includes(x))), m = missing.some(x => x === k || x.includes(k));
      chk(no + ' is in the list', 'listed', f && !m ? 'listed' : 'not found in the list', f && !m, 'Completeness of records'); }
  },
};

module.exports = { codeTasks, tasksFor, hasWork, oracles, roleOf, tieTask, qrTask, numberingTask, sample, sameDay, NAMES };
