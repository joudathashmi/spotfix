'use strict';
// Super Bot passive checks for the Cybersecurity, CTO and Chief Data Officer personas.
// Passive means: ordinary page loads and GET requests only, the same a visitor's browser makes. Nothing is attacked or submitted.
const tls = require('tls');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 SpotfixSuperBot/1.0';
const get = async (u, opt = {}) => { try { const r = await fetch(u, { redirect: opt.redirect || 'follow', headers: Object.assign({ 'user-agent': UA }, opt.headers || {}), signal: AbortSignal.timeout(opt.timeout || 15000) }); const text = opt.body === false ? '' : (await r.text()).slice(0, 4000); return { status: r.status, headers: r.headers, text, url: r.url }; } catch (e) { return { status: 0, headers: new Headers(), text: '', error: String(e.cause && e.cause.code || e.message) }; } };

function certInfo(host, port = 443) {
  return new Promise(res => {
    const s = tls.connect({ host, port, servername: host, rejectUnauthorized: false, timeout: 10000 }, () => { const c = s.getPeerCertificate(); const out = { valid: s.authorized, error: s.authorizationError ? String(s.authorizationError) : '', notAfter: c && c.valid_to, issuer: c && c.issuer && (c.issuer.O || c.issuer.CN), protocol: s.getProtocol() }; s.end(); res(out); });
    s.on('error', e => res({ valid: false, error: e.code || e.message })); s.on('timeout', () => { s.destroy(); res({ valid: false, error: 'timeout' }); });
  });
}

// Exposed files: report only when the answer really is the sensitive file (by its content), so a friendly 200 page is not a false alarm.
const EXPOSED = [
  ['/.git/HEAD', t => /^ref: refs\//m.test(t), 'The source code history folder (.git) can be downloaded', 'critical'],
  ['/.env', t => /^[A-Z][A-Z0-9_]{2,}=/m.test(t) && !/<html/i.test(t), 'The environment settings file (.env), which usually holds passwords and keys, can be downloaded', 'critical'],
  ['/.DS_Store', t => t.startsWith('\u0000\u0000\u0000\u0001Bud1') || /Bud1/.test(t.slice(0, 20)), 'A .DS_Store file lists the folder contents', 'low'],
  ['/server-status', t => /Apache Server Status/i.test(t), 'The web server status page is public', 'high'],
  ['/phpinfo.php', t => /phpinfo\(\)|PHP Version/i.test(t) && /<table/i.test(t), 'A PHP information page shows server details', 'high'],
  ['/wp-config.php.bak', t => /DB_PASSWORD/.test(t), 'A backup of the WordPress settings file is public', 'critical'],
  ['/web.config', t => /<configuration/i.test(t), 'The server configuration file (web.config) can be downloaded', 'high'],
  ['/.svn/entries', t => /^\d+\s*$/m.test(t.slice(0, 10)) || /svn:/.test(t), 'The source code history folder (.svn) can be downloaded', 'high'],
  ['/elmah.axd', t => /Error Log for/i.test(t), 'The application error log is public', 'high'],
  ['/actuator/env', t => /"propertySources"/.test(t), 'The application settings endpoint is public', 'critical'],
];
const LISTING_DIRS = ['/uploads/', '/assets/', '/images/', '/files/', '/media/', '/backup/'];

async function securityChecks(start, add, opts = {}) {
  const u = new URL(start), origin = u.origin, out = { checks: [] }, mark = (name, pass, detail) => out.checks.push({ name, pass, detail: detail || '' });
  const home = await get(start); const h = home.headers;
  const hv = k => (h.get(k) || '').trim();
  // Security headers.
  const missing = [];
  if (origin.startsWith('https:') && !hv('strict-transport-security')) missing.push(['Strict-Transport-Security', 'tells browsers to always use the secure connection']);
  const csp = hv('content-security-policy');
  if (!csp) missing.push(['Content-Security-Policy', 'limits which scripts can run, the main defence against injected scripts']);
  if (!hv('x-frame-options') && !/frame-ancestors/i.test(csp)) missing.push(['X-Frame-Options (or CSP frame-ancestors)', 'stops other sites from showing this site inside a frame to trick visitors (clickjacking)']);
  if (!/nosniff/i.test(hv('x-content-type-options'))) missing.push(['X-Content-Type-Options: nosniff', 'stops browsers from guessing file types']);
  if (!hv('referrer-policy')) missing.push(['Referrer-Policy', 'limits what addresses are shared with other sites']);
  if (!hv('permissions-policy')) missing.push(['Permissions-Policy', 'turns off camera, microphone and location for scripts that do not need them']);
  mark('Security headers', !missing.length, missing.map(m => m[0]).join(', '));
  if (missing.length) add({ rule: 'sec-headers', scope: 'site', key: 'headers', url: start, severity: missing.some(m => /Content-Security|Strict/.test(m[0])) ? 'medium' : 'low', title: plural(missing.length, 'security header') + ' missing: ' + missing.map(m => m[0].split(' ')[0]).join(', '), detail: missing.map(m => m[0] + ': ' + m[1] + '.').join(' '), evidence: { missing: missing.map(m => m[0]), headersSeen: Object.fromEntries([...h.entries()].filter(([k]) => !/cookie/i.test(k)).slice(0, 40)) } });
  if (csp && /unsafe-inline|unsafe-eval|\*/.test(csp)) add({ rule: 'sec-csp-weak', scope: 'site', key: 'csp', url: start, title: 'The Content-Security-Policy allows unsafe scripts (' + ['unsafe-inline', 'unsafe-eval', '*'].filter(x => csp.includes(x)).join(', ') + ')', evidence: { policy: csp.slice(0, 600) } });
  // Server details.
  const leak = [['server', hv('server')], ['x-powered-by', hv('x-powered-by')], ['x-aspnet-version', hv('x-aspnet-version')], ['x-generator', hv('x-generator')]].filter(([, v]) => v && /\d/.test(v));
  mark('Server version hidden', !leak.length, leak.map(l => l.join(': ')).join(', '));
  if (leak.length) add({ rule: 'sec-version-leak', scope: 'site', key: 'version', url: start, title: 'The server tells everyone its software versions: ' + leak.map(l => l[1]).join(', '), evidence: { headers: Object.fromEntries(leak) } });
  // Encryption.
  if (origin.startsWith('https:')) {
    const c = await certInfo(u.hostname, +u.port || 443); const days = c.notAfter ? Math.round((new Date(c.notAfter) - Date.now()) / 864e5) : null;
    mark('Valid certificate', c.valid && (days == null || days > 21), c.valid ? (days != null ? days + ' days left' : '') : c.error);
    if (!c.valid) add({ rule: 'sec-cert', scope: 'site', key: 'cert', url: start, severity: 'critical', title: 'The security certificate is not valid (' + c.error + ')', evidence: c });
    else if (days != null && days <= 21) add({ rule: 'sec-cert', scope: 'site', key: 'cert-expiry', url: start, severity: days <= 7 ? 'critical' : 'high', title: 'The security certificate expires in ' + plural(days, 'day'), evidence: c });
    if (c.protocol && /TLSv1(\.0|\.1)?$/.test(c.protocol)) add({ rule: 'sec-tls-old', scope: 'site', key: 'tls', url: start, severity: 'high', title: 'The server uses an outdated encryption protocol (' + c.protocol + ')', evidence: c });
    out.cert = c;
  }
  // Cookies.
  const ck = (opts.cookies || []).filter(c => c.name);
  const weak = ck.filter(c => (origin.startsWith('https:') && !c.secure) || (!c.httpOnly && /sess|auth|token|sid|jwt|login/i.test(c.name)) || !c.sameSite || c.sameSite === 'None' && !c.secure);
  mark('Cookies protected', !weak.length, weak.map(c => c.name).join(', '));
  if (weak.length) add({ rule: 'sec-cookies', scope: 'site', key: 'cookies', url: start, title: plural(weak.length, 'cookie') + ' without full protection: ' + weak.slice(0, 5).map(c => c.name).join(', '), detail: weak.slice(0, 8).map(c => c.name + ': ' + [!c.secure ? 'not Secure' : '', !c.httpOnly ? 'readable by scripts (no HttpOnly)' : '', !c.sameSite || c.sameSite === 'None' ? 'no SameSite protection' : ''].filter(Boolean).join(', ')).join('; '), evidence: { cookies: weak.slice(0, 20).map(c => ({ name: c.name, domain: c.domain, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite })) } });
  // Cross-site access.
  const cors = await get(start, { headers: { origin: 'https://spotfix-check.example' }, body: false });
  const acao = cors.headers.get('access-control-allow-origin') || '', acc = cors.headers.get('access-control-allow-credentials') || '';
  mark('No open cross-site access', !(acao === 'https://spotfix-check.example' && /true/i.test(acc)), acao);
  if (acao === 'https://spotfix-check.example' && /true/i.test(acc)) add({ rule: 'sec-cors', scope: 'site', key: 'cors', url: start, severity: 'high', title: 'Any website can read this site\'s answers with the visitor\'s login (open cross-site access)', evidence: { allowOrigin: acao, allowCredentials: acc } });
  // Exposed files and folder listings.
  const exposed = [];
  await pool(EXPOSED, 4, async ([p, test, title, sev]) => { const r = await get(origin + p, { redirect: 'manual' }); if (r.status === 200 && test(r.text)) { exposed.push(p); add({ rule: 'sec-exposed-file', scope: 'site', key: p, url: origin + p, severity: sev, title, evidence: { address: origin + p, status: r.status, start: r.text.slice(0, 80).replace(/[A-Za-z0-9+/=]{20,}/g, '[hidden]') } }); } });
  await pool(LISTING_DIRS, 3, async p => { const r = await get(origin + p, { redirect: 'manual' }); if (r.status === 200 && /<title>\s*Index of \//i.test(r.text)) { exposed.push(p); add({ rule: 'sec-listing', scope: 'site', key: p, url: origin + p, severity: 'medium', title: 'The folder ' + p + ' lists all its files to anyone', evidence: { address: origin + p } }); } });
  mark('No exposed files or folder listings', !exposed.length, exposed.join(', '));
  // security.txt
  const st = await get(origin + '/.well-known/security.txt');
  mark('security.txt published', st.status === 200 && /contact:/i.test(st.text));
  if (!(st.status === 200 && /contact:/i.test(st.text))) add({ rule: 'sec-security-txt', scope: 'site', key: 'sectxt', url: origin + '/.well-known/security.txt', title: 'No security.txt, so researchers do not know where to report a security problem' });
  // Third-party scripts without integrity checks.
  const sri = (opts.scripts || []).filter(s => s.external && !s.integrity && /cdn|unpkg|jsdelivr|cdnjs|bootstrapcdn|googleapis/i.test(s.src));
  mark('CDN scripts have integrity checks', !sri.length, sri.length + ' without');
  if (sri.length) add({ rule: 'sec-sri', scope: 'site', key: 'sri', url: start, title: plural(sri.length, 'script') + ' loaded from public CDNs without an integrity check', evidence: { scripts: sri.slice(0, 12).map(s => s.src) } });
  // Forms that send to an insecure address.
  const insecureForms = (opts.forms || []).filter(f => /^http:/i.test(f.action || ''));
  if (insecureForms.length) add({ rule: 'sec-form-http', scope: 'site', key: 'formhttp', url: start, severity: 'high', title: plural(insecureForms.length, 'form') + ' send data over an insecure connection (http://)', evidence: { forms: insecureForms.slice(0, 8) } });
  return out;
}

// CTO: page weight, caching, compression, number of requests, slow server answers (from a fresh page load with the network recorded).
// CDO: tracking before consent, privacy notice. Runs in one browser page per sampled address.
async function networkChecks(browser, urls, add, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, ignoreHTTPSErrors: true, userAgent: UA });
  const out = { pages: [], cookies: [], scripts: [], forms: [] };
  const TRACK = /google-analytics\.com|analytics\.google\.com|googletagmanager\.com|clarity\.ms|hotjar|connect\.facebook\.net|doubleclick|snap\.licdn|ads-twitter|analytics\.tiktok|mixpanel|segment\.(io|com)/i;
  try {
    for (const url of urls) {
      if (opts.stop && opts.stop()) break;
      const page = await ctx.newPage(), reqs = []; const t0 = Date.now();
      page.on('response', async r => { try { const h = r.headers(), req = r.request(); reqs.push({ url: r.url(), type: req.resourceType(), status: r.status(), enc: h['content-encoding'] || '', cache: h['cache-control'] || '', len: +(h['content-length'] || 0), t: Date.now() - t0 }); } catch {} });
      const resp = await page.goto(url, { waitUntil: 'load', timeout: 45000 }).catch(() => null);
      await page.waitForTimeout(1500);
      const ttfb = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; return n ? Math.round(n.responseStart) : null; }).catch(() => null);
      const sizes = await page.evaluate(() => performance.getEntriesByType('resource').map(e => ({ u: e.name, b: e.transferSize || e.encodedBodySize || 0 }))).catch(() => []);
      const bytes = sizes.reduce((s, x) => s + x.b, 0) + (resp ? +(resp.headers()['content-length'] || 0) : 0);
      const info = await page.evaluate(() => ({ scripts: [...document.scripts].filter(s => s.src).map(s => ({ src: s.src, integrity: !!s.integrity, external: new URL(s.src, location.href).origin !== location.origin })),
        forms: [...document.forms].map(f => ({ action: f.action, method: (f.method || 'get').toLowerCase() })),
        privacy: [...document.querySelectorAll('a')].some(a => /privacy|خصوصية|سياسة الخصوصية|personal data|البيانات الشخصية/i.test((a.innerText || '') + ' ' + (a.getAttribute('href') || ''))),
        consent: !!document.querySelector('[id*=cookie i], [class*=cookie i], [id*=consent i], [class*=consent i], #onetrust-banner-sdk, .cc-window') })).catch(() => ({ scripts: [], forms: [], privacy: true, consent: true }));
      out.scripts.push(...info.scripts); out.forms.push(...info.forms);
      const p = new URL(url).pathname;
      const textNoZip = reqs.filter(r => ['document', 'script', 'stylesheet', 'xhr', 'fetch'].includes(r.type) && r.status === 200 && !r.enc && r.len > 2048 && r.url.startsWith(new URL(url).origin));
      const noCache = reqs.filter(r => ['script', 'stylesheet', 'image', 'font'].includes(r.type) && r.status === 200 && r.url.startsWith(new URL(url).origin) && (!r.cache || /no-store|no-cache|max-age=0/.test(r.cache)));
      const trackersEarly = reqs.filter(r => TRACK.test(r.url)).map(r => new URL(r.url).hostname);
      out.pages.push({ url, ttfb, bytes, requests: reqs.length, uncompressed: textNoZip.length, uncached: noCache.length, trackers: [...new Set(trackersEarly)], privacy: info.privacy, consent: info.consent });
      if (ttfb != null && ttfb > 1800) add({ rule: 'tech-slow-server', scope: 'element', key: 'ttfb', url, metric: ttfb, title: 'The server takes ' + (ttfb / 1000).toFixed(1) + ' s to start answering', many: 'The server is slow to answer on {n} pages', evidence: { ttfbMs: ttfb } });
      if (bytes > 5e6) add({ rule: 'tech-heavy-page', scope: 'element', key: 'weight', url, metric: bytes, title: 'The page downloads ' + (bytes / 1e6).toFixed(1) + ' MB', many: '{n} pages download more than 5 MB', evidence: { megabytes: +(bytes / 1e6).toFixed(1), requests: reqs.length } });
      if (reqs.length > 150) add({ rule: 'tech-many-requests', scope: 'element', key: 'requests', url, metric: reqs.length, title: 'The page makes ' + reqs.length + ' network requests', many: '{n} pages make more than 150 requests', evidence: { requests: reqs.length } });
      if (textNoZip.length) add({ rule: 'tech-no-compression', scope: 'element', key: 'gzip', url, title: plural(textNoZip.length, 'text file') + ' sent without compression', many: 'Text files sent without compression on {n} pages', evidence: { examples: textNoZip.slice(0, 8).map(r => r.url) } });
      if (noCache.length >= 5) add({ rule: 'tech-no-cache', scope: 'element', key: 'cache', url, title: plural(noCache.length, 'static file') + ' (scripts, styles, images) are not cached by browsers', many: 'Static files are not cached on {n} pages', evidence: { examples: noCache.slice(0, 8).map(r => r.url + ' (' + (r.cache || 'no Cache-Control') + ')') } });
      if (trackersEarly.length && !info.consent) add({ rule: 'consent-before-tracking', scope: 'site', key: 'consent', url, severity: 'high', title: 'Analytics and advertising trackers load before the visitor agrees, and no consent banner is shown (' + [...new Set(trackersEarly)].slice(0, 4).join(', ') + ')', evidence: { trackers: [...new Set(trackersEarly)], page: p } });
      else if (trackersEarly.length) add({ rule: 'consent-before-tracking', scope: 'site', key: 'consent', url, severity: 'medium', title: 'Trackers load before the visitor answers the consent banner (' + [...new Set(trackersEarly)].slice(0, 4).join(', ') + ')', evidence: { trackers: [...new Set(trackersEarly)], page: p } });
      await page.close().catch(() => {});
    }
    out.cookies = await ctx.cookies().catch(() => []);
    if (out.pages.length && !out.pages.some(p => p.privacy)) add({ rule: 'privacy-notice-missing', scope: 'site', key: 'privacy', url: urls[0], severity: 'high', title: 'No link to a privacy notice was found on the pages checked', evidence: { pages: out.pages.map(p => p.url) } });
  } finally { await ctx.close().catch(() => {}); }
  return out;
}

const plural = (n, a, b) => n + ' ' + (n === 1 ? a : (b || a + 's'));
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } })); }
module.exports = { securityChecks, networkChecks, certInfo };
