'use strict';
// Independent QA audit workbook of one Spotfix Agents run, in the structure of an enterprise audit brief: a formula-driven dashboard,
// a master defect register with stable defect IDs and lifecycle fields, the page inventory, observed development maturity, the test
// execution register (passed, failed and blocked tests, not only defects), link, image, content, data-claim, bilingual, journey,
// coverage, blocker and release-gate registers, and a cycle-to-cycle comparison with the previous run.
// Honesty rules: nothing untested is marked passed; what the agents cannot establish says "Requires Verification" or "Not Tested";
// observed maturity is never presented as contractual completion; a production verdict is never given by the tool.
const ExcelJS = require('exceljs');
const crypto = require('crypto');
const E = require('./explain');

const SEVS = E.SEV, P = { critical: 'P0 Critical', high: 'P1 High', medium: 'P2 Medium', low: 'P3 Low' };
const STATUS = ['Open', 'Confirmed', 'Requires Verification', 'Requires Business Decision', 'Blocked', 'Assigned', 'In Progress', 'Vendor Claims Fixed', 'Ready for Retest', 'Retest Passed', 'Retest Failed', 'Reopened', 'Deferred', 'Accepted Risk', 'Closed'];
const DIM = { nav: 'Navigation and link integrity', visual: 'Visual, layout and responsive', content: 'Content, editorial and Arabic/English', links: 'Functional correctness and technical stability', seo: 'SEO and discoverability', a11y: 'Accessibility', perf: 'Performance', security: 'Security and privacy (passive)', business: 'Business workflows (persona tasks)', accuracy: 'Content accuracy (web validation)' };
// Weights from the audit brief, folded onto the dimensions the agents test. Data accuracy, information architecture, image relevance
// and journey completeness are judged by people; they are listed as not tested and the score is marked provisional.
const WEIGHT = { links: 17, nav: 12, content: 15, visual: 14, a11y: 4, perf: 3, seo: 0 };
const NOT_AUTOMATED = [
  ['Data and factual accuracy', 12, 'Numbers are extracted into 09 Data Verification but must be checked against official sources by a person.'],
  ['Information architecture', 8, 'Menu structure and pages outside the menu are listed in 10 Information Architecture; whether relationships are correct needs a person.'],
  ['Image relevance', 7, 'Images are inventoried and technically checked in 07 Image Audit; whether each image shows the right subject needs a person (or AI review with confirmation).'],
  ['Investor journey completeness', 8, 'Journeys are walked automatically in 20 Investor Journeys; whether each next step is meaningful needs a person.'],
];
const id8 = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 6).toUpperCase();
const clean = s => String(s == null ? '' : s).replace(/—/g, ', ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const fmt = d => d ? new Date(d).toISOString().slice(0, 10) : '';
const NA = 'Not Applicable', RV = 'Requires Verification', NT = 'Not Tested';

async function toAuditXlsx(run, findings, prev) {
  const X = E.prepare(run, findings, { state: 'all' }), ctx = X.ctx, s = run.summary || {}, cycle = 'Run #' + run.id;
  const wb = new ExcelJS.Workbook(); wb.creator = 'Spotfix Agents'; wb.created = new Date();
  const HEAD = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1220' } } };
  const sheet = (name, cols, opts = {}) => { const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] }); ws.columns = cols.map(c => Array.isArray(c) ? { header: c[0], width: c[1] } : { header: c, width: 18 });
    const r = ws.getRow(1); r.font = HEAD.font; r.fill = HEAD.fill; r.alignment = { vertical: 'middle', wrapText: true }; r.height = 32; ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } }; return ws; };
  const finish = ws => ws.eachRow((r, n) => { if (n > 1) r.alignment = { vertical: 'top', wrapText: true }; });
  const link = (cell, url) => { if (url && /^https?:/.test(url)) { cell.value = { text: url, hyperlink: url }; cell.font = { color: { argb: 'FF1F4E9E' }, underline: true }; } };
  const sevColor = (ws, col) => { const C = { 'P0 Critical': 'FFB42318', 'P1 High': 'FFC2410C', 'P2 Medium': 'FFA16207', 'P3 Low': 'FF475467' }; ws.eachRow((r, n) => { if (n > 1) { const c = r.getCell(col); if (C[c.value]) c.font = { bold: true, color: { argb: C[c.value] } }; } }); };
  const dropdown = (ws, col, list, rows) => { for (let i = 2; i <= rows + 1; i++) ws.getCell(i, col).dataValidation = { type: 'list', allowBlank: false, formulae: ['"' + list.join(',') + '"'] }; };
  const full = p => E.full(ctx, p), pname = p => E.pageName(ctx, p);
  const langOf = p => (/^\/ar(\/|$)/i.test(p) ? 'Arabic' : 'English');
  const pageId = p => 'P-' + id8('page|' + p);

  // ---------- defects: one record per distinct problem, with stable IDs and its occurrences ----------
  const real = X.real, groups = E.groupFindings(real, ctx);
  const defId = g => 'QA-' + id8(g.key.startsWith('one:') ? 'f|' + (g.members[0].f.fp || g.members[0].f.id) : 'g|' + g.key);
  const prevFps = new Set((prev && prev.findings || []).map(f => f.fp)), prevGroups = new Set((prev && prev.groupIds) || []);

  // ---------- 00 Read Me ----------
  const rm = wb.addWorksheet('00 Read Me'); rm.columns = [{ width: 30 }, { width: 120 }];
  [['Audit', 'Independent website quality assurance audit, automated baseline'], ['Website', run.start_url], ['Environment', ctx.devHost ? 'Development or staging (' + ctx.host + ')' : ctx.host], ['Audit cycle', cycle + (prev && prev.run ? ', compared with run #' + prev.run.id : ', baseline (no earlier run to compare)')], ['Audit date', fmt(run.finished_at || run.created_at)],
    ['Scope', (s.pages || 0) + ' pages discovered and tested by browser automation, ' + (s.languages || []).filter(l => l !== 'default').map(l => l.toUpperCase()).join(' and ') + ', screens: ' + (s.viewports || []).join(', ') + '. Browser engines: ' + ((s.browsers || ['chromium']).join(', ')) + '.'],
    ['Method', 'Playwright browser automation with axe-core, network and console capture, screenshots, link checking, page interaction (section menus, tabs, expandable items, forms with every submission blocked, search), investor journeys, content extraction and rule-based checks. Read-only: nothing on the website was changed or submitted.'],
    ['Verdict', X.health.verdict],
    ['Severity', 'P0 Critical: stops visitors or blocks a critical journey. P1 High: an important function, link or content is broken or missing. P2 Medium: a partial failure or noticeable defect. P3 Low: minor editorial, spacing or visual issue. Severity reflects visitor impact; remediation priority is a separate field.'],
    ['Defect status', STATUS.join(', ') + '. A vendor statement that something is fixed is not enough for closure: closure requires a retest (the next agent run).'],
    ['What this audit does not establish', NOT_AUTOMATED.map(x => x[0] + ': ' + x[2]).join(' ') + ' Real-device testing, end-to-end form submission, security testing beyond passive checks, load testing and business approval of content are outside the agents\' scope.'],
    ['Development progress', 'No approved requirements baseline was provided, so 04 Development Progress reports observed implementation maturity only, not contractual completion.'],
    ['Not counted as defects', X.noise.length + ' findings were set apart as not real problems (expected on a test site, valid, or not reliable); see 27 Blockers and Limitations.'],
    ['How to use', 'Start with 01 Executive Dashboard and 28 Release Readiness. Assign owners and dates in 24 Remediation Tracker. Each defect ID is stable across runs, so 25 Regression Testing shows what was fixed, what remains and what is new.']].forEach(r => rm.addRow(r));
  rm.getColumn(1).font = { bold: true }; rm.eachRow(r => r.alignment = { vertical: 'top', wrapText: true });

  // ---------- 01 Executive Dashboard (formulas filled after the registers exist) ----------
  const dash = wb.addWorksheet('01 Executive Dashboard'); dash.columns = [{ width: 46 }, { width: 22 }, { width: 70 }];

  // ---------- 02 Master Defect Register ----------
  const MD = sheet('02 Master Defect Register', [['Defect ID', 13], ['Audit cycle', 11], ['Discovery date', 12], ['Last tested date', 12], ['Page ID', 11], ['Page title', 30], ['Page URL', 46], ['Page category', 16], ['Page template', 22], ['Parent page', 30], ['Language', 10], ['Section name', 18], ['Component name', 18], ['DOM selector', 30], ['QA dimension', 24], ['Defect category', 20], ['Defect subcategory', 20], ['Defect title', 50], ['Detailed description', 60], ['Original content', 40], ['Expected behavior', 40], ['Actual behavior', 50], ['Reproduction steps', 50], ['Recommended correction', 50], ['Corrected content', 30], ['Severity', 12], ['Remediation priority', 12], ['Business impact', 40], ['Investor impact', 40], ['Reputational impact', 16], ['Affected investor journey', 18], ['Browser', 14], ['Device type', 14], ['Viewport', 22], ['Reproducibility', 16], ['HTTP status', 10], ['Console error', 30], ['Evidence type', 16], ['Embedded screenshot', 22], ['Original screenshot path', 22], ['Annotated screenshot path', 22], ['Supporting evidence path', 22], ['Verification source', 20], ['Source URL', 22], ['Confidence level', 12], ['Suspected root cause', 40], ['Root cause status', 14], ['Suggested responsible team', 22], ['Related defect IDs', 18], ['Number of affected occurrences', 12], ['Defect status', 18], ['Vendor response', 16], ['Assigned owner', 16], ['Target resolution date', 14], ['Actual resolution date', 14], ['Retest date', 12], ['Retest result', 12], ['Regression result', 14], ['Closure evidence', 16], ['MISA acceptance status', 16]]);
  const defRows = [];
  groups.forEach(g => {
    const m0 = g.members[0], f = m0.f, x = m0.x, r0 = x.rows[0] || {}, did = defId(g), pages = new Set(g.members.flatMap(m => (m.f.pages || [])));
    const steps = x.steps.map((t, i) => (i + 1) + '. ' + t).join('\n'), shot = g.members.find(m => m.f.shot);
    const sev = P[g.severity], prio = g.severity === 'critical' ? 'Immediate' : g.severity === 'high' ? 'High' : g.members.length >= 5 ? 'High (systemic)' : g.severity === 'medium' ? 'Medium' : 'Low';
    const isNew = !prevGroups.size ? 'Baseline' : prevGroups.has(did) ? 'Existing unresolved' : 'New';
    const row = MD.addRow([did, cycle, fmt(f.first_seen || run.created_at), fmt(run.finished_at || run.created_at), r0.path ? pageId(r0.path) : NA, r0.name || 'Whole website', r0.url || run.start_url, r0.path ? (r0.path.split('/').filter(Boolean)[1] || 'Home') : 'Site-wide', r0.path ? E.pageName(ctx, r0.path) && (r0.path.split('/').length > 3 ? '/' + r0.path.split('/').slice(1, -1).join('/') + '/*' : r0.path) : NA, r0.from || NA, x.langs || (r0.path ? langOf(r0.path) : 'All'),
      NA, x.element ? 'Element' : 'Page', f.selector || NA, DIM[f.lens] || f.lens, g.area, clean(f.rule), clean(g.head), clean(E.order ? g.what : g.what), (f.evidence && (f.evidence.text || f.evidence.word || f.evidence.linkText)) ? clean(f.evidence.text || f.evidence.word || f.evidence.linkText).slice(0, 300) : NA,
      clean(x.meaning || 'The page works and reads correctly.'), clean(g.members.length > 1 ? g.what + ' ' + g.members.length + ' occurrences.' : x.what), steps || NA, clean(g.fix || x.fix || RV), f.fix && /Change to:/.test(f.fix) ? clean(f.fix.replace(/^Change to:\s*/, '')) : NA, sev, prio,
      clean(g.why || x.why), clean(x.why || g.why), g.severity === 'critical' || f.rule === 'offensive-word' ? 'High' : g.severity === 'high' ? 'Medium' : 'Low', /journey/.test(f.rule) ? (f.evidence && f.evidence.journey && f.evidence.journey.id) || 'Yes' : NA, 'Chromium (Playwright)', /Phone|Tablet/.test(x.screens) ? 'Emulated mobile or tablet' : 'Desktop', x.screens || NA, f.occurrences > 1 || g.members.length > 1 ? 'Reproduced on several views' : 'Seen once', (f.evidence && f.evidence.status) || NA, f.rule === 'console-error' ? clean(f.detail).slice(0, 200) : NA,
      shot ? 'Screenshot' : /failed-request|broken-link|page-error/.test(f.rule) ? 'HTTP response' : 'DOM extraction', shot ? 'See 21 Screenshot Evidence' : NA, shot ? 'Stored in Spotfix (run #' + run.id + ')' : NA, NA, 'Spotfix run #' + run.id + ' findings', f.source === 'ai' ? 'AI review' : 'Automated check', NA, f.source === 'ai' ? Math.round((f.confidence || 0) * 100) + '%' : 'High (automated)',
      g.members.length > 1 ? clean(g.what) : RV, g.members.length > 1 ? 'Suspected (grouped)' : 'Not established', g.owner, NA, g.members.length + (pages.size > 1 ? ' (' + pages.size + ' page addresses)' : ''), f.state === 'ignored' ? 'Deferred' : 'Open', 'Pending', 'Pending', 'Pending', 'Pending', 'Pending', 'Pending', isNew, 'Pending', 'Pending']);
    link(row.getCell(7), r0.url || run.start_url);
    defRows.push({ did, g, shot: shot && shot.f.shot, row: row.number });
  });
  dropdown(MD, 51, STATUS, defRows.length); sevColor(MD, 26); finish(MD);

  // ---------- 03 Page Inventory and 04 Development Progress ----------
  const cov = s.coverage || {}, pathsAll = new Set([...(s.pagesTested || []), ...Object.keys(cov)]);
  const byPage = {}; for (const f of real) for (const p of (f.pages || [])) (byPage[p] = byPage[p] || []).push(f);
  const PI = sheet('03 Page Inventory', [['Page ID', 11], ['Page title', 34], ['URL', 52], ['Language', 10], ['Parent page', 46], ['Page depth', 8], ['Page category', 16], ['Page template', 26], ['Discovery source', 22], ['Loaded during test', 14], ['Views tested', 26], ['Defects on page', 10], ['Audit status', 14]]);
  const DP = sheet('04 Development Progress', [['Page ID', 11], ['Page title', 34], ['URL', 52], ['Observed maturity', 24], ['Why', 60], ['Critical or high defects', 12], ['All defects', 10], ['Note', 40]]);
  [...pathsAll].sort().forEach(p => { const c = cov[p], pi = (s.pageInfo || {})[p] || {}, fl = byPage[p] || [], loaded = c ? c.views.some(v => v.loaded) : null, seg = p.split('/').filter(Boolean);
    const nf = c && c.views.some(v => v.notFound), audit = !c ? NT : loaded || nf ? 'Audited' : 'Blocked';
    const r = PI.addRow([pageId(p), pname(p), full(p), langOf(p), pi.from ? full(pi.from) : (p === ctx.start ? 'Start address' : NA), seg.length, seg[1] || 'Home', seg.length >= 3 ? '/' + seg.slice(0, -1).join('/') + '/*' : p, pi.from ? (pi.nav ? 'Menu link' : pi.text === 'sitemap' ? 'Sitemap' : 'Page link') : (p === ctx.start ? 'Start address' : langOf(p) === 'Arabic' ? 'Language version' : 'Discovered'), loaded == null ? NT : loaded ? 'Yes' : 'No', c ? c.views.map(v => v.vp + (v.lang ? ' ' + v.lang.toUpperCase() : '') + (v.loaded ? '' : ' (' + (v.blocked || 'failed') + ')')).join(', ') : NT, fl.length, audit]);
    link(r.getCell(3), full(p));
    const ph = fl.some(f => /placeholder/.test(f.rule)), broken = fl.some(f => (f.rule === 'page-error' || f.rule === 'missing-translation')), hi = fl.filter(f => f.severity === 'critical' || f.severity === 'high').length;
    const mat = audit === NT ? 'Not tested' : nf && !loaded ? 'Broken' : audit === 'Blocked' || broken ? (broken ? 'Broken' : 'Blocked') : ph ? 'Placeholder' : fl.length ? 'Implemented with defects' : 'Complete (automated checks)';
    const why = mat === 'Broken' ? 'The page did not open or answered with an error.' : mat === 'Blocked' ? 'The page could not be loaded during the test.' : mat === 'Placeholder' ? 'Placeholder pictures or text are shown.' : mat === 'Not tested' ? 'Discovered but not opened by the agents.' : fl.length ? fl.length + ' defects found by the automated checks.' : 'All automated checks passed on the views tested.';
    const r2 = DP.addRow([pageId(p), pname(p), full(p), mat, why, hi, fl.length, 'Observed maturity, not contractual completion. ' + (mat.startsWith('Complete') ? 'Content approval and data accuracy still require verification.' : '')]); link(r2.getCell(3), full(p)); });
  finish(PI); finish(DP);

  // ---------- 05 Test Execution Register ----------
  const TE = sheet('05 Test Execution Register', [['Test ID', 12], ['Page URL', 50], ['Language', 10], ['QA dimension', 30], ['Test', 50], ['Views run', 9], ['Passed', 8], ['Failed', 8], ['Blocked', 8], ['Status', 12], ['Notes', 50]]);
  for (const [p, c] of Object.entries(cov)) for (const [l, d] of Object.entries(c.dims)) { const st = d.fail ? 'Failed' : d.pass ? 'Passed' : d.blocked ? 'Blocked' : NT;
    const r = TE.addRow(['T-' + id8('t|' + p + '|' + l), full(p), langOf(p), DIM[l] || l, 'All automated ' + (DIM[l] || l).toLowerCase() + ' checks on this page', d.run, d.pass, d.fail, d.blocked, st, d.blocked && !d.run ? 'The page did not load in any view.' : '']); link(r.getCell(2), full(p)); }
  for (const t of s.interactions || []) { const r = TE.addRow(['T-' + id8('i|' + t.page + '|' + t.test), full(t.page), langOf(t.page), t.kind, t.test, 1, t.status === 'Passed' ? 1 : 0, t.status === 'Failed' ? 1 : 0, 0, t.status, t.why || '']); link(r.getCell(2), full(t.page)); }
  TE.eachRow((r, n) => { if (n > 1) { const c = r.getCell(10); c.font = { bold: true, color: { argb: c.value === 'Passed' ? 'FF17643A' : c.value === 'Failed' ? 'FFB42318' : 'FF475467' } }; } }); finish(TE);

  // ---------- 06 Link Audit ----------
  const LA = sheet('06 Link Audit', [['Link ID', 11], ['Source page', 46], ['Link label', 34], ['Link type', 12], ['Destination', 56], ['HTTP status', 12], ['Functional status', 16], ['Defect ID', 13]]);
  const linkDef = {}; for (const d of defRows) for (const m of d.g.members) if (m.f.evidence && m.f.evidence.href) linkDef[m.f.evidence.href] = d.did;
  for (const l of s.links || []) { const st = l.status; const ok = typeof st === 'number' ? st < 400 : st === 'Not tested' ? null : false;
    const r = LA.addRow(['L-' + id8('l|' + l.href), (l.from || []).map(full).join('\n'), clean(l.text) || '(no text)', l.external ? 'External' : 'Internal', l.href, st, ok == null ? NT : ok ? 'Working' : 'Broken', linkDef[l.href] || (ok === false ? 'See link findings' : NA)]); link(r.getCell(5), l.href); }
  if (!(s.links || []).length) LA.addRow([NA, NA, 'Link inventory is recorded from this version of the agents onward.', NA, NA, NA, NT, NA]);
  finish(LA);

  // ---------- 07 Image Audit ----------
  const IA = sheet('07 Image Audit', [['Image ID', 11], ['Page URL', 46], ['Page section', 24], ['Image source URL', 56], ['Image type', 12], ['Intrinsic size', 12], ['Rendered size', 12], ['Alternative text', 30], ['Loading status', 12], ['Technical findings', 36], ['Contextual relevance', 20], ['Duplicate usage', 12]]);
  const imgFind = {}; for (const f of real) { const src = f.evidence && f.evidence.src; if (src) (imgFind[String(src).split('?')[0]] = imgFind[String(src).split('?')[0]] || []).push(f.x.head); }
  const srcCount = {}; for (const im of s.images || []) { const k = im.src.split('?')[0]; srcCount[k] = (srcCount[k] || 0) + 1; }
  for (const im of s.images || []) { const k = im.src.split('?')[0], tech = []; if (im.loaded === false) tech.push('Did not load'); if (im.alt == null && !im.background) tech.push('No alt attribute'); if (im.nw && im.rw && im.nw < im.rw * 0.7) tech.push('Smaller than shown (may look blurry)'); (imgFind[k] || []).forEach(h => tech.push(h));
    const r = IA.addRow(['I-' + id8('i|' + im.page + '|' + k), full(im.page), clean(im.section) || NA, im.src, im.background ? 'CSS background' : 'Image', im.nw ? im.nw + ' x ' + im.nh : NA, im.rw + ' x ' + im.rh, im.alt == null ? (im.background ? NA : 'Missing') : im.alt === '' ? '(decorative, empty)' : clean(im.alt), im.loaded == null ? NA : im.loaded ? 'Loaded' : 'Failed', tech.join('; ') || 'No technical issue found', RV, srcCount[k] > 1 ? srcCount[k] + ' uses' : 'Unique']); link(r.getCell(2), full(im.page)); }
  if (!(s.images || []).length) IA.addRow([NA, NA, NA, 'Image inventory is recorded from this version of the agents onward.', NA, NA, NA, NA, NT, NA, RV, NA]);
  finish(IA);

  // ---------- registers by area, all from the same defects ----------
  const areaSheet = (name, pred, extra) => { const ws = sheet(name, [['Defect ID', 13], ['Severity', 12], ['Problem', 50], ['What it means', 50], ['Problem found', 60], ['Page', 30], ['Full address', 50], ['Screens', 20], ['Languages', 12], ['Recommended correction', 50], ['Who fixes it', 22], ['Status', 14]]);
    for (const d of defRows) { const g = d.g; if (!g.members.some(m => pred(m.f))) continue; const x = g.members[0].x, r0 = x.rows[0] || {};
      const r = ws.addRow([d.did, P[g.severity], clean(g.head), clean(x.meaning), clean(g.members.length > 1 ? g.what : x.what), r0.name || 'Whole website', r0.url || run.start_url, x.screens || NA, x.langs || NA, clean(g.fix), g.owner, 'Open']); link(r.getCell(7), r0.url || run.start_url); }
    if (ws.rowCount === 1) ws.addRow([NA, NA, extra || 'No defects found in this area by the automated checks.', NA, NA, NA, NA, NA, NA, NA, NA, NA]);
    sevColor(ws, 2); finish(ws); return ws; };
  areaSheet('08 Content and Editorial', f => f.lens === 'content' && !/translation|untranslated|wrong-script|rtl|ar-/.test(f.rule));
  // 09 Data Verification
  const DV = sheet('09 Data Verification', [['Claim ID', 11], ['Page URL', 46], ['Section', 24], ['Exact published claim', 70], ['Published value', 18], ['Language', 10], ['Verification result', 22], ['Notes', 50]]);
  const conflictPages = new Set(); for (const f of real) if (f.rule === 'claim-conflict') for (const c of (f.evidence && f.evidence.claims) || []) conflictPages.add(c.page + '|' + c.value);
  for (const c of s.claims || []) { const inc = conflictPages.has(c.page + '|' + c.value); const r = DV.addRow(['C-' + id8('c|' + c.page + '|' + c.value + '|' + c.text.slice(0, 40)), full(c.page), clean(c.section) || NA, clean(c.text), c.value, langOf(c.page), inc ? 'Internally inconsistent' : RV, inc ? 'Another page gives a different figure for the same statement (see the claim-conflict defect).' : 'Check the figure, its period and source against the official publication.']); link(r.getCell(2), full(c.page)); }
  if (!(s.claims || []).length) DV.addRow([NA, NA, NA, 'Numeric claims are extracted from this version of the agents onward.', NA, NA, NT, NA]);
  finish(DV);
  // 10 Information Architecture
  const IAr = sheet('10 Information Architecture', [['Menu', 18], ['Menu item', 30], ['Link', 36], ['Destination', 60], ['Observation', 50]]);
  for (const [lg, tree] of Object.entries(s.menu || {})) { if (lg.startsWith('mobile:')) continue; for (const n of tree || []) { IAr.addRow(['Main (' + lg.toUpperCase() + ')', n.label, '', n.href && !/#$/.test(n.href) ? n.href : (n.children || []).length ? '(opens a dropdown)' : 'No address', (n.children || []).length ? (n.children || []).length + ' links' : '']); for (const ch of n.children || []) IAr.addRow(['Main (' + lg.toUpperCase() + ')', n.label, ch.label, ch.href && !/#$/.test(ch.href) ? ch.href : 'No address', ch.href && !/#$/.test(ch.href) ? '' : 'Menu link without a real address']); } }
  const inMenu = new Set(); for (const [lg, tree] of Object.entries(s.menu || {})) if (!lg.startsWith('mobile:')) for (const n of tree || []) { if (n.href) try { inMenu.add(new URL(n.href).pathname.replace(/\/$/, '')); } catch {} for (const ch of n.children || []) if (ch.href) try { inMenu.add(new URL(ch.href).pathname.replace(/\/$/, '')); } catch {} }
  for (const p of [...pathsAll].filter(p => !inMenu.has(p) && !/^\/(en|ar)?$/.test(p)).slice(0, 300)) IAr.addRow(['Not in the menu', pname(p), '', full(p), 'Reached only through page links or the sitemap. Check whether it should be in the navigation.']);
  finish(IAr);
  areaSheet('11 Functional Testing', f => ['tab-broken', 'accordion-broken', 'form-no-validation', 'form-email-validation', 'search-broken', 'search-empty-state', 'console-error', 'failed-request', 'video-broken'].includes(f.rule));
  areaSheet('12 Navigation and Scrolling', f => f.lens === 'nav');
  areaSheet('13 Visual and Layout QA', f => f.lens === 'visual');
  areaSheet('14 Responsive QA', f => (f.viewports || []).some(v => /Phone|Tablet|Small/.test(v)));
  // 15 Arabic and English: pairing register plus defects
  const BL = sheet('15 Arabic and English QA', [['English page', 50], ['Arabic page', 50], ['English loaded', 12], ['Arabic loaded', 12], ['Pairing status', 22], ['Bilingual defects', 12]]);
  const en = [...pathsAll].filter(p => !/^\/ar(\/|$)/i.test(p));
  for (const p of en) { const a = p.replace(/^\/en(?=\/|$)/i, '/ar'); if (a === p) continue; const ce = cov[p], ca = cov[a]; const le = ce ? ce.views.some(v => v.loaded) : null, la = ca ? ca.views.some(v => v.loaded) : null;
    const nd = (byPage[a] || []).filter(f => f.lens === 'content').length;
    const r = BL.addRow([full(p), full(a), le == null ? NT : le ? 'Yes' : 'No', la == null ? NT : la ? 'Yes' : 'No', la == null ? 'Arabic version not tested' : la ? (nd ? 'Paired, with defects' : 'Paired') : 'Arabic version broken', nd]); link(r.getCell(1), full(p)); link(r.getCell(2), full(a)); }
  finish(BL);
  areaSheet('16 Accessibility', f => f.lens === 'a11y', 'No automated accessibility defects. Manual checks (screen reader, keyboard-only journeys, zoom) are not covered by the agents.');
  areaSheet('17 Performance', f => f.lens === 'perf');
  areaSheet('18 Console and Network', f => ['console-error', 'failed-request', 'mixed-content', 'https-redirect'].includes(f.rule));
  areaSheet('19 SEO and Discoverability', f => f.lens === 'seo');
  // 20 Investor Journeys
  const JR = sheet('20 Investor Journeys', [['Journey ID', 10], ['Persona', 30], ['Objective', 40], ['Completion status', 22], ['Steps completed', 10], ['Steps', 90], ['Failed at', 40]]);
  for (const j of s.journeys || []) { const done = j.steps.filter(x => x.status === 'Passed').length, bad = j.steps.find(x => x.status !== 'Passed');
    JR.addRow([j.id, j.persona, j.objective, j.status, done + ' of ' + j.steps.length, j.steps.map((x, i) => (i + 1) + '. ' + x.want + ': ' + x.status + (x.link ? ' via "' + x.link + '"' : '') + (x.url ? ' → ' + x.url : '') + (x.http && x.status !== 'Passed' ? ' (' + x.http + ')' : '')).join('\n'), bad ? bad.want + (bad.note ? ': ' + bad.note : '') : NA]); }
  if (!(s.journeys || []).length) JR.addRow([NA, NA, 'Investor journeys are walked from this version of the agents onward.', NT, NA, NA, NA]);
  finish(JR);
  // 21 Screenshot Evidence (embedded thumbnails)
  const SE = sheet('21 Screenshot Evidence', [['Defect ID', 13], ['Page URL', 46], ['Problem', 46], ['Screenshot', 44], ['Browser', 14], ['Viewport', 20], ['Run date', 12]]);
  let shots = 0;
  for (const d of defRows) { if (!d.shot || shots >= 120) continue; const x = d.g.members[0].x, r0 = x.rows[0] || {}; const r = SE.addRow([d.did, r0.url || run.start_url, clean(d.g.head), '', 'Chromium', x.screens || NA, fmt(run.finished_at || run.created_at)]); r.height = 150; link(r.getCell(2), r0.url || run.start_url);
    try { const img = wb.addImage({ buffer: Buffer.from(d.shot), extension: 'jpeg' }); SE.addImage(img, { tl: { col: 3, row: r.number - 1 }, ext: { width: 300, height: 195 } }); shots++; } catch {} }
  if (!shots) SE.addRow([NA, NA, 'No screenshots in this run.', NA, NA, NA, NA]);
  finish(SE);
  // 22 Defect Occurrences
  const OC = sheet('22 Defect Occurrences', [['Defect ID', 13], ['Occurrence', 50], ['Page', 30], ['Full address', 52], ['How visitors reach it', 46], ['Screens', 22], ['Languages', 12]]);
  for (const d of defRows) for (const m of d.g.members) for (const r0 of m.x.rows.slice(0, 40)) { const r = OC.addRow([d.did, clean(m.f.title), r0.name, r0.url, clean(r0.from), m.x.screens || NA, m.x.langs || NA]); link(r.getCell(4), r0.url); }
  finish(OC);
  // 23 Systemic Root Causes
  const RC = sheet('23 Systemic Root Causes', [['Defect ID', 13], ['Systemic issue', 50], ['Occurrences', 10], ['Pages affected', 10], ['Suspected root cause', 60], ['Root cause status', 18], ['Responsible team', 22]]);
  for (const d of defRows) { const g = d.g, pg = new Set(g.members.flatMap(m => m.f.pages || [])); if (g.members.length < 2 && pg.size < 3) continue;
    RC.addRow([d.did, clean(g.head), g.members.length, pg.size, clean(g.what), 'Suspected, not confirmed', g.owner]); }
  if (RC.rowCount === 1) RC.addRow([NA, 'No issue repeats across pages in this run.', 0, 0, NA, NA, NA]);
  finish(RC);
  // 24 Remediation Tracker
  const RT = sheet('24 Remediation Tracker', [['Defect ID', 13], ['Problem', 50], ['Severity', 12], ['Remediation priority', 16], ['Responsible team', 22], ['Assigned owner', 18], ['Target date', 12], ['Vendor response', 22], ['Status', 18], ['Retest result', 14]]);
  defRows.forEach(d => RT.addRow([d.did, clean(d.g.head), P[d.g.severity], d.g.severity === 'critical' ? 'Immediate' : d.g.severity === 'high' ? 'High' : 'Medium', d.g.owner, 'Pending', 'Pending', 'Pending', 'Open', 'Pending']));
  dropdown(RT, 9, STATUS, defRows.length); sevColor(RT, 3); finish(RT);
  // 25 Regression Testing: compare with the previous run of the same website
  const RG = sheet('25 Regression Testing', [['Defect ID', 13], ['Problem', 50], ['Change since previous run', 26], ['Note', 60]]);
  if (prev && prev.run) { const cur = new Set(defRows.map(d => d.did)), testedNow = new Set(Object.entries(cov).filter(([p, c]) => c.views.some(v => v.loaded)).map(([p]) => p));
    defRows.forEach(d => RG.addRow([d.did, clean(d.g.head), prevGroups.has(d.did) ? 'Existing unresolved' : 'New defect', prevGroups.has(d.did) ? 'Also found in run #' + prev.run.id + '.' : 'Not found in run #' + prev.run.id + '.']));
    for (const pg of prev.groups || []) if (!cur.has(pg.id)) { const retested = (pg.pages || []).some(p => testedNow.has(p)) || !(pg.pages || []).length; RG.addRow([pg.id, clean(pg.head), retested ? 'Fixed (not found on retest)' : 'Not retested', retested ? 'Present in run #' + prev.run.id + ', not found in this run on pages that loaded.' : 'Its pages did not load in this run, so it cannot be called fixed.']); } }
  else RG.addRow([NA, 'This is the baseline run: no earlier run of this website to compare with.', 'Baseline', 'The next run will show new, existing and fixed defects by defect ID.']);
  finish(RG);
  // 26 Audit Coverage
  const AC = sheet('26 Audit Coverage', [['QA dimension', 40], ['Page views run', 12], ['Passed', 10], ['Failed', 10], ['Blocked', 10], ['Pass rate', 10], ['Coverage', 10], ['Weight in score', 12], ['Notes', 60]]);
  const dimTot = {}; for (const c of Object.values(cov)) for (const [l, d] of Object.entries(c.dims)) { const t = dimTot[l] = dimTot[l] || { run: 0, pass: 0, fail: 0, blocked: 0 }; t.run += d.run; t.pass += d.pass; t.fail += d.fail; t.blocked += d.blocked; }
  const firstCov = 2; let rowsCov = 0;
  for (const [l, t] of Object.entries(dimTot)) { const r = AC.addRow([DIM[l] || l, t.run, t.pass, t.fail, t.blocked, null, null, WEIGHT[l] || 0, 'Pass rate = passed / (passed + failed). Coverage = run / (run + blocked).']); r.getCell(6).value = { formula: 'IF(C' + r.number + '+D' + r.number + '=0,"Not Tested",C' + r.number + '/(C' + r.number + '+D' + r.number + '))' }; r.getCell(7).value = { formula: 'IF(B' + r.number + '+E' + r.number + '=0,0,B' + r.number + '/(B' + r.number + '+E' + r.number + '))' }; r.getCell(6).numFmt = '0%'; r.getCell(7).numFmt = '0%'; rowsCov++; }
  const lastCov = firstCov + rowsCov - 1;
  for (const [n, w, why] of NOT_AUTOMATED) AC.addRow([n, 0, 0, 0, 0, 'Not Tested', 0, w, why]);
  const itPass = (s.interactions || []).filter(t => t.status === 'Passed').length, itFail = (s.interactions || []).filter(t => t.status === 'Failed').length;
  const ri = AC.addRow(['Interaction tests (section menus, tabs, expandable items, forms, search)', itPass + itFail, itPass, itFail, 0, null, null, 0, 'Counted inside the dimensions above for the score.']); ri.getCell(6).value = { formula: 'IF(C' + ri.number + '+D' + ri.number + '=0,"Not Tested",C' + ri.number + '/(C' + ri.number + '+D' + ri.number + '))' }; ri.getCell(6).numFmt = '0%'; ri.getCell(7).value = itPass + itFail ? 1 : 0; ri.getCell(7).numFmt = '0%';
  finish(AC);
  // 27 Blockers and Limitations
  const BK = sheet('27 Blockers and Limitations', [['Type', 22], ['Item', 60], ['Reason', 70]]);
  for (const [p, c] of Object.entries(cov)) if (!c.views.some(v => v.loaded || v.notFound)) BK.addRow(['Blocked page', full(p), 'Did not load in any view: ' + [...new Set(c.views.map(v => v.blocked || 'failed'))].join(', ')]);
  for (const j of s.journeys || []) if (j.status !== 'Completed') BK.addRow(['Journey ' + j.status, j.id + ' ' + j.objective, (j.steps.find(x => x.status !== 'Passed') || {}).note || 'See 20 Investor Journeys']);
  for (const f of X.noise) BK.addRow(['Not counted as a defect', clean(f.x.head) + ' (' + ((f.x.rows[0] || {}).url || '') + ')', clean(f.noise)]);
  for (const [n, , why] of NOT_AUTOMATED) BK.addRow(['Not tested by automation', n, why]);
  [['Real devices', 'Screens are emulated in desktop browsers; physical phones and tablets were not used.'], ['End-to-end form submission', 'Forms were tested with every submission blocked; whether submissions arrive and are processed was not tested.'], ['Security', 'Only passive checks (https, mixed content); no penetration or vulnerability testing.'], ['Load', 'No load or stress testing.'], ['Content approval', 'Whether content is approved by its business owner cannot be established by a tool.'], ['Cross-browser', (s.browsers || ['chromium']).length > 1 ? 'Engines used: ' + s.browsers.join(', ') : 'Only Chromium was used in this run; Firefox and Safari (WebKit) were not.']].forEach(x => BK.addRow(['Outside the agents\' scope'].concat(x)));
  finish(BK);
  // 28 Release Readiness
  const RR = sheet('28 Release Readiness', [['Release gate', 60], ['Result', 16], ['Evidence', 70]]);
  const cnt = sev => groups.filter(g => g.severity === sev).length, jBroken = (s.journeys || []).filter(j => j.status === 'Broken').length, jDone = (s.journeys || []).filter(j => j.status === 'Completed').length;
  const covAll = Object.values(dimTot).reduce((a, t) => a + t.run, 0) / Math.max(1, Object.values(dimTot).reduce((a, t) => a + t.run + t.blocked, 0));
  const gates = [
    ['No unresolved P0 defects', cnt('critical') ? 'Fail' : 'Pass', cnt('critical') + ' P0 defects open.'],
    ['No unresolved P1 defects affecting critical journeys', jBroken ? 'Fail' : cnt('high') ? 'Requires Verification' : 'Pass', cnt('high') + ' P1 defects open; ' + jBroken + ' journeys broken.'],
    ['Critical investor journeys completed', !(s.journeys || []).length ? 'Not Tested' : jBroken ? 'Fail' : jDone === (s.journeys || []).length ? 'Pass' : 'Requires Verification', jDone + ' of ' + (s.journeys || []).length + ' journeys completed automatically.'],
    ['Critical links and calls to action working', real.some(f => /menu-link-broken|journey-broken/.test(f.rule)) ? 'Fail' : real.some(f => f.rule === 'broken-link') ? 'Requires Verification' : 'Pass', real.filter(f => /broken-link|menu-link-broken/.test(f.rule)).length + ' broken link findings.'],
    ['Material numerical claims verified', 'Not Tested', (s.claims || []).length + ' claims extracted; verification against sources needs a person.'],
    ['No major navigation failures', real.some(f => f.lens === 'nav' && (f.severity === 'critical' || f.severity === 'high')) ? 'Fail' : 'Pass', real.filter(f => f.lens === 'nav' && (f.severity === 'critical' || f.severity === 'high')).length + ' critical or high navigation findings.'],
    ['No major mobile usability failures', real.some(f => (f.viewports || []).some(v => /Phone/.test(v)) && (f.severity === 'critical' || f.severity === 'high')) ? 'Fail' : 'Pass', 'Based on emulated phone screens.'],
    ['No major bilingual failures', real.some(f => /missing-translation|rtl-align|ar-broken/.test(f.rule)) ? 'Fail' : real.some(f => /untranslated/.test(f.rule)) ? 'Requires Verification' : 'Pass', real.filter(f => /translation|untranslated|rtl|ar-/.test(f.rule)).length + ' bilingual findings.'],
    ['No critical accessibility blockers', real.some(f => f.lens === 'a11y' && f.severity === 'critical') ? 'Fail' : 'Pass', 'Automated checks only; manual accessibility review not done.'],
    ['Server stable during the test', X.health.unstable || real.some(f => f.rule === 'server-unstable') ? 'Fail' : 'Pass', X.health.unstable ? X.health.down.length + ' page addresses did not open.' : real.some(f => f.rule === 'server-unstable') ? 'Some pages only opened on a second try.' : 'All pages opened.'],
    ['Required audit coverage achieved', covAll >= 0.95 ? 'Pass' : 'Fail', Math.round(covAll * 100) + '% of page views ran; dimensions judged by people are not covered.'],
    ['Known limitations documented', 'Pass', 'See 27 Blockers and Limitations.'],
    ['Business-owner approvals obtained', 'Not Tested', 'Outside the tool: needs MISA business owners.'],
  ];
  gates.forEach(g => RR.addRow(g));
  const fails = gates.filter(g => g[1] === 'Fail').length, verdict = fails ? 'Not Ready' : gates.some(g => g[1] === 'Requires Verification') ? 'Conditionally Ready' : 'Ready for Business UAT';
  RR.addRow([]); const vr = RR.addRow(['Release readiness verdict', verdict, fails + ' gates failed. ' + (verdict !== 'Not Ready' ? 'Production readiness can only be confirmed after business UAT, data verification and approvals.' : 'Fix the failed gates and run the agents again.')]); vr.font = { bold: true };
  RR.eachRow((r, n) => { if (n > 1) { const c = r.getCell(2); c.font = { bold: true, color: { argb: c.value === 'Pass' ? 'FF17643A' : c.value === 'Fail' ? 'FFB42318' : 'FFA16207' } }; } }); finish(RR);

  // ---------- 01 Executive Dashboard: formulas over the registers ----------
  const D = (label, formula, note, fmtNum) => { const r = dash.addRow([label, { formula }, note || '']); if (fmtNum) r.getCell(2).numFmt = fmtNum; return r; };
  dash.addRow(['Independent QA Audit: ' + ctx.host + ' (' + cycle + ')']).font = { bold: true, size: 14 }; dash.addRow(['Verdict', verdict, clean(X.health.verdict)]).font = { bold: true };
  dash.addRow([]); dash.addRow(['Footprint and coverage']).font = { bold: true };
  D('Total discovered page addresses', "COUNTA('03 Page Inventory'!A:A)-1");
  D('Pages audited (opened, or answered not found)', "COUNTIF('03 Page Inventory'!M:M,\"Audited\")");
  D('Pages blocked', "COUNTIF('03 Page Inventory'!M:M,\"Blocked\")");
  D('Audit coverage (page views run)', "IFERROR(SUM('26 Audit Coverage'!B" + firstCov + ":B" + lastCov + ")/(SUM('26 Audit Coverage'!B" + firstCov + ":B" + lastCov + ")+SUM('26 Audit Coverage'!E" + firstCov + ":E" + lastCov + ")),0)", 'Page views that loaded, out of all attempted.', '0%');
  dash.addRow([]); dash.addRow(['Tests']).font = { bold: true };
  D('Tests executed', "SUM('05 Test Execution Register'!F:F)"); D('Passed', "SUM('05 Test Execution Register'!G:G)"); D('Failed', "SUM('05 Test Execution Register'!H:H)"); D('Blocked', "SUM('05 Test Execution Register'!I:I)");
  dash.addRow([]); dash.addRow(['Defects']).font = { bold: true };
  D('Confirmed defects (distinct problems)', "COUNTA('02 Master Defect Register'!A:A)-1"); for (const sv of SEVS) D(P[sv], "COUNTIF('02 Master Defect Register'!Z:Z,\"" + P[sv] + "\")");
  D('Defect occurrences', "COUNTA('22 Defect Occurrences'!A:A)-1"); D('Not counted as defects (set apart with reason)', "COUNTIF('27 Blockers and Limitations'!A:A,\"Not counted as a defect\")");
  for (const l of Object.keys(DIM)) D('Defects: ' + DIM[l], "COUNTIF('02 Master Defect Register'!O:O,\"" + DIM[l] + "\")");
  dash.addRow([]); dash.addRow(['Journeys and claims']).font = { bold: true };
  D('Investor journeys completed', "COUNTIF('20 Investor Journeys'!D:D,\"Completed\")&\" of \"&(COUNTA('20 Investor Journeys'!A:A)-1)");
  D('Numeric claims awaiting verification', "COUNTIF('09 Data Verification'!G:G,\"Requires Verification\")"); D('Claims internally inconsistent', "COUNTIF('09 Data Verification'!G:G,\"Internally inconsistent\")");
  dash.addRow([]); dash.addRow(['Quality score (provisional)']).font = { bold: true };
  const parts = Object.keys(dimTot).map(l => { const rr = firstCov + Object.keys(dimTot).indexOf(l); return "IF(ISNUMBER('26 Audit Coverage'!F" + rr + "),'26 Audit Coverage'!F" + rr + "*'26 Audit Coverage'!H" + rr + ",0)"; });
  const wsum = Object.keys(dimTot).map(l => { const rr = firstCov + Object.keys(dimTot).indexOf(l); return "IF(ISNUMBER('26 Audit Coverage'!F" + rr + "),'26 Audit Coverage'!H" + rr + ",0)"; });
  D('Score over automated dimensions', parts.length ? 'IFERROR((' + parts.join('+') + ')/(' + wsum.join('+') + '),0)' : '0', 'Weighted pass rate. Provisional: data accuracy, information architecture, image relevance and journey completeness (35% of the brief\'s weight) need people and are not included.', '0%');
  dash.getColumn(1).font = { bold: false }; dash.eachRow(r => r.alignment = { vertical: 'top', wrapText: true });

  return wb.xlsx.writeBuffer();
}

// Defect IDs and pages of an earlier run, for the regression comparison.
function defectIndex(run, findings) {
  const X = E.prepare(run, findings, { state: 'all' }), groups = E.groupFindings(X.real, X.ctx);
  return groups.map(g => ({ id: 'QA-' + id8(g.key.startsWith('one:') ? 'f|' + (g.members[0].f.fp || g.members[0].f.id) : 'g|' + g.key), head: g.head, pages: [...new Set(g.members.flatMap(m => m.f.pages || []))] }));
}
module.exports = { toAuditXlsx, defectIndex };
