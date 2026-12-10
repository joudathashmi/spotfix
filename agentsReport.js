'use strict';
// Exports of one Spotfix Agents run, for sharing with developers without filing issues:
// a Word report, a PowerPoint deck and an Excel list. Plain, readable layouts; every finding carries its screenshot.
const docx = require('docx');
const PptxGenJS = require('pptxgenjs');
const ExcelJS = require('exceljs');

const SEV = ['critical', 'high', 'medium', 'low'];
let CK = null; try { CK = require('./agents/checklist'); } catch {}
const checklistOf = (run, findings) => CK ? CK.evaluate(findings, ((run.summary || {}).lenses) || (run.config || {}).lenses) : [];
const CK_HEX = { 'Passed': '17643A', 'Failed': 'B42318', 'Partly checked': 'A16207', 'Needs a person': '475467', 'Not checked': '475467' };
const AREA = { nav: 'Menu And Navigation', visual: 'Visual And Responsive', content: 'Arabic, RTL And Content', links: 'Links And Errors', seo: 'Search And AI Discoverability', a11y: 'Accessibility', perf: 'Speed' };
const SEV_HEX = { critical: 'B42318', high: 'C2410C', medium: 'A16207', low: '475467' };
const cap = s => String(s || '').replace(/\b\w/g, c => c.toUpperCase());
const clean = s => String(s == null ? '' : s).replace(/—/g, ', ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
const host = u => { try { return new URL(u).host; } catch { return u; } };
const fmtDate = d => new Date(d || Date.now()).toLocaleString('en-GB', { timeZone: process.env.REPORT_TIMEZONE || 'Asia/Riyadh', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const dur = ms => { const s = Math.round((ms || 0) / 1000); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'; };
const where = f => (f.pages && f.pages.length ? f.pages.length + ' page' + (f.pages.length === 1 ? '' : 's') : 'Whole site') + (f.viewports && f.viewports.length ? ', ' + f.viewports.join(', ') : '') + (f.langs && f.langs.filter(Boolean).length ? ', ' + f.langs.filter(Boolean).join(', ').toUpperCase() : '');
function examples(f) {
  const e = f.evidence || {};
  const list = e.samples || (e.items && e.items.map(i => (i.label || i.text || '') + (i.size ? ' (' + i.size + ')' : ''))) || (e.nodes && e.nodes.slice(0, 6).map(n => (n.page ? n.page + ': ' : '') + n.target)) ||
    (e.foundOn && e.foundOn.map(p => 'Linked from ' + p)) || (e.broken && e.broken.map(b => b.url + ' (' + b.status + ')')) || (e.differences) || (e.examples) || (e.fonts) ||
    (e.labels && e.labels.map(x => x)) || (e.suggestions && e.sentence ? ['In: "' + e.sentence + '"'] : null) || (e.images && e.images.map(i => i.kb + ' KB ' + i.url)) || null;
  return (list || []).slice(0, 6).map(x => clean(typeof x === 'string' ? x : JSON.stringify(x)).slice(0, 220));
}
// Width and height of a JPEG, read from its header.
function jpegSize(buf) {
  if (!buf || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i < buf.length - 9) { if (buf[i] !== 0xff) { i++; continue; } const m = buf[i + 1], len = buf.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }; i += 2 + len; }
  return null;
}
function order(findings) { return findings.slice().sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity) || (b.pages || []).length - (a.pages || []).length); }
function overall(scores) { const v = Object.values(scores || {}); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; }

// ---------------------------------------------------------------- Word
async function toDocx(run, findings) {
  const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, HeadingLevel, BorderStyle, ShadingType, ImageRun, AlignmentType, PageBreak, Footer, PageNumber, LevelFormat } = docx;
  const s = run.summary || {}, list = order(findings), W = 9026, bd = { style: BorderStyle.SINGLE, size: 4, color: '000000' }, borders = { top: bd, bottom: bd, left: bd, right: bd };
  const P = (t, o = {}) => new Paragraph({ spacing: { after: 100 }, ...o, children: [new TextRun({ text: clean(t), font: 'Arial', size: 20, ...(o.run || {}) })] });
  const H1 = t => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(clean(t))] }), H2 = t => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(clean(t))] });
  const B = t => new Paragraph({ numbering: { reference: 'b', level: 0 }, spacing: { after: 40 }, children: [new TextRun({ text: clean(t), font: 'Arial', size: 20 })] });
  const cell = (t, w, head, color) => new TableCell({ borders, width: { size: w, type: WidthType.DXA }, margins: { top: 50, bottom: 50, left: 90, right: 90 }, shading: head ? { type: ShadingType.CLEAR, fill: 'EDEDED', color: 'auto' } : undefined,
    children: [new Paragraph({ children: [new TextRun({ text: clean(t), font: 'Arial', size: 18, bold: !!head || !!color, color: color || undefined })] })] });
  const T = (widths, head, rows) => new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: widths, rows: [...(head ? [new TableRow({ tableHeader: true, children: head.map((h, i) => cell(h, widths[i], true)) })] : []), ...rows.map(r => new TableRow({ cantSplit: true, children: r.map((c, i) => Array.isArray(c) ? cell(c[0], widths[i], false, c[1]) : cell(c, widths[i])) }))] });
  const img = (buf, maxW = 600) => { const d = jpegSize(buf); if (!d) return null; const k = Math.min(maxW / d.w, 420 / d.h, 1); return new Paragraph({ spacing: { before: 80, after: 160 }, children: [new ImageRun({ type: 'jpg', data: buf, transformation: { width: Math.round(d.w * k), height: Math.round(d.h * k) }, altText: { title: 'Screenshot', description: 'Screenshot of the finding', name: 'Screenshot' } })] }); };
  const c = []; let n1 = 0; const S = t => { n1++; return H1(n1 + '. ' + t); };
  const counts = {}; SEV.forEach(x => counts[x] = list.filter(f => f.severity === x).length);
  c.push(new Paragraph({ spacing: { before: 2600, after: 200 }, children: [new TextRun({ text: 'Website Test Report', font: 'Arial', size: 52, bold: true })] }),
    P(host(run.start_url), { run: { size: 30 } }), P('Start address: ' + run.start_url), P('Run #' + run.id + ', ' + fmtDate(run.started_at || run.created_at)), P('Prepared with Spotfix Agents'), new Paragraph({ children: [new PageBreak()] }));
  c.push(S('Summary'), P('Automated agents opened ' + (s.pages || 0) + ' pages in a real browser on ' + (s.viewports || []).join(', ') + ' screens, in ' + (s.languages || []).map(l => l.toUpperCase()).join(' and ') + ', and checked menus, layout, content and translation, links, search readiness, accessibility and speed. Each problem below appears once, with the pages, screens and languages where it was seen.'),
    T([4513, 4513], null, [['Pages tested', String(s.pages || 0)], ['Page views checked', String(s.renders || 0)], ['Screens', (s.viewports || []).join(', ')], ['Languages', (s.languages || []).join(', ').toUpperCase()], ['Duration', dur(s.durationMs)], ['Findings', list.length + ' (critical ' + counts.critical + ', high ' + counts.high + ', medium ' + counts.medium + ', low ' + counts.low + ')'], ['Overall health score', overall(s.scores) == null ? 'n/a' : overall(s.scores) + ' out of 100']]),
    new Paragraph({ spacing: { after: 120 }, children: [] }), H2('Health By Area'), T([4013, 2507, 2506], ['Area', 'Score (out of 100)', 'Findings'], Object.keys(AREA).filter(k => (s.lenses || Object.keys(AREA)).includes(k)).map(k => [AREA[k], String((s.scores || {})[k] == null ? 100 : s.scores[k]), String(list.filter(f => f.lens === k).length)])),
    P('Scores fall with the number and severity of findings in each area. They compare runs of the same website; they are not an industry benchmark.', { run: { italics: true, size: 18 } }));
  const top = list.filter(f => f.severity === 'critical' || f.severity === 'high').slice(0, 12);
  if (top.length) { c.push(S('Issues To Fix First')); top.forEach((f, i) => c.push(P((i + 1) + '. [' + f.severity.toUpperCase() + '] ' + f.title + ' (' + where(f) + ')'))); }
  const ck = checklistOf(run, findings);
  if (ck.length) { c.push(new Paragraph({ children: [new PageBreak()] }), S('Launch Readiness Checklist'), P('Each item is marked from this run: Failed (the agents found problems), Passed (checked, nothing found), Partly checked (only part can be automated) or Needs a person. Assign an owner and a date to every item that is not Passed.'));
    for (const g of ck) { c.push(H2(g.category), T([1900, 7126], ['Status', 'Item'], g.items.map(i => [[i.status + (i.count ? ' (' + i.count + ')' : ''), CK_HEX[i.status]], i.text + (i.note ? '. ' + i.note : '') + (i.findings.length ? ' Found: ' + i.findings.slice(0, 3).join('; ') : '')]))); } }
  const menu = s.menu || {};
  if (Object.keys(menu).length) {
    c.push(S('Menu Structure'));
    for (const [lg, tree] of Object.entries(menu)) {
      if (lg.startsWith('mobile:')) { c.push(H2('Phone Menu (' + lg.split(':')[1].toUpperCase() + ')'), P(tree.found ? (tree.links || []).length + ' items open from the menu button: ' + (tree.links || []).map(l => l.label).filter(Boolean).slice(0, 20).join(', ') : 'No menu button was found.')); continue; }
      c.push(H2('Main Menu (' + lg.toUpperCase() + ')'), T([2400, 1100, 900, 4626], ['Item', 'Opens By', 'Links', 'What It Contains'], tree.map(nd => [nd.label, nd.opens === 'none' ? (nd.href ? 'Direct link' : 'Nothing') : cap(nd.opens), String(nd.children.length), nd.children.map(ch => ch.label).filter(Boolean).slice(0, 14).join(', ') + (nd.children.length > 14 ? ', ...' : '')])));
    }
  }
  for (const lens of Object.keys(AREA)) {
    const fs = list.filter(f => f.lens === lens); if (!fs.length) continue;
    c.push(new Paragraph({ children: [new PageBreak()] }), S(AREA[lens] + ' (' + fs.length + ')')); let n2 = 0;
    for (const f of fs) {
      n2++; c.push(H2(n1 + '.' + n2 + ' ' + f.title));
      c.push(T([2000, 7026], null, [['Severity', [cap(f.severity), SEV_HEX[f.severity]]], ['Where', where(f)], ...(f.pages && f.pages.length ? [['Pages', f.pages.slice(0, 12).join(', ') + (f.pages.length > 12 ? ' and ' + (f.pages.length - 12) + ' more' : '')]] : []), ['Check', f.rule + (f.source === 'ai' ? ' (AI review' + (f.confidence ? ', ' + Math.round(f.confidence * 100) + '% sure' : '') + ')' : '')], ...(f.issue_code ? [['Issue', f.issue_code]] : [])]));
      if (f.detail) c.push(P(f.detail, { spacing: { before: 100, after: 80 } }));
      if (f.why) c.push(P('Why it matters: ' + f.why));
      if (f.fix) c.push(P('How to fix: ' + f.fix, { run: { bold: true } }));
      const ex = examples(f); if (ex.length) { c.push(P('Examples:', { run: { bold: true } })); ex.forEach(x => c.push(B(x))); }
      if (f.selector) c.push(P('Element: ' + f.selector.slice(0, 300), { run: { size: 16, color: '555555' } }));
      const im = f.shot && img(f.shot); if (im) c.push(im);
    }
  }
  const cmp = run.compare;
  if (cmp && cmp.fixed && cmp.fixed.length) { c.push(new Paragraph({ children: [new PageBreak()] }), S('Fixed Since Run #' + cmp.prevRun)); cmp.fixed.forEach(x => c.push(B('[' + x.severity.toUpperCase() + '] ' + x.title))); }
  if ((s.pagesTested || []).length) { c.push(S('Pages Tested')); s.pagesTested.forEach(p => c.push(B(p))); }
  c.push(P(' '), P('Limits: the agents measure what can be checked automatically (covered, cut off, broken, missing, untranslated, slow). They do not judge whether a design is attractive, and some findings may be intended. Speed is measured from a data centre without network throttling.', { run: { italics: true, size: 18 } }));
  const doc = new Document({ creator: 'Spotfix Agents', title: 'Website Test Report: ' + host(run.start_url), numbering: { config: [{ reference: 'b', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 460, hanging: 240 } } } }] }] },
    styles: { default: { document: { run: { font: 'Arial', size: 20 } }, heading1: { run: { font: 'Arial', size: 30, bold: true, color: '000000' }, paragraph: { spacing: { before: 320, after: 140 }, keepNext: true } }, heading2: { run: { font: 'Arial', size: 23, bold: true, color: '000000' }, paragraph: { spacing: { before: 240, after: 100 }, keepNext: true } } } },
    sections: [{ properties: { page: { margin: { top: 1200, bottom: 1200, left: 1300, right: 1300 } } }, footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: 'Website Test Report, ' + host(run.start_url) + ', run #' + run.id + '   Page ', font: 'Arial', size: 16 }), new TextRun({ children: [PageNumber.CURRENT], font: 'Arial', size: 16 })] })] }) }, children: c }] });
  return Packer.toBuffer(doc);
}

// ---------------------------------------------------------------- PowerPoint
async function toPptx(run, findings) {
  const s = run.summary || {}, list = order(findings), INK = '0B1220', MUTED = '5B6475', LINE = 'D9DEE7', ACC = '1A3CFF', FONT = 'Arial';
  const pptx = new PptxGenJS(); pptx.layout = 'LAYOUT_WIDE'; pptx.author = 'Spotfix Agents'; pptx.title = 'Website Test Report: ' + host(run.start_url);
  const counts = {}; SEV.forEach(x => counts[x] = list.filter(f => f.severity === x).length);
  let pageNo = 0;
  const frame = (sl, title) => { pageNo++; sl.background = { color: 'FFFFFF' };
    if (title) sl.addText(clean(title), { x: 0.6, y: 0.35, w: 12.1, h: 0.7, fontFace: FONT, fontSize: 26, bold: true, color: INK });
    sl.addShape(pptx.ShapeType.line, { x: 0.6, y: 7.0, w: 12.1, h: 0, line: { color: LINE, width: 0.75 } });
    sl.addText(host(run.start_url) + '   ·   Run #' + run.id + '   ·   ' + pageNo, { x: 0.6, y: 7.05, w: 12.1, h: 0.3, fontFace: FONT, fontSize: 9, color: MUTED, align: 'right' }); };
  // cover
  let sl = pptx.addSlide(); sl.background = { color: INK };
  sl.addText('Website Test Report', { x: 0.8, y: 2.2, w: 11.5, h: 1, fontFace: FONT, fontSize: 44, bold: true, color: 'FFFFFF' });
  sl.addText(host(run.start_url), { x: 0.8, y: 3.25, w: 11.5, h: 0.6, fontFace: FONT, fontSize: 24, color: 'AFC0FF' });
  sl.addText(fmtDate(run.started_at || run.created_at) + '   ·   ' + (s.pages || 0) + ' pages   ·   ' + (s.viewports || []).length + ' screen sizes   ·   ' + (s.languages || []).join(', ').toUpperCase(), { x: 0.8, y: 4.0, w: 11.5, h: 0.4, fontFace: FONT, fontSize: 14, color: 'C8D0DE' });
  sl.addText('Prepared with Spotfix Agents', { x: 0.8, y: 6.5, w: 11.5, h: 0.4, fontFace: FONT, fontSize: 12, color: '8592A8' });
  // summary
  sl = pptx.addSlide(); frame(sl, 'Summary');
  const kp = [['Pages Tested', s.pages || 0], ['Page Views Checked', s.renders || 0], ['Findings', list.length], ['Critical And High', counts.critical + counts.high]];
  kp.forEach((k, i) => { const x = 0.6 + i * 3.1; sl.addShape(pptx.ShapeType.rect, { x, y: 1.3, w: 2.9, h: 1.35, fill: { color: i === 3 ? 'FDECEC' : 'F4F6FA' }, line: { color: i === 3 ? 'F3C1C1' : LINE, width: 0.75 } });
    sl.addText(String(k[1]), { x: x + 0.2, y: 1.38, w: 2.5, h: 0.75, fontFace: FONT, fontSize: 34, bold: true, color: i === 3 ? 'B42318' : INK }); sl.addText(k[0], { x: x + 0.2, y: 2.1, w: 2.5, h: 0.4, fontFace: FONT, fontSize: 12, color: MUTED }); });
  sl.addText('Findings By Severity', { x: 0.6, y: 2.95, w: 5.8, h: 0.35, fontFace: FONT, fontSize: 14, bold: true, color: INK });
  sl.addChart(pptx.ChartType.bar, [{ name: 'Findings', labels: SEV.map(cap), values: SEV.map(x => counts[x]) }], { x: 0.6, y: 3.3, w: 5.8, h: 3.5, barDir: 'bar', chartColors: SEV.map(x => SEV_HEX[x]), showValue: true, dataLabelFontSize: 11, catAxisLabelFontSize: 11, valAxisHidden: true, valGridLine: { style: 'none' }, showLegend: false, catAxisOrientation: 'maxMin' });
  const areas = Object.keys(AREA).filter(k => (s.lenses || Object.keys(AREA)).includes(k));
  sl.addText('Health By Area (out of 100)', { x: 6.9, y: 2.95, w: 5.8, h: 0.35, fontFace: FONT, fontSize: 14, bold: true, color: INK });
  sl.addChart(pptx.ChartType.bar, [{ name: 'Score', labels: areas.map(k => AREA[k]), values: areas.map(k => (s.scores || {})[k] == null ? 100 : s.scores[k]) }], { x: 6.9, y: 3.3, w: 5.8, h: 3.5, barDir: 'bar', chartColors: [ACC], showValue: true, dataLabelFontSize: 10, catAxisLabelFontSize: 10, valAxisMaxVal: 100, valAxisHidden: true, valGridLine: { style: 'none' }, showLegend: false, catAxisOrientation: 'maxMin' });
  // fix first
  const top = list.filter(f => f.severity === 'critical' || f.severity === 'high').slice(0, 8);
  if (top.length) { sl = pptx.addSlide(); frame(sl, 'Issues To Fix First');
    top.forEach((f, i) => { const y = 1.25 + i * 0.7; sl.addShape(pptx.ShapeType.rect, { x: 0.6, y, w: 12.1, h: 0.6, fill: { color: 'F7F8FB' }, line: { color: LINE, width: 0.5 } });
      sl.addShape(pptx.ShapeType.rect, { x: 0.6, y, w: 0.08, h: 0.6, fill: { color: SEV_HEX[f.severity] }, line: { color: SEV_HEX[f.severity], width: 0 } });
      sl.addText(String(i + 1), { x: 0.8, y, w: 0.5, h: 0.6, fontFace: FONT, fontSize: 16, bold: true, color: INK, valign: 'middle' });
      sl.addText([{ text: clean(f.title).slice(0, 120), options: { bold: true, color: INK, fontSize: 13 } }, { text: '   ' + where(f), options: { color: MUTED, fontSize: 10.5 } }], { x: 1.3, y, w: 9.6, h: 0.6, fontFace: FONT, valign: 'middle' });
      sl.addText(cap(f.severity), { x: 11.0, y: y + 0.13, w: 1.5, h: 0.34, fontFace: FONT, fontSize: 10.5, bold: true, color: 'FFFFFF', align: 'center', fill: { color: SEV_HEX[f.severity] } }); }); }
  // launch readiness checklist: one slide per two categories
  const ck = checklistOf(run, findings);
  for (let gi = 0; gi < ck.length; gi += 2) { sl = pptx.addSlide(); frame(sl, 'Launch Readiness Checklist');
    ck.slice(gi, gi + 2).forEach((g, k) => { const x = 0.6 + k * 6.15; sl.addText(g.category, { x, y: 1.15, w: 5.95, h: 0.4, fontFace: FONT, fontSize: 14, bold: true, color: INK });
      g.items.forEach((it, j) => { const y = 1.6 + j * 0.52; sl.addShape(pptx.ShapeType.rect, { x, y, w: 5.95, h: 0.46, fill: { color: 'F7F8FB' }, line: { color: LINE, width: 0.5 } });
        sl.addText(it.status + (it.count ? ' (' + it.count + ')' : ''), { x: x + 0.08, y: y + 0.08, w: 1.55, h: 0.3, fontFace: FONT, fontSize: 9, bold: true, color: 'FFFFFF', align: 'center', fill: { color: CK_HEX[it.status] } });
        sl.addText(clean(it.text).slice(0, 95), { x: x + 1.72, y, w: 4.18, h: 0.46, fontFace: FONT, fontSize: 9.5, color: INK, valign: 'middle' }); }); }); }
  // menu
  const tree = (s.menu || {}).en || (s.menu || {}).default || (s.menu || {}).ar;
  if (tree && tree.length) { sl = pptx.addSlide(); frame(sl, 'Menu Structure');
    const items = tree.filter(n => n.label).slice(0, 10), w = 12.1 / Math.max(items.length, 1);
    items.forEach((n, i) => { const x = 0.6 + i * w; const broken = list.some(f => f.lens === 'nav' && f.title.includes('"' + n.label + '"') && ['critical', 'high'].includes(f.severity));
      sl.addShape(pptx.ShapeType.rect, { x: x + 0.04, y: 1.25, w: w - 0.08, h: 0.7, fill: { color: broken ? 'FDECEC' : 'EEF2FF' }, line: { color: broken ? 'B42318' : ACC, width: 1 } });
      sl.addText(clean(n.label).slice(0, 28), { x: x + 0.08, y: 1.25, w: w - 0.16, h: 0.7, fontFace: FONT, fontSize: 10.5, bold: true, color: INK, align: 'center', valign: 'middle' });
      sl.addText(n.children.length ? n.children.slice(0, 14).map(c => ({ text: clean(c.label).slice(0, 34), options: { breakLine: true } })) : [{ text: n.href ? 'Direct link' : 'Nothing opens', options: { italic: true } }], { x: x + 0.08, y: 2.05, w: w - 0.16, h: 4.7, fontFace: FONT, fontSize: 8.5, color: MUTED, valign: 'top' }); });
    sl.addText('Each column is a top-level menu item and the links its dropdown opens (first 14). Red boxes have a high or critical menu finding.', { x: 0.6, y: 6.6, w: 12.1, h: 0.3, fontFace: FONT, fontSize: 10, color: MUTED }); }
  // one slide per finding
  const per = list.filter(f => f.severity !== 'low').slice(0, 45);
  if (per.length) { sl = pptx.addSlide(); sl.background = { color: INK }; pageNo++;
    sl.addText('Findings', { x: 0.8, y: 2.8, w: 11, h: 0.9, fontFace: FONT, fontSize: 40, bold: true, color: 'FFFFFF' });
    sl.addText(per.length + ' critical, high and medium findings follow, one per slide, each with its screenshot, where it was seen and how to fix it.' + (list.length > per.length ? ' The full list is in the Word report and the Excel file.' : ''), { x: 0.8, y: 3.7, w: 11, h: 0.8, fontFace: FONT, fontSize: 16, color: 'C8D0DE' }); }
  for (const f of per) {
    sl = pptx.addSlide(); frame(sl, null);
    sl.addText(cap(f.severity), { x: 0.6, y: 0.4, w: 1.3, h: 0.36, fontFace: FONT, fontSize: 11, bold: true, color: 'FFFFFF', align: 'center', fill: { color: SEV_HEX[f.severity] } });
    sl.addText(AREA[f.lens] || f.lens, { x: 2.0, y: 0.4, w: 6, h: 0.36, fontFace: FONT, fontSize: 11, bold: true, color: MUTED, valign: 'middle' });
    sl.addText(clean(f.title).slice(0, 160), { x: 0.6, y: 0.85, w: 12.1, h: 0.85, fontFace: FONT, fontSize: 20, bold: true, color: INK, valign: 'top' });
    const d = f.shot && jpegSize(f.shot); const IW = 7.4, IH = 4.9; let usedW = IW;
    if (d) { const k = Math.min(IW / d.w, IH / d.h), w = d.w * k, h = d.h * k; usedW = w; sl.addImage({ data: 'data:image/jpeg;base64,' + f.shot.toString('base64'), x: 0.6, y: 1.85, w, h }); sl.addShape(pptx.ShapeType.rect, { x: 0.6, y: 1.85, w, h, fill: { type: 'none' }, line: { color: LINE, width: 0.75 } }); }
    else { sl.addShape(pptx.ShapeType.rect, { x: 0.6, y: 1.85, w: IW, h: 2.2, fill: { color: 'F4F6FA' }, line: { color: LINE, width: 0.75 } }); sl.addText('Measured by the agents; there is nothing to point at on screen.', { x: 0.8, y: 1.85, w: IW - 0.4, h: 2.2, fontFace: FONT, fontSize: 12, color: MUTED, align: 'center', valign: 'middle' }); }
    const rx = Math.max(0.6 + usedW + 0.45, 4.2), rw = 12.7 - rx, parts = [];
    const add = (h, t) => { if (!t) return; parts.push({ text: h, options: { bold: true, color: INK, fontSize: rw > 6 ? 13.5 : 11, breakLine: true } }); parts.push({ text: clean(t).slice(0, 360), options: { color: '344054', fontSize: rw > 6 ? 13 : 10.5, breakLine: true, paraSpaceAfter: 8 } }); };
    add('Where', where(f) + (f.pages && f.pages.length ? ': ' + f.pages.slice(0, 5).join(', ') + (f.pages.length > 5 ? ', ...' : '') : ''));
    add('Why it matters', f.why); add('How to fix', f.fix);
    const ex = examples(f); if (ex.length) add('Examples', ex.slice(0, 3).join('\n'));
    sl.addText(parts, { x: rx, y: 1.85, w: rw, h: 5.0, fontFace: FONT, valign: 'top', margin: 0 });
  }
  const lows = list.filter(f => f.severity === 'low');
  if (lows.length) { sl = pptx.addSlide(); frame(sl, 'Low-Severity Findings (' + lows.length + ')');
    sl.addText(lows.slice(0, 18).map(f => ({ text: clean(f.title).slice(0, 140) + '  (' + where(f) + ')', options: { bullet: true, breakLine: true } })), { x: 0.6, y: 1.25, w: 12.1, h: 5.6, fontFace: FONT, fontSize: 12, color: '344054', valign: 'top', paraSpaceAfter: 4 }); }
  const cmp = run.compare;
  if (cmp && cmp.fixed && cmp.fixed.length) { sl = pptx.addSlide(); frame(sl, 'Fixed Since Run #' + cmp.prevRun + ' (' + cmp.fixed.length + ')');
    sl.addText(cmp.fixed.slice(0, 18).map(x => ({ text: clean(x.title).slice(0, 140), options: { bullet: true, breakLine: true } })), { x: 0.6, y: 1.25, w: 12.1, h: 5.6, fontFace: FONT, fontSize: 12, color: '344054', valign: 'top' }); }
  sl = pptx.addSlide(); frame(sl, 'Next Steps');
  sl.addText([['Fix the critical and high findings first; they block visitors or break key journeys.'], ['Each finding names the pages, screens and languages where it was seen, and the element involved.'], ['When fixes are deployed, run the agents again: findings that are gone are confirmed fixed, and ones still there are listed as still there.'], ['Findings that are intended designs can be marked as ignored in Spotfix and will not come back.']].map(x => ({ text: x[0], options: { bullet: { type: 'number' }, breakLine: true } })), { x: 0.6, y: 1.35, w: 12.1, h: 4.5, fontFace: FONT, fontSize: 16, color: INK, valign: 'top', paraSpaceAfter: 14 });
  return pptx.write({ outputType: 'nodebuffer' });
}

// ---------------------------------------------------------------- Excel
async function toXlsx(run, findings) {
  const s = run.summary || {}, list = order(findings), wb = new ExcelJS.Workbook(); wb.creator = 'Spotfix Agents';
  const sum = wb.addWorksheet('Summary'); sum.columns = [{ width: 28 }, { width: 70 }];
  [['Website', run.start_url], ['Run', '#' + run.id], ['Date', fmtDate(run.started_at || run.created_at)], ['Pages tested', s.pages || 0], ['Page views checked', s.renders || 0], ['Screens', (s.viewports || []).join(', ')], ['Languages', (s.languages || []).join(', ').toUpperCase()], ['Findings', list.length], ...SEV.map(x => [cap(x), list.filter(f => f.severity === x).length]), ...Object.keys(AREA).map(k => ['Score: ' + AREA[k], (s.scores || {})[k] == null ? '' : s.scores[k]])].forEach(r => sum.addRow(r));
  sum.getColumn(1).font = { bold: true };
  const ws = wb.addWorksheet('Findings', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = [['#', 5], ['Severity', 10], ['Area', 22], ['Title', 60], ['Detail', 50], ['Why It Matters', 45], ['How To Fix', 45], ['Pages', 8], ['Page List', 50], ['Screens', 22], ['Languages', 10], ['Element', 40], ['Check', 22], ['State', 10], ['Issue', 10], ['Trend', 10], ['Examples', 60]].map(([h, w]) => ({ header: h, width: w }));
  list.forEach((f, i) => ws.addRow([i + 1, cap(f.severity), AREA[f.lens] || f.lens, clean(f.title), clean(f.detail), clean(f.why), clean(f.fix), (f.pages || []).length, (f.pages || []).join(', '), (f.viewports || []).join(', '), (f.langs || []).join(', ').toUpperCase(), f.selector || '', f.rule, f.state || '', f.issue_code || '', f.trend || '', examples(f).join(' | ')]));
  ws.getRow(1).font = { bold: true }; ws.autoFilter = { from: 'A1', to: 'Q1' };
  ws.eachRow((r, n) => { if (n > 1) { r.alignment = { vertical: 'top', wrapText: true }; const c = r.getCell(2); const col = SEV_HEX[String(c.value).toLowerCase()]; if (col) c.font = { bold: true, color: { argb: 'FF' + col } }; } });
  const ck = checklistOf(run, findings);
  if (ck.length) { const cs = wb.addWorksheet('Launch Checklist'); cs.columns = [{ header: 'Category', width: 28 }, { header: 'Item', width: 60 }, { header: 'Status', width: 16 }, { header: 'Findings', width: 10 }, { header: 'Note', width: 50 }, { header: 'Owner', width: 18 }, { header: 'Target Date', width: 14 }];
    ck.forEach(g => g.items.forEach(i => cs.addRow([g.category, i.text, i.status, i.count, i.note + (i.findings.length ? ' Found: ' + i.findings.slice(0, 3).join('; ') : ''), '', '']))); cs.getRow(1).font = { bold: true };
    cs.eachRow((r, n) => { if (n > 1) { r.alignment = { vertical: 'top', wrapText: true }; const c = r.getCell(3), col = CK_HEX[c.value]; if (col) c.font = { bold: true, color: { argb: 'FF' + col } }; } }); }
  const menu = s.menu || {};
  if (Object.keys(menu).length) { const ms = wb.addWorksheet('Menu'); ms.columns = [{ header: 'Language', width: 10 }, { header: 'Menu Item', width: 30 }, { header: 'Link', width: 40 }, { header: 'Address', width: 60 }];
    for (const [lg, tree] of Object.entries(menu)) { if (lg.startsWith('mobile:')) { (tree.links || []).forEach(l => ms.addRow([lg, 'Phone menu', l.label, l.href])); continue; } tree.forEach(nd => { ms.addRow([lg.toUpperCase(), nd.label, '', nd.href]); nd.children.forEach(ch => ms.addRow([lg.toUpperCase(), nd.label, ch.label, ch.href])); }); }
    ms.getRow(1).font = { bold: true }; }
  return wb.xlsx.writeBuffer();
}
module.exports = { toDocx, toPptx, toXlsx, jpegSize };
