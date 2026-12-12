'use strict';
// Super Bot exports: a PDF summary for executives, CSV and JSON for tools, and one ZIP package with everything
// (Word report, PowerPoint deck, Excel list, QA audit workbook, persona reports, validation, proposed content, screenshots).
const X = require('./explain');
const PL = require('./agents/personas');

const AR = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]+(?:[\s،؛؟]*[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]+)*/g;
const pdfText = s => String(s == null ? '' : s).replace(AR, '[Arabic text]').replace(/[^\x09\x0A\x0D\x20-\x7E -ɏ–—‘’“”•…]/g, '');
const csvCell = v => { const s = v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const csv = rows => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');

function prepare(run, findings, personaSummary, persona) {
  const P = X.prepare(run, findings, { state: 'all' });
  let list = P.real.filter(f => f.state !== 'ignored');
  const custom = ((run.config || {}).superbot || {}).customPersonas;
  const pk = persona ? PL.byId(persona, custom) : null;
  if (pk) list = list.filter(f => PL.personasFor(f, [pk]).includes(pk.id));
  const personas = personaSummary(run, findings).filter(p => !pk || p.id === pk.id);
  const sb = (run.summary || {}).superbot || {};
  return { P, findings: list, noise: P.noise, personas, sb, persona: pk, health: P.health };
}

function toCsv(list) {
  const head = ['Defect ID', 'Severity', 'Area', 'Title', 'What it means', 'The problem found', 'Why it matters', 'How to fix', 'Owner', 'Pages (full addresses)', 'Screens', 'Languages', 'Found by', 'Confidence', 'Re-check', 'Re-check details', 'Review', 'Reviewed by', 'Personas', 'State', 'Issue', 'Check'];
  return csv([head].concat(list.map(f => { const x = f.x || {}; return ['SB-' + f.fp.slice(0, 8), f.severity, X.AREA[f.lens] || f.lens, x.head || f.title, x.meaning || '', x.what || f.detail, x.why || f.why, x.fix || f.fix, x.owner || '',
    (x.rows || []).map(r => r.url).join(' | ') || (f.pages || []).join(' | '), (f.viewports || []).join(', '), (f.langs || []).join(', ').toUpperCase(), f.source === 'persona' ? 'Persona' : f.source === 'ai' ? 'AI' : 'Rule', f.confidence != null ? Math.round(f.confidence * 100) + '%' : '',
    f.verify ? f.verify.status : 'not re-checked', f.verify ? f.verify.how : '', f.review || 'pending', f.reviewed_name || '', PL.personasFor(f).join(', '), f.state, f.issue_code || '', f.rule]; })));
}
function proposalsCsv(props) {
  return csv([['ID', 'Page', 'Language', 'Kind', 'Title', 'Current text', 'Proposed text', 'Edited text (approved)', 'Why', 'Needs a source', 'Confidence', 'Status', 'Decided by', 'Note']].concat(props.map(p => ['P-' + p.id, p.url || p.page, (p.lang || '').toUpperCase(), p.kind, p.title, p.current, p.proposed, p.edited, p.reason, p.needs_source ? 'Yes' : 'No', p.confidence != null ? Math.round(p.confidence * 100) + '%' : '', p.status, p.decided_name || '', p.note])));
}
function validationCsv(v) { return csv([['Claim', 'As written', 'Pages', 'Status', 'Official value', 'Explanation', 'Confidence', 'Sources (official first)']].concat((v || []).map(r => [r.claim, r.text, (r.pages || []).join(' | '), r.status, r.officialValue, r.note, r.confidence != null ? Math.round(r.confidence * 100) + '%' : '', (r.sources || []).sort((a, b) => b.official - a.official).map(s => (s.official ? '[official] ' : '') + s.url).join(' | ')]))); }

function toJson(run, pre, props) {
  const strip = f => { const o = Object.assign({}, f); delete o.shot; delete o.x; return Object.assign(o, { plain: f.x ? { head: f.x.head, meaning: f.x.meaning, what: f.x.what, why: f.x.why, fix: f.x.fix, owner: f.x.owner, pages: (f.x.rows || []).map(r => ({ name: r.name, url: r.url, reachedFrom: r.from })) } : null, personas: PL.personasFor(f) }); };
  const cfg = Object.assign({}, run.config || {}); if (cfg.superbot) cfg.superbot = Object.assign({}, cfg.superbot, { customPersonas: undefined, testEnv: cfg.superbot.testEnv ? { baseUrl: cfg.superbot.testEnv.baseUrl, roles: cfg.superbot.testEnv.roles } : undefined });
  return { generatedBy: 'Spotfix Super Bot', generatedAt: new Date().toISOString(), run: { id: run.id, startUrl: run.start_url, status: run.status, startedAt: run.started_at, finishedAt: run.finished_at, config: cfg },
    verdict: pre.health, personas: pre.personas, spend: pre.sb.spend || null, capabilities: pre.sb.capabilities || null, skipped: pre.sb.skipped || [], notes: pre.sb.notes || [], security: pre.sb.security || null,
    validation: pre.sb.validation || [], findings: pre.findings.map(strip), notCounted: pre.noise.map(f => ({ title: f.title, why: f.noise, rule: f.rule })), proposals: props };
}

async function toPdf(run, pre, props) {
  const PDFDocument = require('pdfkit');
  const doc = new PDFDocument({ size: 'A4', margins: { top: 56, bottom: 56, left: 56, right: 56 }, info: { Title: 'Super Bot Summary, Run ' + run.id, Author: 'Spotfix Super Bot' } });
  const chunks = []; doc.on('data', c => chunks.push(c)); const done = new Promise(r => doc.on('end', r));
  const W = doc.page.width - 112, GREEN = '#0B6E4F', INK = '#1F2933', GREY = '#5F6B7A', SEVC = { critical: '#B42318', high: '#C4320A', medium: '#B54708', low: '#475467' };
  const h1 = t => { doc.moveDown(0.6).font('Helvetica-Bold').fontSize(15).fillColor(GREEN).text(pdfText(t), { width: W }).moveDown(0.3); };
  const p = (t, o = {}) => doc.font(o.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(o.size || 10).fillColor(o.color || INK).text(pdfText(t), Object.assign({ width: W, lineGap: 2 }, o));
  const need = n => { if (doc.y + n > doc.page.height - 70) doc.addPage(); };
  let host = run.start_url; try { host = new URL(run.start_url).host; } catch {}
  // Cover
  doc.font('Helvetica-Bold').fontSize(22).fillColor(GREEN).text('Super Bot Test Summary', { width: W });
  p(host + ', run ' + run.id + (pre.persona ? ', ' + pre.persona.name + ' view' : ''), { size: 12, color: GREY });
  p('Finished ' + (run.finished_at ? new Date(run.finished_at).toUTCString() : 'not yet') + '. Start address: ' + run.start_url, { size: 9, color: GREY });
  const h = pre.health || {};
  h1('Verdict');
  p(h.verdict || 'See the findings below.', { bold: true, size: 12, color: h.level === 'ok' ? GREEN : h.level === 'warn' ? SEVC.medium : SEVC.critical });
  const c = { critical: 0, high: 0, medium: 0, low: 0 }; pre.findings.forEach(f => { c[f.severity]++; });
  doc.moveDown(0.3); p('Problems counted: ' + pre.findings.length + ' (' + Object.entries(c).map(([k, v]) => v + ' ' + k).join(', ') + '). Not counted after checking: ' + pre.noise.length + '.');
  const vc = pre.sb.verifyCounts; if (vc) p('Re-check: ' + vc.confirmed + ' confirmed, ' + vc.notReproduced + ' did not happen again (not counted), ' + vc.notRechecked + ' not re-checked.');
  const rv = { approved: 0, rejected: 0, pending: 0 }; pre.findings.forEach(f => { rv[f.review || 'pending']++; }); p('Human review: ' + rv.approved + ' approved, ' + rv.pending + ' waiting for review.');
  if (pre.sb.spend) p('AI spending: US$ ' + pre.sb.spend.spentUsd.toFixed(2) + ' of a US$ ' + pre.sb.spend.capUsd.toFixed(2) + ' limit, ' + pre.sb.spend.calls + ' AI calls, ' + pre.sb.spend.webSearches + ' web searches' + (pre.sb.spend.stoppedAtCap ? '. The limit was reached, so some AI checks did not run.' : '.'), { color: GREY, size: 9 });
  if (pre.sb.capabilities) { const k = pre.sb.capabilities; p('AI model: ' + (k.provider || '') + ' ' + (k.model || '') + (k.ok ? ' (reads pictures: ' + (k.vision ? 'yes' : 'no') + ', web search: ' + (k.webSearch ? 'yes' : 'no') + ')' : ' (the key did not work: ' + (k.error || '') + ')'), { color: GREY, size: 9 }); }
  for (const s of pre.sb.skipped || []) p('Skipped: ' + s, { color: GREY, size: 9 });
  // Personas
  if (pre.personas.length) {
    h1('By Role');
    for (const r of pre.personas) {
      need(60); p(r.name + ': ' + r.verdict, { bold: true, size: 11, color: r.verdict === 'Ready' ? GREEN : r.verdict === 'Not run' ? GREY : SEVC.high });
      p((r.question ? r.question + ' ' : '') + r.why + (r.score != null ? ' Page review score: ' + r.score + ' out of 10.' : ''), { size: 9.5 });
      if ((r.skills || []).length) p('Skills: ' + r.skills.map(k => k.name).join(', ') + '.', { size: 9.5, color: GREY });
      if (r.aiVerdict) p('Reviewer comment: ' + r.aiVerdict, { size: 9.5, color: GREY });
      for (const t of r.tasks || []) p((t.pass === true ? 'Passed' : t.pass === false ? 'FAILED' : t.status === 'failed' ? 'Could not finish' : t.status) + ': ' + t.name + (t.pass === false ? '. ' + t.checks.filter(x => !x.pass).map(x => x.name + ': expected ' + x.expected + ', shown ' + x.actual).join('; ') : t.status === 'failed' && t.note ? '. ' + t.note : ''), { size: 9, indent: 12 });
      doc.moveDown(0.3);
    }
  }
  // Fix first
  const top = pre.findings.filter(f => ['critical', 'high'].includes(f.severity)).sort((a, b) => (a.severity === 'critical' ? 0 : 1) - (b.severity === 'critical' ? 0 : 1)).slice(0, 15);
  h1('Fix First (' + top.length + ')');
  if (!top.length) p('No critical or high problems.');
  for (const f of top) { const x = f.x || {}; need(70);
    p((f.severity === 'critical' ? 'CRITICAL' : 'HIGH') + '  ' + (x.head || f.title), { bold: true, color: SEVC[f.severity] });
    p(x.what || f.detail || '', { size: 9.5 });
    if (x.fix || f.fix) p('How to fix: ' + (x.fix || f.fix), { size: 9.5, color: GREY });
    const rows = (x.rows || []).slice(0, 3); if (rows.length) p('Where: ' + rows.map(r => r.url).join('  |  ') + ((x.rows || []).length > 3 ? '  and ' + ((x.rows || []).length - 3) + ' more' : ''), { size: 8.5, color: GREY });
    p((f.verify ? 'Re-check: ' + f.verify.status.replace('-', ' ') + '. ' : '') + 'Review: ' + (f.review || 'pending') + '.', { size: 8.5, color: GREY }); doc.moveDown(0.35); }
  // Validation
  const v = pre.sb.validation || [];
  if (v.length) { h1('Figures Checked Against Official Sources');
    const vcount = s => v.filter(r => r.status === s).length; p(vcount('verified') + ' confirmed, ' + vcount('conflict') + ' differ from the official source, ' + vcount('outdated') + ' out of date, ' + vcount('unverified') + ' need a business owner to confirm.');
    for (const r of v.filter(r => r.status !== 'verified').slice(0, 12)) { need(40); p(r.status.toUpperCase() + ': ' + r.claim, { bold: true, size: 9.5 }); p((r.officialValue ? 'Official: ' + r.officialValue + '. ' : '') + r.note + ' ' + ((r.sources || []).find(s => s.official) || r.sources[0] || {}).url, { size: 8.5, color: GREY }); } }
  // Security
  if (pre.sb.security && pre.sb.security.checks) { h1('Security Checks (Passive)'); for (const k of pre.sb.security.checks) p((k.pass ? 'Pass' : 'Attention') + ': ' + k.name + (k.detail && !k.pass ? ' (' + k.detail + ')' : ''), { size: 9.5, color: k.pass ? INK : SEVC.high }); p('Passive checks only. Active testing needs written authorization.', { size: 8.5, color: GREY }); }
  // Proposals
  if (props.length) { h1('Proposed Content'); const st = s => props.filter(x => x.status === s).length; p(props.length + ' proposals: ' + st('approved') + ' approved, ' + st('rejected') + ' rejected, ' + st('proposed') + ' waiting for a decision. The full list is in the package.'); }
  h1('How To Read This');
  p('Every problem was found by a rule, an AI check or a persona, then re-checked in a different way before it counts (links and pages requested again, elements looked up again, AI findings given a second opinion). Problems that did not happen again are listed separately as not counted. A person approves each finding before it goes to the developers. Super Bot never certifies a site as ready for production; it gives the evidence for that decision.', { size: 9.5 });
  doc.end(); await done; return Buffer.concat(chunks);
}

async function toZip(run, fs_, pre, props) {
  const JSZip = require('jszip'), R = require('./agentsReport'), A = require('./auditReport');
  const zip = new JSZip(); let host = 'site'; try { host = new URL(run.start_url).host.replace(/[^a-z0-9.-]/gi, ''); } catch {}
  const base = 'Spotfix Super Bot ' + host + ' Run ' + run.id;
  zip.file('00 Read Me.txt', ['Spotfix Super Bot package, run ' + run.id, 'Website: ' + run.start_url, 'Created: ' + new Date().toISOString(), '',
    '01 Summary.pdf             One-page style summary for executives: verdict, roles, fix first, figures, security.',
    '02 Test Report.docx        Every problem in plain words with screenshot, meaning, why it matters, how to fix and full page addresses.',
    '03 Test Report.pptx        Presentation of the results.', '04 Findings.xlsx           All findings, pages down, not counted, checklist.',
    '05 QA Audit Workbook.xlsx  Independent QA audit structure (defect register, coverage, release gates).', '06 Findings.csv            For other tools (Jira, Azure DevOps, Excel).',
    '07 Proposed Content.csv    Content corrections, enrichments and suggestions with their approval status.', '08 Figures Checked.csv     Each figure checked on the web, with its verdict and sources.',
    '09 Everything.json         The complete results for systems.', 'Roles/                    One report per persona (Word).', 'Screenshots/              One picture per finding, named by its defect ID.', '',
    'Problems that did not happen again when re-checked are listed as not counted.'].join('\r\n'));
  const all = fs_.filter(f => f.state !== 'ignored');
  zip.file('01 Summary.pdf', await toPdf(run, pre, props));
  zip.file('02 Test Report.docx', Buffer.from(await R.toDocx(run, all, {})));
  zip.file('03 Test Report.pptx', Buffer.from(await R.toPptx(run, all, {})));
  zip.file('04 Findings.xlsx', Buffer.from(await R.toXlsx(run, all, {})));
  try { zip.file('05 QA Audit Workbook.xlsx', Buffer.from(await A.toAuditXlsx(run, fs_, null))); } catch (e) { zip.file('05 QA Audit Workbook (not created).txt', e.message); }
  zip.file('06 Findings.csv', toCsv(pre.findings));
  zip.file('07 Proposed Content.csv', proposalsCsv(props));
  zip.file('08 Figures Checked.csv', validationCsv(pre.sb.validation));
  zip.file('09 Everything.json', JSON.stringify(toJson(run, pre, props), null, 2));
  const custom = ((run.config || {}).superbot || {}).customPersonas;
  for (const r of pre.personas) { const pk = PL.byId(r.id, custom); if (!pk) continue; const mine = all.filter(f => PL.personasFor(f, [pk]).includes(pk.id)); if (!mine.length) continue;
    zip.file('Roles/' + pk.name.replace(/[^A-Za-z0-9 ]+/g, '') + ' Report.docx', Buffer.from(await R.toDocx(run, mine, { persona: pk.name }))); }
  for (const f of all) if (f.shot) zip.file('Screenshots/SB-' + f.fp.slice(0, 8) + ' ' + f.severity + '.jpg', f.shot);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

module.exports = { prepare, toCsv, proposalsCsv, validationCsv, toJson, toPdf, toZip, pdfText };
