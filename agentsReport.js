'use strict';
// Exports of one Spotfix Agents run, for developers and for management: a Word report, a PowerPoint deck and an
// Excel workbook. Written for people who were not there: every problem says what it means, what was found, why it
// matters, how to fix it, who usually fixes it, where it happens (page name, full address, how a visitor gets
// there) and how to check it. Findings that share a cause are grouped; findings that are not real problems are
// listed apart; a server outage during the test is called out first. The plain wording comes from explain.js.
// Every export can be the whole run or one section (the same filters as the run screen), in English or in Arabic
// (right to left, with the Arabic of explain-ar.js and reportLang-ar.js).
const docx = require('docx');
const PptxGenJS = require('pptxgenjs');
const ExcelJS = require('exceljs');
const E = require('./explain');
const XA = require('./explain-ar');
const RL = require('./reportLang');

const SEV = E.SEV, AREA = E.AREA;
let CK = null; try { CK = require('./agents/checklist'); } catch {}
const CK_HEX = { 'Passed': '17643A', 'Failed': 'B42318', 'Partly checked': 'A16207', 'Needs a person': '475467', 'Not checked': '475467' };
const SEV_HEX = { critical: 'B42318', high: 'C2410C', medium: 'A16207', low: '475467' };
const SEV_MEANS = { critical: 'Critical: stops visitors, fix now', high: 'High: serious, fix before launch', medium: 'Medium: noticeable, fix soon', low: 'Low: polish' };
const LEVEL_HEX = { bad: 'B42318', warn: 'A16207', ok: '17643A' };
const clean = s => String(s == null ? '' : s).replace(/—/g, ', ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const cut = (s, n) => { s = clean(s); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };
const host = u => { try { return new URL(u).host; } catch { return u; } };
const HAS_AR = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-﻿]/;

// Width and height of a JPEG, read from its header.
function jpegSize(buf) {
  if (!buf || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i < buf.length - 9) { if (buf[i] !== 0xff) { i++; continue; } const m = buf[i + 1], len = buf.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }; i += 2 + len; }
  return null;
}

// Shared facts for all three formats.
function facts(run, findings, filter, lang) {
  const L = RL.make(lang), t = L.t;
  const P = E.prepare(run, findings, filter || {}, L.ar ? 'ar' : ''), s = run.summary || {};
  // Menu links without an address: list the menu items themselves, so the reader sees exactly which ones.
  for (const g of P.groups) if (g.key === 'menu-dead') {
    const rows = [];
    for (const [lg, tree] of Object.entries(s.menu || {})) { if (lg.startsWith('mobile:')) continue; const home = P.ctx.origin + '/' + (lg === 'default' ? '' : lg);
      for (const n of tree || []) for (const ch of n.children || []) if (!ch.href || /#$/.test(ch.href)) rows.push({ name: ch.label, url: home, from: t('Main menu ({l})', { l: L.lang1(lg) }) + ' > ' + n.label + ' > ' + ch.label, detail: t('No web address behind this link') }); }
    if (rows.length) { g.menuRows = rows; g.what = t('{n} menu links have no web address: {list}{more}. The full list, with where each sits in the menu, is below.', { n: rows.length, list: rows.slice(0, 10).map(r => '"' + r.name + '"').join(L.sep), more: rows.length > 10 ? t(' and {n} more', { n: rows.length - 10 }) : '' }); }
  }
  const langs = (s.languages || []).filter(l => l && l !== 'default');
  const pagesLine = t('{n} pages', { n: s.pages || 0 }) + (langs.length > 1 ? t(', each in {langs} ({m} page addresses)', { langs: L.and(langs.map(L.langU)), m: (s.pages || 0) * langs.length }) : '');
  const counts = {}; SEV.forEach(x => counts[x] = P.list.filter(f => f.severity === x).length);
  const gcounts = {}; SEV.forEach(x => gcounts[x] = P.groups.filter(g => g.severity === x).length);
  const owners = {}; P.groups.forEach(g => owners[g.owner] = (owners[g.owner] || 0) + 1);
  const areas = Object.keys(AREA).filter(k => (s.lenses || Object.keys(AREA)).includes(k) || P.list.some(f => f.lens === k)).map(k => ({ k, name: L.area(k, AREA[k]), findings: P.list.filter(f => f.lens === k).length, problems: P.groups.filter(g => g.lens === k).length }));
  // The checklist names the findings behind each item; in Arabic it names them in Arabic.
  const ckIn = L.ar ? P.real.map(f => Object.assign({}, f, { title: XA.title(f) || f.title })) : P.real;
  const checklist = CK ? CK.evaluate(ckIn, s.lenses || (run.config || {}).lenses) : [];
  const title = t('Website Test Report') + (P.section ? ': ' + P.section : '');
  return Object.assign(P, { s, langs, pagesLine, counts, gcounts, owners, areas, checklist, title, siteHost: host(run.start_url), L, H: helpers(L) });
}

// The rows of "where it happens", and the other wording every format shares, in the report's language.
function helpers(L) {
  const t = L.t, ar = L.ar;
  // The words that tell one case of a grouped problem from another: what is covered, which word, which file.
  const caseName = (f, x) => ar ? cut(String(XA.title(f) || x.head).replace(/\s+/g, ' '), 90)
    : cut(String(f.title || x.head).replace(/covers (\d+) items/, (m, n) => { const c = /Covered: (.*?)\. Covering/.exec(f.detail || ''); return c ? 'covers ' + c[1].split(/", "|, /).slice(0, 3).map(t => '"' + t.replace(/^"|"$/g, '') + '"').join(', ') : m; }).replace(/\s+/g, ' ').replace(/ on (the )?(https?:\/\/\S+|\/\S+)$/, ''), 90);
  // Identical rows are merged with a count, so no line ever repeats.
  function dedupe(rows, max) { const seen = new Map(), out = []; for (const r of rows) { const k = [r.name, r.url, r.pageUrl, r.status].join('|'); if (seen.has(k)) { seen.get(k).times++; continue; } const c = Object.assign({ times: 1 }, r); seen.set(k, c); out.push(c); }
    out.forEach(r => { if (r.times > 1) r.name += t(' ({n} times)', { n: r.times }); }); return out.slice(0, max || 1e6); }
  const onPages = (on, x) => on.length ? t('On {list}{more}', { list: on.map(r => r.name + ' (' + r.url + ')').join(L.sep), more: x.rows.length > on.length ? t(' and {n} more pages', { n: x.rows.length - on.length }) : '' }) : '';
  function whereRows0(g) {
    const rows = [];
    if (g.key === 'menu-dead' && g.menuRows) return g.menuRows;
    // Problems about a thing on the page (a link, a file, an image, a video): the thing leads the row, then the page it is on.
    // One row per broken thing, so three broken links on the home page are three different rows, never "home page" three times.
    const thingOf = x => x.target && x.target.url && x.target.label !== 'Server answer' && x.target.label !== 'رد الخادم' ? x.target : null;
    if (g.members.some(m => thingOf(m.x))) {
      for (const { f, x } of g.members) { const tg = thingOf(x), on = x.rows.slice(0, 4);
        const tt = tg && tg.text ? String(tg.text).replace(/\s+/g, ' ').trim() : '';
        const label = tg ? (tt ? (/^https?:/i.test(tt) ? t('Link written as "{t}…" (malformed address)', { t: tt.slice(0, 38) }) : /^(Image|Picture|الصورة) "/.test(tt) ? cut(tt, 70) : /link|الرابط/i.test(tg.label) ? t('Link "{t}"', { t: cut(tt, 60) }) : '"' + cut(tt, 60) + '"') : tg.label.replace(/ (that fails|points to|الذي يفشل|يشير إلى)$/, '')) : cut(x.head, 70);
        rows.push({ thing: true, name: label, url: tg ? tg.url : (on[0] || {}).url || '', status: tg && tg.status ? (+tg.status ? t('error {s}', { s: tg.status }) : String(tg.status) === '0' ? t('no answer') : String(tg.status)) : '',
          from: onPages(on, x), pageName: (on[0] || {}).name || '', pageUrl: (on[0] || {}).url || '',
          detail: (tg && tg.status ? (+tg.status ? t('Error {s}', { s: tg.status }) : t('No answer')) : '') }); }
      return rows;
    }
    if (g.members.length === 1) { const x = g.members[0].x; for (const r of x.rows) rows.push(Object.assign({ detail: '' }, r)); }
    else if (/^down/.test(g.key)) for (const { f, x } of g.members) { const r = x.rows[0]; const st = x.target && x.target.status; rows.push(Object.assign({ detail: +st ? t('Server answered error {s}', { s: st }) : t('No answer within 45 seconds'), status: +st ? t('error {s}', { s: st }) : t('no answer') }, r, { more: x.pageCount > 1 ? x.pageCount - 1 : 0 })); }
    // Other grouped problems (covered items, spelling, names...): each case leads its row in its own words, then the page, so no page name repeats without saying what is wrong there.
    else for (const { f, x } of g.members) { const on = x.rows.slice(0, 3); rows.push({ thing: true, name: caseName(f, x), url: (on[0] || {}).url || '', status: '', pageName: (on[0] || {}).name || '', pageUrl: (on[0] || {}).url || '',
      from: onPages(on, x), detail: '' }); }
    return rows;
  }
  const whereRows = (g, max) => dedupe(whereRows0(g), max);
  const firstShot = g => (g.members.find(m => m.f.shot) || {}).f;
  const meaningOf = g => g.members[0].x.meaning;
  const foundOf = g => { if (g.menuRows) return g.what; if (g.members.length === 1) return g.members[0].x.what;
    const pages = new Set(g.members.flatMap(m => m.x.rows.map(r => r.path))).size, things = g.members.filter(m => m.x.target && m.x.target.url && m.x.target.label !== 'Server answer' && m.x.target.label !== 'رد الخادم').length;
    const noun = ar ? (/رابط|روابط/.test(g.head) ? 'links' : /صور/.test(g.head) ? 'images' : /ملف|بيانات/.test(g.head) ? 'files' : 'cases')
      : /link/i.test(g.head) ? 'broken links' : /image|picture/i.test(g.head) ? 'images' : /file|data/i.test(g.head) ? 'files' : 'cases';
    return g.what + ' ' + (things ? t('{n} ' + noun + ', found on {p}. Each one is listed below with its page.', { n: g.members.length, p: t(pages === 1 ? '{n} page address' : '{n} page addresses', { n: pages }) })
      : t('Found on {p}.', { p: t(pages === 1 ? '{n} page address' : '{n} page addresses', { n: pages }) })); };
  const whyOf = g => g.why || g.members[0].x.why;
  const seenOn = g => { const sc = new Set(), lg = new Set(); g.members.forEach(m => { (m.f.viewports || []).forEach(v => sc.add(L.vp(v))); (m.f.langs || []).filter(Boolean).forEach(l => lg.add(L.langU(l))); }); return [[...sc].join(L.sep), [...lg].join(L.sep)]; };
  // Technical details, for developers: the agents' record (in Arabic when it can be read in Arabic), the element and the check.
  const technical = (ctx, g) => { const m0 = g.members[0], f = m0.f, pct = f.confidence ? Math.round(f.confidence * 100) : 0;
    const titles = g.members.slice(0, 3).map(m => ar ? XA.title(m.f) || m.f.title : m.f.title).join(' | ');
    const det = f.detail && !/^Visible text/.test(f.detail) ? '. ' + (ar && !/^page\.goto/.test(f.detail) ? XA.detail(f) || f.detail : f.detail) : '';
    return t('Technical details: ') + E.fullify(ctx, titles + det) + (f.selector ? t('. Element: ') + f.selector.slice(0, 240) : '') + t('. Check: ') + f.rule
      + (f.source === 'ai' ? t(' (AI review') + (f.confidence ? t(', {p}% sure', { p: pct }) : '') + ')' : '') + (f.issue_code ? t('. Issue: ') + f.issue_code : ''); };
  // A finished task's checks: what was expected and what the system showed.
  const checkLine = (k, ref) => ar ? (k.pass ? 'سليم ' : 'خطأ ') + L.check(k.name) + ': المتوقع ' + k.expected + '، المعروض ' + k.actual + (ref && k.ref ? ' [' + k.ref + ']' : '')
    : (k.pass ? 'OK ' : 'WRONG ') + k.name + ': expected ' + k.expected + ', shown ' + k.actual + (ref && k.ref ? ' [' + k.ref + ']' : '');
  const taskResult = tk => tk.pass === true ? t('Passed') : tk.pass === false ? t('Failed') : tk.status === 'failed' ? t('Not finished') : L.tx(tk.status);
  const verdictColor = v => v === 'Ready' ? '1E7B34' : v === 'Not run' ? '666666' : v === 'Ready after fixes' ? 'B54708' : 'B42318';
  return { caseName, whereRows, firstShot, meaningOf, foundOf, whyOf, seenOn, technical, checkLine, taskResult, verdictColor };
}

// ---------------------------------------------------------------- Word
// A task's standards in the report's language: the whole text when it has its own Arabic, otherwise each part.
const stdOf = L => s => { s = String(s || ''); if (!L.ar) return s; const w = L.tx(s); return w !== s ? w : s.split('; ').map(x => L.tx(x)).join('؛ '); };
async function toDocx(run, findings, filter, extra, lang) {
  extra = extra || {};
  const R = facts(run, findings, filter, lang), s = R.s, L = R.L, t = L.t, ar = L.ar, H = R.H, stdTx = stdOf(L);
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, HeadingLevel, BorderStyle, ShadingType, ImageRun, AlignmentType, PageBreak, Footer, PageNumber, LevelFormat, ExternalHyperlink } = docx;
  const W = 9300, bd = { style: BorderStyle.SINGLE, size: 4, color: '000000' }, borders = { top: bd, bottom: bd, left: bd, right: bd };
  // In Arabic, paragraphs and tables run right to left, and runs with Arabic in them are marked right to left.
  const dirP = ar ? { bidirectional: true } : {}, rtl = x => ar && HAS_AR.test(x) ? { rightToLeft: true } : {};
  const runs = (tx, o) => { // text with clickable addresses
    const out = [], re = /(https?:\/\/[^\s,;)"'،؛]+)/g; let last = 0, m; tx = clean(tx);
    while ((m = re.exec(tx))) { let u = m[1], e = ''; while (/[.!?:]$/.test(u)) { e = u.slice(-1) + e; u = u.slice(0, -1); } if (!ar) { u = m[1]; e = ''; }
      if (m.index > last) out.push(new TextRun(Object.assign({ text: tx.slice(last, m.index) }, o, rtl(tx.slice(last, m.index)))));
      out.push(new ExternalHyperlink({ link: u, children: [new TextRun(Object.assign({}, o, { text: u, color: '1F4E9E', underline: {} }))] })); if (e) out.push(new TextRun(Object.assign({ text: e }, o)));
      last = m.index + m[1].length; }
    if (last < tx.length) out.push(new TextRun(Object.assign({ text: tx.slice(last) }, o, rtl(tx.slice(last))))); return out; };
  const P = (tx, o = {}) => new Paragraph({ spacing: { after: 100 }, ...dirP, ...o, children: runs(tx, Object.assign({ font: 'Arial', size: 20 }, o.run || {})) });
  const Lb = (label, tx, o = {}) => new Paragraph({ spacing: { after: 90 }, ...dirP, children: [new TextRun(Object.assign({ text: label + ': ', bold: true, font: 'Arial', size: 20 }, rtl(label))), ...runs(tx, Object.assign({ font: 'Arial', size: 20 }, o))] });
  const Hd = level => tx => new Paragraph({ heading: level, ...dirP, children: [new TextRun(Object.assign({ text: clean(tx) }, rtl(clean(tx))))] });
  const H1 = Hd(HeadingLevel.HEADING_1), H2 = Hd(HeadingLevel.HEADING_2), H3 = Hd(HeadingLevel.HEADING_3);
  const B = tx => new Paragraph({ numbering: { reference: 'b', level: 0 }, spacing: { after: 40 }, ...dirP, children: runs(tx, { font: 'Arial', size: 20 }) });
  const N = (tx, ref) => new Paragraph({ numbering: { reference: ref, level: 0 }, spacing: { after: 40 }, ...dirP, children: runs(tx, { font: 'Arial', size: 20 }) });
  const cell = (tx, w, head, color, fill) => new TableCell({ borders, width: { size: w, type: WidthType.DXA }, margins: { top: 50, bottom: 50, left: 90, right: 90 }, shading: head || fill ? { type: ShadingType.CLEAR, fill: fill || 'EDEDED', color: 'auto' } : undefined,
    children: [new Paragraph({ ...dirP, children: runs(tx, { font: 'Arial', size: 18, bold: !!head || !!color, color: color || undefined }) })] });
  const T = (widths, head, rows) => new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: widths, ...(ar ? { visuallyRightToLeft: true } : {}), rows: [...(head ? [new TableRow({ tableHeader: true, children: head.map((h, i) => cell(h, widths[i], true)) })] : []), ...rows.map(r => new TableRow({ cantSplit: true, children: r.map((c, i) => Array.isArray(c) ? cell(c[0], widths[i], false, c[1], c[2]) : cell(c, widths[i])) }))] });
  const img = (buf, maxW = 600) => { const d = jpegSize(buf); if (!d) return null; const k = Math.min(maxW / d.w, 420 / d.h, 1); return new Paragraph({ spacing: { before: 80, after: 160 }, ...dirP, children: [new ImageRun({ type: 'jpg', data: buf, transformation: { width: Math.round(d.w * k), height: Math.round(d.h * k) }, altText: { title: t('Screenshot'), description: t('Screenshot of the problem'), name: 'Screenshot' } })] }); };
  const brk = () => new Paragraph({ children: [new PageBreak()] });
  const c = []; let n1 = 0, nref = 0; const S = tx => { n1++; return H1(n1 + '. ' + tx); }; const numRefs = [];
  const steps = list => { const ref = 'n' + (nref++); numRefs.push(ref); return list.map(tx => N(tx, ref)); };

  // cover
  c.push(new Paragraph({ spacing: { before: 2400, after: 200 }, ...dirP, children: [new TextRun(Object.assign({ text: t('Website Test Report'), font: 'Arial', size: 52, bold: true }, rtl(t('Website Test Report'))))] }),
    P(R.siteHost, { run: { size: 30 } }), ...(R.section ? [P(t('Section: {s}', { s: R.section }), { run: { size: 26, bold: true } })] : []), P(t('Website tested: {u}', { u: run.start_url })), P(t('Run #{id}, {d}', { id: run.id, d: L.date(run.started_at || run.created_at) })), P(t('Prepared with Spotfix Agents')), brk());

  // 1. verdict
  c.push(S(t('The Verdict')));
  c.push(new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [W], ...(ar ? { visuallyRightToLeft: true } : {}), rows: [new TableRow({ children: [new TableCell({ borders: { top: { style: BorderStyle.SINGLE, size: 12, color: LEVEL_HEX[R.health.level] }, bottom: { style: BorderStyle.SINGLE, size: 12, color: LEVEL_HEX[R.health.level] }, left: { style: BorderStyle.SINGLE, size: 12, color: LEVEL_HEX[R.health.level] }, right: { style: BorderStyle.SINGLE, size: 12, color: LEVEL_HEX[R.health.level] } }, margins: { top: 140, bottom: 140, left: 180, right: 180 }, width: { size: W, type: WidthType.DXA },
    children: [new Paragraph({ ...dirP, children: [new TextRun(Object.assign({ text: clean(R.health.verdict), font: 'Arial', size: 23, bold: true, color: LEVEL_HEX[R.health.level] }, rtl(R.health.verdict)))] })] })] })] }), P(' '));
  c.push(T([3000, 6300], null, [[t('What was tested'), R.pagesLine + t(', on {n} screen sizes ({list})', { n: (s.viewports || []).length, list: (s.viewports || []).map(L.vp).join(L.sep) })], [t('Problems to fix'), t('{n} problems ({m} individual findings, grouped by cause)', { n: R.groups.length, m: R.list.length })],
    ...SEV.map(x => [[t(SEV_MEANS[x]), SEV_HEX[x]], t('{n} problems ({m} findings)', { n: R.gcounts[x], m: R.counts[x] })]), [t('Not counted as problems'), t('{n} findings that are expected on a test site, valid, or not reliable (listed in section Not Counted)', { n: R.noise.length })], [t('Test duration'), L.dur(s.durationMs)]]));
  c.push(P(' '), H3(t('Who Needs To Act')), T([5300, 4000], [t('Team'), t('Problems to fix')], Object.entries(R.owners).sort((a, b) => b[1] - a[1]).map(([o, n]) => [o, String(n)])));

  // Super Bot: roles, figures, security, spending
  const SBS = s.superbot;
  if (SBS) {
    const roles = extra.personas || require('./agents/personas').personaSummary(run, R.all || findings);
    // Prepare The Books: the month Super Bot created, and whether each report moved by exactly what was posted.
    const BK = SBS.books && SBS.books.docs ? SBS.books : null;
    if (BK) { const S0 = BK.summary || {}, TC = (BK.tie || {}).checks || [], docName = d => L.tx(String(d.label || '').replace(/ \d+$/, '')) + ' ' + ((/(\d+)$/.exec(d.label || '') || [])[1] || '');
      c.push(brk(), S(t('Books Prepared And Tied Out')), P(t('Super Bot created a {v} month in the test system: {c} of {n} documents. Then it read the reports again: {p} figures moved by exactly what was posted and {f} did not.', { v: t(BK.volume || 'full'), c: S0.created || 0, n: S0.planned || 0, p: S0.tiesPassed || 0, f: S0.tiesFailed || 0 })
        + (BK.shared ? ' ' + t("This is a shared demo: other people's work during the run can also move company totals, so a difference there is a lead to check, not proof on its own. Each document's own figures are exact.") : '')));
      for (const g of (BK.gaps || []).concat(BK.notes || [])) c.push(P(L.tx(g), { run: { italics: true } }));
      if (TC.length) c.push(T([3700, 1250, 1250, 1300, 1826], [t('Figure'), t('Before'), t('After'), t('Moved (expected)'), t('Result')], TC.map(k => [L.tx(k.name), k.before, k.after, (k.moved || '') + (k.expected ? ' (' + k.expected + ')' : ''), [t(k.pass === true ? 'Ties out' : k.pass === false ? 'Differs' : 'Not shown'), k.pass === true ? '1E7B34' : k.pass === false ? 'B42318' : '666666']])));
      const bad = (BK.docs || []).filter(d => d.status !== 'created' || d.pass === false);
      if (bad.length) c.push(H3(t('Documents Not Created Or With Wrong Figures')), T([2600, 1500, 5226], [t('Document'), t('Number'), t('What happened')], bad.slice(0, 40).map(d => [docName(d) + (d.customer || d.vendor ? ', ' + (d.customer || d.vendor) : ''), d.number || '',
        d.status === 'created' ? (d.checks || []).filter(k => !k.pass).map(k => t('{n}: expected {e}, shown {a}', { n: L.tx(k.name), e: k.expected, a: k.actual })).join('; ') : t(d.status === 'failed' ? 'Not created' : 'Skipped') + '. ' + L.tx(d.note || '')])));
    }
    if (roles.length) { c.push(brk(), S(t('Verdict By Role')), P(t('Each role tested the product its own way. A role is Ready when it has no critical or high problems and all its tasks passed.')));
      c.push(T([1900, 1700, 5700], [t('Role'), t('Verdict'), t('Why')], roles.map(r => [L.persona(r.name), [L.tx(r.verdict), H.verdictColor(r.verdict)], L.tx(r.why) + (r.score != null ? t(' Page review score {s}/10.', { s: r.score }) : '') + (r.aiVerdict ? ' ' + L.tx(r.aiVerdict) : '')])));
      if (roles.some(r => (r.skills || []).length)) c.push(P(t('Skills each role tested with: what an expert in that role checks. Each task used the skills that apply to it.'), { run: { italics: true, size: 18 } }), T([2300, 7000], [t('Role'), t('Skills')], roles.filter(r => (r.skills || []).length).map(r => [L.persona(r.name), r.skills.map(k => L.tx(k.name)).join(L.sep)])));
      for (const r of roles.filter(r => r.brief && r.brief.headline)) { const b = r.brief; c.push(H2(t('{r}: Briefing', { r: L.persona(r.name) })), P(b.headline, { run: { bold: true } }));
        if (b.working.length) c.push(Lb(t('What is working'), b.working.join('; '))); if (b.risks.length) c.push(Lb(t('Business risks'), b.risks.join('; '))); if (b.systemIssues.length) c.push(Lb(t('Problems in the accounting system'), b.systemIssues.join('; ')));
        if (b.questions.length) { c.push(P(t('Questions to ask management:'), { run: { bold: true } })); c.push(...steps(b.questions)); }
        if ((r.metrics || []).length) c.push(T([4300, 2300, 2700], [t('Business figure'), t('Value'), t('Healthy range')], r.metrics.map(m => [L.metric(m.name), L.units(m.value), L.rule(m.rule)])));
        c.push(P(t('Figures are worked out by code from what the accounting system shows; the briefing is written by AI from those figures only. Ranges are common management rules of thumb and can be changed for this role.'), { run: { italics: true, size: 18 } })); }
      for (const r of roles.filter(r => (r.tasks || []).length)) { c.push(H2(t('{r}: Tasks Performed', { r: L.persona(r.name) })), T([3300, 1500, 4500], [t('Task'), t('Result'), t('What was checked')], r.tasks.map(tk => [L.task(tk.name) + (tk.standard ? ' (' + stdTx(tk.standard) + ')' : ''), [H.taskResult(tk), tk.pass === true ? '1E7B34' : 'B42318'],
        (tk.checks || []).map(k => H.checkLine(k)).join('; ') || tk.note || '']))); }
    }
    const V = SBS.validation || [];
    if (V.length && (!R.section || (filter || {}).lens === 'accuracy' || (filter || {}).persona)) { const vc = k => V.filter(r => r.status === k).length;
      c.push(brk(), S(t('Figures Checked Against Official Sources')), P(t('{n} figures and claims were looked up on the internet, official sources first. {a} confirmed, {b} differ from the official source, {c} out of date, {d} could not be confirmed (a business owner must check them).', { n: V.length, a: vc('verified'), b: vc('conflict'), c: vc('outdated'), d: vc('unverified') })));
      c.push(T([3000, 1300, 2600, 2400], [t('Claim (page)'), t('Result'), t('Official value and explanation'), t('Source')], V.map(r => [r.claim + ' (' + R.ctx.origin + (r.pages || [])[0] + ')', [t(r.status === 'verified' ? 'Confirmed' : r.status === 'conflict' ? 'Differs' : r.status === 'outdated' ? 'Out of date' : r.status === 'unverified' ? 'Not confirmed' : 'Error'), r.status === 'verified' ? '1E7B34' : r.status === 'unverified' ? '666666' : 'B42318'], (r.officialValue ? r.officialValue + '. ' : '') + (r.note || ''), ((r.sources || []).find(x => x.official) || (r.sources || [])[0] || {}).url || t('none found')]))); }
    if (SBS.security && (SBS.security.checks || []).length && (!R.section || (filter || {}).lens === 'security')) { c.push(H2(t('Security Checks (Passive Only)')), T([5000, 1500, 2800], [t('Check'), t('Result'), t('Detail')], SBS.security.checks.map(k => [L.tx(k.name), [t(k.pass ? 'Pass' : 'Attention'), k.pass ? '1E7B34' : 'B42318'], L.txp(k.detail || '')])), P(t('Only ordinary page loads and requests were used. Active testing (trying to break in) needs written authorization and was not done.'), { run: { italics: true, size: 18 } })); }
    const props = extra.proposals || []; if (props.length && !R.section) { const st = k => props.filter(x => x.status === k).length; c.push(H2(t('Proposed Content')), P(t('{n} content corrections, enrichments and suggestions were proposed: {a} approved, {b} rejected, {c} waiting. They are proposals only; nothing on the site was changed. The Excel file lists each one.', { n: props.length, a: st('approved'), b: st('rejected'), c: st('proposed') }))); }
    const sp = SBS.spend, cp = SBS.capabilities; if (sp || cp) c.push(P(t('AI used: ') + (cp ? cp.provider + ' ' + cp.model + (cp.ok ? t(' (reads pictures: {v}, web search: {w})', { v: t(cp.vision ? 'yes' : 'no'), w: t(cp.webSearch ? 'yes' : 'no') }) : t(' (key did not work)')) : '') + (sp ? t('. Spending US$ {a} of US$ {b}', { a: sp.spentUsd.toFixed(2), b: sp.capUsd.toFixed(2) }) + (sp.stoppedAtCap ? t(', limit reached so some AI checks did not run') : '') : '') + '.' + ((SBS.skipped || []).length ? t(' Skipped: {s}', { s: SBS.skipped.map(L.tx).join(' ') }) : ''), { run: { italics: true, size: 18 } }));
  }

  // 2. server outage
  if (R.health.unstable && !R.section) {
    c.push(brk(), S(t('The Server Was Down During The Test')),
      P(t('While the agents were testing, the website\'s server stopped answering for {a} of {b} page addresses. When a page does not open, everything on it fails too: its images, its files and the links that lead to it. That is why many findings in this report repeat the same failure. Fix the server, then run the test again: most of those findings will disappear.', { a: R.health.down.length, b: R.health.total })),
      P(t('Pages that did not open:'), { run: { bold: true } }));
    const downRows = R.real.filter(f => (f.rule === 'page-error' || f.rule === 'missing-translation') && R.health.down.includes(((f.pages || [])[0] || '').replace(/\/+$/, '') || '/')).map(f => { const r = f.x.rows[0], st = (f.evidence || {}).status; return [r.name, r.url, r.from, +st ? t('Error {s}', { s: st }) : t('No answer')]; });
    c.push(T([2300, 3100, 2700, 1200], [t('Page'), t('Full address'), t('How visitors reach it'), t('Server answer')], downRows));
    c.push(P(' '), P(t('What error 502 means: the web server is up, but the website application behind it (the program that builds the pages, usually with the CMS) did not answer. "No answer" means the server did not respond within 45 seconds. Both point to the application or CMS being stopped, crashing or overloaded.'), { run: { italics: true, size: 18 } }));
  }

  // 3. top problems
  const top = R.groups.filter(g => g.severity === 'critical' || g.severity === 'high').slice(0, 12);
  if (top.length) { c.push(brk(), S(t('Fix These First')), P(t('The most serious problems, each in one line. Details follow later in the report.')));
    c.push(T([500, 4100, 2700, 2000], ['#', t('Problem'), t('Where'), t('Who fixes it')], top.map((g, i) => { const r = H.whereRows(g, 1)[0] || {}, many = Math.max(g.members.length, g.members[0].x.pageCount); return [String(i + 1), [cut(g.head, 150), SEV_HEX[g.severity]], r.name ? r.name + (many > 1 ? t(' and {n} more', { n: many - 1 }) : '') : '', g.owner]; }))); }

  // 4. how to read
  c.push(S(t('How To Read This Report')),
    P(t('Each problem below has the same parts:')), B(t('A screenshot of the problem, when there is something to see.')), B(t('What it means: the definition of the check, in plain words.')), B(t('The problem found: exactly what the agents saw.')), B(t('Why it matters and How to fix: the effect on visitors, and the change that removes it.')),
    B(t('Where it happens: the page name, its full address (click to open) and how a visitor gets there.')), B(t('How to check: steps anyone can follow to see the problem.')), B(t('Technical details: for developers, at the end of each problem.')),
    P(t('Severity: Critical stops visitors and must be fixed now. High is serious and should be fixed before launch. Medium is noticeable. Low is polish.')),
    P(t('"Page addresses" counts each page once per language: the English and the Arabic version of a page are two addresses.'), { run: { italics: true, size: 18 } }));

  // 5. problems by area
  c.push(H2(t('Problems By Area')), T([4300, 2500, 2500], [t('Area'), t('Problems'), t('Findings')], R.areas.filter(a => a.findings).map(a => [a.name, String(a.problems), String(a.findings)])));

  // 6. the problems
  for (const a of R.areas) {
    const gs = R.groups.filter(g => g.lens === a.k); if (!gs.length) continue;
    c.push(brk(), S(a.name + ' (' + t(gs.length === 1 ? '{n} problem' : '{n} problems', { n: gs.length }) + ')')); let n2 = 0;
    for (const g of gs) {
      n2++; c.push(H2(n1 + '.' + n2 + ' ' + g.head));
      const [sc, lg] = H.seenOn(g);
      const f0 = g.members[0].f; c.push(T([2200, 7100], null, [[t('Severity'), [t(SEV_MEANS[g.severity]), SEV_HEX[g.severity]]], [t('Who fixes it'), g.owner], [t('Seen on'), [sc, lg].filter(Boolean).join(' · ') || t('Whole site')],
        ...(f0.source === 'ai' || f0.source === 'persona' ? [[t('Found by'), t(f0.source === 'persona' ? 'Persona review' : 'AI check') + (f0.confidence != null ? t(', {p}% sure', { p: Math.round(f0.confidence * 100) }) : '')]] : []),
        ...(f0.verify ? [[t('Re-checked'), f0.verify.status === 'confirmed' ? t('Confirmed. ') + L.tx(f0.verify.how) : L.tx(f0.verify.how)]] : []), ...(f0.review && f0.review !== 'pending' ? [[t('Reviewed'), t(f0.review === 'approved' ? 'Approved' : 'Rejected') + (f0.reviewed_name ? t(' by {n}', { n: f0.reviewed_name }) : '')]] : [])]));
      const shotF = H.firstShot(g), im = shotF && img(shotF.shot);
      c.push(im || P(t(g.members[0].f.rule === 'page-error' || g.members[0].f.rule === 'missing-translation' ? 'No screenshot: the page did not open, so there is nothing on screen to show.' : 'No screenshot: this was measured in the page code or the network, not on screen.'), { run: { italics: true, size: 18, color: '555555' }, spacing: { before: 80, after: 80 } }));
      if (H.meaningOf(g)) c.push(Lb(t('What it means (definition)'), H.meaningOf(g)));
      c.push(Lb(t('The problem found'), H.foundOf(g)));
      if (H.whyOf(g)) c.push(Lb(t('Why it matters'), H.whyOf(g)));
      if (g.fix) c.push(Lb(t('How to fix'), g.fix, { bold: true }));
      const rows = H.whereRows(g, 40), more = H.whereRows(g).length - rows.length;
      c.push(H3(t('Where It Happens')));
      const linkHead = ar ? /رابط|روابط/.test(g.head) : /link/i.test(g.head);
      if (rows.length && rows[0].thing && rows.some(r => r.url !== r.pageUrl)) c.push(T([2300, 3000, 2600, 1400], [t(linkHead ? 'Broken link' : 'What fails'), t('Full address it points to'), t('Page it is on'), t('Result')], rows.map(r => [r.name, r.url, r.pageName + (r.pageUrl ? ': ' + r.pageUrl : ''), r.status || ''])));
      else if (rows.length && rows[0].thing) c.push(T([4300, 2200, 2800], [t('What was found'), t('Page'), t('Full address')], rows.map(r => [r.name, r.pageName, r.pageUrl])));
      const hasDetail = rows.some(r => r.detail);
      if (!(rows.length && rows[0].thing)) c.push(hasDetail ? T([2000, 2800, 2300, 2200], [t(g.menuRows ? 'Menu link' : 'Page'), t(g.menuRows ? 'Menu shown on' : 'Full address'), t(g.menuRows ? 'Where it sits in the menu' : 'How visitors reach it'), t('What fails')], rows.map(r => [r.name + (r.more ? t(' (and {n} more pages)', { n: r.more }) : ''), r.url, r.from, r.detail || '']))
        : T([2500, 3600, 3200], [t('Page'), t('Full address'), t('How visitors reach it')], rows.map(r => [r.name + (r.more ? t(' (and {n} more pages)', { n: r.more }) : ''), r.url, r.from])));
      if (more > 0) c.push(P(t('And {n} more. The Excel file lists all of them.', { n: more }), { run: { italics: true, size: 18 } }));
      const st = g.members[0].x.steps; if (st.length) { c.push(H3(t('How To Check'))); c.push(...steps(st)); }
      c.push(P(H.technical(R.ctx, g), { run: { size: 16, color: '555555' } }));
    }
  }

  // 7. not counted
  if (R.noise.length) { c.push(brk(), S(t('Not Counted As Problems ({n})', { n: R.noise.length })), P(t('The agents flagged these, but they are not real problems for this website, so they are left out of the counts above. They are listed so nothing is hidden.')));
    c.push(T([4300, 5000], [t('What the agents flagged'), t('Why it is not counted')], R.noise.map(f => [f.x.head + ' (' + ((f.x.rows[0] || {}).url || '') + ')', f.noise]))); }

  // 8. checklist
  if (R.checklist.length && !R.section) { c.push(brk(), S(t('Launch Readiness Checklist')), P(t('Each item is marked from this run: Failed (problems found), Passed (checked, nothing found), Partly checked (only part can be checked automatically) or Needs a person. The number is how many findings sit behind the item. Give every item that is not Passed an owner and a date.')));
    for (const g of R.checklist) c.push(H2(L.tx(g.category)), T([1900, 7400], [t('Status'), t('Item')], g.items.map(i => [[L.tx(i.status) + (i.count ? ' (' + i.count + ')' : ''), CK_HEX[i.status]], L.tx(i.text) + (i.note ? '. ' + L.tx(i.note) : '')]))); }

  // 9. menu
  const menu = s.menu || {};
  if (Object.keys(menu).length && (!R.section || (filter || {}).lens === 'nav')) {
    c.push(brk(), S(t('Menu Structure The Agents Found')));
    for (const [lg, tree] of Object.entries(menu)) {
      if (lg.startsWith('mobile:')) { c.push(H2(t('Phone Menu ({l})', { l: L.lang1(lg.split(':')[1]) })), P(tree.found ? t('{n} items open from the menu button: {list}', { n: (tree.links || []).length, list: (tree.links || []).map(l => l.label).filter(Boolean).slice(0, 20).join(L.sep) }) : t('No menu button was found.'))); continue; }
      c.push(H2(t('Main Menu ({l})', { l: L.langU(lg) })), T([2200, 7100], [t('Menu item'), t('Links it opens (full address, or "no address")')], tree.filter(nd => nd.label).map(nd => [nd.label, nd.children.length ? nd.children.slice(0, 16).map(ch => ch.label + ': ' + (ch.href && !/#$/.test(ch.href) ? ch.href : t('no address'))).join('\n') : (nd.href ? t('Direct link: {u}', { u: nd.href }) : t('Nothing opens'))])));
    }
  }
  // 10. pages tested
  if ((s.pagesTested || []).length && !R.section) { c.push(brk(), S(t('Pages Tested'))); s.pagesTested.forEach(p => c.push(B(E.pageName(R.ctx, p) + ': ' + R.ctx.origin + p))); }
  c.push(P(' '), P(t('Limits: the agents check what can be measured automatically (pages that fail, things covered, cut off, broken, missing, untranslated or slow). They do not judge whether a design is attractive, and some findings may be intended. Speed is measured from a data centre without network throttling.'), { run: { italics: true, size: 18 } }));

  const AL = ar ? AlignmentType.START : AlignmentType.LEFT, ind = o => ar ? { start: o.left, hanging: o.hanging } : o;
  const bullet = { reference: 'b', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AL, style: { paragraph: { indent: ind({ left: 460, hanging: 240 }) } } }] };
  const doc = new Document({ creator: 'Spotfix Agents', title: R.title + ': ' + R.siteHost, numbering: { config: [bullet, ...numRefs.map(r => ({ reference: r, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AL, style: { paragraph: { indent: ind({ left: 460, hanging: 300 }) } } }] }))] },
    styles: { default: { document: { run: { font: 'Arial', size: 20 } }, heading1: { run: { font: 'Arial', size: 30, bold: true, color: '000000' }, paragraph: { spacing: { before: 320, after: 140 }, keepNext: true } }, heading2: { run: { font: 'Arial', size: 24, bold: true, color: '000000' }, paragraph: { spacing: { before: 300, after: 100 }, keepNext: true } }, heading3: { run: { font: 'Arial', size: 20, bold: true, color: '333333' }, paragraph: { spacing: { before: 160, after: 80 }, keepNext: true } } } },
    sections: [{ properties: { page: { margin: { top: 1150, bottom: 1150, left: 1300, right: 1300 } } }, footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, ...dirP, children: [new TextRun(Object.assign({ text: t('{title}, {host}, run #{id}   Page ', { title: R.title, host: R.siteHost, id: run.id }), font: 'Arial', size: 16 }, rtl(R.title))), new TextRun({ children: [PageNumber.CURRENT], font: 'Arial', size: 16 })] })] }) }, children: c }] });
  return Packer.toBuffer(doc);
}

// ---------------------------------------------------------------- PowerPoint
// In Arabic every slide is laid out as the mirror image of the English one: what sits on the left sits on the right,
// text is right aligned and runs right to left.
const SLIDE_W = 13.333;
function mirror(sl, L) {
  if (!L.ar) return sl;
  const flip = o => { o = Object.assign({}, o); if (typeof o.x === 'number' && typeof o.w === 'number') o.x = Math.round((SLIDE_W - o.x - o.w) * 1000) / 1000; return o; };
  const txt = o => { o = flip(o); o.align = o.align === 'center' ? 'center' : o.align === 'right' ? 'left' : 'right'; o.rtlMode = true; o.lang = 'ar-SA'; return o; };
  return {
    get background() { return sl.background; }, set background(v) { sl.background = v; },
    addText: (text, o) => sl.addText(Array.isArray(text) ? text.map(r => ({ text: r.text, options: Object.assign({}, r.options || {}, { rtlMode: true, lang: 'ar-SA' }) })) : text, txt(o || {})),
    addShape: (type, o) => sl.addShape(type, flip(o || {})),
    addImage: o => sl.addImage(flip(o || {})),
  };
}
async function toPptx(run, findings, filter, extra, lang) {
  extra = extra || {};
  const R = facts(run, findings, filter, lang), s = R.s, L = R.L, t = L.t, H = R.H, INK = '0B1220', MUTED = '5B6475', LINE = 'D9DEE7', SOFT = 'F6F7FA', FONT = 'Arial';
  const pptx = new PptxGenJS(); pptx.layout = 'LAYOUT_WIDE'; pptx.author = 'Spotfix Agents'; pptx.title = R.title + ': ' + R.siteHost; if (L.ar) pptx.rtlMode = true;
  const addSlide = () => mirror(pptx.addSlide(), L);
  let pageNo = 0;
  const frame = (sl, title) => { pageNo++; sl.background = { color: 'FFFFFF' };
    if (title) sl.addText(clean(title), { x: 0.6, y: 0.35, w: 12.1, h: 0.7, fontFace: FONT, fontSize: 26, bold: true, color: INK });
    sl.addShape(pptx.ShapeType.line, { x: 0.6, y: 7.0, w: 12.1, h: 0, line: { color: LINE, width: 0.75 } });
    sl.addText(R.siteHost + (R.section ? '   ·   ' + R.section : '') + '   ·   ' + t('Run #{id}', { id: run.id }) + '   ·   ' + pageNo, { x: 0.6, y: 7.05, w: 12.1, h: 0.3, fontFace: FONT, fontSize: 9, color: MUTED, align: 'right' }); };
  const box = (sl, x, y, w, h, fill, line) => sl.addShape(pptx.ShapeType.rect, { x, y, w, h, fill: { color: fill || SOFT }, line: { color: line || LINE, width: 0.75 } });
  const divider = (tx, sub) => { const sl = addSlide(); pageNo++; sl.background = { color: INK }; sl.addText(tx, { x: 0.8, y: 2.6, w: 11.5, h: 0.9, fontFace: FONT, fontSize: 38, bold: true, color: 'FFFFFF' }); if (sub) sl.addText(sub, { x: 0.8, y: 3.55, w: 11.5, h: 1, fontFace: FONT, fontSize: 16, color: 'C8D0DE', valign: 'top' }); };

  // cover
  let sl = addSlide(); sl.background = { color: INK };
  sl.addText(t('Website Test Report'), { x: 0.8, y: 2.1, w: 11.5, h: 1, fontFace: FONT, fontSize: 44, bold: true, color: 'FFFFFF' });
  sl.addText(R.siteHost + (R.section ? ': ' + R.section : ''), { x: 0.8, y: 3.15, w: 11.5, h: 0.6, fontFace: FONT, fontSize: 24, color: 'AFC0FF' });
  sl.addText(L.date(run.started_at || run.created_at) + '   ·   ' + R.pagesLine + '   ·   ' + t('{n} screen sizes', { n: (s.viewports || []).length }), { x: 0.8, y: 3.9, w: 11.5, h: 0.4, fontFace: FONT, fontSize: 14, color: 'C8D0DE' });
  sl.addText(t('Prepared with Spotfix Agents'), { x: 0.8, y: 6.5, w: 11.5, h: 0.4, fontFace: FONT, fontSize: 12, color: '8592A8' });

  // verdict
  sl = addSlide(); frame(sl, t('The Verdict'));
  const lv = LEVEL_HEX[R.health.level];
  box(sl, 0.6, 1.2, 12.1, 1.75, 'FFFFFF', lv); sl.addShape(pptx.ShapeType.rect, { x: 0.6, y: 1.2, w: 0.12, h: 1.75, fill: { color: lv }, line: { color: lv, width: 0 } });
  sl.addText(clean(R.health.verdict), { x: 0.95, y: 1.25, w: 11.6, h: 1.65, fontFace: FONT, fontSize: 16, bold: true, color: lv, valign: 'middle' });
  const kp = [[R.groups.length, t('Problems to fix'), t('grouped from {n} findings', { n: R.list.length })], [R.gcounts.critical + R.gcounts.high, t('Critical or high'), t('fix before launch')], R.health.unstable ? [R.health.down.length, t('Pages that did not open'), t('of {n} page addresses', { n: R.health.total })] : [R.gcounts.medium, t('Medium'), t('noticeable, fix soon')], [R.noise.length, t('Not counted'), t('expected, valid or unreliable')]];
  kp.forEach((k, i) => { const x = 0.6 + i * 3.075; box(sl, x, 3.25, 2.9, 1.6); sl.addText(String(k[0]), { x: x + 0.2, y: 3.3, w: 2.5, h: 0.75, fontFace: FONT, fontSize: 32, bold: true, color: i === 1 || (i === 2 && R.health.unstable) ? 'B42318' : INK });
    sl.addText([{ text: k[1], options: { bold: true, color: INK, fontSize: 12, breakLine: true } }, { text: k[2], options: { color: MUTED, fontSize: 10.5 } }], { x: x + 0.2, y: 4.05, w: 2.6, h: 0.7, fontFace: FONT, valign: 'top' }); });
  sl.addText(t('Who needs to act'), { x: 0.6, y: 5.1, w: 6, h: 0.35, fontFace: FONT, fontSize: 13, bold: true, color: INK });
  const ow = Object.entries(R.owners).sort((a, b) => b[1] - a[1]).slice(0, 5), mx = Math.max(1, ...ow.map(o => o[1]));
  ow.forEach(([o, n], i) => { const y = 5.5 + i * 0.28; sl.addText(o, { x: 0.6, y, w: 3.2, h: 0.25, fontFace: FONT, fontSize: 10.5, color: INK, valign: 'middle' }); sl.addShape(pptx.ShapeType.rect, { x: 3.85, y: y + 0.05, w: Math.max(0.05, 7.6 * n / mx), h: 0.16, fill: { color: '5B6B8C' }, line: { color: '5B6B8C', width: 0 } }); sl.addText(t(n === 1 ? '{n} problem' : '{n} problems', { n }), { x: 3.95 + 7.6 * n / mx, y, w: 1.4, h: 0.25, fontFace: FONT, fontSize: 10, color: MUTED, valign: 'middle' }); });

  // Super Bot: verdict by role, figures checked
  const SBS = s.superbot;
  if (SBS) {
    const roles = extra.personas || require('./agents/personas').personaSummary(run, R.all || findings);
    if (roles.length) { sl = addSlide(); frame(sl, t('Verdict By Role'));
      const VC = { Ready: '1E7B34', 'Ready after fixes': 'B54708', 'Not ready': 'B42318', 'Not run': '6B7280' };
      roles.slice(0, 10).forEach((r, i) => { const col = i < 5 ? 0 : 1, y = 1.25 + (i % 5) * 1.12, x = 0.6 + col * 6.15; box(sl, x, y, 5.95, 1.0);
        sl.addText(L.persona(r.name), { x: x + 0.15, y: y + 0.08, w: 3.6, h: 0.35, fontFace: FONT, fontSize: 14, bold: true, color: INK });
        sl.addText(L.tx(r.verdict), { x: x + 3.85, y: y + 0.1, w: 1.95, h: 0.32, fontFace: FONT, fontSize: 10, bold: true, color: 'FFFFFF', align: 'center', fill: { color: VC[r.verdict] || '6B7280' } });
        sl.addText(cut(L.tx(r.why) + (r.score != null ? t(' Review score {s}/10.', { s: r.score }) : ''), 150), { x: x + 0.15, y: y + 0.45, w: 5.65, h: 0.5, fontFace: FONT, fontSize: 10, color: MUTED, valign: 'top' }); });
      const tasks = roles.flatMap(r => (r.tasks || []).map(tk => Object.assign({ role: r.name }, tk)));
      if (tasks.length) { sl = addSlide(); frame(sl, t('Tasks Performed In The Test Environment'));
        tasks.slice(0, 10).forEach((tk, i) => { const y = 1.2 + i * 0.56; box(sl, 0.6, y, 12.1, 0.5); const ok = tk.pass === true;
          sl.addText(t(ok ? 'Passed' : tk.pass === false ? 'Failed' : 'Not finished'), { x: 0.7, y: y + 0.1, w: 1.3, h: 0.3, fontFace: FONT, fontSize: 9.5, bold: true, color: 'FFFFFF', align: 'center', fill: { color: ok ? '1E7B34' : 'B42318' } });
          sl.addText(cut(L.persona(tk.role) + ': ' + L.task(tk.name), 70), { x: 2.1, y, w: 4.6, h: 0.5, fontFace: FONT, fontSize: 11, bold: true, color: INK, valign: 'middle' });
          sl.addText(cut((tk.checks || []).filter(k => !k.pass).map(k => H.checkLine(k).replace(/^(WRONG|خطأ) /, '')).join('; ') || (ok ? t('All checks matched the correct answer.') : tk.note || ''), 140), { x: 6.8, y, w: 5.8, h: 0.5, fontFace: FONT, fontSize: 9.5, color: MUTED, valign: 'middle' }); }); } }
    const V = SBS.validation || [];
    if (V.length && !R.section) { sl = addSlide(); frame(sl, t('Figures Checked Against Official Sources')); const vc = k => V.filter(r => r.status === k).length;
      [[vc('verified'), t('Confirmed'), '1E7B34'], [vc('conflict'), t('Differ from official'), 'B42318'], [vc('outdated'), t('Out of date'), 'B54708'], [vc('unverified'), t('Need a business owner'), '6B7280']].forEach((k, i) => { const x = 0.6 + i * 3.075; box(sl, x, 1.2, 2.9, 1.2); sl.addText(String(k[0]), { x: x + 0.2, y: 1.25, w: 2.5, h: 0.6, fontFace: FONT, fontSize: 28, bold: true, color: k[2] }); sl.addText(k[1], { x: x + 0.2, y: 1.85, w: 2.6, h: 0.4, fontFace: FONT, fontSize: 11, color: INK }); });
      V.filter(r => r.status === 'conflict' || r.status === 'outdated').slice(0, 6).forEach((r, i) => { const y = 2.7 + i * 0.7; box(sl, 0.6, y, 12.1, 0.62, 'FFFFFF');
        sl.addText([{ text: cut(r.claim, 110), options: { bold: true, color: INK, fontSize: 11, breakLine: true } }, { text: cut(t('Official: ') + (r.officialValue || t('see source')) + '. ' + (((r.sources || []).find(x => x.official) || {}).url || ''), 150), options: { color: MUTED, fontSize: 9.5 } }], { x: 0.75, y, w: 11.8, h: 0.62, fontFace: FONT, valign: 'middle' }); }); }
  }

  // server outage
  if (R.health.unstable && !R.section) {
    sl = addSlide(); frame(sl, t('The Server Was Down During The Test'));
    sl.addText(t('While testing, the server stopped answering for {a} of {b} page addresses. When a page does not open, its images, files and the links to it fail too, so many findings repeat this one failure. Fix the server, then run the test again.', { a: R.health.down.length, b: R.health.total }), { x: 0.6, y: 1.1, w: 12.1, h: 0.8, fontFace: FONT, fontSize: 13, color: '344054', valign: 'top' });
    const downs = R.real.filter(f => (f.rule === 'page-error' || f.rule === 'missing-translation') && R.health.down.includes(((f.pages || [])[0] || '').replace(/\/+$/, '') || '/'));
    downs.slice(0, 16).forEach((f, i) => { const col = i < 8 ? 0 : 1, y = 2.0 + (i % 8) * 0.6, x = 0.6 + col * 6.1, r = f.x.rows[0], st = (f.evidence || {}).status;
      box(sl, x, y, 5.95, 0.52); sl.addText([{ text: cut(r.name, 60), options: { bold: true, color: INK, fontSize: 10.5, breakLine: true } }, { text: cut(r.url, 85), options: { color: '1F4E9E', fontSize: 8.5, hyperlink: { url: r.url } } }], { x: x + 0.12, y, w: 4.75, h: 0.52, fontFace: FONT, valign: 'middle', margin: 0 });
      sl.addText(+st ? t('Error {s}', { s: st }) : t('No answer'), { x: x + 4.9, y: y + 0.12, w: 0.95, h: 0.28, fontFace: FONT, fontSize: 9, bold: true, color: 'FFFFFF', align: 'center', fill: { color: 'B42318' } }); });
    if (downs.length > 16) sl.addText(t('And {n} more. The Word and Excel files list every page.', { n: downs.length - 16 }), { x: 0.6, y: 6.75, w: 12.1, h: 0.25, fontFace: FONT, fontSize: 10, color: MUTED });
  }

  // fix first
  const top = R.groups.filter(g => g.severity === 'critical' || g.severity === 'high').slice(0, 8);
  if (top.length) { sl = addSlide(); frame(sl, t('Fix These First'));
    top.forEach((g, i) => { const y = 1.2 + i * 0.7, r = H.whereRows(g, 1)[0] || {}, many = Math.max(g.members.length, g.members[0].x.pageCount);
      box(sl, 0.6, y, 12.1, 0.6, 'F7F8FB'); sl.addShape(pptx.ShapeType.rect, { x: 0.6, y, w: 0.08, h: 0.6, fill: { color: SEV_HEX[g.severity] }, line: { color: SEV_HEX[g.severity], width: 0 } });
      sl.addText(String(i + 1), { x: 0.8, y, w: 0.45, h: 0.6, fontFace: FONT, fontSize: 16, bold: true, color: INK, valign: 'middle' });
      sl.addText([{ text: cut(g.head, 105), options: { bold: true, color: INK, fontSize: 12.5, breakLine: true } }, { text: (r.name ? cut(r.name, 60) + (many > 1 ? t(' and {n} more', { n: many - 1 }) : '') : '') + '   ·   ' + g.owner, options: { color: MUTED, fontSize: 10 } }], { x: 1.25, y, w: 9.7, h: 0.6, fontFace: FONT, valign: 'middle', margin: 0 });
      sl.addText(L.sev(g.severity), { x: 11.1, y: y + 0.14, w: 1.45, h: 0.32, fontFace: FONT, fontSize: 10.5, bold: true, color: 'FFFFFF', align: 'center', fill: { color: SEV_HEX[g.severity] } }); }); }

  // by area (bars, no scores)
  const ar = R.areas.filter(a => a.problems);
  if (ar.length > 1) { sl = addSlide(); frame(sl, t('Problems By Area'));
    const am = Math.max(1, ...ar.map(a => a.problems));
    ar.forEach((a, i) => { const y = 1.4 + i * 0.72; sl.addText(a.name, { x: 0.6, y, w: 3.6, h: 0.5, fontFace: FONT, fontSize: 13, bold: true, color: INK, valign: 'middle' });
      sl.addShape(pptx.ShapeType.rect, { x: 4.3, y: y + 0.1, w: Math.max(0.06, 6.6 * a.problems / am), h: 0.3, fill: { color: '5B6B8C' }, line: { color: '5B6B8C', width: 0 } });
      sl.addText(t(a.problems === 1 ? '{n} problem' : '{n} problems', { n: a.problems }) + ' (' + t('{n} findings', { n: a.findings }) + ')', { x: 4.4 + 6.6 * a.problems / am, y, w: 2.5, h: 0.5, fontFace: FONT, fontSize: 11, color: MUTED, valign: 'middle' }); });
    sl.addText(t('A problem is one thing to fix. Findings are every place the agents saw it.'), { x: 0.6, y: 6.6, w: 12.1, h: 0.3, fontFace: FONT, fontSize: 10.5, color: MUTED }); }

  // one slide per problem
  const per = R.groups.filter(g => g.severity !== 'low').slice(0, 40);
  if (per.length) divider(t('The Problems'), t('{n} critical, high and medium problems follow, one per slide: what it means, what we found, why it matters, how to fix it, who fixes it, and where it happens with the full page address.', { n: per.length }) + (R.groups.length > per.length ? t(' The Word report and the Excel file list all {n}.', { n: R.groups.length }) : ''));
  for (const g of per) {
    sl = addSlide(); frame(sl, null);
    sl.addText(L.sev(g.severity), { x: 0.6, y: 0.38, w: 1.25, h: 0.34, fontFace: FONT, fontSize: 10.5, bold: true, color: 'FFFFFF', align: 'center', fill: { color: SEV_HEX[g.severity] } });
    sl.addText(g.area + '   ·   ' + t('Who fixes it: {o}', { o: g.owner }), { x: 2.0, y: 0.38, w: 10.7, h: 0.34, fontFace: FONT, fontSize: 10.5, bold: true, color: MUTED, valign: 'middle' });
    sl.addText(cut(g.head, 130), { x: 0.6, y: 0.8, w: 12.1, h: 0.75, fontFace: FONT, fontSize: 19, bold: true, color: INK, valign: 'top' });
    const sf = H.firstShot(g), d = sf && jpegSize(sf.shot), IW = 5.6, IH = 3.55; let rx = 0.6, rw = 12.1;
    if (d) { const k = Math.min(IW / d.w, IH / d.h), w = d.w * k, h = d.h * k; sl.addImage({ data: 'data:image/jpeg;base64,' + sf.shot.toString('base64'), x: 0.6, y: 1.65, w, h }); sl.addShape(pptx.ShapeType.rect, { x: 0.6, y: 1.65, w, h, fill: { type: 'none' }, line: { color: LINE, width: 0.75 } }); rx = 0.6 + w + 0.35; rw = 12.7 - rx; }
    const fs = rw > 8 ? 11.5 : 10.5, lim = rw > 8 ? 330 : 230, parts = [];
    const add = (h, tx) => { if (!tx) return; parts.push({ text: h, options: { bold: true, color: INK, fontSize: fs + 0.5, breakLine: true } }); parts.push({ text: cut(tx, lim), options: { color: '344054', fontSize: fs, breakLine: true, paraSpaceAfter: 6 } }); };
    add(t('What it means'), H.meaningOf(g)); add(t('The problem found'), H.foundOf(g)); add(t('Why it matters'), H.whyOf(g)); add(t('How to fix'), g.fix);
    if (d) sl.addText(parts, { x: rx, y: 1.65, w: rw, h: 3.6, fontFace: FONT, valign: 'top', margin: 0 });
    // where it happens: boxed rows. For links, files and images the broken thing leads the row: its text, full address, result, and the page it is on.
    const rows = H.whereRows(g), noShot = !d, lines = parts.reduce((a, p) => a + (p.options.bold ? 1 : Math.ceil(String(p.text).length / 165)), 0);
    const y0 = noShot ? Math.max(2.9, Math.min(4.05, 1.75 + lines * 0.24 + 0.15)) : 5.35, n = noShot ? Math.max(3, Math.min(8, Math.floor((6.85 - y0 - 0.32) / 0.5))) : 3, show = rows.slice(0, n);
    if (noShot) sl.addText(parts, { x: 0.6, y: 1.65, w: 12.1, h: 2.3, fontFace: FONT, valign: 'top', margin: 0, fit: 'shrink' });
    sl.addText(t('Where it happens') + (rows.length > n ? t(' (first {n} of {m}, all in the Word and Excel files)', { n, m: rows.length }) : ''), { x: 0.6, y: y0, w: 12.1, h: 0.28, fontFace: FONT, fontSize: 11, bold: true, color: INK });
    show.forEach((r, i) => { const y = y0 + 0.32 + i * 0.5; box(sl, 0.6, y, 12.1, 0.45);
      const runs = r.thing
        ? (r.url === r.pageUrl ? [{ text: cut(r.name, 85) + '   ', options: { bold: true, color: INK } }, { text: t('on {p}', { p: cut(r.pageName, 45) }) + '  ', options: { color: MUTED } }, { text: cut(r.pageUrl, 80), options: { color: '1F4E9E', hyperlink: { url: r.pageUrl } } }]
          : [{ text: cut(r.name, 85) + (r.status ? '  (' + r.status + ')' : '') + '   ', options: { bold: true, color: INK } }, { text: cut(r.url, 80), options: { color: '1F4E9E', hyperlink: { url: r.url } } }, { text: '   ·   ' + t('on {p}', { p: cut(r.pageName, 40) }) + ' ' + cut(r.pageUrl, 60), options: { color: MUTED } }])
        : [{ text: cut(r.name, 55) + '   ', options: { bold: true, color: INK } }, { text: cut(r.url, 95), options: { color: '1F4E9E', hyperlink: { url: r.url } } }, { text: '   ·   ' + cut(r.from, 120 - Math.min(95, r.url.length)), options: { color: MUTED } }];
      sl.addText(runs, { x: 0.72, y, w: 11.9, h: 0.45, fontFace: FONT, fontSize: 9.5, valign: 'middle', margin: 0 }); });
  }
  const lows = R.groups.filter(g => g.severity === 'low');
  if (lows.length) { sl = addSlide(); frame(sl, t('Low Severity: Polish ({n})', { n: lows.length }));
    sl.addText(lows.slice(0, 16).map(g => ({ text: cut(g.head, 120) + '  (' + g.owner + ')', options: { bullet: true, breakLine: true } })), { x: 0.6, y: 1.2, w: 12.1, h: 5.6, fontFace: FONT, fontSize: 12, color: '344054', valign: 'top', paraSpaceAfter: 4 }); }
  if (R.noise.length) { sl = addSlide(); frame(sl, t('Not Counted As Problems ({n})', { n: R.noise.length }));
    sl.addText(t('The agents flagged these, but they are not real problems here. Listed so nothing is hidden.'), { x: 0.6, y: 1.05, w: 12.1, h: 0.4, fontFace: FONT, fontSize: 12, color: MUTED });
    R.noise.slice(0, 8).forEach((f, i) => { const y = 1.55 + i * 0.64; box(sl, 0.6, y, 12.1, 0.56); sl.addText([{ text: cut(f.x.head, 100), options: { bold: true, color: INK, fontSize: 11, breakLine: true } }, { text: cut(f.noise, 150), options: { color: MUTED, fontSize: 10 } }], { x: 0.75, y, w: 11.8, h: 0.56, fontFace: FONT, valign: 'middle', margin: 0 }); }); }
  // checklist, one slide per two categories
  if (!R.section) for (let gi = 0; gi < R.checklist.length; gi += 2) { sl = addSlide(); frame(sl, t('Launch Readiness Checklist'));
    R.checklist.slice(gi, gi + 2).forEach((g, k) => { const x = 0.6 + k * 6.15; sl.addText(L.tx(g.category), { x, y: 1.15, w: 5.95, h: 0.4, fontFace: FONT, fontSize: 14, bold: true, color: INK });
      g.items.forEach((it, j) => { const y = 1.6 + j * 0.5; box(sl, x, y, 5.95, 0.44, 'F7F8FB');
        sl.addText(L.tx(it.status) + (it.count ? ' (' + it.count + ')' : ''), { x: x + 0.08, y: y + 0.07, w: 1.55, h: 0.3, fontFace: FONT, fontSize: 9, bold: true, color: 'FFFFFF', align: 'center', fill: { color: CK_HEX[it.status] } });
        sl.addText(cut(L.tx(it.text), 92), { x: x + 1.72, y, w: 4.18, h: 0.44, fontFace: FONT, fontSize: 9.5, color: INK, valign: 'middle' }); }); }); }
  sl = addSlide(); frame(sl, t('Next Steps'));
  const next = (R.health.unstable ? ['Server and hosting team: find out why the website application stopped answering during the test, fix it, and confirm every page in the outage list opens.', 'Run the agents again on a stable server. Findings caused by the outage will disappear; what is left is the real list.'] : [])
    .concat(['Fix the critical and high problems first; each slide names the team that usually owns it.', 'Use the Excel file to assign each problem an owner and a date.', 'When fixes are live, run the agents again: problems that are gone are confirmed fixed, and ones still there are marked still there.']);
  sl.addText(next.map(tx => ({ text: t(tx), options: { bullet: { type: 'number' }, breakLine: true } })), { x: 0.6, y: 1.35, w: 12.1, h: 5, fontFace: FONT, fontSize: 16, color: INK, valign: 'top', paraSpaceAfter: 14 });
  return pptx.write({ outputType: 'nodebuffer' });
}

// ---------------------------------------------------------------- Excel
async function toXlsx(run, findings, filter, extra, lang) {
  extra = extra || {};
  const R = facts(run, findings, filter, lang), s = R.s, L = R.L, t = L.t, H = R.H, wb = new ExcelJS.Workbook(); wb.creator = 'Spotfix Agents';
  const sheet = (name, o) => wb.addWorksheet(L.sheet(name), o);
  const cols = list => list.map(([h, w]) => ({ header: t(h), width: w }));
  const head = (ws, n) => { const r = ws.getRow(1); r.font = { bold: true, color: { argb: 'FFFFFFFF' } }; r.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1220' } }; r.alignment = Object.assign({ vertical: 'middle', wrapText: true }, L.ar ? { readingOrder: 'rtl' } : {}); r.height = 30; ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: n } }; };
  const wrap = ws => ws.eachRow((r, n) => { if (n > 1) r.alignment = { vertical: 'top', wrapText: true }; });
  const sevColor = (cell) => { const col = SEV_HEX[L.sevKey(cell.value)]; if (col) cell.font = { bold: true, color: { argb: 'FF' + col } }; };
  const link = (cell, url) => { if (url && /^https?:/.test(url)) { cell.value = { text: url, hyperlink: url }; cell.font = { color: { argb: 'FF1F4E9E' }, underline: true }; } };

  // Read Me
  const rm = sheet('Read Me'); rm.columns = [{ width: 30 }, { width: 110 }];
  [[t('Report'), R.title], [t('Website'), run.start_url], [t('Run'), '#' + run.id + ', ' + L.date(run.started_at || run.created_at)], ...(R.section ? [[t('Section'), R.section]] : []), [t('Verdict'), R.health.verdict], [t('What was tested'), R.pagesLine + t(', on {list}', { list: (s.viewports || []).map(L.vp).join(L.sep) })],
    [t('Problems to fix'), t('{n} (grouped from {m} findings)', { n: R.groups.length, m: R.list.length })], ...SEV.map(x => [t(SEV_MEANS[x]), t('{n} problems', { n: R.gcounts[x] })]), [t('Not counted'), t('{n} findings (see the Not Counted sheet)', { n: R.noise.length })], [],
    [t('How to use this file'), t('Problems: one row per thing to fix, with an empty Owner, Due Date and Status for your team. All Findings: every place the agents saw a problem, with the full page address. ') + (R.health.unstable ? t('Pages Down: the pages that did not open during the test. ') : '') + t('Use the filters in the header row.')]].forEach(r => rm.addRow(r));
  rm.getColumn(1).font = { bold: true }; rm.eachRow(r => r.alignment = { vertical: 'top', wrapText: true });
  const vr = rm.getRow(R.section ? 5 : 4); vr.getCell(2).font = { bold: true, color: { argb: 'FF' + LEVEL_HEX[R.health.level] } };

  // Problems (grouped)
  const pr = sheet('Problems', { views: [{ state: 'frozen', ySplit: 1 }] });
  pr.columns = cols([['#', 5], ['Severity', 10], ['Problem', 48], ['What It Means (Definition)', 50], ['The Problem Found', 55], ['Why It Matters', 45], ['How To Fix', 50], ['Who Fixes It', 22], ['Area', 20], ['Times Found', 9], ['First Page', 34], ['Full Address', 55], ['How Visitors Reach It', 45], ['All Addresses', 60], ['How To Check', 60], ['Owner', 16], ['Due Date', 12], ['Status', 14], ['Notes', 30]]);
  R.groups.forEach((g, i) => { const rows = H.whereRows(g), r0 = rows[0] || {};
    const row = pr.addRow([i + 1, L.sev(g.severity), clean(g.head), clean(H.meaningOf(g)), clean(H.foundOf(g)), clean(H.whyOf(g)), clean(g.fix), g.owner, g.area, g.members.length, r0.name || '', r0.url || '', r0.from || '', rows.slice(0, 80).map(r => r.url + (r.detail ? '  (' + r.detail + ')' : '')).join('\n'), g.members[0].x.steps.map((tx, k) => (k + 1) + '. ' + tx).join('\n'), '', '', t('Open'), '']);
    link(row.getCell(12), r0.url); });
  head(pr, 19); wrap(pr); pr.eachRow((r, n) => { if (n > 1) sevColor(r.getCell(2)); });

  // All findings
  const PL = require('./agents/personas');
  const ws = sheet('All Findings', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols([['#', 5], ['Severity', 10], ['Problem', 50], ['What It Means (Definition)', 45], ['The Problem Found', 55], ['Why It Matters', 40], ['How To Fix', 45], ['Who Fixes It', 22], ['Area', 20], ['Page', 34], ['Full Address', 55], ['How Visitors Reach It', 45], ['Other Pages', 60], ['What Fails', 50], ['Screens', 22], ['Languages', 14], ['How To Check', 60], ['Technical Detail', 60], ['Element (For Developers)', 40], ['Check ID', 20], ['State', 10], ['Issue', 10], ['Trend', 10], ['Found By', 14], ['Re-Check', 14], ['Re-Check Details', 50], ['Review', 12], ['Roles', 30]]);
  E.order(R.list).forEach((f, i) => { const x = f.x, r0 = x.rows[0] || {};
    const row = ws.addRow([i + 1, L.sev(f.severity), clean(x.head), clean(x.meaning), clean(x.what), clean(x.why), clean(x.fix), x.owner, x.area, r0.name || '', r0.url || '', r0.from || '', x.rows.slice(1, 60).map(r => r.name + ': ' + r.url).join('\n'), x.target && x.target.url ? x.target.label + ': ' + x.target.url + (x.target.status ? ' (' + x.target.status + ')' : '') : '', x.screens, x.langs, x.steps.map((tx, k) => (k + 1) + '. ' + tx).join('\n'), clean(x.technical), f.selector || '', f.rule, L.en('state', f.state || ''), f.issue_code || '', L.en('trend', f.trend || ''), t(f.source === 'persona' ? 'Persona' : f.source === 'ai' ? 'AI' : 'Rule'), f.verify ? L.en('verify', f.verify.status) : '', f.verify ? L.tx(f.verify.how) : '', L.en('review', f.review || 'pending'), L.ar ? PL.personasFor(f).map(id => L.persona((PL.byId(id, ((run.config || {}).superbot || {}).customPersonas) || { name: id }).name)).join(L.sep) : PL.personasFor(f).join(', ')]);
    link(row.getCell(11), r0.url); });
  head(ws, 28); wrap(ws); ws.eachRow((r, n) => { if (n > 1) sevColor(r.getCell(2)); });

  // Pages down
  if (R.health.unstable && !R.section) { const pd = sheet('Pages Down'); pd.columns = cols([['Page', 40], ['Full Address', 60], ['How Visitors Reach It', 55], ['Server Answer', 16], ['Screens', 30]]);
    R.real.filter(f => (f.rule === 'page-error' || f.rule === 'missing-translation') && R.health.down.includes(((f.pages || [])[0] || '').replace(/\/+$/, '') || '/')).forEach(f => { const r = f.x.rows[0], st = (f.evidence || {}).status; const row = pd.addRow([r.name, r.url, r.from, +st ? t('Error {s}', { s: st }) : t('No answer'), f.x.screens]); link(row.getCell(2), r.url); });
    head(pd, 5); wrap(pd); }
  // Not counted
  if (R.noise.length) { const nc = sheet('Not Counted'); nc.columns = cols([['What The Agents Flagged', 70], ['Why It Is Not Counted', 80], ['Page', 50]]);
    R.noise.forEach(f => nc.addRow([clean(f.x.head), f.noise, (f.x.rows[0] || {}).url || ''])); head(nc, 3); wrap(nc); }
  // Checklist
  if (R.checklist.length && !R.section) { const cs = sheet('Launch Checklist'); cs.columns = cols([['Category', 28], ['Item', 60], ['Status', 16], ['Findings', 10], ['Note', 60], ['Owner', 18], ['Target Date', 14]]);
    const ckc = []; R.checklist.forEach(g => g.items.forEach(i => { cs.addRow([L.tx(g.category), L.tx(i.text), L.tx(i.status), i.count, L.tx(i.note || ''), '', '']); ckc.push(CK_HEX[i.status]); })); head(cs, 7); wrap(cs);
    cs.eachRow((r, n) => { if (n > 1) { const c = r.getCell(3), col = ckc[n - 2]; if (col) c.font = { bold: true, color: { argb: 'FF' + col } }; } }); }
  // Menu
  const menu = s.menu || {};
  if (Object.keys(menu).length && (!R.section || (filter || {}).lens === 'nav')) { const ms = sheet('Menu'); ms.columns = cols([['Menu', 18], ['Menu Item', 32], ['Link', 45], ['Full Address', 70]]);
    for (const [lg, tree] of Object.entries(menu)) { if (lg.startsWith('mobile:')) { (tree.links || []).forEach(l => ms.addRow([t('Phone ({l})', { l: L.ar ? L.lang1(lg.split(':')[1]) : LANGS_EN[lg.split(':')[1]] || lg }), '', l.label, l.href || t('No address')])); continue; } tree.forEach(nd => { ms.addRow([t('Main ({l})', { l: L.langU(lg) }), nd.label, '', nd.href && !/#$/.test(nd.href) ? nd.href : (nd.children.length ? '' : t('No address'))]); nd.children.forEach(ch => ms.addRow([t('Main ({l})', { l: L.langU(lg) }), nd.label, ch.label, ch.href && !/#$/.test(ch.href) ? ch.href : t('No address')])); }); }
    head(ms, 4); }
  if ((s.pagesTested || []).length && !R.section) { const pt = sheet('Pages Tested'); pt.columns = cols([['Page', 50], ['Full Address', 80]]); s.pagesTested.forEach(p => { const row = pt.addRow([E.pageName(R.ctx, p), R.ctx.origin + p]); link(row.getCell(2), R.ctx.origin + p); }); head(pt, 2); }
  // Super Bot sheets
  const SBS = s.superbot;
  if (SBS) {
    const roles = extra.personas || PL.personaSummary(run, R.all || findings);
    const BK = SBS.books && SBS.books.docs ? SBS.books : null;
    if (BK) {
      const bt = sheet('Books Tie-Out'); bt.columns = cols([['Figure', 60], ['Report', 12], ['Before', 16], ['After', 16], ['Moved', 16], ['Should Have Moved', 18], ['Result', 12], ['Checked By', 24], ['Standard', 34]]);
      for (const k of (BK.tie || {}).checks || []) bt.addRow([L.tx(k.name), k.report, k.before, k.after, k.moved, k.expected, t(k.pass === true ? 'Ties out' : k.pass === false ? 'Differs' : 'Not shown'), k.byName ? L.persona(k.byName) : '', L.tx(k.ref || '')]); head(bt, 9); wrap(bt);
      const bd = sheet('Books Documents'); bd.columns = cols([['Document', 22], ['With', 28], ['Number', 16], ['Lines Or Amount', 50], ['Status', 12], ['Figures', 60]]);
      for (const d of BK.docs || []) bd.addRow([L.tx(String(d.label || '').replace(/ \d+$/, '')) + ' ' + ((/(\d+)$/.exec(d.label || '') || [])[1] || ''), d.customer || d.vendor || d.description || '', d.number || '', d.lines ? d.lines.map(l => (l.item || l.account) + ' ' + (l.price != null ? l.price + ' (' + (l.category || 'S') + ')' : (l.debit || l.credit))).join('; ') : d.amount, t(d.status === 'created' ? 'Created' : d.status === 'failed' ? 'Not created' : 'Skipped'),
        d.status === 'created' ? ((d.checks || []).every(k => k.pass) ? t('Right') : (d.checks || []).filter(k => !k.pass).map(k => t('{n}: expected {e}, shown {a}', { n: L.tx(k.name), e: k.expected, a: k.actual })).join('; ')) : L.tx(d.note || '')]);
      head(bd, 6); wrap(bd);
    }
    if (roles.length) { const rs = sheet('Roles'); rs.columns = cols([['Role', 22], ['Kind', 10], ['Verdict', 18], ['Why', 60], ['Critical', 9], ['High', 9], ['Medium', 9], ['Low', 9], ['Page Review Score', 12], ['Reviewer Comment', 60], ['Standards', 40], ['Skills', 50]]);
      roles.forEach(r => rs.addRow([L.persona(r.name), L.en('kind', r.kind), L.tx(r.verdict), L.tx(r.why), r.counts.critical, r.counts.high, r.counts.medium, r.counts.low, r.score, L.tx(r.aiVerdict), (r.standards || []).join(', '), (r.skills || []).map(k => L.tx(k.name)).join(L.sep)])); head(rs, 12); wrap(rs);
      const br = roles.filter(r => r.brief && r.brief.headline || (r.metrics || []).length);
      if (br.length) { const bs = sheet('CEO Briefing'); bs.columns = cols([['Role', 14], ['Item', 30], ['Detail', 90]]);
        for (const r of br) { const b = r.brief || {}; [[t('Headline'), b.headline], [t('What is working'), (b.working || []).join('\n')], [t('Business risks'), (b.risks || []).join('\n')], [t('Accounting system problems'), (b.systemIssues || []).join('\n')], [t('Questions for management'), (b.questions || []).map((q, i) => (i + 1) + '. ' + q).join('\n')]].concat((r.metrics || []).map(m => [L.metric(m.name), L.units(m.value) + t(' (healthy: {r})', { r: L.rule(m.rule) })])).forEach(x => { if (x[1]) bs.addRow([L.persona(r.name), x[0], x[1]]); }); }
        head(bs, 3); wrap(bs); }
      const tasks = roles.flatMap(r => (r.tasks || []).map(tk => [L.persona(r.name), L.task(tk.name), H.taskResult(tk), (tk.checks || []).map(k => H.checkLine(k, true)).join('\n'), (tk.standard ? t('Rule: {s}. ', { s: tk.standard }) : '') + (tk.note || ''), (tk.steps || []).map(st => st.n + '. ' + L.en('action', st.action) + (st.label ? ' "' + st.label + '"' : '') + (st.value ? ' = ' + st.value : '') + (st.error ? t(' (failed: {e})', { e: st.error }) : '')).join('\n')]));
      if (tasks.length) { const ts = sheet('Role Tasks'); ts.columns = cols([['Role', 18], ['Task', 40], ['Result', 14], ['Checks (Expected vs Shown)', 70], ['What Super Bot Saw', 50], ['Steps Taken', 70]]); tasks.forEach(tk => ts.addRow(tk)); head(ts, 6); wrap(ts); } }
    if ((SBS.validation || []).length) { const vs = sheet('Figures Checked'); vs.columns = cols([['Claim', 50], ['As Written On The Site', 50], ['Pages', 45], ['Result', 14], ['Official Value', 40], ['Explanation', 55], ['Confidence', 11], ['Official Sources', 60], ['Other Sources', 60]]);
      SBS.validation.forEach(r => vs.addRow([r.claim, r.text, (r.pages || []).map(p => R.ctx.origin + p).join('\n'), L.en('claim', r.status), r.officialValue, r.note, r.confidence != null ? Math.round(r.confidence * 100) + '%' : '', (r.sources || []).filter(x => x.official).map(x => x.url).join('\n'), (r.sources || []).filter(x => !x.official).map(x => x.url).join('\n')])); head(vs, 9); wrap(vs); }
    const props = extra.proposals || [];
    if (props.length) { const ps = sheet('Proposed Content'); ps.columns = cols([['ID', 8], ['Page', 45], ['Language', 9], ['Kind', 10], ['Title', 35], ['Current Text', 50], ['Proposed Text', 60], ['Edited Text', 50], ['Why', 45], ['Needs A Source', 10], ['Status', 12], ['Decided By', 18]]);
      props.forEach(p => ps.addRow(['P-' + p.id, p.url || p.page, (p.lang || '').toUpperCase(), L.en('proposalKind', p.kind), p.title, p.current, p.proposed, p.edited, p.reason, t(p.needs_source ? 'Yes' : 'No'), L.en('proposalStatus', p.status), p.decided_name || ''])); head(ps, 12); wrap(ps); }
    if (SBS.security && (SBS.security.checks || []).length) { const ss = sheet('Security Checks'); ss.columns = cols([['Check (Passive Only)', 45], ['Result', 12], ['Detail', 70]]); SBS.security.checks.forEach(k => ss.addRow([L.tx(k.name), t(k.pass ? 'Pass' : 'Attention'), L.txp(k.detail || '')])); head(ss, 3); wrap(ss); }
    const sp = SBS.spend; if (sp) { const sx = sheet('AI Spending'); sx.columns = cols([['Item', 36], ['Value', 50]]); [[t('Model'), SBS.capabilities ? SBS.capabilities.provider + ' ' + SBS.capabilities.model : ''], [t('Limit (US$)'), sp.capUsd], [t('Spent (US$)'), sp.spentUsd], [t('AI calls'), sp.calls], [t('Web searches'), sp.webSearches], [t('Limit reached'), t(sp.stoppedAtCap ? 'Yes' : 'No')]].concat(Object.entries(sp.byTask || {}).map(([k, v]) => [t('Task: {k}', { k: L.aiTask(k) }), t('{n} calls, US$ {u}', { n: v.calls, u: v.usd })])).forEach(r => sx.addRow(r)); head(sx, 2); }
  }
  if (L.ar) for (const w of wb.worksheets) w.views = (w.views && w.views.length ? w.views : [{}]).map(v => Object.assign({}, v, { rightToLeft: true }));
  return wb.xlsx.writeBuffer();
}
const LANGS_EN = { en: 'English', ar: 'Arabic' };

module.exports = { toDocx, toPptx, toXlsx, jpegSize, facts };
