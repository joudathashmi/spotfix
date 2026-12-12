'use strict';
// Independent QA audit workbook of one Spotfix Agents run, in the structure of an enterprise audit brief: a formula-driven dashboard,
// a master defect register with stable defect IDs and lifecycle fields, the page inventory, observed development maturity, the test
// execution register (passed, failed and blocked tests, not only defects), link, image, content, data-claim, bilingual, journey,
// coverage, blocker and release-gate registers, and a cycle-to-cycle comparison with the previous run.
// Honesty rules: nothing untested is marked passed; what the agents cannot establish says "Requires Verification" or "Not Tested";
// observed maturity is never presented as contractual completion; a production verdict is never given by the tool.
// In English or in Arabic (right to left): the dashboard formulas count the same words the registers are written in.
const ExcelJS = require('exceljs');
const crypto = require('crypto');
const E = require('./explain');
const RL = require('./reportLang');

const SEVS = E.SEV, P_EN = { critical: 'P0 Critical', high: 'P1 High', medium: 'P2 Medium', low: 'P3 Low' };
const STATUS = ['Open', 'Confirmed', 'Requires Verification', 'Requires Business Decision', 'Blocked', 'Assigned', 'In Progress', 'Vendor Claims Fixed', 'Ready for Retest', 'Retest Passed', 'Retest Failed', 'Reopened', 'Deferred', 'Accepted Risk', 'Closed'];
const DIM = { nav: 'Navigation and link integrity', visual: 'Visual, layout and responsive', content: 'Content, editorial and Arabic/English', links: 'Functional correctness and technical stability', seo: 'SEO and discoverability', a11y: 'Accessibility', perf: 'Performance', security: 'Security and privacy (passive)', business: 'Business workflows (persona tasks)', accuracy: 'Content accuracy (web validation)' };
// Weights from the audit brief, folded onto the dimensions the agents test. Data accuracy, information architecture, image relevance
// and journey completeness are judged by people; they are listed as not tested and the score is marked provisional.
const WEIGHT = { links: 17, nav: 12, content: 15, visual: 14, a11y: 4, perf: 3, seo: 0 };
const NOT_AUTOMATED = [
  ['Data and factual accuracy', 12, 'Numbers are extracted into 09 Data Verification but must be checked against official sources by a person.'],
  ['Information architecture', 8, 'Menu structure and pages outside the menu are listed in 10 Information Architecture; whether relationships are correct needs a person.'],
  ['Image relevance', 7, 'Images are inventoried and technically checked in 07 Image Audit; whether each image shows the right subject needs a person (or AI review with confirmation).'],
  ['User journey completeness', 8, 'Journeys are walked automatically in 20 User Journeys; whether each next step is meaningful needs a person.'],
];
const id8 = s => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 6).toUpperCase();
const clean = s => String(s == null ? '' : s).replace(/—/g, ', ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const fmt = d => d ? new Date(d).toISOString().slice(0, 10) : '';

async function toAuditXlsx(run, findings, prev, lang) {
  const L = RL.make(lang), t = L.t, ar = L.ar;
  const X = E.prepare(run, findings, { state: 'all' }, ar ? 'ar' : ''), ctx = X.ctx, s = run.summary || {}, cycle = t('Run #{id}', { id: run.id });
  const NA = t('Not Applicable'), RV = t('Requires Verification'), NT = t('Not Tested'), PENDING = t('Pending');
  const P = {}; for (const k of SEVS) P[k] = t(P_EN[k]);
  const ST = STATUS.map(x => t(x)), D = k => t(DIM[k] || k), SN = n => L.sheet(n), REF = n => "'" + SN(n) + "'";
  const wb = new ExcelJS.Workbook(); wb.creator = 'Spotfix Agents'; wb.created = new Date();
  const HEAD = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1220' } } };
  const sheet = (name, cols, opts = {}) => { const ws = wb.addWorksheet(SN(name), { views: [{ state: 'frozen', ySplit: 1 }] }); ws.columns = cols.map(c => Array.isArray(c) ? { header: t(c[0]), width: c[1] } : { header: t(c), width: 18 });
    const r = ws.getRow(1); r.font = HEAD.font; r.fill = HEAD.fill; r.alignment = Object.assign({ vertical: 'middle', wrapText: true }, ar ? { readingOrder: 'rtl' } : {}); r.height = 32; ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } }; return ws; };
  const finish = ws => ws.eachRow((r, n) => { if (n > 1) r.alignment = { vertical: 'top', wrapText: true }; });
  const link = (cell, url) => { if (url && /^https?:/.test(url)) { cell.value = { text: url, hyperlink: url }; cell.font = { color: { argb: 'FF1F4E9E' }, underline: true }; } };
  const SEVC = { critical: 'FFB42318', high: 'FFC2410C', medium: 'FFA16207', low: 'FF475467' }, BYP = {}; for (const k of SEVS) BYP[P[k]] = SEVC[k];
  const sevColor = (ws, col) => { ws.eachRow((r, n) => { if (n > 1) { const c = r.getCell(col); if (BYP[c.value]) c.font = { bold: true, color: { argb: BYP[c.value] } }; } }); };
  const dropdown = (ws, col, list, rows) => { for (let i = 2; i <= rows + 1; i++) ws.getCell(i, col).dataValidation = { type: 'list', allowBlank: false, formulae: ['"' + list.join(',') + '"'] }; };
  const full = p => E.full(ctx, p), pname = p => E.pageName(ctx, p);
  const langOf = p => t(/^\/ar(\/|$)/i.test(p) ? 'Arabic' : 'English');
  const pageId = p => 'P-' + id8('page|' + p);
  const yes = v => t(v ? 'Yes' : 'No');

  // ---------- defects: one record per distinct problem, with stable IDs and its occurrences ----------
  const real = X.real, groups = E.groupFindings(real, ctx);
  const defId = g => 'QA-' + id8(g.key.startsWith('one:') ? 'f|' + (g.members[0].f.fp || g.members[0].f.id) : 'g|' + g.key);
  const prevFps = new Set((prev && prev.findings || []).map(f => f.fp)), prevGroups = new Set((prev && prev.groupIds) || []);

  // ---------- 00 Read Me ----------
  const rm = wb.addWorksheet(SN('00 Read Me')); rm.columns = [{ width: 30 }, { width: 120 }];
  [[t('Audit'), t('Independent website quality assurance audit, automated baseline')], [t('Website'), run.start_url], [t('Environment'), ctx.devHost ? t('Development or staging ({h})', { h: ctx.host }) : ctx.host], [t('Audit cycle'), cycle + (prev && prev.run ? t(', compared with run #{id}', { id: prev.run.id }) : t(', baseline (no earlier run to compare)'))], [t('Audit date'), fmt(run.finished_at || run.created_at)],
    [t('Scope'), t('{n} pages discovered and tested by browser automation, {langs}, screens: {vps}. Browser engines: {b}.', { n: s.pages || 0, langs: L.and((s.languages || []).filter(l => l !== 'default').map(l => ar ? L.langU(l) : l.toUpperCase())), vps: (s.viewports || []).map(L.vp).join(L.sep), b: (s.browsers || ['chromium']).join(', ') })],
    [t('Method'), t('Playwright browser automation with axe-core, network and console capture, screenshots, link checking, page interaction (section menus, tabs, expandable items, forms with every submission blocked, search), user journeys, content extraction and rule-based checks. Read-only: nothing on the website was changed or submitted.')],
    [t('Verdict'), X.health.verdict],
    [t('Severity'), t('P0 Critical: stops visitors or blocks a critical journey. P1 High: an important function, link or content is broken or missing. P2 Medium: a partial failure or noticeable defect. P3 Low: minor editorial, spacing or visual issue. Severity reflects visitor impact; remediation priority is a separate field.')],
    [t('Defect status'), t('{list}. A vendor statement that something is fixed is not enough for closure: closure requires a retest (the next agent run).', { list: ST.join(L.sep) })],
    [t('What this audit does not establish'), NOT_AUTOMATED.map(x => t(x[0]) + ': ' + t(x[2])).join(' ') + t(' Real-device testing, end-to-end form submission, security testing beyond passive checks, load testing and business approval of content are outside the agents\' scope.')],
    [t('Development progress'), t('No approved requirements baseline was provided, so 04 Development Progress reports observed implementation maturity only, not contractual completion.')],
    [t('Not counted as defects'), t('{n} findings were set apart as not real problems (expected on a test site, valid, or not reliable); see 27 Blockers and Limitations.', { n: X.noise.length })],
    [t('How to use'), t('Start with 01 Executive Dashboard and 28 Release Readiness. Assign owners and dates in 24 Remediation Tracker. Each defect ID is stable across runs, so 25 Regression Testing shows what was fixed, what remains and what is new.')]].forEach(r => rm.addRow(r));
  rm.getColumn(1).font = { bold: true }; rm.eachRow(r => r.alignment = { vertical: 'top', wrapText: true });

  // ---------- 01 Executive Dashboard (formulas filled after the registers exist) ----------
  const dash = wb.addWorksheet(SN('01 Executive Dashboard')); dash.columns = [{ width: 46 }, { width: 22 }, { width: 70 }];

  // ---------- 02 Master Defect Register ----------
  const MD = sheet('02 Master Defect Register', [['Defect ID', 13], ['Audit cycle', 11], ['Discovery date', 12], ['Last tested date', 12], ['Page ID', 11], ['Page title', 30], ['Page URL', 46], ['Page category', 16], ['Page template', 22], ['Parent page', 30], ['Language', 10], ['Section name', 18], ['Component name', 18], ['DOM selector', 30], ['QA dimension', 24], ['Defect category', 20], ['Defect subcategory', 20], ['Defect title', 50], ['Detailed description', 60], ['Original content', 40], ['Expected behavior', 40], ['Actual behavior', 50], ['Reproduction steps', 50], ['Recommended correction', 50], ['Corrected content', 30], ['Severity', 12], ['Remediation priority', 12], ['Business impact', 40], ['User impact', 40], ['Reputational impact', 16], ['Affected user journey', 18], ['Browser', 14], ['Device type', 14], ['Viewport', 22], ['Reproducibility', 16], ['HTTP status', 10], ['Console error', 30], ['Evidence type', 16], ['Embedded screenshot', 22], ['Original screenshot path', 22], ['Annotated screenshot path', 22], ['Supporting evidence path', 22], ['Verification source', 20], ['Source URL', 22], ['Confidence level', 12], ['Suspected root cause', 40], ['Root cause status', 14], ['Suggested responsible team', 22], ['Related defect IDs', 18], ['Number of affected occurrences', 12], ['Defect status', 18], ['Vendor response', 16], ['Assigned owner', 16], ['Target resolution date', 14], ['Actual resolution date', 14], ['Retest date', 12], ['Retest result', 12], ['Regression result', 14], ['Closure evidence', 16], ['Client acceptance status', 16]]);
  const defRows = [];
  groups.forEach(g => {
    const m0 = g.members[0], f = m0.f, x = m0.x, r0 = x.rows[0] || {}, did = defId(g), pages = new Set(g.members.flatMap(m => (m.f.pages || [])));
    const steps = x.steps.map((tx, i) => (i + 1) + '. ' + tx).join('\n'), shot = g.members.find(m => m.f.shot);
    const sev = P[g.severity], prio = t(g.severity === 'critical' ? 'Immediate' : g.severity === 'high' ? 'High' : g.members.length >= 5 ? 'High (systemic)' : g.severity === 'medium' ? 'Medium' : 'Low');
    const isNew = t(!prevGroups.size ? 'Baseline' : prevGroups.has(did) ? 'Existing unresolved' : 'New');
    const row = MD.addRow([did, cycle, fmt(f.first_seen || run.created_at), fmt(run.finished_at || run.created_at), r0.path ? pageId(r0.path) : NA, r0.name || t('Whole website'), r0.url || run.start_url, r0.path ? (r0.path.split('/').filter(Boolean)[1] || t('Home')) : t('Site-wide'), r0.path ? E.pageName(ctx, r0.path) && (r0.path.split('/').length > 3 ? '/' + r0.path.split('/').slice(1, -1).join('/') + '/*' : r0.path) : NA, r0.from || NA, x.langs || (r0.path ? langOf(r0.path) : t('All')),
      NA, t(x.element ? 'Element' : 'Page'), f.selector || NA, D(f.lens), g.area, clean(f.rule), clean(g.head), clean(E.order ? g.what : g.what), (f.evidence && (f.evidence.text || f.evidence.word || f.evidence.linkText)) ? clean(f.evidence.text || f.evidence.word || f.evidence.linkText).slice(0, 300) : NA,
      clean(x.meaning || t('The page works and reads correctly.')), clean(g.members.length > 1 ? g.what + ' ' + t('{n} occurrences.', { n: g.members.length }) : x.what), steps || NA, clean(g.fix || x.fix || RV), f.fix && /Change to:/.test(f.fix) ? clean(f.fix.replace(/^Change to:\s*/, '')) : NA, sev, prio,
      clean(g.why || x.why), clean(x.why || g.why), t(g.severity === 'critical' || f.rule === 'offensive-word' ? 'High' : g.severity === 'high' ? 'Medium' : 'Low'), /journey/.test(f.rule) ? (f.evidence && f.evidence.journey && f.evidence.journey.id) || t('Yes') : NA, t('Chromium (Playwright)'), t(/Phone|Tablet|هاتف|لوحي/.test(x.screens) ? 'Emulated mobile or tablet' : 'Desktop'), x.screens || NA, t(f.occurrences > 1 || g.members.length > 1 ? 'Reproduced on several views' : 'Seen once'), (f.evidence && f.evidence.status) || NA, f.rule === 'console-error' ? clean(f.detail).slice(0, 200) : NA,
      t(shot ? 'Screenshot' : /failed-request|broken-link|page-error/.test(f.rule) ? 'HTTP response' : 'DOM extraction'), shot ? t('See 21 Screenshot Evidence') : NA, shot ? t('Stored in Spotfix (run #{id})', { id: run.id }) : NA, NA, t('Spotfix run #{id} findings', { id: run.id }), t(f.source === 'ai' ? 'AI review' : 'Automated check'), NA, f.source === 'ai' ? Math.round((f.confidence || 0) * 100) + '%' : t('High (automated)'),
      g.members.length > 1 ? clean(g.what) : RV, t(g.members.length > 1 ? 'Suspected (grouped)' : 'Not established'), g.owner, NA, g.members.length + (pages.size > 1 ? t(' ({n} page addresses)', { n: pages.size }) : ''), t(f.state === 'ignored' ? 'Deferred' : 'Open'), PENDING, PENDING, PENDING, PENDING, PENDING, PENDING, isNew, PENDING, PENDING]);
    link(row.getCell(7), r0.url || run.start_url);
    defRows.push({ did, g, shot: shot && shot.f.shot, row: row.number });
  });
  dropdown(MD, 51, ST, defRows.length); sevColor(MD, 26); finish(MD);

  // ---------- 03 Page Inventory and 04 Development Progress ----------
  const cov = s.coverage || {}, pathsAll = new Set([...(s.pagesTested || []), ...Object.keys(cov)]);
  const byPage = {}; for (const f of real) for (const p of (f.pages || [])) (byPage[p] = byPage[p] || []).push(f);
  const PI = sheet('03 Page Inventory', [['Page ID', 11], ['Page title', 34], ['URL', 52], ['Language', 10], ['Parent page', 46], ['Page depth', 8], ['Page category', 16], ['Page template', 26], ['Discovery source', 22], ['Loaded during test', 14], ['Views tested', 26], ['Defects on page', 10], ['Audit status', 14]]);
  const DP = sheet('04 Development Progress', [['Page ID', 11], ['Page title', 34], ['URL', 52], ['Observed maturity', 24], ['Why', 60], ['Critical or high defects', 12], ['All defects', 10], ['Note', 40]]);
  const AUDITED = t('Audited'), BLOCKED = t('Blocked');
  [...pathsAll].sort().forEach(p => { const c = cov[p], pi = (s.pageInfo || {})[p] || {}, fl = byPage[p] || [], loaded = c ? c.views.some(v => v.loaded) : null, seg = p.split('/').filter(Boolean);
    const nf = c && c.views.some(v => v.notFound), audit = !c ? 'Not Tested' : loaded || nf ? 'Audited' : 'Blocked';
    const r = PI.addRow([pageId(p), pname(p), full(p), langOf(p), pi.from ? full(pi.from) : (p === ctx.start ? t('Start address') : NA), seg.length, seg[1] || t('Home'), seg.length >= 3 ? '/' + seg.slice(0, -1).join('/') + '/*' : p, t(pi.from ? (pi.nav ? 'Menu link' : pi.text === 'sitemap' ? 'Sitemap' : 'Page link') : (p === ctx.start ? 'Start address' : /^\/ar(\/|$)/i.test(p) ? 'Language version' : 'Discovered')), loaded == null ? NT : yes(loaded), c ? c.views.map(v => L.vp(v.vp) + (v.lang ? ' ' + v.lang.toUpperCase() : '') + (v.loaded ? '' : ' (' + t(v.blocked || 'failed') + ')')).join(L.sep) : NT, fl.length, t(audit)]);
    link(r.getCell(3), full(p));
    const ph = fl.some(f => /placeholder/.test(f.rule)), broken = fl.some(f => (f.rule === 'page-error' || f.rule === 'missing-translation')), hi = fl.filter(f => f.severity === 'critical' || f.severity === 'high').length;
    const mat = audit === 'Not Tested' ? 'Not tested' : nf && !loaded ? 'Broken' : audit === 'Blocked' || broken ? (broken ? 'Broken' : 'Blocked') : ph ? 'Placeholder' : fl.length ? 'Implemented with defects' : 'Complete (automated checks)';
    const why = mat === 'Broken' ? t('The page did not open or answered with an error.') : mat === 'Blocked' ? t('The page could not be loaded during the test.') : mat === 'Placeholder' ? t('Placeholder pictures or text are shown.') : mat === 'Not tested' ? t('Discovered but not opened by the agents.') : fl.length ? t('{n} defects found by the automated checks.', { n: fl.length }) : t('All automated checks passed on the views tested.');
    const r2 = DP.addRow([pageId(p), pname(p), full(p), t(mat), why, hi, fl.length, t('Observed maturity, not contractual completion. ') + (mat.startsWith('Complete') ? t('Content approval and data accuracy still require verification.') : '')]); link(r2.getCell(3), full(p)); });
  finish(PI); finish(DP);

  // ---------- 05 Test Execution Register ----------
  const TE = sheet('05 Test Execution Register', [['Test ID', 12], ['Page URL', 50], ['Language', 10], ['QA dimension', 30], ['Test', 50], ['Views run', 9], ['Passed', 8], ['Failed', 8], ['Blocked', 8], ['Status', 12], ['Notes', 50]]);
  const PASSED = t('Passed'), FAILED = t('Failed');
  for (const [p, c] of Object.entries(cov)) for (const [l, d] of Object.entries(c.dims)) { const st = d.fail ? FAILED : d.pass ? PASSED : d.blocked ? BLOCKED : NT;
    const r = TE.addRow(['T-' + id8('t|' + p + '|' + l), full(p), langOf(p), D(l), t('All automated {d} checks on this page', { d: ar ? D(l) : (DIM[l] || l).toLowerCase() }), d.run, d.pass, d.fail, d.blocked, st, d.blocked && !d.run ? t('The page did not load in any view.') : '']); link(r.getCell(2), full(p)); }
  for (const it of s.interactions || []) { const r = TE.addRow(['T-' + id8('i|' + it.page + '|' + it.test), full(it.page), langOf(it.page), L.tx(it.kind), L.tx(it.test), 1, it.status === 'Passed' ? 1 : 0, it.status === 'Failed' ? 1 : 0, 0, t(it.status), L.tx(it.why || '')]); link(r.getCell(2), full(it.page)); }
  TE.eachRow((r, n) => { if (n > 1) { const c = r.getCell(10); c.font = { bold: true, color: { argb: c.value === PASSED ? 'FF17643A' : c.value === FAILED ? 'FFB42318' : 'FF475467' } }; } }); finish(TE);

  // ---------- 06 Link Audit ----------
  const LA = sheet('06 Link Audit', [['Link ID', 11], ['Source page', 46], ['Link label', 34], ['Link type', 12], ['Destination', 56], ['HTTP status', 12], ['Functional status', 16], ['Defect ID', 13]]);
  const linkDef = {}; for (const d of defRows) for (const m of d.g.members) if (m.f.evidence && m.f.evidence.href) linkDef[m.f.evidence.href] = d.did;
  for (const l of s.links || []) { const st = l.status; const ok = typeof st === 'number' ? st < 400 : st === 'Not tested' ? null : false;
    const r = LA.addRow(['L-' + id8('l|' + l.href), (l.from || []).map(full).join('\n'), clean(l.text) || t('(no text)'), t(l.external ? 'External' : 'Internal'), l.href, typeof st === 'string' ? t(st) : st, ok == null ? NT : t(ok ? 'Working' : 'Broken'), linkDef[l.href] || (ok === false ? t('See link findings') : NA)]); link(r.getCell(5), l.href); }
  if (!(s.links || []).length) LA.addRow([NA, NA, t('Link inventory is recorded from this version of the agents onward.'), NA, NA, NA, NT, NA]);
  finish(LA);

  // ---------- 07 Image Audit ----------
  const IA = sheet('07 Image Audit', [['Image ID', 11], ['Page URL', 46], ['Page section', 24], ['Image source URL', 56], ['Image type', 12], ['Intrinsic size', 12], ['Rendered size', 12], ['Alternative text', 30], ['Loading status', 12], ['Technical findings', 36], ['Contextual relevance', 20], ['Duplicate usage', 12]]);
  const imgFind = {}; for (const f of real) { const src = f.evidence && f.evidence.src; if (src) (imgFind[String(src).split('?')[0]] = imgFind[String(src).split('?')[0]] || []).push(f.x.head); }
  const srcCount = {}; for (const im of s.images || []) { const k = im.src.split('?')[0]; srcCount[k] = (srcCount[k] || 0) + 1; }
  for (const im of s.images || []) { const k = im.src.split('?')[0], tech = []; if (im.loaded === false) tech.push(t('Did not load')); if (im.alt == null && !im.background) tech.push(t('No alt attribute')); if (im.nw && im.rw && im.nw < im.rw * 0.7) tech.push(t('Smaller than shown (may look blurry)')); (imgFind[k] || []).forEach(h => tech.push(h));
    const r = IA.addRow(['I-' + id8('i|' + im.page + '|' + k), full(im.page), clean(im.section) || NA, im.src, t(im.background ? 'CSS background' : 'Image'), im.nw ? im.nw + ' x ' + im.nh : NA, im.rw + ' x ' + im.rh, im.alt == null ? (im.background ? NA : t('Missing')) : im.alt === '' ? t('(decorative, empty)') : clean(im.alt), im.loaded == null ? NA : t(im.loaded ? 'Loaded' : 'Failed'), tech.join('; ') || t('No technical issue found'), RV, srcCount[k] > 1 ? t('{n} uses', { n: srcCount[k] }) : t('Unique')]); link(r.getCell(2), full(im.page)); }
  if (!(s.images || []).length) IA.addRow([NA, NA, NA, t('Image inventory is recorded from this version of the agents onward.'), NA, NA, NA, NA, NT, NA, RV, NA]);
  finish(IA);

  // ---------- registers by area, all from the same defects ----------
  const areaSheet = (name, pred, extra) => { const ws = sheet(name, [['Defect ID', 13], ['Severity', 12], ['Problem', 50], ['What it means', 50], ['Problem found', 60], ['Page', 30], ['Full address', 50], ['Screens', 20], ['Languages', 12], ['Recommended correction', 50], ['Who fixes it', 22], ['Status', 14]]);
    for (const d of defRows) { const g = d.g; if (!g.members.some(m => pred(m.f))) continue; const x = g.members[0].x, r0 = x.rows[0] || {};
      const r = ws.addRow([d.did, P[g.severity], clean(g.head), clean(x.meaning), clean(g.members.length > 1 ? g.what : x.what), r0.name || t('Whole website'), r0.url || run.start_url, x.screens || NA, x.langs || NA, clean(g.fix), g.owner, t('Open')]); link(r.getCell(7), r0.url || run.start_url); }
    if (ws.rowCount === 1) ws.addRow([NA, NA, t(extra || 'No defects found in this area by the automated checks.'), NA, NA, NA, NA, NA, NA, NA, NA, NA]);
    sevColor(ws, 2); finish(ws); return ws; };
  areaSheet('08 Content and Editorial', f => f.lens === 'content' && !/translation|untranslated|wrong-script|rtl|ar-/.test(f.rule));
  // 09 Data Verification
  const DV = sheet('09 Data Verification', [['Claim ID', 11], ['Page URL', 46], ['Section', 24], ['Exact published claim', 70], ['Published value', 18], ['Language', 10], ['Verification result', 22], ['Notes', 50]]);
  const conflictPages = new Set(); for (const f of real) if (f.rule === 'claim-conflict') for (const c of (f.evidence && f.evidence.claims) || []) conflictPages.add(c.page + '|' + c.value);
  for (const c of s.claims || []) { const inc = conflictPages.has(c.page + '|' + c.value); const r = DV.addRow(['C-' + id8('c|' + c.page + '|' + c.value + '|' + c.text.slice(0, 40)), full(c.page), clean(c.section) || NA, clean(c.text), c.value, langOf(c.page), inc ? t('Internally inconsistent') : RV, t(inc ? 'Another page gives a different figure for the same statement (see the claim-conflict defect).' : 'Check the figure, its period and source against the official publication.')]); link(r.getCell(2), full(c.page)); }
  if (!(s.claims || []).length) DV.addRow([NA, NA, NA, t('Numeric claims are extracted from this version of the agents onward.'), NA, NA, NT, NA]);
  finish(DV);
  // 10 Information Architecture
  const IAr = sheet('10 Information Architecture', [['Menu', 18], ['Menu item', 30], ['Link', 36], ['Destination', 60], ['Observation', 50]]);
  for (const [lg, tree] of Object.entries(s.menu || {})) { if (lg.startsWith('mobile:')) continue; const mn = t('Main ({l})', { l: ar ? L.langU(lg) : lg.toUpperCase() });
    for (const n of tree || []) { IAr.addRow([mn, n.label, '', n.href && !/#$/.test(n.href) ? n.href : (n.children || []).length ? t('(opens a dropdown)') : t('No address'), (n.children || []).length ? t('{n} links', { n: (n.children || []).length }) : '']); for (const ch of n.children || []) IAr.addRow([mn, n.label, ch.label, ch.href && !/#$/.test(ch.href) ? ch.href : t('No address'), ch.href && !/#$/.test(ch.href) ? '' : t('Menu link without a real address')]); } }
  const inMenu = new Set(); for (const [lg, tree] of Object.entries(s.menu || {})) if (!lg.startsWith('mobile:')) for (const n of tree || []) { if (n.href) try { inMenu.add(new URL(n.href).pathname.replace(/\/$/, '')); } catch {} for (const ch of n.children || []) if (ch.href) try { inMenu.add(new URL(ch.href).pathname.replace(/\/$/, '')); } catch {} }
  for (const p of [...pathsAll].filter(p => !inMenu.has(p) && !/^\/(en|ar)?$/.test(p)).slice(0, 300)) IAr.addRow([t('Not in the menu'), pname(p), '', full(p), t('Reached only through page links or the sitemap. Check whether it should be in the navigation.')]);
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
    const r = BL.addRow([full(p), full(a), le == null ? NT : yes(le), la == null ? NT : yes(la), t(la == null ? 'Arabic version not tested' : la ? (nd ? 'Paired, with defects' : 'Paired') : 'Arabic version broken'), nd]); link(r.getCell(1), full(p)); link(r.getCell(2), full(a)); }
  finish(BL);
  areaSheet('16 Accessibility', f => f.lens === 'a11y', 'No automated accessibility defects. Manual checks (screen reader, keyboard-only journeys, zoom) are not covered by the agents.');
  areaSheet('17 Performance', f => f.lens === 'perf');
  areaSheet('18 Console and Network', f => ['console-error', 'failed-request', 'mixed-content', 'https-redirect'].includes(f.rule));
  areaSheet('19 SEO and Discoverability', f => f.lens === 'seo');
  // 20 User Journeys
  const JR = sheet('20 User Journeys', [['Journey ID', 10], ['Persona', 30], ['Objective', 40], ['Completion status', 22], ['Steps completed', 10], ['Steps', 90], ['Failed at', 40]]);
  for (const j of s.journeys || []) { const done = j.steps.filter(x => x.status === 'Passed').length, bad = j.steps.find(x => x.status !== 'Passed');
    JR.addRow([j.id, L.tx(j.persona), L.tx(j.objective), t(j.status), t('{a} of {b}', { a: done, b: j.steps.length }), j.steps.map((x, i) => (i + 1) + '. ' + L.tx(x.want) + ': ' + t(x.status) + (x.link ? t(' via "{l}"', { l: x.link }) : '') + (x.url ? ' → ' + x.url : '') + (x.http && x.status !== 'Passed' ? ' (' + x.http + ')' : '')).join('\n'), bad ? L.tx(bad.want) + (bad.note ? ': ' + L.tx(bad.note) : '') : NA]); }
  if (!(s.journeys || []).length) JR.addRow([NA, NA, t('No user journeys were walked: none of the journey starting points exist on this site.'), NT, NA, NA, NA]);
  finish(JR);
  // 21 Screenshot Evidence (embedded thumbnails)
  const SE = sheet('21 Screenshot Evidence', [['Defect ID', 13], ['Page URL', 46], ['Problem', 46], ['Screenshot', 44], ['Browser', 14], ['Viewport', 20], ['Run date', 12]]);
  let shots = 0;
  for (const d of defRows) { if (!d.shot || shots >= 120) continue; const x = d.g.members[0].x, r0 = x.rows[0] || {}; const r = SE.addRow([d.did, r0.url || run.start_url, clean(d.g.head), '', 'Chromium', x.screens || NA, fmt(run.finished_at || run.created_at)]); r.height = 150; link(r.getCell(2), r0.url || run.start_url);
    try { const img = wb.addImage({ buffer: Buffer.from(d.shot), extension: 'jpeg' }); SE.addImage(img, { tl: { col: ar ? 3 : 3, row: r.number - 1 }, ext: { width: 300, height: 195 } }); shots++; } catch {} }
  if (!shots) SE.addRow([NA, NA, t('No screenshots in this run.'), NA, NA, NA, NA]);
  finish(SE);
  // 22 Defect Occurrences
  const OC = sheet('22 Defect Occurrences', [['Defect ID', 13], ['Occurrence', 50], ['Page', 30], ['Full address', 52], ['How visitors reach it', 46], ['Screens', 22], ['Languages', 12]]);
  for (const d of defRows) for (const m of d.g.members) for (const r0 of m.x.rows.slice(0, 40)) { const r = OC.addRow([d.did, clean(ar ? m.x.head : m.f.title), r0.name, r0.url, clean(r0.from), m.x.screens || NA, m.x.langs || NA]); link(r.getCell(4), r0.url); }
  finish(OC);
  // 23 Systemic Root Causes
  const RC = sheet('23 Systemic Root Causes', [['Defect ID', 13], ['Systemic issue', 50], ['Occurrences', 10], ['Pages affected', 10], ['Suspected root cause', 60], ['Root cause status', 18], ['Responsible team', 22]]);
  for (const d of defRows) { const g = d.g, pg = new Set(g.members.flatMap(m => m.f.pages || [])); if (g.members.length < 2 && pg.size < 3) continue;
    RC.addRow([d.did, clean(g.head), g.members.length, pg.size, clean(g.what), t('Suspected, not confirmed'), g.owner]); }
  if (RC.rowCount === 1) RC.addRow([NA, t('No issue repeats across pages in this run.'), 0, 0, NA, NA, NA]);
  finish(RC);
  // 24 Remediation Tracker
  const RT = sheet('24 Remediation Tracker', [['Defect ID', 13], ['Problem', 50], ['Severity', 12], ['Remediation priority', 16], ['Responsible team', 22], ['Assigned owner', 18], ['Target date', 12], ['Vendor response', 22], ['Status', 18], ['Retest result', 14]]);
  defRows.forEach(d => RT.addRow([d.did, clean(d.g.head), P[d.g.severity], t(d.g.severity === 'critical' ? 'Immediate' : d.g.severity === 'high' ? 'High' : 'Medium'), d.g.owner, PENDING, PENDING, PENDING, t('Open'), PENDING]));
  dropdown(RT, 9, ST, defRows.length); sevColor(RT, 3); finish(RT);
  // 25 Regression Testing: compare with the previous run of the same website
  const RG = sheet('25 Regression Testing', [['Defect ID', 13], ['Problem', 50], ['Change since previous run', 26], ['Note', 60]]);
  if (prev && prev.run) { const cur = new Set(defRows.map(d => d.did)), testedNow = new Set(Object.entries(cov).filter(([p, c]) => c.views.some(v => v.loaded)).map(([p]) => p));
    defRows.forEach(d => RG.addRow([d.did, clean(d.g.head), t(prevGroups.has(d.did) ? 'Existing unresolved' : 'New defect'), t(prevGroups.has(d.did) ? 'Also found in run #{id}.' : 'Not found in run #{id}.', { id: prev.run.id })]));
    for (const pg of prev.groups || []) if (!cur.has(pg.id)) { const retested = (pg.pages || []).some(p => testedNow.has(p)) || !(pg.pages || []).length; RG.addRow([pg.id, clean(pg.head), t(retested ? 'Fixed (not found on retest)' : 'Not retested'), t(retested ? 'Present in run #{id}, not found in this run on pages that loaded.' : 'Its pages did not load in this run, so it cannot be called fixed.', { id: prev.run.id })]); } }
  else RG.addRow([NA, t('This is the baseline run: no earlier run of this website to compare with.'), t('Baseline'), t('The next run will show new, existing and fixed defects by defect ID.')]);
  finish(RG);
  // 26 Audit Coverage
  const AC = sheet('26 Audit Coverage', [['QA dimension', 40], ['Page views run', 12], ['Passed', 10], ['Failed', 10], ['Blocked', 10], ['Pass rate', 10], ['Coverage', 10], ['Weight in score', 12], ['Notes', 60]]);
  const dimTot = {}; for (const c of Object.values(cov)) for (const [l, d] of Object.entries(c.dims)) { const tt = dimTot[l] = dimTot[l] || { run: 0, pass: 0, fail: 0, blocked: 0 }; tt.run += d.run; tt.pass += d.pass; tt.fail += d.fail; tt.blocked += d.blocked; }
  const firstCov = 2; let rowsCov = 0;
  const NOTTESTED_F = '"' + t('Not Tested') + '"';
  for (const [l, tt] of Object.entries(dimTot)) { const r = AC.addRow([D(l), tt.run, tt.pass, tt.fail, tt.blocked, null, null, WEIGHT[l] || 0, t('Pass rate = passed / (passed + failed). Coverage = run / (run + blocked).')]); r.getCell(6).value = { formula: 'IF(C' + r.number + '+D' + r.number + '=0,' + NOTTESTED_F + ',C' + r.number + '/(C' + r.number + '+D' + r.number + '))' }; r.getCell(7).value = { formula: 'IF(B' + r.number + '+E' + r.number + '=0,0,B' + r.number + '/(B' + r.number + '+E' + r.number + '))' }; r.getCell(6).numFmt = '0%'; r.getCell(7).numFmt = '0%'; rowsCov++; }
  const lastCov = firstCov + rowsCov - 1;
  for (const [n, w, why] of NOT_AUTOMATED) AC.addRow([t(n), 0, 0, 0, 0, NT, 0, w, t(why)]);
  const itPass = (s.interactions || []).filter(x => x.status === 'Passed').length, itFail = (s.interactions || []).filter(x => x.status === 'Failed').length;
  const ri = AC.addRow([t('Interaction tests (section menus, tabs, expandable items, forms, search)'), itPass + itFail, itPass, itFail, 0, null, null, 0, t('Counted inside the dimensions above for the score.')]); ri.getCell(6).value = { formula: 'IF(C' + ri.number + '+D' + ri.number + '=0,' + NOTTESTED_F + ',C' + ri.number + '/(C' + ri.number + '+D' + ri.number + '))' }; ri.getCell(6).numFmt = '0%'; ri.getCell(7).value = itPass + itFail ? 1 : 0; ri.getCell(7).numFmt = '0%';
  finish(AC);
  // 27 Blockers and Limitations
  const BK = sheet('27 Blockers and Limitations', [['Type', 22], ['Item', 60], ['Reason', 70]]);
  const NOTCOUNTED = t('Not counted as a defect');
  for (const [p, c] of Object.entries(cov)) if (!c.views.some(v => v.loaded || v.notFound)) BK.addRow([t('Blocked page'), full(p), t('Did not load in any view: {r}', { r: [...new Set(c.views.map(v => t(v.blocked || 'failed')))].join(L.sep) })]);
  for (const j of s.journeys || []) if (j.status !== 'Completed') BK.addRow([t('Journey {s}', { s: ar ? t(j.status) : j.status }), j.id + ' ' + L.tx(j.objective), L.tx((j.steps.find(x => x.status !== 'Passed') || {}).note) || t('See 20 User Journeys')]);
  for (const f of X.noise) BK.addRow([NOTCOUNTED, clean(f.x.head) + ' (' + ((f.x.rows[0] || {}).url || '') + ')', clean(f.noise)]);
  for (const [n, , why] of NOT_AUTOMATED) BK.addRow([t('Not tested by automation'), t(n), t(why)]);
  [['Real devices', 'Screens are emulated in desktop browsers; physical phones and tablets were not used.'], ['End-to-end form submission', 'Forms were tested with every submission blocked; whether submissions arrive and are processed was not tested.'], ['Security', 'Only passive checks (https, mixed content); no penetration or vulnerability testing.'], ['Load', 'No load or stress testing.'], ['Content approval', 'Whether content is approved by its business owner cannot be established by a tool.'], ['Cross-browser', (s.browsers || ['chromium']).length > 1 ? t('Engines used: {e}', { e: s.browsers.join(', ') }) : 'Only Chromium was used in this run; Firefox and Safari (WebKit) were not.']].forEach(x => BK.addRow([t('Outside the agents\' scope'), t(x[0]), t(x[1])]));
  finish(BK);
  // 28 Release Readiness
  const RR = sheet('28 Release Readiness', [['Release gate', 60], ['Result', 16], ['Evidence', 70]]);
  const cnt = sev => groups.filter(g => g.severity === sev).length, jBroken = (s.journeys || []).filter(j => j.status === 'Broken').length, jDone = (s.journeys || []).filter(j => j.status === 'Completed').length;
  const covAll = Object.values(dimTot).reduce((a, x) => a + x.run, 0) / Math.max(1, Object.values(dimTot).reduce((a, x) => a + x.run + x.blocked, 0));
  const gates = [
    ['No unresolved P0 defects', cnt('critical') ? 'Fail' : 'Pass', t('{n} P0 defects open.', { n: cnt('critical') })],
    ['No unresolved P1 defects affecting critical journeys', jBroken ? 'Fail' : cnt('high') ? 'Requires Verification' : 'Pass', t('{a} P1 defects open; {b} journeys broken.', { a: cnt('high'), b: jBroken })],
    ['Critical user journeys completed', !(s.journeys || []).length ? 'Not Tested' : jBroken ? 'Fail' : jDone === (s.journeys || []).length ? 'Pass' : 'Requires Verification', t('{a} of {b} journeys completed automatically.', { a: jDone, b: (s.journeys || []).length })],
    ['Critical links and calls to action working', real.some(f => /menu-link-broken|journey-broken/.test(f.rule)) ? 'Fail' : real.some(f => f.rule === 'broken-link') ? 'Requires Verification' : 'Pass', t('{n} broken link findings.', { n: real.filter(f => /broken-link|menu-link-broken/.test(f.rule)).length })],
    ['Material numerical claims verified', 'Not Tested', t('{n} claims extracted; verification against sources needs a person.', { n: (s.claims || []).length })],
    ['No major navigation failures', real.some(f => f.lens === 'nav' && (f.severity === 'critical' || f.severity === 'high')) ? 'Fail' : 'Pass', t('{n} critical or high navigation findings.', { n: real.filter(f => f.lens === 'nav' && (f.severity === 'critical' || f.severity === 'high')).length })],
    ['No major mobile usability failures', real.some(f => (f.viewports || []).some(v => /Phone/.test(v)) && (f.severity === 'critical' || f.severity === 'high')) ? 'Fail' : 'Pass', t('Based on emulated phone screens.')],
    ['No major bilingual failures', real.some(f => /missing-translation|rtl-align|ar-broken/.test(f.rule)) ? 'Fail' : real.some(f => /untranslated/.test(f.rule)) ? 'Requires Verification' : 'Pass', t('{n} bilingual findings.', { n: real.filter(f => /translation|untranslated|rtl|ar-/.test(f.rule)).length })],
    ['No critical accessibility blockers', real.some(f => f.lens === 'a11y' && f.severity === 'critical') ? 'Fail' : 'Pass', t('Automated checks only; manual accessibility review not done.')],
    ['Server stable during the test', X.health.unstable || real.some(f => f.rule === 'server-unstable') ? 'Fail' : 'Pass', X.health.unstable ? t('{n} page addresses did not open.', { n: X.health.down.length }) : t(real.some(f => f.rule === 'server-unstable') ? 'Some pages only opened on a second try.' : 'All pages opened.')],
    ['Required audit coverage achieved', covAll >= 0.95 ? 'Pass' : 'Fail', t('{p}% of page views ran; dimensions judged by people are not covered.', { p: Math.round(covAll * 100) })],
    ['Known limitations documented', 'Pass', t('See 27 Blockers and Limitations.')],
    ['Business-owner approvals obtained', 'Not Tested', t('Outside the tool: needs the business owners of the site.')],
  ];
  gates.forEach(g => RR.addRow([t(g[0]), t(g[1]), g[2]]));
  const fails = gates.filter(g => g[1] === 'Fail').length, verdict = fails ? 'Not Ready' : gates.some(g => g[1] === 'Requires Verification') ? 'Conditionally Ready' : 'Ready for Business UAT';
  RR.addRow([]); const vr = RR.addRow([t('Release readiness verdict'), t(verdict), t('{n} gates failed. ', { n: fails }) + t(verdict !== 'Not Ready' ? 'Production readiness can only be confirmed after business UAT, data verification and approvals.' : 'Fix the failed gates and run the agents again.')]); vr.font = { bold: true };
  const PASS = t('Pass'), FAIL = t('Fail');
  RR.eachRow((r, n) => { if (n > 1) { const c = r.getCell(2); c.font = { bold: true, color: { argb: c.value === PASS ? 'FF17643A' : c.value === FAIL ? 'FFB42318' : 'FFA16207' } }; } }); finish(RR);

  // ---------- 01 Executive Dashboard: formulas over the registers ----------
  const DR = (label, formula, note, fmtNum) => { const r = dash.addRow([label, { formula }, note || '']); if (fmtNum) r.getCell(2).numFmt = fmtNum; return r; };
  const q = s => '"' + s + '"';
  dash.addRow([t('Independent QA Audit: {h} ({c})', { h: ctx.host, c: cycle })]).font = { bold: true, size: 14 }; dash.addRow([t('Verdict'), t(verdict), clean(X.health.verdict)]).font = { bold: true };
  dash.addRow([]); dash.addRow([t('Footprint and coverage')]).font = { bold: true };
  DR(t('Total discovered page addresses'), 'COUNTA(' + REF('03 Page Inventory') + '!A:A)-1');
  DR(t('Pages audited (opened, or answered not found)'), 'COUNTIF(' + REF('03 Page Inventory') + '!M:M,' + q(AUDITED) + ')');
  DR(t('Pages blocked'), 'COUNTIF(' + REF('03 Page Inventory') + '!M:M,' + q(BLOCKED) + ')');
  const ACR = REF('26 Audit Coverage');
  DR(t('Audit coverage (page views run)'), 'IFERROR(SUM(' + ACR + '!B' + firstCov + ':B' + lastCov + ')/(SUM(' + ACR + '!B' + firstCov + ':B' + lastCov + ')+SUM(' + ACR + '!E' + firstCov + ':E' + lastCov + ')),0)', t('Page views that loaded, out of all attempted.'), '0%');
  dash.addRow([]); dash.addRow([t('Tests')]).font = { bold: true };
  const TER = REF('05 Test Execution Register');
  DR(t('Tests executed'), 'SUM(' + TER + '!F:F)'); DR(t('Passed'), 'SUM(' + TER + '!G:G)'); DR(t('Failed'), 'SUM(' + TER + '!H:H)'); DR(t('Blocked'), 'SUM(' + TER + '!I:I)');
  dash.addRow([]); dash.addRow([t('Defects')]).font = { bold: true };
  const MDR = REF('02 Master Defect Register');
  DR(t('Confirmed defects (distinct problems)'), 'COUNTA(' + MDR + '!A:A)-1'); for (const sv of SEVS) DR(P[sv], 'COUNTIF(' + MDR + '!Z:Z,' + q(P[sv]) + ')');
  DR(t('Defect occurrences'), 'COUNTA(' + REF('22 Defect Occurrences') + '!A:A)-1'); DR(t('Not counted as defects (set apart with reason)'), 'COUNTIF(' + REF('27 Blockers and Limitations') + '!A:A,' + q(NOTCOUNTED) + ')');
  for (const l of Object.keys(DIM)) DR(t('Defects: {d}', { d: D(l) }), 'COUNTIF(' + MDR + '!O:O,' + q(D(l)) + ')');
  dash.addRow([]); dash.addRow([t('Journeys and claims')]).font = { bold: true };
  const JRR = REF('20 User Journeys'), DVR = REF('09 Data Verification');
  DR(t('User journeys completed'), 'COUNTIF(' + JRR + '!D:D,' + q(t('Completed')) + ')&' + q(t(' of ')) + '&(COUNTA(' + JRR + '!A:A)-1)');
  DR(t('Numeric claims awaiting verification'), 'COUNTIF(' + DVR + '!G:G,' + q(RV) + ')'); DR(t('Claims internally inconsistent'), 'COUNTIF(' + DVR + '!G:G,' + q(t('Internally inconsistent')) + ')');
  dash.addRow([]); dash.addRow([t('Quality score (provisional)')]).font = { bold: true };
  const parts = Object.keys(dimTot).map(l => { const rr = firstCov + Object.keys(dimTot).indexOf(l); return 'IF(ISNUMBER(' + ACR + '!F' + rr + '),' + ACR + '!F' + rr + '*' + ACR + '!H' + rr + ',0)'; });
  const wsum = Object.keys(dimTot).map(l => { const rr = firstCov + Object.keys(dimTot).indexOf(l); return 'IF(ISNUMBER(' + ACR + '!F' + rr + '),' + ACR + '!H' + rr + ',0)'; });
  DR(t('Score over automated dimensions'), parts.length ? 'IFERROR((' + parts.join('+') + ')/(' + wsum.join('+') + '),0)' : '0', t('Weighted pass rate. Provisional: data accuracy, information architecture, image relevance and journey completeness (35% of the brief\'s weight) need people and are not included.'), '0%');
  dash.getColumn(1).font = { bold: false }; dash.eachRow(r => r.alignment = { vertical: 'top', wrapText: true });

  if (ar) for (const w of wb.worksheets) w.views = (w.views && w.views.length ? w.views : [{}]).map(v => Object.assign({}, v, { rightToLeft: true }));
  return wb.xlsx.writeBuffer();
}

// Defect IDs and pages of an earlier run, for the regression comparison.
function defectIndex(run, findings, lang) {
  const X = E.prepare(run, findings, { state: 'all' }, lang === 'ar' ? 'ar' : ''), groups = E.groupFindings(X.real, X.ctx);
  return groups.map(g => ({ id: 'QA-' + id8(g.key.startsWith('one:') ? 'f|' + (g.members[0].f.fp || g.members[0].f.id) : 'g|' + g.key), head: g.head, pages: [...new Set(g.members.flatMap(m => m.f.pages || []))] }));
}
module.exports = { toAuditXlsx, defectIndex };
