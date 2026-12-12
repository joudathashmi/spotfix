'use strict';
// Super Bot exports: a PDF summary for executives, CSV and JSON for tools, and one ZIP package with everything
// (Word report, PowerPoint deck, Excel list, QA audit workbook, persona reports, validation, proposed content, screenshots).
// Each comes in English or in Arabic; the Arabic PDF is laid out right to left by pdfRtl.js.
const X = require('./explain');
const PL = require('./agents/personas');
const RL = require('./reportLang');

const AR = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]+(?:[\s،؛؟]*[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]+)*/g;
const pdfText = s => String(s == null ? '' : s).replace(AR, '[Arabic text]').replace(/[^\x09\x0A\x0D\x20-\x7E -ɏ–—‘’“”•…]/g, '');
const csvCell = v => { const s = v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const csv = rows => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');

function prepare(run, findings, personaSummary, persona, lang) {
  const P = X.prepare(run, findings, { state: 'all' }, lang === 'ar' ? 'ar' : '');
  let list = P.real.filter(f => f.state !== 'ignored');
  const custom = ((run.config || {}).superbot || {}).customPersonas;
  const pk = persona ? PL.byId(persona, custom) : null;
  if (pk) list = list.filter(f => PL.personasFor(f, [pk]).includes(pk.id));
  const personas = personaSummary(run, findings).filter(p => !pk || p.id === pk.id);
  const sb = (run.summary || {}).superbot || {};
  return { P, findings: list, noise: P.noise, personas, sb, persona: pk, health: P.health, lang: lang === 'ar' ? 'ar' : '' };
}

function toCsv(list, lang, custom) {
  const L = RL.make(lang), t = L.t;
  const roles = f => L.ar ? PL.personasFor(f).map(id => L.persona((PL.byId(id, custom) || { name: id }).name)).join(L.sep) : PL.personasFor(f).join(', ');
  const head = ['Defect ID', 'Severity', 'Area', 'Title', 'What it means', 'The problem found', 'Why it matters', 'How to fix', 'Owner', 'Pages (full addresses)', 'Screens', 'Languages', 'Found by', 'Confidence', 'Re-check', 'Re-check details', 'Review', 'Reviewed by', 'Personas', 'State', 'Issue', 'Check'].map(h => t(h));
  return csv([head].concat(list.map(f => { const x = f.x || {}; return ['SB-' + f.fp.slice(0, 8), L.ar ? L.sev(f.severity) : f.severity, L.ar ? L.area(f.lens, X.AREA[f.lens]) : X.AREA[f.lens] || f.lens, x.head || f.title, x.meaning || '', x.what || f.detail, x.why || f.why, x.fix || f.fix, x.owner || '',
    (x.rows || []).map(r => r.url).join(' | ') || (f.pages || []).join(' | '), L.ar ? (f.viewports || []).map(L.vp).join(L.sep) : (f.viewports || []).join(', '), L.ar ? (f.langs || []).filter(Boolean).map(L.langU).join(L.sep) : (f.langs || []).join(', ').toUpperCase(), t(f.source === 'persona' ? 'Persona' : f.source === 'ai' ? 'AI' : 'Rule'), f.confidence != null ? Math.round(f.confidence * 100) + '%' : '',
    f.verify ? L.en('verify', f.verify.status) : t('not re-checked'), f.verify ? L.tx(f.verify.how) : '', L.en('review', f.review || 'pending'), f.reviewed_name || '', roles(f), L.en('state', f.state), f.issue_code || '', f.rule]; })));
}
function proposalsCsv(props, lang) {
  const L = RL.make(lang), t = L.t;
  return csv([['ID', 'Page', 'Language', 'Kind', 'Title', 'Current text', 'Proposed text', 'Edited text (approved)', 'Why', 'Needs a source', 'Confidence', 'Status', 'Decided by', 'Note'].map(h => t(h))].concat(props.map(p => ['P-' + p.id, p.url || p.page, (p.lang || '').toUpperCase(), L.en('proposalKind', p.kind), p.title, p.current, p.proposed, p.edited, p.reason, t(p.needs_source ? 'Yes' : 'No'), p.confidence != null ? Math.round(p.confidence * 100) + '%' : '', L.en('proposalStatus', p.status), p.decided_name || '', p.note])));
}
function validationCsv(v, lang) {
  const L = RL.make(lang), t = L.t;
  return csv([['Claim', 'As written', 'Pages', 'Status', 'Official value', 'Explanation', 'Confidence', 'Sources (official first)'].map(h => t(h))].concat((v || []).map(r => [r.claim, r.text, (r.pages || []).join(' | '), L.en('claim', r.status), r.officialValue, r.note, r.confidence != null ? Math.round(r.confidence * 100) + '%' : '', (r.sources || []).sort((a, b) => b.official - a.official).map(s => (s.official ? t('[official] ') : '') + s.url).join(' | ')]))); }

function toJson(run, pre, props) {
  const strip = f => { const o = Object.assign({}, f); delete o.shot; delete o.x; return Object.assign(o, { plain: f.x ? { head: f.x.head, meaning: f.x.meaning, what: f.x.what, why: f.x.why, fix: f.x.fix, owner: f.x.owner, pages: (f.x.rows || []).map(r => ({ name: r.name, url: r.url, reachedFrom: r.from })) } : null, personas: PL.personasFor(f) }); };
  const cfg = Object.assign({}, run.config || {}); if (cfg.superbot) cfg.superbot = Object.assign({}, cfg.superbot, { customPersonas: undefined, testEnv: cfg.superbot.testEnv ? { baseUrl: cfg.superbot.testEnv.baseUrl, roles: cfg.superbot.testEnv.roles } : undefined });
  // The plain-language fields are in the report's language; field names and stored values stay as they are, for systems.
  return Object.assign({ generatedBy: 'Spotfix Super Bot', generatedAt: new Date().toISOString() }, pre.lang ? { language: pre.lang } : {}, { run: { id: run.id, startUrl: run.start_url, status: run.status, startedAt: run.started_at, finishedAt: run.finished_at, config: cfg },
    verdict: pre.health, personas: pre.personas, spend: pre.sb.spend || null, capabilities: pre.sb.capabilities || null, skipped: pre.sb.skipped || [], notes: pre.sb.notes || [], security: pre.sb.security || null,
    validation: pre.sb.validation || [], findings: pre.findings.map(strip), notCounted: pre.noise.map(f => ({ title: f.title, why: f.noise, rule: f.rule })), proposals: props });
}

async function toPdf(run, pre, props, lang) {
  const PDFDocument = require('pdfkit');
  const L = RL.make(lang || pre.lang), t = L.t, ar = L.ar;
  const doc = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 56, left: 56, right: 56 }, info: { Title: t('Super Bot Summary, Run {id}', { id: run.id }), Author: 'Spotfix Super Bot' } });
  const chunks = []; doc.on('data', c => chunks.push(c)); const done = new Promise(r => doc.on('end', r));
  const W = doc.page.width - 112, GREEN = '#0B6E4F', INK = '#1F2933', GREY = '#5F6B7A', SEVC = { critical: '#B42318', high: '#C4320A', medium: '#B54708', low: '#475467' };
  // In Arabic every paragraph goes through the right-to-left writer; in English pdfkit writes it as before.
  const rtl = ar ? require('./pdfRtl').writer(doc) : null;
  const h1 = tx => { doc.moveDown(0.6); if (rtl) { rtl.para(tx, { bold: true, size: 15, color: GREEN }); doc.moveDown(0.3); } else doc.font('Helvetica-Bold').fontSize(15).fillColor(GREEN).text(pdfText(tx), { width: W }).moveDown(0.3); };
  const p = (tx, o = {}) => rtl ? rtl.para(tx, Object.assign({ color: INK }, o)) : doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(o.size || 10).fillColor(o.color || INK).text(pdfText(tx), Object.assign({ width: W, lineGap: 2 }, o));
  const need = n => { if (doc.y + n > doc.page.height - 70) doc.addPage(); };
  let host = run.start_url; try { host = new URL(run.start_url).host; } catch {}
  // Cover
  if (rtl) rtl.para(t('Super Bot Test Summary'), { bold: true, size: 22, color: GREEN }); else doc.font('Helvetica-Bold').fontSize(22).fillColor(GREEN).text('Super Bot Test Summary', { width: W });
  p(t('{h}, run {id}', { h: host, id: run.id }) + (pre.persona ? t(', {p} view', { p: L.persona(pre.persona.name) }) : ''), { size: 12, color: GREY });
  p(t('Finished {d}. Start address: {u}', { d: run.finished_at ? (ar ? L.date(run.finished_at) : new Date(run.finished_at).toUTCString()) : t('not yet'), u: run.start_url }), { size: 9, color: GREY });
  const h = pre.health || {};
  h1(t('Verdict'));
  p(h.verdict || t('See the findings below.'), { bold: true, size: 12, color: h.level === 'ok' ? GREEN : h.level === 'warn' ? SEVC.medium : SEVC.critical });
  const c = { critical: 0, high: 0, medium: 0, low: 0 }; pre.findings.forEach(f => { c[f.severity]++; });
  doc.moveDown(0.3); p(t('Problems counted: {n} ({list}). Not counted after checking: {m}.', { n: pre.findings.length, list: Object.entries(c).map(([k, v]) => ar ? L.sev(k) + ' ' + v : v + ' ' + k).join(L.sep), m: pre.noise.length }));
  const vc = pre.sb.verifyCounts; if (vc) p(t('Re-check: {a} confirmed, {b} did not happen again (not counted), {c} not re-checked.', { a: vc.confirmed, b: vc.notReproduced, c: vc.notRechecked }));
  const rv = { approved: 0, rejected: 0, pending: 0 }; pre.findings.forEach(f => { rv[f.review || 'pending']++; }); p(t('Human review: {a} approved, {b} waiting for review.', { a: rv.approved, b: rv.pending }));
  if (pre.sb.spend) p(t('AI spending: US$ {a} of a US$ {b} limit, {c} AI calls, {d} web searches', { a: pre.sb.spend.spentUsd.toFixed(2), b: pre.sb.spend.capUsd.toFixed(2), c: pre.sb.spend.calls, d: pre.sb.spend.webSearches }) + t(pre.sb.spend.stoppedAtCap ? '. The limit was reached, so some AI checks did not run.' : '.'), { color: GREY, size: 9 });
  if (pre.sb.capabilities) { const k = pre.sb.capabilities; p(t('AI model: ') + (k.provider || '') + ' ' + (k.model || '') + (k.ok ? t(' (reads pictures: {v}, web search: {w})', { v: t(k.vision ? 'yes' : 'no'), w: t(k.webSearch ? 'yes' : 'no') }) : t(' (the key did not work: {e})', { e: k.error || '' })), { color: GREY, size: 9 }); }
  for (const s of pre.sb.skipped || []) p(t('Skipped: {s}', { s: L.tx(s) }), { color: GREY, size: 9 });
  // Personas
  if (pre.personas.length) {
    h1(t('By Role'));
    for (const r of pre.personas) {
      need(60); p(L.persona(r.name) + ': ' + L.tx(r.verdict), { bold: true, size: 11, color: r.verdict === 'Ready' ? GREEN : r.verdict === 'Not run' ? GREY : SEVC.high });
      p((r.question ? L.tx(r.question) + ' ' : '') + L.tx(r.why) + (r.score != null ? t(' Page review score: {s} out of 10.', { s: r.score }) : ''), { size: 9.5 });
      if ((r.skills || []).length) p(t('Skills: {s}.', { s: r.skills.map(k => L.tx(k.name)).join(L.sep) }), { size: 9.5, color: GREY });
      if (r.aiVerdict) p(t('Reviewer comment: {c}', { c: L.tx(r.aiVerdict) }), { size: 9.5, color: GREY });
      for (const tk of r.tasks || []) p(t(tk.pass === true ? 'Passed' : tk.pass === false ? 'FAILED' : tk.status === 'failed' ? 'Could not finish' : tk.status) + ': ' + L.task(tk.name) + (tk.pass === false ? '. ' + tk.checks.filter(x => !x.pass).map(x => ar ? L.check(x.name) + ': المتوقع ' + x.expected + '، المعروض ' + x.actual : x.name + ': expected ' + x.expected + ', shown ' + x.actual).join('; ') : tk.status === 'failed' && tk.note ? '. ' + tk.note : ''), { size: 9, indent: 12 });
      doc.moveDown(0.3);
    }
  }
  // Fix first
  const top = pre.findings.filter(f => ['critical', 'high'].includes(f.severity)).sort((a, b) => (a.severity === 'critical' ? 0 : 1) - (b.severity === 'critical' ? 0 : 1)).slice(0, 15);
  h1(t('Fix First ({n})', { n: top.length }));
  if (!top.length) p(t('No critical or high problems.'));
  for (const f of top) { const x = f.x || {}; need(70);
    p(t(f.severity === 'critical' ? 'CRITICAL' : 'HIGH') + '  ' + (x.head || f.title), { bold: true, color: SEVC[f.severity] });
    p(x.what || f.detail || '', { size: 9.5 });
    if (x.fix || f.fix) p(t('How to fix: {f}', { f: x.fix || f.fix }), { size: 9.5, color: GREY });
    const rows = (x.rows || []).slice(0, 3); if (rows.length) p(t('Where: {list}', { list: rows.map(r => r.url).join('  |  ') }) + ((x.rows || []).length > 3 ? t('  and {n} more', { n: (x.rows || []).length - 3 }) : ''), { size: 8.5, color: GREY });
    p((f.verify ? t('Re-check: {s}. ', { s: ar ? L.en('verify', f.verify.status) : f.verify.status.replace('-', ' ') }) : '') + t('Review: {r}.', { r: L.en('review', f.review || 'pending') }), { size: 8.5, color: GREY }); doc.moveDown(0.35); }
  // Validation
  const v = pre.sb.validation || [];
  if (v.length) { h1(t('Figures Checked Against Official Sources'));
    const vcount = s => v.filter(r => r.status === s).length; p(t('{a} confirmed, {b} differ from the official source, {c} out of date, {d} need a business owner to confirm.', { a: vcount('verified'), b: vcount('conflict'), c: vcount('outdated'), d: vcount('unverified') }));
    for (const r of v.filter(r => r.status !== 'verified').slice(0, 12)) { need(40); p((ar ? L.en('claim', r.status) : r.status.toUpperCase()) + ': ' + r.claim, { bold: true, size: 9.5 }); p((r.officialValue ? t('Official: {v}. ', { v: r.officialValue }) : '') + r.note + ' ' + ((r.sources || []).find(s => s.official) || r.sources[0] || {}).url, { size: 8.5, color: GREY }); } }
  // Security
  if (pre.sb.security && pre.sb.security.checks) { h1(t('Security Checks (Passive)')); for (const k of pre.sb.security.checks) p(t(k.pass ? 'Pass' : 'Attention') + ': ' + L.tx(k.name) + (k.detail && !k.pass ? ' (' + L.txp(k.detail) + ')' : ''), { size: 9.5, color: k.pass ? INK : SEVC.high }); p(t('Passive checks only. Active testing needs written authorization.'), { size: 8.5, color: GREY }); }
  // Proposals
  if (props.length) { h1(t('Proposed Content')); const st = s => props.filter(x => x.status === s).length; p(t('{n} proposals: {a} approved, {b} rejected, {c} waiting for a decision. The full list is in the package.', { n: props.length, a: st('approved'), b: st('rejected'), c: st('proposed') })); }
  h1(t('How To Read This'));
  p(t('Every problem was found by a rule, an AI check or a persona, then re-checked in a different way before it counts (links and pages requested again, elements looked up again, AI findings given a second opinion). Problems that did not happen again are listed separately as not counted. A person approves each finding before it goes to the developers. Super Bot never certifies a site as ready for production; it gives the evidence for that decision.'), { size: 9.5 });
  doc.end(); await done; return Buffer.concat(chunks);
}

async function toZip(run, fs_, pre, props, opts) {
  const JSZip = require('jszip'), R = require('./agentsReport'), A = require('./auditReport');
  const lang = (opts && opts.lang) || pre.lang || '', L = RL.make(lang), t = L.t;
  const zip = new JSZip(); let host = 'site'; try { host = new URL(run.start_url).host.replace(/[^a-z0-9.-]/gi, ''); } catch {}
  const base = 'Spotfix Super Bot ' + host + ' Run ' + run.id;
  // File names stay in plain English letters, so every system can open the package; the Read Me says what each one is.
  zip.file('00 Read Me.txt', [t('Spotfix Super Bot package, run {id}', { id: run.id }), t('Website: {u}', { u: run.start_url }), t('Created: {d}', { d: new Date().toISOString() }), '',
    '01 Summary.pdf             ' + t('One-page style summary for executives: verdict, roles, fix first, figures, security.'),
    '02 Test Report.docx        ' + t('Every problem in plain words with screenshot, meaning, why it matters, how to fix and full page addresses.'),
    '03 Test Report.pptx        ' + t('Presentation of the results.'), '04 Findings.xlsx           ' + t('All findings, pages down, not counted, checklist.'),
    '05 QA Audit Workbook.xlsx  ' + t('Independent QA audit structure (defect register, coverage, release gates).'), '06 Findings.csv            ' + t('For other tools (Jira, Azure DevOps, Excel).'),
    '07 Proposed Content.csv    ' + t('Content corrections, enrichments and suggestions with their approval status.'), '08 Figures Checked.csv     ' + t('Each figure checked on the web, with its verdict and sources.'),
    '09 Everything.json         ' + t('The complete results for systems.'), 'Roles/                    ' + t('One report per persona (Word).'), 'Screenshots/              ' + t('One picture per finding, named by its defect ID.'), '',
    t('Problems that did not happen again when re-checked are listed as not counted.')].join('\r\n'));
  const all = fs_.filter(f => f.state !== 'ignored');
  zip.file('01 Summary.pdf', await toPdf(run, pre, props, lang));
  zip.file('02 Test Report.docx', Buffer.from(await R.toDocx(run, all, {}, null, lang)));
  zip.file('03 Test Report.pptx', Buffer.from(await R.toPptx(run, all, {}, null, lang)));
  zip.file('04 Findings.xlsx', Buffer.from(await R.toXlsx(run, all, {}, null, lang)));
  try { zip.file('05 QA Audit Workbook.xlsx', Buffer.from(await A.toAuditXlsx(run, fs_, null, lang))); } catch (e) { zip.file('05 QA Audit Workbook (not created).txt', e.message); }
  zip.file('06 Findings.csv', toCsv(pre.findings, lang, ((run.config || {}).superbot || {}).customPersonas));
  zip.file('07 Proposed Content.csv', proposalsCsv(props, lang));
  zip.file('08 Figures Checked.csv', validationCsv(pre.sb.validation, lang));
  zip.file('09 Everything.json', JSON.stringify(toJson(run, pre, props), null, 2));
  const custom = ((run.config || {}).superbot || {}).customPersonas;
  for (const r of pre.personas) { const pk = PL.byId(r.id, custom); if (!pk) continue; const mine = all.filter(f => PL.personasFor(f, [pk]).includes(pk.id)); if (!mine.length) continue;
    zip.file('Roles/' + pk.name.replace(/[^A-Za-z0-9 ]+/g, '') + ' Report.docx', Buffer.from(await R.toDocx(run, mine, { persona: pk.name }, null, lang))); }
  for (const f of all) if (f.shot) zip.file('Screenshots/SB-' + f.fp.slice(0, 8) + ' ' + f.severity + '.jpg', f.shot);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

module.exports = { prepare, toCsv, proposalsCsv, validationCsv, toJson, toPdf, toZip, pdfText };
