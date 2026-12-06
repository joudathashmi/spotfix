// Outgoing channels for alerts: email through the organization's own mail server, and WhatsApp through
// Meta's WhatsApp Business Cloud API. Both are off until an administrator enters the details.
const nodemailer = require('nodemailer');
async function sendEmail(cfg, to, subject, text, html) {
  const t = nodemailer.createTransport({ host: cfg.host, port: cfg.port, secure: cfg.port === 465, requireTLS: cfg.port !== 465 && cfg.tls !== false && !cfg.plain,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000 });
  try { await t.sendMail({ from: { name: cfg.name || 'Spotfix', address: cfg.from }, to, subject, text, html }); } finally { t.close(); }
}
// Sends an approved template whose body has one variable, {{1}}, which receives the alert text.
async function sendWhatsApp(cfg, to, text) {
  const digits = String(to).replace(/[^\d]/g, ''); if (digits.length < 8) throw new Error('The phone number is not complete.');
  const r = await fetch((cfg.base || 'https://graph.facebook.com').replace(/\/+$/, '') + '/' + cfg.version + '/' + encodeURIComponent(cfg.phone_id) + '/messages', { method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.token },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to: digits, type: 'template',
      template: { name: cfg.template, language: { code: cfg.lang || 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: String(text).replace(/\s+/g, ' ').trim().slice(0, 900) }] }] } }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('WhatsApp answered ' + r.status + (j.error && j.error.message ? ': ' + String(j.error.message).slice(0, 200) : ''));
}
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function emailHtml(title, text, url, button) {
  return `<div style="font-family:Segoe UI,Arial,sans-serif;font-size:15px;line-height:1.5;color:#0b1220;max-width:560px"><p style="font-size:17px;font-weight:700;margin:0 0 10px">${esc(title)}</p><p style="margin:0 0 16px;white-space:pre-wrap">${esc(text)}</p>` +
    (url ? `<p style="margin:0 0 16px"><a href="${esc(url)}" style="display:inline-block;background:#1a3cff;color:#fff;text-decoration:none;font-weight:700;padding:10px 16px;border-radius:7px">${esc(button || 'Open In Spotfix')}</a></p><p style="margin:0;color:#5b6475;font-size:12.5px">If the button does not work, copy this address: ${esc(url)}</p>` : '') +
    `<p style="margin:18px 0 0;color:#8a93a5;font-size:12px">Sent by Spotfix. You can turn email alerts off under My Details.</p></div>`;
}
module.exports = { sendEmail, sendWhatsApp, emailHtml };
