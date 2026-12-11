'use strict';
// Saudi e-invoicing (ZATCA, Fatoora) checks used by the doer personas.
// References: ZATCA E-Invoicing Implementation Resolution and XML Implementation Standard (BR-KSA rules), QR code specification:
// tags 1 seller name, 2 seller VAT number, 3 timestamp, 4 invoice total with VAT, 5 VAT total (Phase 1, from 4 Dec 2021);
// 6 invoice hash, 7 ECDSA signature, 8 public key, 9 ZATCA stamp (Phase 2, from 1 Jan 2023). VAT numbers: 15 digits, first and last digit 3.
const jsQR = require('jsqr');
const { PNG } = require('pngjs');

const vatOk = v => /^3\d{13}3$/.test(String(v || '').replace(/\s+/g, ''));
const TAGS = { 1: 'Seller name', 2: 'Seller VAT number', 3: 'Invoice date and time', 4: 'Invoice total with VAT', 5: 'VAT total', 6: 'Invoice hash', 7: 'Cryptographic signature', 8: 'Public key', 9: 'ZATCA stamp' };

// Tag-length-value: one byte tag, one byte length (or 0x81/0x82 long form), then the UTF-8 value.
function parseTlv(b64) {
  let buf; try { buf = Buffer.from(String(b64).trim(), 'base64'); } catch { return null; }
  if (!buf.length) return null;
  const out = {}; let i = 0;
  while (i < buf.length) {
    const tag = buf[i++]; let len = buf[i++]; if (len === undefined) return null;
    if (len === 0x81) len = buf[i++]; else if (len === 0x82) { len = buf.readUInt16BE(i); i += 2; }
    if (!tag || tag > 20 || i + len > buf.length) return null;
    const v = buf.subarray(i, i + len); out[tag] = tag <= 5 ? v.toString('utf8') : v.toString('base64'); i += len;
  }
  return Object.keys(out).length ? out : null;
}

// Find the QR code on the page (image, canvas or SVG), read it with code, and decode its fields.
async function readQr(page) {
  const handles = await page.$$('img, canvas, svg').catch(() => []);
  const cands = [];
  for (const h of handles.slice(0, 80)) {
    const b = await h.boundingBox().catch(() => null); if (!b || b.width < 40 || b.height < 40 || b.width > 700) continue;
    const ratio = b.width / b.height; if (ratio < 0.8 || ratio > 1.25) continue;
    const hint = await h.evaluate(el => ((el.getAttribute('alt') || '') + ' ' + (el.getAttribute('src') || '').slice(0, 80) + ' ' + (el.id || '') + ' ' + (el.className && el.className.baseVal != null ? el.className.baseVal : el.className || '')).toLowerCase()).catch(() => '');
    cands.push({ h, score: /qr/.test(hint) ? 0 : 1 });
  }
  cands.sort((a, b) => a.score - b.score);
  for (const c of cands.slice(0, 12)) {
    await c.h.scrollIntoViewIfNeeded().catch(() => {});
    const png = await c.h.screenshot({ type: 'png' }).catch(() => null); if (!png) continue;
    let img; try { img = PNG.sync.read(png); } catch { continue; }
    // A white margin helps the reader when the code fills the whole element.
    const pad = 16, W = img.width + pad * 2, H = img.height + pad * 2, data = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let y = 0; y < img.height; y++) data.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), ((y + pad) * W + pad) * 4);
    const r = jsQR(data, W, H, { inversionAttempts: 'attemptBoth' });
    if (r && r.data) return { raw: r.data, tlv: parseTlv(r.data) };
  }
  return null;
}

const n = v => { const x = parseFloat(String(v == null ? '' : v).replace(/[^\d.-]/g, '')); return x; };
const near = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= 0.01;
// Checks for the QR code against what the invoice shows. phase2: also require the hash, signature and key.
function checkQr(qr, inv, opts = {}) {
  const checks = [], chk = (name, expected, actual, pass, ref) => checks.push({ name, expected, actual, pass, ref });
  if (!qr) { chk('QR code on the invoice can be read', 'a readable ZATCA QR code', 'no readable QR code found', false, 'ZATCA E-Invoicing Resolution: QR code mandatory on simplified tax invoices'); return checks; }
  const t = qr.tlv;
  if (!t) { chk('QR code uses ZATCA tag-length-value encoding (Base64)', 'Base64 TLV with tags 1 to 5', 'the QR code holds "' + String(qr.raw).slice(0, 60) + '"', false, 'ZATCA QR code specification (TLV)'); return checks; }
  for (const k of [1, 2, 3, 4, 5]) chk('QR tag ' + k + ': ' + TAGS[k], 'present', t[k] ? '"' + String(t[k]).slice(0, 60) + '"' : 'missing', !!t[k], 'ZATCA QR code specification, Phase 1');
  if (t[2]) chk('QR seller VAT number format', '15 digits, first and last digit 3', t[2], vatOk(t[2]), 'BR-KSA: VAT number format');
  if (t[2] && inv.sellerVat) chk('QR seller VAT number matches the invoice', inv.sellerVat, t[2], String(t[2]).trim() === String(inv.sellerVat).replace(/\s+/g, ''), 'ZATCA QR tag 2');
  if (t[3]) chk('QR date and time in ISO 8601 format', 'for example 2026-12-11T10:15:00', t[3], /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?/.test(t[3]), 'ZATCA QR tag 3');
  if (t[4] && Number.isFinite(n(inv.total))) chk('QR total with VAT matches the invoice total', String(inv.total), t[4], near(n(t[4]), n(inv.total)), 'ZATCA QR tag 4');
  if (t[5] && Number.isFinite(n(inv.vat))) chk('QR VAT total matches the invoice VAT', String(inv.vat), t[5], near(n(t[5]), n(inv.vat)), 'ZATCA QR tag 5');
  if (opts.phase2) for (const k of [6, 7, 8]) chk('QR tag ' + k + ': ' + TAGS[k] + ' (Phase 2)', 'present', t[k] ? 'present' : 'missing', !!t[k], 'ZATCA Phase 2 (integration), from 1 Jan 2023');
  return checks;
}

// Invoice fields shown on screen (what the AI read), checked against BR-KSA rules.
function checkFields(r, task) {
  const checks = [], chk = (name, expected, actual, pass, ref) => checks.push({ name, expected, actual, pass, ref });
  const d = task.data || {}, type = String(r.invoiceType || ''), simplified = task.invoiceKind === 'simplified';
  if ('invoiceType' in r || task.zatca) chk('Document is titled "' + (simplified ? 'Simplified Tax Invoice' : 'Tax Invoice') + '"', simplified ? 'Simplified Tax Invoice' : 'Tax Invoice', type || 'no title shown', simplified ? /simplified/i.test(type) || /مبسطة/.test(type) : /tax invoice|فاتورة ضريبية/i.test(type) && !/simplified|مبسطة/i.test(type), 'ZATCA invoice types: tax invoice (B2B) and simplified tax invoice (B2C)');
  if ('sellerVat' in r || task.zatca) chk('Seller VAT number shown and valid', '15 digits, first and last digit 3', r.sellerVat || 'not shown', vatOk(r.sellerVat), 'BR-KSA: seller VAT number mandatory, 15 digits starting and ending with 3');
  if (!simplified && d.buyerVat && (task.zatca || 'buyerVat' in r)) chk('Buyer VAT number shown on the tax invoice', d.buyerVat, r.buyerVat || 'not shown', String(r.buyerVat || '').replace(/\s+/g, '') === d.buyerVat, 'ZATCA: buyer VAT number mandatory on tax invoices when the buyer is VAT registered');
  if (task.zatca) chk('Issue date shown', 'a date', r.issueDate || 'not shown', !!r.issueDate, 'VAT Implementing Regulations Article 53: date of issue');
  return checks;
}

module.exports = { vatOk, parseTlv, readQr, checkQr, checkFields, TAGS };
