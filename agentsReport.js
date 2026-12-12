'use strict';
// Exports of one Spotfix Agents run, for developers and for management: a Word report, a PowerPoint deck and an
// Excel workbook. Written for people who were not there: every problem says what it means, what was found, why it
// matters, how to fix it, who usually fixes it, where it happens (page name, full address, how a visitor gets
// there) and how to check it. Findings that share a cause are grouped; findings that are not real problems are
// listed apart; a server outage during the test is called out first. The plain wording comes from explain.js.
// Every export can be the whole run or one section (the same filters as the run screen).
const docx = require('docx');
const PptxGenJS = require('pptxgenjs');
const ExcelJS = require('exceljs');
const E = require('./explain');

const SEV = E.SEV, AREA = E.AREA;
let CK = null; try { CK = require('./agents/checklist'); } catch {}
const CK_HEX = { 'Passed': '17643A', 'Failed': 'B42318', 'Partly checked': 'A16207', 'Needs a person': '475467', 'Not checked': '475467' };
const SEV_HEX = { critical: 'B42318', high: 'C2410C', medium: 'A16207', low: '475467' };
const SEV_MEANS = { critical: 'Critical: stops visitors, fix now', high: 'High: serious, fix before launch', medium: 'Medium: noticeable, fix soon', low: 'Low: polish' };
const LEVEL_HEX = { bad: 'B42318', warn: 'A16207', ok: '17643A' };
const cap = s => String(s || '').replace(/\b\w/g, c => c.toUpperCase());
const clean = s => String(s == null ? '' : s).replace(/—/g, ', ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const cut = (s, n) => { s = clean(s); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
const host = u => { try { return new URL(u).host; } catch { return u; } };
const fmtDate = d => new Date(d || Date.now()).toLocaleString('en-GB', { timeZone: process.env.REPORT_TIMEZONE || 'Asia/Riyadh', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const dur = ms => { const s = Math.round((ms || 0) / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; };
const LANGS = { en: 'English', ar: 'Arabic' };

// Width and height of a JPEG, read from its header.
function jpegSize(buf) {
  if (!buf || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i < buf.length - 9) { if (buf[i] !== 0xff) { i++; continue; } const m = buf[i + 1], len = buf.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }; i += 2 + len; }
  return null;
}

// Shared facts for all three formats.
function facts(run, findings, filter) {
  const P = E.prepare(run, findings, filter || {}), s = run.summary || {};
  // Menu links without an address: list the menu items themselves, so the reader sees exactly which ones.
  for (const g of P.groups) if (g.key === 'menu-dead') {
    const rows = [];
    for (const [lg, tree] of Object.entries(s.menu || {})) { if (lg.startsWith('mobile:')) continue; const home = P.ctx.origin + '/' + (lg === 'default' ? '' : lg);
      for (const n of tree || []) for (const ch of n.children || []) if (!ch.href || /#$/.test(ch.href)) rows.push({ name: ch.label, url: home, from: 'Main menu (' + (LANGS[lg] || lg) + ') > ' + n.label + ' > ' + ch.label, detail: 'No web address behind this link' }); }
    if (rows.length) { g.menuRows = rows; g.what = rows.length + ' menu links have no web address: ' + rows.slice(0, 10).map(r => '"' + r.name + '"').join(', ') + (rows.length > 10 ? ' and ' + (rows.length - 10) + ' more' : '') + '. The full list, with where each sits in the menu, is below.'; }
  }
  const langs = (s.languages || []).filter(l => l && l !== 'default');
  const pagesLine = (s.pages || 0) + ' pages' + (langs.length > 1 ? ', each in ' + langs.map(l => LANGS[l] || l.toUpperCase()).join(' and ') + ' (' + (s.pages || 0) * langs.length + ' page addresses)' : '');
  const counts = {}; SEV.forEach(x => counts[x] = P.list.filter(f => f.severity === x).length);
  const gcounts = {}; SEV.forEach(x => gcounts[x] = P.groups.filter(g => g.severity === x).length);
  const owners = {}; P.groups.forEach(g => owners[g.owner] = (owners[g.owner] || 0) + 1);
  const areas = Object.keys(AREA).filter(k => (s.lenses || Object.keys(AREA)).includes(k) || P.list.some(f => f.lens === k)).map(k => ({ k, name: AREA[k], findings: P.list.filter(f => f.lens === k).length, problems: P.groups.filter(g => g.lens === k).length }));
  const checklist = CK ? CK.evaluate(P.real, s.lenses || (run.config || {}).lenses) : [];
  const title = 'Website Test Report' + (P.section ? ': ' + P.section : '');
  return Object.assign(P, { s, langs, pagesLine, counts, gcounts, owners, areas, checklist, title, siteHost: host(run.start_url) });
}
// The rows of "where it happens" for a group: one per page (single finding) or one per member (grouped finding).
// The words that tell one case of a grouped problem from another: what is covered, which word, which file.
const caseName = (f, x) => cut(String(f.title || x.head).replace(/covers (\d+) items/, (m, n) => { const c = /Covered: (.*?)\. Covering/.exec(f.detail || ''); return c ? 'covers ' + c[1].split(/", "|, /).slice(0, 3).map(t => '"' + t.replace(/^"|"$/g, '') + '"').join(', ') : m; }).replace(/\s+/g, ' ').replace(/ on (the )?(https?:\/\/\S+|\/\S+)$/, ''), 90);
function whereRows(g, max, ctx) { return dedupe(whereRows0(g), max); }
// Identical rows are merged with a count, so no line ever repeats.
function dedupe(rows, max) { const seen = new Map(), out = []; for (const r of rows) { const k = [r.name, r.url, r.pageUrl, r.status].join('|'); if (seen.has(k)) { seen.get(k).times++; continue; } const c = Object.assign({ times: 1 }, r); seen.set(k, c); out.push(c); }
  out.forEach(r => { if (r.times > 1) r.name += ' (' + r.times + ' times)'; }); return out.slice(0, max || 1e6); }
function whereRows0(g) {
  const rows = [];
  if (g.key === 'menu-dead' && g.menuRows) return g.menuRows;
  // Problems about a thing on the page (a link, a file, an image, a video): the thing leads the row, then the page it is on.
  // One row per broken thing, so three broken links on the home page are three different rows, never "home page" three times.
  const thingOf = x => x.target && x.target.url && x.target.label !== 'Server answer' ? x.target : null;
  if (g.members.some(m => thingOf(m.x))) {
    for (const { f, x } of g.members) { const t = thingOf(x), on = x.rows.slice(0, 4);
      const tt = t && t.text ? String(t.text).replace(/\s+/g, ' ').trim() : '';
      const label = t ? (tt ? (/^https?:/i.test(tt) ? 'Link written as "' + tt.slice(0, 38) + '…" (malformed address)' : /^(Image|Picture) "/.test(tt) ? cut(tt, 70) : /link/i.test(t.label) ? 'Link "' + cut(tt, 60) + '"' : '"' + cut(tt, 60) + '"') : t.label.replace(/ (that fails|points to)$/, '')) : cut(x.head, 70);
      rows.push({ thing: true, name: label, url: t ? t.url : (on[0] || {}).url || '', status: t && t.status ? (+t.status ? 'error ' + t.status : String(t.status) === '0' ? 'no answer' : String(t.status)) : '',
        from: on.length ? 'On ' + on.map(r => r.name + ' (' + r.url + ')').join(', ') + (x.rows.length > on.length ? ' and ' + (x.rows.length - on.length) + ' more pages' : '') : '', pageName: (on[0] || {}).name || '', pageUrl: (on[0] || {}).url || '',
        detail: (t && t.status ? (+t.status ? 'Error ' + t.status : 'No answer') : '') }); }
    return rows;
  }
  if (g.members.length === 1) { const x = g.members[0].x; for (const r of x.rows) rows.push(Object.assign({ detail: '' }, r)); }
  else if (/^down/.test(g.key)) for (const { f, x } of g.members) { const r = x.rows[0]; const st = x.target && x.target.status; rows.push(Object.assign({ detail: +st ? 'Server answered error ' + st : 'No answer within 45 seconds', status: +st ? 'error ' + st : 'no answer' }, r, { more: x.pageCount > 1 ? x.pageCount - 1 : 0 })); }
  // Other grouped problems (covered items, spelling, names...): each case leads its row in its own words, then the page, so no page name repeats without saying what is wrong there.
  else for (const { f, x } of g.members) { const on = x.rows.slice(0, 3); rows.push({ thing: true, name: caseName(f, x), url: (on[0] || {}).url || '', status: '', pageName: (on[0] || {}).name || '', pageUrl: (on[0] || {}).url || '',
    from: on.length ? 'On ' + on.map(r => r.name + ' (' + r.url + ')').join(', ') + (x.rows.length > on.length ? ' and ' + (x.rows.length - on.length) + ' more pages' : '') : '', detail: '' }); }
  return rows;
}
const firstShot = g => (g.members.find(m => m.f.shot) || {}).f;
const meaningOf = g => g.members[0].x.meaning;
const foundOf = g => { if (g.menuRows) return g.what; if (g.members.length === 1) return g.members[0].x.what;
  const pages = new Set(g.members.flatMap(m => m.x.rows.map(r => r.path))).size, things = g.members.filter(m => m.x.target && m.x.target.url && m.x.target.label !== 'Server answer').length;
  const noun = /link/i.test(g.head) ? 'broken links' : /image|picture/i.test(g.head) ? 'images' : /file|data/i.test(g.head) ? 'files' : 'cases';
  return g.what + ' ' + (things ? g.members.length + ' ' + noun + ', found on ' + pages + (pages === 1 ? ' page address' : ' page addresses') + '. Each one is listed below with its page.' : 'Found on ' + pages + (pages === 1 ? ' page address.' : ' page addresses.')); };
const whyOf = g => g.why || g.members[0].x.why;
const seenOn = g => { const sc = new Set(), lg = new Set(); g.members.forEach(m => { (m.f.viewports || []).forEach(v => sc.add(v)); (m.f.langs || []).filter(Boolean).forEach(l => lg.add(LANGS[l] || l.toUpperCase())); }); return [[...sc].join(', '), [...lg].join(', ')]; };

// ---------------------------------------------------------------- Word
async function toDocx(run, findings, filter, extra) {
  extra = extra || {};
  const R = facts(run, findings, filter), s = R.s;
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, HeadingLevel, BorderStyle, ShadingType, ImageRun, AlignmentType, PageBreak, Footer, PageNumber, LevelFormat, ExternalHyperlink } = docx;
  const W = 9300, bd = { style: BorderStyle.SINGLE, size: 4, color: '000000' }, borders = { top: bd, bottom: bd, left: bd, right: bd };
  const runs = (t, o) => { // text with clickable addresses
    const out = [], re = /(https?:\/\/[^\s,;)"']+)/g; let last = 0, m; t = clean(t);
    while ((m = re.exec(t))) { if (m.index > last) out.push(new TextRun(Object.assign({ text: t.slice(last, m.index) }, o))); out.push(new ExternalHyperlink({ link: m[1], children: [new TextRun(Object.assign({}, o, { text: m[1], color: '1F4E9E', underline: {} }))] })); last = m.index + m[1].length; }
    if (last < t.length) out.push(new TextRun(Object.assign({ text: t.slice(last) }, o))); return out; };
  const P = (t, o = {}) => new Paragraph({ spacing: { after: 100 }, ...o, children: runs(t, Object.assign({ font: 'Arial', size: 20 }, o.run || {})) });
  const L = (label, t, o = {}) => new Paragraph({ spacing: { after: 90 }, children: [new TextRun({ text: label + ': ', bold: true, font: 'Arial', size: 20 }), ...runs(t, Object.assign({ font: 'Arial', size: 20 }, o))] });
  const H1 = t => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(clean(t))] }), H2 = t => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(clean(t))] }), H3 = t => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(clean(t))] });
  const B = t => new Paragraph({ numbering: { reference: 'b', level: 0 }, spacing: { after: 40 }, children: runs(t, { font: 'Arial', size: 20 }) });
  const N = (t, ref) => new Paragraph({ numbering: { reference: ref, level: 0 }, spacing: { after: 40 }, children: runs(t, { font: 'Arial', size: 20 }) });
  const cell = (t, w, head, color, fill) => new TableCell({ borders, width: { size: w, type: WidthType.DXA }, margins: { top: 50, bottom: 50, left: 90, right: 90 }, shading: head || fill ? { type: ShadingType.CLEAR, fill: fill || 'EDEDED', color: 'auto' } : undefined,
    children: [new Paragraph({ children: runs(t, { font: 'Arial', size: 18, bold: !!head || !!color, color: color || undefined }) })] });
  const T = (widths, head, rows) => new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: widths, rows: [...(head ? [new TableRow({ tableHeader: true, children: head.map((h, i) => cell(h, widths[i], true)) })] : []), ...rows.map(r => new TableRow({ cantSplit: true, children: r.map((c, i) => Array.isArray(c) ? cell(c[0], widths[i], false, c[1], c[2]) : cell(c, widths[i])) }))] });
  const img = (buf, maxW = 600) => { const d = jpegSize(buf); if (!d) return null; const k = Math.min(maxW / d.w, 420 / d.h, 1); return new Paragraph({ spacing: { before: 80, after: 160 }, children: [new ImageRun({ type: 'jpg', data: buf, transformation: { width: Math.round(d.w * k), height: Math.round(d.h * k) }, altText: { title: 'Screenshot', description: 'Screenshot of the problem', name: 'Screenshot' } })] }); };
  const brk = () => new Paragraph({ children: [new PageBreak()] });
  const c = []; let n1 = 0, nref = 0; const S = t => { n1++; return H1(n1 + '. ' + t); }; const numRefs = [];
  const steps = list => { const ref = 'n' + (nref++); numRefs.push(ref); return list.map(t => N(t, ref)); };

  // cover
  c.push(new Paragraph({ spacing: { before: 2400, after: 200 }, children: [new TextRun({ text: 'Website Test Report', font: 'Arial', size: 52, bold: true })] }),
    P(R.siteHost, { run: { size: 30 } }), ...(R.section ? [P('Section: ' + R.section, { run: { size: 26, bold: true } })] : []), P('Website tested: ' + run.start_url), P('Run #' + run.id + ', ' + fmtDate(run.started_at || run.created_at)), P('Prepared with Spotfix Agents'), brk());

  // 1. verdict
  c.push(S('The Verdict'));
  c.push(new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [W], rows: [new TableRow({ children: [new TableCell({ borders: { top: { style: BorderStyle.SINGLE, size: 12, color: LEVEL_HEX[R.health.level] }, bottom: { style: BorderStyle.SINGLE, size: 12, color: LEVEL_HEX[R.health.level] }, left: { style: BorderStyle.SINGLE, size: 12, color: LEVEL_HEX[R.health.level] }, right: { style: BorderStyle.SINGLE, size: 12, color: LEVEL_HEX[R.health.level] } }, margins: { top: 140, bottom: 140, left: 180, right: 180 }, width: { size: W, type: WidthType.DXA },
    children: [new Paragraph({ children: [new TextRun({ text: clean(R.health.verdict), font: 'Arial', size: 23, bold: true, color: LEVEL_HEX[R.health.level] })] })] })] })] }), P(' '));
  c.push(T([3000, 6300], null, [['What was tested', R.pagesLine + ', on ' + (s.viewports || []).length + ' screen sizes (' + (s.viewports || []).join(', ') + ')'], ['Problems to fix', R.groups.length + ' problems (' + R.list.length + ' individual findings, grouped by cause)'],
    ...SEV.map(x => [[SEV_MEANS[x], SEV_HEX[x]], R.gcounts[x] + ' problems (' + R.counts[x] + ' findings)']), ['Not counted as problems', R.noise.length + ' findings that are expected on a test site, valid, or not reliable (listed in section ' + 'Not Counted' + ')'], ['Test duration', dur(s.durationMs)]]));
  c.push(P(' '), H3('Who Needs To Act'), T([5300, 4000], ['Team', 'Problems to fix'], Object.entries(R.owners).sort((a, b) => b[1] - a[1]).map(([o, n]) => [o, String(n)])));

  // Super Bot: roles, figures, security, spending
  const SBS = s.superbot;
  if (SBS) {
    const roles = extra.personas || require('./agents/personas').personaSummary(run, R.all || findings);
    if (roles.length) { c.push(brk(), S('Verdict By Role'), P('Each role tested the product its own way. A role is Ready when it has no critical or high problems and all its tasks passed.'));
      c.push(T([1900, 1700, 5700], ['Role', 'Verdict', 'Why'], roles.map(r => [r.name, [r.verdict, r.verdict === 'Ready' ? '1E7B34' : r.verdict === 'Not run' ? '666666' : r.verdict === 'Ready after fixes' ? 'B54708' : 'B42318'], r.why + (r.score != null ? ' Page review score ' + r.score + '/10.' : '') + (r.aiVerdict ? ' ' + r.aiVerdict : '')])));
      if (roles.some(r => (r.skills || []).length)) c.push(P('Skills each role tested with: what an expert in that role checks. Each task used the skills that apply to it.', { run: { italics: true, size: 18 } }), T([2300, 7000], ['Role', 'Skills'], roles.filter(r => (r.skills || []).length).map(r => [r.name, r.skills.map(k => k.name).join(', ')])));
      for (const r of roles.filter(r => r.brief && r.brief.headline)) { const b = r.brief; c.push(H2(r.name + ': Briefing'), P(b.headline, { run: { bold: true } }));
        if (b.working.length) c.push(L('What is working', b.working.join('; '))); if (b.risks.length) c.push(L('Business risks', b.risks.join('; '))); if (b.systemIssues.length) c.push(L('Problems in the accounting system', b.systemIssues.join('; ')));
        if (b.questions.length) { c.push(P('Questions to ask management:', { run: { bold: true } })); c.push(...steps(b.questions)); }
        if ((r.metrics || []).length) c.push(T([4300, 2300, 2700], ['Business figure', 'Value', 'Healthy range'], r.metrics.map(m => [m.name, m.value, m.rule])));
        c.push(P('Figures are worked out by code from what the accounting system shows; the briefing is written by AI from those figures only. Ranges are common management rules of thumb and can be changed for this role.', { run: { italics: true, size: 18 } })); }
      for (const r of roles.filter(r => (r.tasks || []).length)) { c.push(H2(r.name + ': Tasks Performed'), T([3300, 1500, 4500], ['Task', 'Result', 'What was checked'], r.tasks.map(t => [t.name + (t.standard ? ' (' + t.standard + ')' : ''), [t.pass === true ? 'Passed' : t.pass === false ? 'Failed' : t.status === 'failed' ? 'Not finished' : t.status, t.pass === true ? '1E7B34' : 'B42318'],
        (t.checks || []).map(k => (k.pass ? 'OK ' : 'WRONG ') + k.name + ': expected ' + k.expected + ', shown ' + k.actual).join('; ') || t.note || '']))); }
    }
    const V = SBS.validation || [];
    if (V.length && (!R.section || (filter || {}).lens === 'accuracy' || (filter || {}).persona)) { const vc = k => V.filter(r => r.status === k).length;
      c.push(brk(), S('Figures Checked Against Official Sources'), P(V.length + ' figures and claims were looked up on the internet, official sources first. ' + vc('verified') + ' confirmed, ' + vc('conflict') + ' differ from the official source, ' + vc('outdated') + ' out of date, ' + vc('unverified') + ' could not be confirmed (a business owner must check them).'));
      c.push(T([3000, 1300, 2600, 2400], ['Claim (page)', 'Result', 'Official value and explanation', 'Source'], V.map(r => [r.claim + ' (' + R.ctx.origin + (r.pages || [])[0] + ')', [r.status === 'verified' ? 'Confirmed' : r.status === 'conflict' ? 'Differs' : r.status === 'outdated' ? 'Out of date' : r.status === 'unverified' ? 'Not confirmed' : 'Error', r.status === 'verified' ? '1E7B34' : r.status === 'unverified' ? '666666' : 'B42318'], (r.officialValue ? r.officialValue + '. ' : '') + (r.note || ''), ((r.sources || []).find(x => x.official) || (r.sources || [])[0] || {}).url || 'none found']))); }
    if (SBS.security && (SBS.security.checks || []).length && (!R.section || (filter || {}).lens === 'security')) { c.push(H2('Security Checks (Passive Only)'), T([5000, 1500, 2800], ['Check', 'Result', 'Detail'], SBS.security.checks.map(k => [k.name, [k.pass ? 'Pass' : 'Attention', k.pass ? '1E7B34' : 'B42318'], k.detail || ''])), P('Only ordinary page loads and requests were used. Active testing (trying to break in) needs written authorization and was not done.', { run: { italics: true, size: 18 } })); }
    const props = extra.proposals || []; if (props.length && !R.section) { const st = k => props.filter(x => x.status === k).length; c.push(H2('Proposed Content'), P(props.length + ' content corrections, enrichments and suggestions were proposed: ' + st('approved') + ' approved, ' + st('rejected') + ' rejected, ' + st('proposed') + ' waiting. They are proposals only; nothing on the site was changed. The Excel file lists each one.')); }
    const sp = SBS.spend, cp = SBS.capabilities; if (sp || cp) c.push(P('AI used: ' + (cp ? cp.provider + ' ' + cp.model + (cp.ok ? ' (reads pictures: ' + (cp.vision ? 'yes' : 'no') + ', web search: ' + (cp.webSearch ? 'yes' : 'no') + ')' : ' (key did not work)') : '') + (sp ? '. Spending US$ ' + sp.spentUsd.toFixed(2) + ' of US$ ' + sp.capUsd.toFixed(2) + (sp.stoppedAtCap ? ', limit reached so some AI checks did not run' : '') : '') + '.' + ((SBS.skipped || []).length ? ' Skipped: ' + SBS.skipped.join(' ') : ''), { run: { italics: true, size: 18 } }));
  }

  // 2. server outage
  if (R.health.unstable && !R.section) {
    c.push(brk(), S('The Server Was Down During The Test'),
      P('While the agents were testing, the website\'s server stopped answering for ' + R.health.down.length + ' of ' + R.health.total + ' page addresses. When a page does not open, everything on it fails too: its images, its files and the links that lead to it. That is why many findings in this report repeat the same failure. Fix the server, then run the test again: most of those findings will disappear.'),
      P('Pages that did not open:', { run: { bold: true } }));
    const downRows = R.real.filter(f => (f.rule === 'page-error' || f.rule === 'missing-translation') && R.health.down.includes(((f.pages || [])[0] || '').replace(/\/+$/, '') || '/')).map(f => { const r = f.x.rows[0], st = (f.evidence || {}).status; return [r.name, r.url, r.from, +st ? 'Error ' + st : 'No answer']; });
    c.push(T([2300, 3100, 2700, 1200], ['Page', 'Full address', 'How visitors reach it', 'Server answer'], downRows));
    c.push(P(' '), P('What error 502 means: the web server is up, but the website application behind it (the program that builds the pages, usually with the CMS) did not answer. "No answer" means the server did not respond within 45 seconds. Both point to the application or CMS being stopped, crashing or overloaded.', { run: { italics: true, size: 18 } }));
  }

  // 3. top problems
  const top = R.groups.filter(g => g.severity === 'critical' || g.severity === 'high').slice(0, 12);
  if (top.length) { c.push(brk(), S('Fix These First'), P('The most serious problems, each in one line. Details follow later in the report.'));
    c.push(T([500, 4100, 2700, 2000], ['#', 'Problem', 'Where', 'Who fixes it'], top.map((g, i) => { const r = whereRows(g, 1)[0] || {}; return [String(i + 1), [cut(g.head, 150), SEV_HEX[g.severity]], r.name ? r.name + (Math.max(g.members.length, g.members[0].x.pageCount) > 1 ? ' and ' + (Math.max(g.members.length, g.members[0].x.pageCount) - 1) + ' more' : '') : '', g.owner]; }))); }

  // 4. how to read
  c.push(S('How To Read This Report'),
    P('Each problem below has the same parts:'), B('A screenshot of the problem, when there is something to see.'), B('What it means: the definition of the check, in plain words.'), B('The problem found: exactly what the agents saw.'), B('Why it matters and How to fix: the effect on visitors, and the change that removes it.'),
    B('Where it happens: the page name, its full address (click to open) and how a visitor gets there.'), B('How to check: steps anyone can follow to see the problem.'), B('Technical details: for developers, at the end of each problem.'),
    P('Severity: Critical stops visitors and must be fixed now. High is serious and should be fixed before launch. Medium is noticeable. Low is polish.'),
    P('"Page addresses" counts each page once per language: the English and the Arabic version of a page are two addresses.', { run: { italics: true, size: 18 } }));

  // 5. problems by area
  c.push(H2('Problems By Area'), T([4300, 2500, 2500], ['Area', 'Problems', 'Findings'], R.areas.filter(a => a.findings).map(a => [a.name, String(a.problems), String(a.findings)])));

  // 6. the problems
  for (const a of R.areas) {
    const gs = R.groups.filter(g => g.lens === a.k); if (!gs.length) continue;
    c.push(brk(), S(a.name + ' (' + gs.length + (gs.length === 1 ? ' problem)' : ' problems)'))); let n2 = 0;
    for (const g of gs) {
      n2++; c.push(H2(n1 + '.' + n2 + ' ' + g.head));
      const [sc, lg] = seenOn(g);
      const f0 = g.members[0].f; c.push(T([2200, 7100], null, [['Severity', [SEV_MEANS[g.severity], SEV_HEX[g.severity]]], ['Who fixes it', g.owner], ['Seen on', [sc, lg].filter(Boolean).join(' · ') || 'Whole site'],
        ...(f0.source === 'ai' || f0.source === 'persona' ? [['Found by', (f0.source === 'persona' ? 'Persona review' : 'AI check') + (f0.confidence != null ? ', ' + Math.round(f0.confidence * 100) + '% sure' : '')]] : []),
        ...(f0.verify ? [['Re-checked', f0.verify.status === 'confirmed' ? 'Confirmed. ' + f0.verify.how : f0.verify.how]] : []), ...(f0.review && f0.review !== 'pending' ? [['Reviewed', (f0.review === 'approved' ? 'Approved' : 'Rejected') + (f0.reviewed_name ? ' by ' + f0.reviewed_name : '')]] : [])]));
      const shotF = firstShot(g), im = shotF && img(shotF.shot);
      c.push(im || P(g.members[0].f.rule === 'page-error' || g.members[0].f.rule === 'missing-translation' ? 'No screenshot: the page did not open, so there is nothing on screen to show.' : 'No screenshot: this was measured in the page code or the network, not on screen.', { run: { italics: true, size: 18, color: '555555' }, spacing: { before: 80, after: 80 } }));
      if (meaningOf(g)) c.push(L('What it means (definition)', meaningOf(g)));
      c.push(L('The problem found', foundOf(g)));
      if (whyOf(g)) c.push(L('Why it matters', whyOf(g)));
      if (g.fix) c.push(L('How to fix', g.fix, { bold: true }));
      const rows = whereRows(g, 40), more = whereRows(g).length - rows.length;
      c.push(H3('Where It Happens'));
      if (rows.length && rows[0].thing && rows.some(r => r.url !== r.pageUrl)) c.push(T([2300, 3000, 2600, 1400], [/link/i.test(g.head) ? 'Broken link' : 'What fails', 'Full address it points to', 'Page it is on', 'Result'], rows.map(r => [r.name, r.url, r.pageName + (r.pageUrl ? ': ' + r.pageUrl : ''), r.status || ''])));
      else if (rows.length && rows[0].thing) c.push(T([4300, 2200, 2800], ['What was found', 'Page', 'Full address'], rows.map(r => [r.name, r.pageName, r.pageUrl])));
      const hasDetail = rows.some(r => r.detail);
      if (!(rows.length && rows[0].thing)) c.push(hasDetail ? T([2000, 2800, 2300, 2200], [g.menuRows ? 'Menu link' : 'Page', g.menuRows ? 'Menu shown on' : 'Full address', g.menuRows ? 'Where it sits in the menu' : 'How visitors reach it', 'What fails'], rows.map(r => [r.name + (r.more ? ' (and ' + r.more + ' more pages)' : ''), r.url, r.from, r.detail || '']))
        : T([2500, 3600, 3200], ['Page', 'Full address', 'How visitors reach it'], rows.map(r => [r.name + (r.more ? ' (and ' + r.more + ' more pages)' : ''), r.url, r.from])));
      if (more > 0) c.push(P('And ' + more + ' more. The Excel file lists all of them.', { run: { italics: true, size: 18 } }));
      const st = g.members[0].x.steps; if (st.length) { c.push(H3('How To Check')); c.push(...steps(st)); }
      const m0 = g.members[0];
      c.push(P('Technical details: ' + E.fullify(R.ctx, g.members.slice(0, 3).map(m => m.f.title).join(' | ') + (m0.f.detail && !/^Visible text/.test(m0.f.detail) ? '. ' + m0.f.detail : '')) + (m0.f.selector ? '. Element: ' + m0.f.selector.slice(0, 240) : '') + '. Check: ' + m0.f.rule + (m0.f.source === 'ai' ? ' (AI review' + (m0.f.confidence ? ', ' + Math.round(m0.f.confidence * 100) + '% sure' : '') + ')' : '') + (m0.f.issue_code ? '. Issue: ' + m0.f.issue_code : ''), { run: { size: 16, color: '555555' } }));
    }
  }

  // 7. not counted
  if (R.noise.length) { c.push(brk(), S('Not Counted As Problems (' + R.noise.length + ')'), P('The agents flagged these, but they are not real problems for this website, so they are left out of the counts above. They are listed so nothing is hidden.'));
    c.push(T([4300, 5000], ['What the agents flagged', 'Why it is not counted'], R.noise.map(f => [f.x.head + ' (' + ((f.x.rows[0] || {}).url || '') + ')', f.noise]))); }

  // 8. checklist
  if (R.checklist.length && !R.section) { c.push(brk(), S('Launch Readiness Checklist'), P('Each item is marked from this run: Failed (problems found), Passed (checked, nothing found), Partly checked (only part can be checked automatically) or Needs a person. The number is how many findings sit behind the item. Give every item that is not Passed an owner and a date.'));
    for (const g of R.checklist) c.push(H2(g.category), T([1900, 7400], ['Status', 'Item'], g.items.map(i => [[i.status + (i.count ? ' (' + i.count + ')' : ''), CK_HEX[i.status]], i.text + (i.note ? '. ' + i.note : '')]))); }

  // 9. menu
  const menu = s.menu || {};
  if (Object.keys(menu).length && (!R.section || (filter || {}).lens === 'nav')) {
    c.push(brk(), S('Menu Structure The Agents Found'));
    for (const [lg, tree] of Object.entries(menu)) {
      if (lg.startsWith('mobile:')) { c.push(H2('Phone Menu (' + (LANGS[lg.split(':')[1]] || lg.split(':')[1]) + ')'), P(tree.found ? (tree.links || []).length + ' items open from the menu button: ' + (tree.links || []).map(l => l.label).filter(Boolean).slice(0, 20).join(', ') : 'No menu button was found.')); continue; }
      c.push(H2('Main Menu (' + (LANGS[lg] || lg.toUpperCase()) + ')'), T([2200, 7100], ['Menu item', 'Links it opens (full address, or "no address")'], tree.filter(nd => nd.label).map(nd => [nd.label, nd.children.length ? nd.children.slice(0, 16).map(ch => ch.label + ': ' + (ch.href && !/#$/.test(ch.href) ? ch.href : 'no address')).join('\n') : (nd.href ? 'Direct link: ' + nd.href : 'Nothing opens')])));
    }
  }
  // 10. pages tested
  if ((s.pagesTested || []).length && !R.section) { c.push(brk(), S('Pages Tested')); s.pagesTested.forEach(p => c.push(B(E.pageName(R.ctx, p) + ': ' + R.ctx.origin + p))); }
  c.push(P(' '), P('Limits: the agents check what can be measured automatically (pages that fail, things covered, cut off, broken, missing, untranslated or slow). They do not judge whether a design is attractive, and some findings may be intended. Speed is measured from a data centre without network throttling.', { run: { italics: true, size: 18 } }));

  const bullet = { reference: 'b', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 460, hanging: 240 } } } }] };
  const doc = new Document({ creator: 'Spotfix Agents', title: R.title + ': ' + R.siteHost, numbering: { config: [bullet, ...numRefs.map(r => ({ reference: r, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 460, hanging: 300 } } } }] }))] },
    styles: { default: { document: { run: { font: 'Arial', size: 20 } }, heading1: { run: { font: 'Arial', size: 30, bold: true, color: '000000' }, paragraph: { spacing: { before: 320, after: 140 }, keepNext: true } }, heading2: { run: { font: 'Arial', size: 24, bold: true, color: '000000' }, paragraph: { spacing: { before: 300, after: 100 }, keepNext: true } }, heading3: { run: { font: 'Arial', size: 20, bold: true, color: '333333' }, paragraph: { spacing: { before: 160, after: 80 }, keepNext: true } } } },
    sections: [{ properties: { page: { margin: { top: 1150, bottom: 1150, left: 1300, right: 1300 } } }, footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: R.title + ', ' + R.siteHost + ', run #' + run.id + '   Page ', font: 'Arial', size: 16 }), new TextRun({ children: [PageNumber.CURRENT], font: 'Arial', size: 16 })] })] }) }, children: c }] });
  return Packer.toBuffer(doc);
}

// ---------------------------------------------------------------- PowerPoint
async function toPptx(run, findings, filter, extra) {
  extra = extra || {};
  const R = facts(run, findings, filter), s = R.s, INK = '0B1220', MUTED = '5B6475', LINE = 'D9DEE7', SOFT = 'F6F7FA', FONT = 'Arial';
  const pptx = new PptxGenJS(); pptx.layout = 'LAYOUT_WIDE'; pptx.author = 'Spotfix Agents'; pptx.title = R.title + ': ' + R.siteHost;
  let pageNo = 0;
  const frame = (sl, title) => { pageNo++; sl.background = { color: 'FFFFFF' };
    if (title) sl.addText(clean(title), { x: 0.6, y: 0.35, w: 12.1, h: 0.7, fontFace: FONT, fontSize: 26, bold: true, color: INK });
    sl.addShape(pptx.ShapeType.line, { x: 0.6, y: 7.0, w: 12.1, h: 0, line: { color: LINE, width: 0.75 } });
    sl.addText(R.siteHost + (R.section ? '   ·   ' + R.section : '') + '   ·   Run #' + run.id + '   ·   ' + pageNo, { x: 0.6, y: 7.05, w: 12.1, h: 0.3, fontFace: FONT, fontSize: 9, color: MUTED, align: 'right' }); };
  const box = (sl, x, y, w, h, fill, line) => sl.addShape(pptx.ShapeType.rect, { x, y, w, h, fill: { color: fill || SOFT }, line: { color: line || LINE, width: 0.75 } });
  const divider = (t, sub) => { const sl = pptx.addSlide(); pageNo++; sl.background = { color: INK }; sl.addText(t, { x: 0.8, y: 2.6, w: 11.5, h: 0.9, fontFace: FONT, fontSize: 38, bold: true, color: 'FFFFFF' }); if (sub) sl.addText(sub, { x: 0.8, y: 3.55, w: 11.5, h: 1, fontFace: FONT, fontSize: 16, color: 'C8D0DE', valign: 'top' }); };

  // cover
  let sl = pptx.addSlide(); sl.background = { color: INK };
  sl.addText('Website Test Report', { x: 0.8, y: 2.1, w: 11.5, h: 1, fontFace: FONT, fontSize: 44, bold: true, color: 'FFFFFF' });
  sl.addText(R.siteHost + (R.section ? ': ' + R.section : ''), { x: 0.8, y: 3.15, w: 11.5, h: 0.6, fontFace: FONT, fontSize: 24, color: 'AFC0FF' });
  sl.addText(fmtDate(run.started_at || run.created_at) + '   ·   ' + R.pagesLine + '   ·   ' + (s.viewports || []).length + ' screen sizes', { x: 0.8, y: 3.9, w: 11.5, h: 0.4, fontFace: FONT, fontSize: 14, color: 'C8D0DE' });
  sl.addText('Prepared with Spotfix Agents', { x: 0.8, y: 6.5, w: 11.5, h: 0.4, fontFace: FONT, fontSize: 12, color: '8592A8' });

  // verdict
  sl = pptx.addSlide(); frame(sl, 'The Verdict');
  const lv = LEVEL_HEX[R.health.level];
  box(sl, 0.6, 1.2, 12.1, 1.75, 'FFFFFF', lv); sl.addShape(pptx.ShapeType.rect, { x: 0.6, y: 1.2, w: 0.12, h: 1.75, fill: { color: lv }, line: { color: lv, width: 0 } });
  sl.addText(clean(R.health.verdict), { x: 0.95, y: 1.25, w: 11.6, h: 1.65, fontFace: FONT, fontSize: 16, bold: true, color: lv, valign: 'middle' });
  const kp = [[R.groups.length, 'Problems to fix', 'grouped from ' + R.list.length + ' findings'], [R.gcounts.critical + R.gcounts.high, 'Critical or high', 'fix before launch'], R.health.unstable ? [R.health.down.length, 'Pages that did not open', 'of ' + R.health.total + ' page addresses'] : [R.gcounts.medium, 'Medium', 'noticeable, fix soon'], [R.noise.length, 'Not counted', 'expected, valid or unreliable']];
  kp.forEach((k, i) => { const x = 0.6 + i * 3.075; box(sl, x, 3.25, 2.9, 1.6); sl.addText(String(k[0]), { x: x + 0.2, y: 3.3, w: 2.5, h: 0.75, fontFace: FONT, fontSize: 32, bold: true, color: i === 1 || (i === 2 && R.health.unstable) ? 'B42318' : INK });
    sl.addText([{ text: k[1], options: { bold: true, color: INK, fontSize: 12, breakLine: true } }, { text: k[2], options: { color: MUTED, fontSize: 10.5 } }], { x: x + 0.2, y: 4.05, w: 2.6, h: 0.7, fontFace: FONT, valign: 'top' }); });
  sl.addText('Who needs to act', { x: 0.6, y: 5.1, w: 6, h: 0.35, fontFace: FONT, fontSize: 13, bold: true, color: INK });
  const ow = Object.entries(R.owners).sort((a, b) => b[1] - a[1]).slice(0, 5), mx = Math.max(1, ...ow.map(o => o[1]));
  ow.forEach(([o, n], i) => { const y = 5.5 + i * 0.28; sl.addText(o, { x: 0.6, y, w: 3.2, h: 0.25, fontFace: FONT, fontSize: 10.5, color: INK, valign: 'middle' }); sl.addShape(pptx.ShapeType.rect, { x: 3.85, y: y + 0.05, w: Math.max(0.05, 7.6 * n / mx), h: 0.16, fill: { color: '5B6B8C' }, line: { color: '5B6B8C', width: 0 } }); sl.addText(String(n) + (n === 1 ? ' problem' : ' problems'), { x: 3.95 + 7.6 * n / mx, y, w: 1.4, h: 0.25, fontFace: FONT, fontSize: 10, color: MUTED, valign: 'middle' }); });

  // Super Bot: verdict by role, figures checked
  const SBS = s.superbot;
  if (SBS) {
    const roles = extra.personas || require('./agents/personas').personaSummary(run, R.all || findings);
    if (roles.length) { sl = pptx.addSlide(); frame(sl, 'Verdict By Role');
      const VC = { Ready: '1E7B34', 'Ready after fixes': 'B54708', 'Not ready': 'B42318', 'Not run': '6B7280' };
      roles.slice(0, 10).forEach((r, i) => { const col = i < 5 ? 0 : 1, y = 1.25 + (i % 5) * 1.12, x = 0.6 + col * 6.15; box(sl, x, y, 5.95, 1.0);
        sl.addText(r.name, { x: x + 0.15, y: y + 0.08, w: 3.6, h: 0.35, fontFace: FONT, fontSize: 14, bold: true, color: INK });
        sl.addText(r.verdict, { x: x + 3.85, y: y + 0.1, w: 1.95, h: 0.32, fontFace: FONT, fontSize: 10, bold: true, color: 'FFFFFF', align: 'center', fill: { color: VC[r.verdict] || '6B7280' } });
        sl.addText(cut(r.why + (r.score != null ? ' Review score ' + r.score + '/10.' : ''), 150), { x: x + 0.15, y: y + 0.45, w: 5.65, h: 0.5, fontFace: FONT, fontSize: 10, color: MUTED, valign: 'top' }); });
      const tasks = roles.flatMap(r => (r.tasks || []).map(t => Object.assign({ role: r.name }, t)));
      if (tasks.length) { sl = pptx.addSlide(); frame(sl, 'Tasks Performed In The Test Environment');
        tasks.slice(0, 10).forEach((t, i) => { const y = 1.2 + i * 0.56; box(sl, 0.6, y, 12.1, 0.5); const ok = t.pass === true;
          sl.addText(ok ? 'Passed' : t.pass === false ? 'Failed' : 'Not finished', { x: 0.7, y: y + 0.1, w: 1.3, h: 0.3, fontFace: FONT, fontSize: 9.5, bold: true, color: 'FFFFFF', align: 'center', fill: { color: ok ? '1E7B34' : 'B42318' } });
          sl.addText(cut(t.role + ': ' + t.name, 70), { x: 2.1, y, w: 4.6, h: 0.5, fontFace: FONT, fontSize: 11, bold: true, color: INK, valign: 'middle' });
          sl.addText(cut((t.checks || []).filter(k => !k.pass).map(k => k.name + ': expected ' + k.expected + ', shown ' + k.actual).join('; ') || (ok ? 'All checks matched the correct answer.' : t.note || ''), 140), { x: 6.8, y, w: 5.8, h: 0.5, fontFace: FONT, fontSize: 9.5, color: MUTED, valign: 'middle' }); }); } }
    const V = SBS.validation || [];
    if (V.length && !R.section) { sl = pptx.addSlide(); frame(sl, 'Figures Checked Against Official Sources'); const vc = k => V.filter(r => r.status === k).length;
      [[vc('verified'), 'Confirmed', '1E7B34'], [vc('conflict'), 'Differ from official', 'B42318'], [vc('outdated'), 'Out of date', 'B54708'], [vc('unverified'), 'Need a business owner', '6B7280']].forEach((k, i) => { const x = 0.6 + i * 3.075; box(sl, x, 1.2, 2.9, 1.2); sl.addText(String(k[0]), { x: x + 0.2, y: 1.25, w: 2.5, h: 0.6, fontFace: FONT, fontSize: 28, bold: true, color: k[2] }); sl.addText(k[1], { x: x + 0.2, y: 1.85, w: 2.6, h: 0.4, fontFace: FONT, fontSize: 11, color: INK }); });
      V.filter(r => r.status === 'conflict' || r.status === 'outdated').slice(0, 6).forEach((r, i) => { const y = 2.7 + i * 0.7; box(sl, 0.6, y, 12.1, 0.62, 'FFFFFF');
        sl.addText([{ text: cut(r.claim, 110), options: { bold: true, color: INK, fontSize: 11, breakLine: true } }, { text: cut('Official: ' + (r.officialValue || 'see source') + '. ' + (((r.sources || []).find(x => x.official) || {}).url || ''), 150), options: { color: MUTED, fontSize: 9.5 } }], { x: 0.75, y, w: 11.8, h: 0.62, fontFace: FONT, valign: 'middle' }); }); }
  }

  // server outage
  if (R.health.unstable && !R.section) {
    sl = pptx.addSlide(); frame(sl, 'The Server Was Down During The Test');
    sl.addText('While testing, the server stopped answering for ' + R.health.down.length + ' of ' + R.health.total + ' page addresses. When a page does not open, its images, files and the links to it fail too, so many findings repeat this one failure. Fix the server, then run the test again.', { x: 0.6, y: 1.1, w: 12.1, h: 0.8, fontFace: FONT, fontSize: 13, color: '344054', valign: 'top' });
    const downs = R.real.filter(f => (f.rule === 'page-error' || f.rule === 'missing-translation') && R.health.down.includes(((f.pages || [])[0] || '').replace(/\/+$/, '') || '/'));
    downs.slice(0, 16).forEach((f, i) => { const col = i < 8 ? 0 : 1, y = 2.0 + (i % 8) * 0.6, x = 0.6 + col * 6.1, r = f.x.rows[0], st = (f.evidence || {}).status;
      box(sl, x, y, 5.95, 0.52); sl.addText([{ text: cut(r.name, 60), options: { bold: true, color: INK, fontSize: 10.5, breakLine: true } }, { text: cut(r.url, 85), options: { color: '1F4E9E', fontSize: 8.5, hyperlink: { url: r.url } } }], { x: x + 0.12, y, w: 4.75, h: 0.52, fontFace: FONT, valign: 'middle', margin: 0 });
      sl.addText(+st ? 'Error ' + st : 'No answer', { x: x + 4.9, y: y + 0.12, w: 0.95, h: 0.28, fontFace: FONT, fontSize: 9, bold: true, color: 'FFFFFF', align: 'center', fill: { color: 'B42318' } }); });
    if (downs.length > 16) sl.addText('And ' + (downs.length - 16) + ' more. The Word and Excel files list every page.', { x: 0.6, y: 6.75, w: 12.1, h: 0.25, fontFace: FONT, fontSize: 10, color: MUTED });
  }

  // fix first
  const top = R.groups.filter(g => g.severity === 'critical' || g.severity === 'high').slice(0, 8);
  if (top.length) { sl = pptx.addSlide(); frame(sl, 'Fix These First');
    top.forEach((g, i) => { const y = 1.2 + i * 0.7, r = whereRows(g, 1)[0] || {}, many = Math.max(g.members.length, g.members[0].x.pageCount);
      box(sl, 0.6, y, 12.1, 0.6, 'F7F8FB'); sl.addShape(pptx.ShapeType.rect, { x: 0.6, y, w: 0.08, h: 0.6, fill: { color: SEV_HEX[g.severity] }, line: { color: SEV_HEX[g.severity], width: 0 } });
      sl.addText(String(i + 1), { x: 0.8, y, w: 0.45, h: 0.6, fontFace: FONT, fontSize: 16, bold: true, color: INK, valign: 'middle' });
      sl.addText([{ text: cut(g.head, 105), options: { bold: true, color: INK, fontSize: 12.5, breakLine: true } }, { text: (r.name ? cut(r.name, 60) + (many > 1 ? ' and ' + (many - 1) + ' more' : '') : '') + '   ·   ' + g.owner, options: { color: MUTED, fontSize: 10 } }], { x: 1.25, y, w: 9.7, h: 0.6, fontFace: FONT, valign: 'middle', margin: 0 });
      sl.addText(cap(g.severity), { x: 11.1, y: y + 0.14, w: 1.45, h: 0.32, fontFace: FONT, fontSize: 10.5, bold: true, color: 'FFFFFF', align: 'center', fill: { color: SEV_HEX[g.severity] } }); }); }

  // by area (bars, no scores)
  const ar = R.areas.filter(a => a.problems);
  if (ar.length > 1) { sl = pptx.addSlide(); frame(sl, 'Problems By Area');
    const am = Math.max(1, ...ar.map(a => a.problems));
    ar.forEach((a, i) => { const y = 1.4 + i * 0.72; sl.addText(a.name, { x: 0.6, y, w: 3.6, h: 0.5, fontFace: FONT, fontSize: 13, bold: true, color: INK, valign: 'middle' });
      sl.addShape(pptx.ShapeType.rect, { x: 4.3, y: y + 0.1, w: Math.max(0.06, 6.6 * a.problems / am), h: 0.3, fill: { color: '5B6B8C' }, line: { color: '5B6B8C', width: 0 } });
      sl.addText(a.problems + (a.problems === 1 ? ' problem' : ' problems') + ' (' + a.findings + ' findings)', { x: 4.4 + 6.6 * a.problems / am, y, w: 2.5, h: 0.5, fontFace: FONT, fontSize: 11, color: MUTED, valign: 'middle' }); });
    sl.addText('A problem is one thing to fix. Findings are every place the agents saw it.', { x: 0.6, y: 6.6, w: 12.1, h: 0.3, fontFace: FONT, fontSize: 10.5, color: MUTED }); }

  // one slide per problem
  const per = R.groups.filter(g => g.severity !== 'low').slice(0, 40);
  if (per.length) divider('The Problems', per.length + ' critical, high and medium problems follow, one per slide: what it means, what we found, why it matters, how to fix it, who fixes it, and where it happens with the full page address.' + (R.groups.length > per.length ? ' The Word report and the Excel file list all ' + R.groups.length + '.' : ''));
  for (const g of per) {
    sl = pptx.addSlide(); frame(sl, null);
    sl.addText(cap(g.severity), { x: 0.6, y: 0.38, w: 1.25, h: 0.34, fontFace: FONT, fontSize: 10.5, bold: true, color: 'FFFFFF', align: 'center', fill: { color: SEV_HEX[g.severity] } });
    sl.addText(g.area + '   ·   Who fixes it: ' + g.owner, { x: 2.0, y: 0.38, w: 10.7, h: 0.34, fontFace: FONT, fontSize: 10.5, bold: true, color: MUTED, valign: 'middle' });
    sl.addText(cut(g.head, 130), { x: 0.6, y: 0.8, w: 12.1, h: 0.75, fontFace: FONT, fontSize: 19, bold: true, color: INK, valign: 'top' });
    const sf = firstShot(g), d = sf && jpegSize(sf.shot), IW = 5.6, IH = 3.55; let rx = 0.6, rw = 12.1;
    if (d) { const k = Math.min(IW / d.w, IH / d.h), w = d.w * k, h = d.h * k; sl.addImage({ data: 'data:image/jpeg;base64,' + sf.shot.toString('base64'), x: 0.6, y: 1.65, w, h }); sl.addShape(pptx.ShapeType.rect, { x: 0.6, y: 1.65, w, h, fill: { type: 'none' }, line: { color: LINE, width: 0.75 } }); rx = 0.6 + w + 0.35; rw = 12.7 - rx; }
    const fs = rw > 8 ? 11.5 : 10.5, lim = rw > 8 ? 330 : 230, parts = [];
    const add = (h, t) => { if (!t) return; parts.push({ text: h, options: { bold: true, color: INK, fontSize: fs + 0.5, breakLine: true } }); parts.push({ text: cut(t, lim), options: { color: '344054', fontSize: fs, breakLine: true, paraSpaceAfter: 6 } }); };
    add('What it means', meaningOf(g)); add('The problem found', foundOf(g)); add('Why it matters', whyOf(g)); add('How to fix', g.fix);
    if (d) sl.addText(parts, { x: rx, y: 1.65, w: rw, h: 3.6, fontFace: FONT, valign: 'top', margin: 0 });
    // where it happens: boxed rows. For links, files and images the broken thing leads the row: its text, full address, result, and the page it is on.
    const rows = whereRows(g), noShot = !d, lines = parts.reduce((a, p) => a + (p.options.bold ? 1 : Math.ceil(String(p.text).length / 165)), 0);
    const y0 = noShot ? Math.max(2.9, Math.min(4.05, 1.75 + lines * 0.24 + 0.15)) : 5.35, n = noShot ? Math.max(3, Math.min(8, Math.floor((6.85 - y0 - 0.32) / 0.5))) : 3, show = rows.slice(0, n);
    if (noShot) sl.addText(parts, { x: 0.6, y: 1.65, w: 12.1, h: 2.3, fontFace: FONT, valign: 'top', margin: 0, fit: 'shrink' });
    sl.addText('Where it happens' + (rows.length > n ? ' (first ' + n + ' of ' + rows.length + ', all in the Word and Excel files)' : ''), { x: 0.6, y: y0, w: 12.1, h: 0.28, fontFace: FONT, fontSize: 11, bold: true, color: INK });
    show.forEach((r, i) => { const y = y0 + 0.32 + i * 0.5; box(sl, 0.6, y, 12.1, 0.45);
      const runs = r.thing
        ? (r.url === r.pageUrl ? [{ text: cut(r.name, 85) + '   ', options: { bold: true, color: INK } }, { text: 'on ' + cut(r.pageName, 45) + '  ', options: { color: MUTED } }, { text: cut(r.pageUrl, 80), options: { color: '1F4E9E', hyperlink: { url: r.pageUrl } } }]
          : [{ text: cut(r.name, 85) + (r.status ? '  (' + r.status + ')' : '') + '   ', options: { bold: true, color: INK } }, { text: cut(r.url, 80), options: { color: '1F4E9E', hyperlink: { url: r.url } } }, { text: '   ·   on ' + cut(r.pageName, 40) + ' ' + cut(r.pageUrl, 60), options: { color: MUTED } }])
        : [{ text: cut(r.name, 55) + '   ', options: { bold: true, color: INK } }, { text: cut(r.url, 95), options: { color: '1F4E9E', hyperlink: { url: r.url } } }, { text: '   ·   ' + cut(r.from, 120 - Math.min(95, r.url.length)), options: { color: MUTED } }];
      sl.addText(runs, { x: 0.72, y, w: 11.9, h: 0.45, fontFace: FONT, fontSize: 9.5, valign: 'middle', margin: 0 }); });
  }
  const lows = R.groups.filter(g => g.severity === 'low');
  if (lows.length) { sl = pptx.addSlide(); frame(sl, 'Low Severity: Polish (' + lows.length + ')');
    sl.addText(lows.slice(0, 16).map(g => ({ text: cut(g.head, 120) + '  (' + g.owner + ')', options: { bullet: true, breakLine: true } })), { x: 0.6, y: 1.2, w: 12.1, h: 5.6, fontFace: FONT, fontSize: 12, color: '344054', valign: 'top', paraSpaceAfter: 4 }); }
  if (R.noise.length) { sl = pptx.addSlide(); frame(sl, 'Not Counted As Problems (' + R.noise.length + ')');
    sl.addText('The agents flagged these, but they are not real problems here. Listed so nothing is hidden.', { x: 0.6, y: 1.05, w: 12.1, h: 0.4, fontFace: FONT, fontSize: 12, color: MUTED });
    R.noise.slice(0, 8).forEach((f, i) => { const y = 1.55 + i * 0.64; box(sl, 0.6, y, 12.1, 0.56); sl.addText([{ text: cut(f.x.head, 100), options: { bold: true, color: INK, fontSize: 11, breakLine: true } }, { text: cut(f.noise, 150), options: { color: MUTED, fontSize: 10 } }], { x: 0.75, y, w: 11.8, h: 0.56, fontFace: FONT, valign: 'middle', margin: 0 }); }); }
  // checklist, one slide per two categories
  if (!R.section) for (let gi = 0; gi < R.checklist.length; gi += 2) { sl = pptx.addSlide(); frame(sl, 'Launch Readiness Checklist');
    R.checklist.slice(gi, gi + 2).forEach((g, k) => { const x = 0.6 + k * 6.15; sl.addText(g.category, { x, y: 1.15, w: 5.95, h: 0.4, fontFace: FONT, fontSize: 14, bold: true, color: INK });
      g.items.forEach((it, j) => { const y = 1.6 + j * 0.5; box(sl, x, y, 5.95, 0.44, 'F7F8FB');
        sl.addText(it.status + (it.count ? ' (' + it.count + ')' : ''), { x: x + 0.08, y: y + 0.07, w: 1.55, h: 0.3, fontFace: FONT, fontSize: 9, bold: true, color: 'FFFFFF', align: 'center', fill: { color: CK_HEX[it.status] } });
        sl.addText(cut(it.text, 92), { x: x + 1.72, y, w: 4.18, h: 0.44, fontFace: FONT, fontSize: 9.5, color: INK, valign: 'middle' }); }); }); }
  sl = pptx.addSlide(); frame(sl, 'Next Steps');
  const next = (R.health.unstable ? ['Server and hosting team: find out why the website application stopped answering during the test, fix it, and confirm every page in the outage list opens.', 'Run the agents again on a stable server. Findings caused by the outage will disappear; what is left is the real list.'] : [])
    .concat(['Fix the critical and high problems first; each slide names the team that usually owns it.', 'Use the Excel file to assign each problem an owner and a date.', 'When fixes are live, run the agents again: problems that are gone are confirmed fixed, and ones still there are marked still there.']);
  sl.addText(next.map(t => ({ text: t, options: { bullet: { type: 'number' }, breakLine: true } })), { x: 0.6, y: 1.35, w: 12.1, h: 5, fontFace: FONT, fontSize: 16, color: INK, valign: 'top', paraSpaceAfter: 14 });
  return pptx.write({ outputType: 'nodebuffer' });
}

// ---------------------------------------------------------------- Excel
async function toXlsx(run, findings, filter, extra) {
  extra = extra || {};
  const R = facts(run, findings, filter), s = R.s, wb = new ExcelJS.Workbook(); wb.creator = 'Spotfix Agents';
  const head = (ws, n) => { const r = ws.getRow(1); r.font = { bold: true, color: { argb: 'FFFFFFFF' } }; r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1220' } }; r.alignment = { vertical: 'middle', wrapText: true }; r.height = 30; ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: n } }; };
  const wrap = ws => ws.eachRow((r, n) => { if (n > 1) r.alignment = { vertical: 'top', wrapText: true }; });
  const sevColor = (cell) => { const col = SEV_HEX[String(cell.value).toLowerCase()]; if (col) cell.font = { bold: true, color: { argb: 'FF' + col } }; };
  const link = (cell, url) => { if (url && /^https?:/.test(url)) { cell.value = { text: url, hyperlink: url }; cell.font = { color: { argb: 'FF1F4E9E' }, underline: true }; } };

  // Read Me
  const rm = wb.addWorksheet('Read Me'); rm.columns = [{ width: 30 }, { width: 110 }];
  [['Report', R.title], ['Website', run.start_url], ['Run', '#' + run.id + ', ' + fmtDate(run.started_at || run.created_at)], ...(R.section ? [['Section', R.section]] : []), ['Verdict', R.health.verdict], ['What was tested', R.pagesLine + ', on ' + (s.viewports || []).join(', ')],
    ['Problems to fix', R.groups.length + ' (grouped from ' + R.list.length + ' findings)'], ...SEV.map(x => [SEV_MEANS[x], R.gcounts[x] + ' problems']), ['Not counted', R.noise.length + ' findings (see the Not Counted sheet)'], [],
    ['How to use this file', 'Problems: one row per thing to fix, with an empty Owner, Due Date and Status for your team. All Findings: every place the agents saw a problem, with the full page address. ' + (R.health.unstable ? 'Pages Down: the pages that did not open during the test. ' : '') + 'Use the filters in the header row.']].forEach(r => rm.addRow(r));
  rm.getColumn(1).font = { bold: true }; rm.eachRow(r => r.alignment = { vertical: 'top', wrapText: true });
  const vr = rm.getRow(R.section ? 5 : 4); vr.getCell(2).font = { bold: true, color: { argb: 'FF' + LEVEL_HEX[R.health.level] } };

  // Problems (grouped)
  const pr = wb.addWorksheet('Problems', { views: [{ state: 'frozen', ySplit: 1 }] });
  pr.columns = [['#', 5], ['Severity', 10], ['Problem', 48], ['What It Means (Definition)', 50], ['The Problem Found', 55], ['Why It Matters', 45], ['How To Fix', 50], ['Who Fixes It', 22], ['Area', 20], ['Times Found', 9], ['First Page', 34], ['Full Address', 55], ['How Visitors Reach It', 45], ['All Addresses', 60], ['How To Check', 60], ['Owner', 16], ['Due Date', 12], ['Status', 14], ['Notes', 30]].map(([h, w]) => ({ header: h, width: w }));
  R.groups.forEach((g, i) => { const rows = whereRows(g), r0 = rows[0] || {};
    const row = pr.addRow([i + 1, cap(g.severity), clean(g.head), clean(meaningOf(g)), clean(foundOf(g)), clean(whyOf(g)), clean(g.fix), g.owner, g.area, g.members.length, r0.name || '', r0.url || '', r0.from || '', rows.slice(0, 80).map(r => r.url + (r.detail ? '  (' + r.detail + ')' : '')).join('\n'), g.members[0].x.steps.map((t, k) => (k + 1) + '. ' + t).join('\n'), '', '', 'Open', '']);
    link(row.getCell(12), r0.url); });
  head(pr, 19); wrap(pr); pr.eachRow((r, n) => { if (n > 1) sevColor(r.getCell(2)); });

  // All findings
  const ws = wb.addWorksheet('All Findings', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [['#', 5], ['Severity', 10], ['Problem', 50], ['What It Means (Definition)', 45], ['The Problem Found', 55], ['Why It Matters', 40], ['How To Fix', 45], ['Who Fixes It', 22], ['Area', 20], ['Page', 34], ['Full Address', 55], ['How Visitors Reach It', 45], ['Other Pages', 60], ['What Fails', 50], ['Screens', 22], ['Languages', 14], ['How To Check', 60], ['Technical Detail', 60], ['Element (For Developers)', 40], ['Check ID', 20], ['State', 10], ['Issue', 10], ['Trend', 10], ['Found By', 14], ['Re-Check', 14], ['Re-Check Details', 50], ['Review', 12], ['Roles', 30]].map(([h, w]) => ({ header: h, width: w }));
  E.order(R.list).forEach((f, i) => { const x = f.x, r0 = x.rows[0] || {};
    const row = ws.addRow([i + 1, cap(f.severity), clean(x.head), clean(x.meaning), clean(x.what), clean(x.why), clean(x.fix), x.owner, x.area, r0.name || '', r0.url || '', r0.from || '', x.rows.slice(1, 60).map(r => r.name + ': ' + r.url).join('\n'), x.target && x.target.url ? x.target.label + ': ' + x.target.url + (x.target.status ? ' (' + x.target.status + ')' : '') : '', x.screens, x.langs, x.steps.map((t, k) => (k + 1) + '. ' + t).join('\n'), clean(x.technical), f.selector || '', f.rule, f.state || '', f.issue_code || '', f.trend || '', f.source === 'persona' ? 'Persona' : f.source === 'ai' ? 'AI' : 'Rule', f.verify ? f.verify.status : '', f.verify ? f.verify.how : '', f.review || 'pending', require('./agents/personas').personasFor(f).join(', ')]);
    link(row.getCell(11), r0.url); });
  head(ws, 28); wrap(ws); ws.eachRow((r, n) => { if (n > 1) sevColor(r.getCell(2)); });

  // Pages down
  if (R.health.unstable && !R.section) { const pd = wb.addWorksheet('Pages Down'); pd.columns = [{ header: 'Page', width: 40 }, { header: 'Full Address', width: 60 }, { header: 'How Visitors Reach It', width: 55 }, { header: 'Server Answer', width: 16 }, { header: 'Screens', width: 30 }];
    R.real.filter(f => (f.rule === 'page-error' || f.rule === 'missing-translation') && R.health.down.includes(((f.pages || [])[0] || '').replace(/\/+$/, '') || '/')).forEach(f => { const r = f.x.rows[0], st = (f.evidence || {}).status; const row = pd.addRow([r.name, r.url, r.from, +st ? 'Error ' + st : 'No answer', f.x.screens]); link(row.getCell(2), r.url); });
    head(pd, 5); wrap(pd); }
  // Not counted
  if (R.noise.length) { const nc = wb.addWorksheet('Not Counted'); nc.columns = [{ header: 'What The Agents Flagged', width: 70 }, { header: 'Why It Is Not Counted', width: 80 }, { header: 'Page', width: 50 }];
    R.noise.forEach(f => nc.addRow([clean(f.x.head), f.noise, (f.x.rows[0] || {}).url || ''])); head(nc, 3); wrap(nc); }
  // Checklist
  if (R.checklist.length && !R.section) { const cs = wb.addWorksheet('Launch Checklist'); cs.columns = [{ header: 'Category', width: 28 }, { header: 'Item', width: 60 }, { header: 'Status', width: 16 }, { header: 'Findings', width: 10 }, { header: 'Note', width: 60 }, { header: 'Owner', width: 18 }, { header: 'Target Date', width: 14 }];
    R.checklist.forEach(g => g.items.forEach(i => cs.addRow([g.category, i.text, i.status, i.count, i.note || '', '', '']))); head(cs, 7); wrap(cs);
    cs.eachRow((r, n) => { if (n > 1) { const c = r.getCell(3), col = CK_HEX[c.value]; if (col) c.font = { bold: true, color: { argb: 'FF' + col } }; } }); }
  // Menu
  const menu = s.menu || {};
  if (Object.keys(menu).length && (!R.section || (filter || {}).lens === 'nav')) { const ms = wb.addWorksheet('Menu'); ms.columns = [{ header: 'Menu', width: 18 }, { header: 'Menu Item', width: 32 }, { header: 'Link', width: 45 }, { header: 'Full Address', width: 70 }];
    for (const [lg, tree] of Object.entries(menu)) { if (lg.startsWith('mobile:')) { (tree.links || []).forEach(l => ms.addRow(['Phone (' + (LANGS[lg.split(':')[1]] || lg) + ')', '', l.label, l.href || 'No address'])); continue; } tree.forEach(nd => { ms.addRow(['Main (' + (LANGS[lg] || lg.toUpperCase()) + ')', nd.label, '', nd.href && !/#$/.test(nd.href) ? nd.href : (nd.children.length ? '' : 'No address')]); nd.children.forEach(ch => ms.addRow(['Main (' + (LANGS[lg] || lg.toUpperCase()) + ')', nd.label, ch.label, ch.href && !/#$/.test(ch.href) ? ch.href : 'No address'])); }); }
    head(ms, 4); }
  if ((s.pagesTested || []).length && !R.section) { const pt = wb.addWorksheet('Pages Tested'); pt.columns = [{ header: 'Page', width: 50 }, { header: 'Full Address', width: 80 }]; s.pagesTested.forEach(p => { const row = pt.addRow([E.pageName(R.ctx, p), R.ctx.origin + p]); link(row.getCell(2), R.ctx.origin + p); }); head(pt, 2); }
  // Super Bot sheets
  const SBS = s.superbot;
  if (SBS) {
    const roles = extra.personas || require('./agents/personas').personaSummary(run, R.all || findings);
    if (roles.length) { const rs = wb.addWorksheet('Roles'); rs.columns = [{ header: 'Role', width: 22 }, { header: 'Kind', width: 10 }, { header: 'Verdict', width: 18 }, { header: 'Why', width: 60 }, { header: 'Critical', width: 9 }, { header: 'High', width: 9 }, { header: 'Medium', width: 9 }, { header: 'Low', width: 9 }, { header: 'Page Review Score', width: 12 }, { header: 'Reviewer Comment', width: 60 }, { header: 'Standards', width: 40 }, { header: 'Skills', width: 50 }];
      roles.forEach(r => rs.addRow([r.name, r.kind, r.verdict, r.why, r.counts.critical, r.counts.high, r.counts.medium, r.counts.low, r.score, r.aiVerdict, (r.standards || []).join(', '), (r.skills || []).map(k => k.name).join(', ')])); head(rs, 12); wrap(rs);
      const br = roles.filter(r => r.brief && r.brief.headline || (r.metrics || []).length);
      if (br.length) { const bs = wb.addWorksheet('CEO Briefing'); bs.columns = [{ header: 'Role', width: 14 }, { header: 'Item', width: 30 }, { header: 'Detail', width: 90 }];
        for (const r of br) { const b = r.brief || {}; [['Headline', b.headline], ['What is working', (b.working || []).join('\n')], ['Business risks', (b.risks || []).join('\n')], ['Accounting system problems', (b.systemIssues || []).join('\n')], ['Questions for management', (b.questions || []).map((q, i) => (i + 1) + '. ' + q).join('\n')]].concat((r.metrics || []).map(m => [m.name, m.value + ' (healthy: ' + m.rule + ')'])).forEach(x => { if (x[1]) bs.addRow([r.name, x[0], x[1]]); }); }
        head(bs, 3); wrap(bs); }
      const tasks = roles.flatMap(r => (r.tasks || []).map(t => [r.name, t.name, t.pass === true ? 'Passed' : t.pass === false ? 'Failed' : t.status === 'failed' ? 'Not finished' : t.status, (t.checks || []).map(k => (k.pass ? 'OK ' : 'WRONG ') + k.name + ': expected ' + k.expected + ', shown ' + k.actual + (k.ref ? ' [' + k.ref + ']' : '')).join('\n'), (t.standard ? 'Rule: ' + t.standard + '. ' : '') + (t.note || ''), (t.steps || []).map(st => st.n + '. ' + st.action + (st.label ? ' "' + st.label + '"' : '') + (st.value ? ' = ' + st.value : '') + (st.error ? ' (failed: ' + st.error + ')' : '')).join('\n')]));
      if (tasks.length) { const ts = wb.addWorksheet('Role Tasks'); ts.columns = [{ header: 'Role', width: 18 }, { header: 'Task', width: 40 }, { header: 'Result', width: 14 }, { header: 'Checks (Expected vs Shown)', width: 70 }, { header: 'What Super Bot Saw', width: 50 }, { header: 'Steps Taken', width: 70 }]; tasks.forEach(t => ts.addRow(t)); head(ts, 6); wrap(ts); } }
    if ((SBS.validation || []).length) { const vs = wb.addWorksheet('Figures Checked'); vs.columns = [{ header: 'Claim', width: 50 }, { header: 'As Written On The Site', width: 50 }, { header: 'Pages', width: 45 }, { header: 'Result', width: 14 }, { header: 'Official Value', width: 40 }, { header: 'Explanation', width: 55 }, { header: 'Confidence', width: 11 }, { header: 'Official Sources', width: 60 }, { header: 'Other Sources', width: 60 }];
      SBS.validation.forEach(r => vs.addRow([r.claim, r.text, (r.pages || []).map(p => R.ctx.origin + p).join('\n'), r.status, r.officialValue, r.note, r.confidence != null ? Math.round(r.confidence * 100) + '%' : '', (r.sources || []).filter(x => x.official).map(x => x.url).join('\n'), (r.sources || []).filter(x => !x.official).map(x => x.url).join('\n')])); head(vs, 9); wrap(vs); }
    const props = extra.proposals || [];
    if (props.length) { const ps = wb.addWorksheet('Proposed Content'); ps.columns = [{ header: 'ID', width: 8 }, { header: 'Page', width: 45 }, { header: 'Language', width: 9 }, { header: 'Kind', width: 10 }, { header: 'Title', width: 35 }, { header: 'Current Text', width: 50 }, { header: 'Proposed Text', width: 60 }, { header: 'Edited Text', width: 50 }, { header: 'Why', width: 45 }, { header: 'Needs A Source', width: 10 }, { header: 'Status', width: 12 }, { header: 'Decided By', width: 18 }];
      props.forEach(p => ps.addRow(['P-' + p.id, p.url || p.page, (p.lang || '').toUpperCase(), p.kind, p.title, p.current, p.proposed, p.edited, p.reason, p.needs_source ? 'Yes' : 'No', p.status, p.decided_name || ''])); head(ps, 12); wrap(ps); }
    if (SBS.security && (SBS.security.checks || []).length) { const ss = wb.addWorksheet('Security Checks'); ss.columns = [{ header: 'Check (Passive Only)', width: 45 }, { header: 'Result', width: 12 }, { header: 'Detail', width: 70 }]; SBS.security.checks.forEach(k => ss.addRow([k.name, k.pass ? 'Pass' : 'Attention', k.detail || ''])); head(ss, 3); wrap(ss); }
    const sp = SBS.spend; if (sp) { const sx = wb.addWorksheet('AI Spending'); sx.columns = [{ header: 'Item', width: 36 }, { header: 'Value', width: 50 }]; [['Model', SBS.capabilities ? SBS.capabilities.provider + ' ' + SBS.capabilities.model : ''], ['Limit (US$)', sp.capUsd], ['Spent (US$)', sp.spentUsd], ['AI calls', sp.calls], ['Web searches', sp.webSearches], ['Limit reached', sp.stoppedAtCap ? 'Yes' : 'No']].concat(Object.entries(sp.byTask || {}).map(([k, v]) => ['Task: ' + k, v.calls + ' calls, US$ ' + v.usd])).forEach(r => sx.addRow(r)); head(sx, 2); }
  }
  return wb.xlsx.writeBuffer();
}

module.exports = { toDocx, toPptx, toXlsx, jpegSize, facts };
