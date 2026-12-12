'use strict';
// Right-to-left paragraphs for a pdfkit document. pdfkit lays text out left to right, and its built-in fonts have no
// Arabic, so a paragraph is wrapped here by measured width and each line is drawn from the right edge:
// - Arabic letters (and the spaces and Arabic punctuation between them) with IBM Plex Sans Arabic, which fontkit shapes
//   and lays out right to left, one run at a time;
// - Latin words, numbers and addresses with Helvetica, left to right, as one piece;
// - punctuation takes the direction of the text around it (Unicode bidi, simplified): between two Latin pieces it stays
//   with them, otherwise it runs right to left, with brackets and quotation marks mirrored.
const path = require('path');
const FONT = { regular: path.join(__dirname, 'fonts/plex-arabic-400.ttf'), bold: path.join(__dirname, 'fonts/plex-arabic-600.ttf') }; // the web fonts as TrueType: fontkit cannot subset WOFF2 into a PDF
const IS_AR = /[؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
const LATIN = /[A-Za-z0-9À-ɏ]/;
const ET = /[$%#+\-°£€¥¢‰]/;
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<', '«': '»', '»': '«', '‹': '›', '›': '‹' };
// What Helvetica (WinAnsi) can draw; anything else outside Arabic is dropped rather than drawn as a wrong glyph.
const keep = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/\s+/g, ' ')
  .replace(/[^\x20-\x7E -ÿ؀-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿–—‘’“”•…‰€]/g, '').trim();

function writer(doc, opts) {
  opts = opts || {};
  let fontsReady = false;
  const fonts = () => { if (!fontsReady) { doc.registerFont('ArRegular', FONT.regular); doc.registerFont('ArBold', FONT.bold); fontsReady = true; } };
  const arFont = bold => (fonts(), bold ? 'ArBold' : 'ArRegular');
  const laFont = bold => bold ? 'Helvetica-Bold' : 'Helvetica';
  const arGlyph = ch => IS_AR.test(ch) || ch === ' ';
  // The direction of each character of a line: R (right to left) or L (left to right).
  function dirs(line) {
    const chars = [...line], t = chars.map(c => IS_AR.test(c) ? 'R' : LATIN.test(c) ? 'L' : 'N'), n = t.length;
    // Bracket pairs take one direction: right to left if there is Arabic inside, left to right if only Latin is inside
    // and Latin comes before them (as in "role (no page review questions)"), otherwise right to left.
    const open = [];
    for (let i = 0; i < n; i++) { const c = chars[i];
      if (c === '(' || c === '[') open.push(i);
      else if ((c === ')' || c === ']') && open.length) { const o = open.pop(), inner = t.slice(o + 1, i);
        let ctx = 'R'; for (let k = o - 1; k >= 0; k--) if (t[k] !== 'N') { ctx = t[k]; break; }
        t[o] = t[i] = inner.includes('R') ? 'R' : inner.includes('L') && ctx === 'L' ? 'L' : 'R'; } }
    for (let i = 0; i < n; i++) if (t[i] === 'N') {
      let j = i; while (j < n && t[j] === 'N') j++;
      const before = i > 0 ? t[i - 1] : 'R', after = j < n ? t[j] : 'R';
      for (let k = i; k < j; k++) {
        const ch = chars[k], digitNext = /[0-9]/.test(chars[k + 1] || ''), digitPrev = /[0-9]/.test(chars[k - 1] || '');
        t[k] = before === after ? before : ET.test(ch) && (digitNext || digitPrev) ? 'L' : 'R';
      }
      i = j - 1;
    }
    return t;
  }
  // A line as pieces in drawing order from the right: each { text, font, w }.
  function pieces(line, size, bold) {
    const chars = [...line], d = dirs(line), runs = [];
    for (let i = 0; i < chars.length; i++) { const last = runs[runs.length - 1]; if (last && last.dir === d[i]) last.text += chars[i]; else runs.push({ dir: d[i], text: chars[i] }); }
    const out = [];
    // features: [] makes pdfkit lay an Arabic piece out as one run; without it, pdfkit lays out word by word, left to right.
    const add = (text, font) => { if (!text) return; const ar = /^Ar/.test(font), o = ar ? { features: [] } : {}; doc.font(font).fontSize(size); out.push({ text, font, o, w: doc.widthOfString(text, o) }); };
    for (const r of runs) {
      if (r.dir === 'L') { add(r.text, laFont(bold)); continue; }
      // A right-to-left run: Arabic pieces are shaped and reversed by the font; other characters are reversed and mirrored here.
      let seg = '', segAr = null;
      const flush = () => { if (!seg) return; if (segAr) add(seg, arFont(bold)); else add([...seg].reverse().map(c => MIRROR[c] || c).join(''), laFont(bold)); seg = ''; };
      for (const c of r.text) { const a = arGlyph(c); if (segAr !== null && a !== segAr) flush(); segAr = a; seg += c; }
      flush();
    }
    return out;
  }
  const widthOf = (word, size, bold) => pieces(word, size, bold).reduce((a, p) => a + p.w, 0);
  // One paragraph, right aligned, wrapped to the width, starting at doc.y. o: size, bold, color, indent (from the right), lineGap.
  function para(text, o) {
    o = o || {};
    const size = o.size || 10, bold = !!o.bold, gap = o.lineGap == null ? 2 : o.lineGap, color = o.color || '#000000';
    const left = doc.page.margins.left, right = doc.page.width - doc.page.margins.right - (o.indent || 0), W = right - left;
    const words = keep(text).split(' ').filter(Boolean), lines = []; let cur = [], curW = 0;
    doc.font(laFont(bold)).fontSize(size); const space = doc.widthOfString(' ');
    for (const w of words) { const ww = widthOf(w, size, bold); if (cur.length && curW + space + ww > W) { lines.push(cur.join(' ')); cur = [w]; curW = ww; } else { curW += (cur.length ? space : 0) + ww; cur.push(w); } }
    if (cur.length) lines.push(cur.join(' '));
    const lh = size * 1.32 + gap;
    for (const line of lines) {
      if (doc.y + lh > doc.page.height - doc.page.margins.bottom) doc.addPage();
      const y0 = doc.y, base = y0 + size * 1.02; let x = right;
      for (const p of pieces(line, size, bold)) { x -= p.w; doc.font(p.font).fontSize(size).fillColor(color).text(p.text, x, base, Object.assign({ lineBreak: false, baseline: 'alphabetic' }, p.o)); }
      doc.y = y0 + lh;
    }
    doc.x = left;
    return doc;
  }
  return { para, dirs, pieces };
}
module.exports = { writer, keep };
