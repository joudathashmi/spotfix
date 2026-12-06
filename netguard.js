// Keeps the gateway away from internal networks. A website under test must be a public address:
// the literal host is checked, and its DNS answers are checked too, so a public-looking name that
// points at an internal address is refused as well.
const net = require('net'), dns = require('dns').promises;
function v4Private(ip) {
  const p = ip.split('.').map(Number); if (p.length !== 4 || p.some(n => !(n >= 0 && n <= 255))) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && p[2] === 0) || (a === 198 && (b === 18 || b === 19)) || a >= 224;
}
function privateIp(raw) {
  let ip = String(raw).trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (net.isIPv4(ip)) return v4Private(ip);
  if (!net.isIPv6(ip)) return false;
  if (ip === '::' || ip === '::1') return true;
  const dotted = /^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/.exec(ip); if (dotted) return v4Private(dotted[1]);
  const hex = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip);
  if (hex) { const h = parseInt(hex[1], 16), l = parseInt(hex[2], 16); return v4Private([h >> 8, h & 255, l >> 8, l & 255].join('.')); }
  return /^(fc|fd)/.test(ip) || /^fe[89ab]/.test(ip) || /^ff/.test(ip);
}
function privateName(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (net.isIP(h)) return privateIp(h);
  return !h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || h.endsWith('.home.arpa') || !h.includes('.');
}
const cache = new Map(); // host -> { ok, until }
// Resolves true when the host is safe to contact. A name that cannot be looked up here is allowed through:
// the request itself will then fail, or go through an outbound proxy that does its own lookup.
async function publicHost(host, lookup) {
  if (process.env.ALLOW_PRIVATE) return true;
  if (privateName(host)) return false;
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (net.isIP(h)) return true;
  const c = cache.get(h); if (c && c.until > Date.now() && !lookup) return c.ok;
  let ok = true;
  try { const all = await (lookup || (n => dns.lookup(n, { all: true })))(h); ok = !all.some(a => privateIp(a.address)); } catch { ok = true; }
  if (!lookup) cache.set(h, { ok, until: Date.now() + 60e3 });
  return ok;
}
module.exports = { privateIp, privateName, publicHost };
