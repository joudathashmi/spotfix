'use strict';
// Word and Excel exports of the issue list.
const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ImageRun, AlignmentType, ShadingType } = require('docx');
const ExcelJS = require('exceljs');

const LABEL = {
  type: { content: 'Content', data: 'Data', design: 'Design', functional: 'Functional', translation: 'Translation', other: 'Other' },
  severity: { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' },
  status: { new: 'New', confirmed: 'Confirmed', needs_clarification: 'Needs Clarification', rejected: 'Rejected', duplicate: 'Duplicate', sent_to_dev: 'Sent To Developers', fixed: 'Fixed', retest_passed: 'Retest Passed' }
};
const AR = /[؀-ۿ]/;
const FONT = 'Arial';
const TZ = process.env.REPORT_TIMEZONE || 'Asia/Riyadh';
const when = d => new Date(d).toLocaleString('en-GB', { timeZone: TZ, day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) + ' (' + TZ + ')';

function run(text, opt) { text = String(text == null ? '' : text); return new TextRun(Object.assign({ text, font: FONT, size: 20, rightToLeft: AR.test(text) }, opt)); }
function para(text, opt, runOpt) {
  const lines = String(text == null ? '' : text).split(/\r?\n/);
  const children = []; lines.forEach((l, i) => { if (i) children.push(new TextRun({ break: 1 })); children.push(run(l, runOpt)); });
  return new Paragraph(Object.assign({ children, bidirectional: AR.test(String(text)), spacing: { after: 60 } }, opt));
}
function cell(text, w, head) {
  return new TableCell({ width: { size: w, type: WidthType.DXA }, margins: { top: 60, bottom: 60, left: 100, right: 100 },
    shading: head ? { type: ShadingType.CLEAR, fill: 'EDEDED', color: 'auto' } : undefined, children: [para(text, {}, head ? { bold: true } : {})] });
}
function table(rows, widths) {
  return new Table({ width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA }, columnWidths: widths,
    rows: rows.map((r, ri) => new TableRow({ children: r.map((c, ci) => cell(c, widths[ci], r.head || (widths.length === 2 && ci === 0))) })) });
}
const h = (text, level) => new Paragraph({ heading: level, spacing: { before: 240, after: 120 }, children: [new TextRun({ text, font: FONT, bold: true, color: '000000', size: level === HeadingLevel.HEADING_1 ? 30 : 24 })] });

exports.docx = async function (issues, shots, meta) {
  const kids = [];
  kids.push(new Paragraph({ alignment: AlignmentType.LEFT, spacing: { after: 120 }, children: [new TextRun({ text: 'Spotfix Issue Report', font: FONT, bold: true, size: 40 })] }));
  kids.push(table([['Scope', meta.target], ['Report Date', when(new Date())], ['Prepared By', meta.by], ['Issues In This Report', String(issues.length)]], [2600, 6400]));

  kids.push(h('1. Summary', HeadingLevel.HEADING_1));
  const count = key => { const m = {}; issues.forEach(i => m[i[key]] = (m[i[key]] || 0) + 1); return m; };
  const cs = count('status'), cv = count('severity'), ct = count('type');
  const sumRows = arr => { const r = arr.map(([k, n]) => [k, String(n)]); const head = ['Category', 'Issues']; head.head = true; return [head].concat(r); };
  kids.push(h('1.1 By Status', HeadingLevel.HEADING_2));
  kids.push(table(sumRows(Object.keys(LABEL.status).filter(k => cs[k]).map(k => [LABEL.status[k], cs[k]])), [6000, 3000]));
  kids.push(h('1.2 By Severity', HeadingLevel.HEADING_2));
  kids.push(table(sumRows(Object.keys(LABEL.severity).filter(k => cv[k]).map(k => [LABEL.severity[k], cv[k]])), [6000, 3000]));
  kids.push(h('1.3 By Type', HeadingLevel.HEADING_2));
  kids.push(table(sumRows(Object.keys(LABEL.type).filter(k => ct[k]).map(k => [LABEL.type[k], ct[k]])), [6000, 3000]));

  kids.push(h('2. Issue List', HeadingLevel.HEADING_1));
  const head = ['ID', 'Page', 'Severity', 'Status', 'Tester']; head.head = true;
  kids.push(table([head].concat(issues.map(i => [i.code, i.page_path, LABEL.severity[i.severity], LABEL.status[i.status], i.tester])), [1100, 3700, 1200, 1700, 1300]));

  kids.push(h('3. Issue Details', HeadingLevel.HEADING_1));
  issues.forEach((i, n) => {
    kids.push(h(`3.${n + 1} ${i.code}`, HeadingLevel.HEADING_2));
    const rows = [[i.item_kind === 'file' ? 'File' : 'Website', i.item || ''], [i.file_id || /^file: /.test(i.page_path) ? 'Location' : 'Page', /^file: /.test(i.page_path) ? i.selector : i.page_url], ['Reported By', `${i.tester} (${i.tester_username})`], ['Reported On', when(i.created_at)]];
    if (i.cycle) rows.push(['Test Cycle', i.cycle]);
    rows.push(['Type', LABEL.type[i.type]], ['Severity', LABEL.severity[i.severity]], ['Status', LABEL.status[i.status] + (i.merged_code ? ', merged into ' + i.merged_code : '')]);
    rows.push(['What Is There Now', i.element_text || '(no text in the selected element)']);
    if (i.expected_text) rows.push(['What It Should Be', i.expected_text]);
    rows.push(['Tester Comment', i.comment]);
    if (i.admin_note) rows.push(['Reviewer Note', i.admin_note]);
    if (i.assigned_to) rows.push(['Assigned To', i.assigned_to]);
    if (!/^file: /.test(i.page_path)) rows.push(['Element', i.selector || '(not recorded)']);
    kids.push(table(rows, [2600, 6400]));
    const s = shots.get(i.id);
    if (s && s.width > 0 && s.height > 0) {
      const w = Math.min(600, s.width), hh = Math.round(s.height * w / s.width);
      kids.push(new Paragraph({ spacing: { before: 120, after: 60 }, children: [new ImageRun({ data: s.data, type: s.mime === 'image/png' ? 'png' : 'jpg', transformation: { width: w, height: hh } })] }));
      kids.push(para('Screenshot taken when the issue was logged. The red box marks the selected element.', {}, { italics: true, size: 16 }));
    } else kids.push(para('No screenshot was saved for this issue.', { spacing: { before: 120 } }, { italics: true, size: 16 }));
  });

  const doc = new Document({ creator: meta.by, title: 'Spotfix Issue Report', sections: [{ properties: { page: { margin: { top: 1200, bottom: 1200, left: 1300, right: 1300 } } }, children: kids }] });
  return Packer.toBuffer(doc);
};

exports.xlsx = async function (issues) {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Issues');
  ws.columns = [
    { header: 'ID', key: 'code', width: 11 }, { header: 'Reported On', key: 'created', width: 20 }, { header: 'Tester', key: 'tester', width: 20 },
    { header: 'Test Cycle', key: 'cycle', width: 14 }, { header: 'Website Or File', key: 'item', width: 24 }, { header: 'Page', key: 'page_url', width: 44 }, { header: 'Type', key: 'type', width: 13 },
    { header: 'Severity', key: 'severity', width: 11 }, { header: 'Status', key: 'status', width: 20 }, { header: 'Merged Into', key: 'merged_code', width: 12 },
    { header: 'What Is There Now', key: 'element_text', width: 44 }, { header: 'What It Should Be', key: 'expected_text', width: 44 },
    { header: 'Tester Comment', key: 'comment', width: 50 }, { header: 'Reviewer Note', key: 'admin_note', width: 36 }, { header: 'Assigned To', key: 'assigned_to', width: 18 },
    { header: 'Element', key: 'selector', width: 40 }, { header: 'Browser', key: 'user_agent', width: 30 }
  ];
  issues.forEach(i => ws.addRow(Object.assign({}, i, { page_url: /^file: /.test(i.page_path) ? i.page_path : i.page_url, created: when(i.created_at), type: LABEL.type[i.type], severity: LABEL.severity[i.severity], status: LABEL.status[i.status] })));
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: 'A1', to: { row: 1, column: ws.columns.length } };
  ws.eachRow((r, n) => { if (n > 1) r.alignment = { vertical: 'top', wrapText: true }; });
  return Buffer.from(await wb.xlsx.writeBuffer());
};

const ACT = { login_ok: 'Signed In', login_failed: 'Sign-In Failed', login_locked: 'Sign-In Locked', logout: 'Signed Out', user_created: 'User Created', user_updated: 'User Changed',
  password_reset: 'Password Reset', password_changed: 'Password Changed', issue_created: 'Issue Logged', issue_updated: 'Issue Changed', issues_merged: 'Issues Merged',
  export_word: 'Word Report Downloaded', export_excel: 'Excel List Downloaded', export_activity: 'Activity Log Downloaded', settings_changed: 'Setting Changed',
  file_uploaded: 'File Uploaded', file_shared: 'File Sharing Changed', file_deleted: 'File Deleted', file_downloaded: 'File Downloaded', site_added: 'Website Added', issue_retested: 'Issue Retested' };
exports.activityXlsx = async function (rows) {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Activity');
  ws.columns = [{ header: 'When', key: 'when', width: 30 }, { header: 'User Name', key: 'username', width: 18 }, { header: 'Full Name', key: 'display_name', width: 22 },
    { header: 'Action', key: 'action', width: 26 }, { header: 'On', key: 'target', width: 24 }, { header: 'Detail', key: 'detail', width: 70 }, { header: 'Network Address', key: 'ip', width: 18 }];
  rows.forEach(a => ws.addRow(Object.assign({}, a, { when: when(a.at), action: ACT[a.action] || a.action })));
  ws.getRow(1).font = { bold: true }; ws.views = [{ state: 'frozen', ySplit: 1 }]; ws.autoFilter = { from: 'A1', to: { row: 1, column: 7 } };
  return Buffer.from(await wb.xlsx.writeBuffer());
};
