'use strict';
// Spotfix Agents engine: opens a website in a real browser at several screen sizes and in each language,
// runs the checks, and returns grouped findings with highlighted screenshots.
const fs = require('fs'), crypto = require('crypto');
const { chromium } = require('playwright');
const { scan, highlight, clearHighlight } = require('./inpage');
const { rule, LENSES, SEV } = require('./rules');
const ai = require('./ai');

const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const VIEWPORTS = {
  desktop: { name: 'Desktop', width: 1440, height: 900 },
  laptop: { name: 'Laptop', width: 1366, height: 768 },
  tablet: { name: 'Tablet', width: 768, height: 1024, hasTouch: true },
  mobile: { name: 'Phone', width: 390, height: 844, hasTouch: true, isMobile: true },
};
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 SpotfixAgents/1.0';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1 SpotfixAgents/1.0';
const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|svg|zip|rar|docx?|xlsx?|pptx?|mp4|mp3|avi|mov|csv|xml|json|ico|woff2?|ttf|eot)(\?|$)/i;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sevRank = s => SEV.indexOf(s) < 0 ? 9 : SEV.indexOf(s);
const sha = s => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const plural = (n, a, b) => n + ' ' + (n === 1 ? a : (b || a + 's'));

function normUrl(u, base) {
  try { const x = new URL(u, base); x.hash = ''; if (/^(utm_|fbclid|gclid)/.test([...x.searchParams.keys()].join(' '))) x.search = ''; let s = x.origin + x.pathname.replace(/\/+$/, '') + x.search; return s; } catch { return null; }
}
const pathOf = u => { try { const x = new URL(u); return (x.pathname.replace(/\/+$/, '') || '/') + x.search; } catch { return u; } };
const LANG_RE = /^\/(en|ar)(?=\/|$)/i;
function langOfPath(u) { const m = LANG_RE.exec(new URL(u).pathname); return m ? m[1].toLowerCase() : null; }
function swapLang(u, to) { const x = new URL(u); if (!LANG_RE.test(x.pathname)) return null; x.pathname = x.pathname.replace(LANG_RE, '/' + to); return normUrl(x.href); }

// ---------- findings store: the same problem on many pages and screen sizes becomes one finding ----------
class Findings {
  constructor(ignore, onNew) { this.map = new Map(); this.ignore = new Set(ignore || []); this.onNew = onNew; }
  // scope: 'element' groups across pages by key; 'page' keeps one per page; 'site' is one for the whole site.
  add(f) {
    const r = rule(f.rule), scopeKey = f.scope === 'page' ? pathOf(f.url) + '|' : f.scope === 'site' ? 'site|' : '';
    const gk = f.rule + '|' + scopeKey + (f.key || ''), fp = sha(gk);
    let g = this.map.get(fp), isNew = false;
    if (!g) {
      isNew = true;
      g = { fp, rule: f.rule, lens: f.lens || r.lens, severity: f.severity || r.severity, title: f.title, detail: f.detail || '', why: f.why || r.why, fix: f.fix || r.fix, ref: f.ref || r.ref,
        url: f.url, path: f.url ? pathOf(f.url) : '', viewport: f.vp || '', lang: f.lang || '', selector: f.selector || '', rect: f.rect || null, evidence: f.evidence || {},
        pages: new Set(), viewports: new Set(), langs: new Set(), occurrences: 0, shot: null, source: f.source || 'rules', confidence: f.confidence == null ? null : f.confidence, ignored: this.ignore.has(fp) };
      this.map.set(fp, g);
      if (this.onNew && !g.ignored) setTimeout(() => { try { this.onNew(g); } catch {} }, 1500);
    }
    if (sevRank(f.severity || r.severity) < sevRank(g.severity)) { g.severity = f.severity || r.severity; if (f.title && f.metric == null) g.title = f.title; }
    if (f.metric != null && (g.metric == null || f.metric > g.metric)) { g.metric = f.metric; g.title = f.title; g.evidence = Object.assign({}, f.evidence, { worstPage: f.url ? pathOf(f.url) : '' }); g.url = f.url; g.path = f.url ? pathOf(f.url) : g.path; }
    if (f.many) g.many = f.many;
    if (f.appendNodes && !isNew) { g.evidence.nodes = (g.evidence.nodes || []).concat(f.appendNodes.map(n => Object.assign({ page: pathOf(f.url) }, n))).slice(0, 40); g.evidence.count = (g.evidence.count || 0) + f.appendNodes.length; }
    else if (f.appendNodes) { g.evidence.nodes = f.appendNodes.map(n => Object.assign({ page: pathOf(f.url) }, n)); g.evidence.count = f.appendNodes.length; }
    if (f.url) g.pages.add(pathOf(f.url)); if (f.vp) g.viewports.add(f.vp); if (f.lang) g.langs.add(f.lang); g.occurrences++;
    return { group: g, isNew: isNew && !g.ignored };
  }
  list() {
    return [...this.map.values()].map(g => { const o = Object.assign({}, g, { pages: [...g.pages], viewports: [...g.viewports], langs: [...g.langs] }); if (o.many && o.pages.length > 1) o.title = o.many.replace('{n}', o.pages.length); delete o.many; delete o.metric; return o; })
      .sort((a, b) => sevRank(a.severity) - sevRank(b.severity) || b.pages.length - a.pages.length);
  }
}

function scores(list) {
  const W = { critical: 14, high: 7, medium: 3, low: 1 }, out = {};
  for (const lens of Object.keys(LENSES)) {
    const pen = list.filter(f => f.lens === lens && !f.ignored).reduce((s, f) => s + W[f.severity] * (1 + Math.log10(Math.max(1, f.pages.length))), 0);
    out[lens] = Math.max(0, Math.round(100 * Math.exp(-pen / 45)));
  }
  return out;
}

// ---------- page helpers ----------
const scrollTo = (page, y) => page.evaluate(y => { window.scrollTo({ top: y, left: 0, behavior: 'instant' }); return window.scrollY; }, y).catch(() => 0);
async function shoot(page, boxes) {
  if (boxes && boxes.length) { const vp = page.viewportSize() || { width: 1440, height: 900 }; if (!boxes.some(b => b && b.x < vp.width && b.y < vp.height && b.x + b.w > 0 && b.y + b.h > 0)) return null; }
  try { await page.evaluate(highlight, boxes); await sleep(60); return await page.screenshot({ type: 'jpeg', quality: 62, timeout: 15000 }); }
  catch { return null; } finally { await page.evaluate(clearHighlight).catch(() => {}); }
}
// Scrolls an element into the middle of the screen and returns its box, for a screenshot of a finding found elsewhere on the page.
async function locate(page, sel) {
  if (!sel) return null;
  const r = await page.evaluate(sel => { let el; try { el = document.querySelector(sel); } catch { return null; } if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; }, sel).catch(() => null);
  if (r) await sleep(250);
  return r && await page.evaluate(sel => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; }, sel).catch(() => r);
}
// Declines cookie and consent banners (never accepts) and closes newsletter pop-ups, so they do not hide the page.
// Returns the banner's share of the screen the first time one is seen.
async function clearOverlays(page) {
  return page.evaluate(() => {
    const H = innerHeight, W = innerWidth, words = /cookie|consent|ملفات تعريف الارتباط|الكوكيز|ملفات الارتباط|privacy preferences/i;
    const DECLINE = /^(reject( all)?|decline( all)?|refuse|deny|necessary only|essential only|only necessary|no,? thanks|رفض|رفض الكل|لا شكرا)$/i, CLOSE = /^(close|dismiss|×|x|✕|إغلاق|اغلاق)$/i;
    let share = 0, acted = '';
    const boxes = [...document.querySelectorAll('body *')].filter(el => { const s = getComputedStyle(el); if (s.position !== 'fixed' && s.position !== 'sticky') return false; const r = el.getBoundingClientRect(); return r.width > 200 && r.height > 40 && r.bottom > 0 && r.top < H && s.visibility !== 'hidden' && s.display !== 'none' && words.test((el.innerText || '').slice(0, 600)); })
      .filter((el, i, a) => !a.some(o => o !== el && o.contains(el)));
    for (const box of boxes) {
      const r = box.getBoundingClientRect(); share = Math.max(share, (Math.min(r.bottom, H) - Math.max(r.top, 0)) * Math.min(r.width, W) / (W * H));
      const btns = [...box.querySelectorAll('button,a,[role=button],input[type=button],input[type=submit]')];
      const txt = b => (b.innerText || b.value || b.getAttribute('aria-label') || '').trim();
      let b = btns.find(x => DECLINE.test(txt(x))) || btns.find(x => CLOSE.test(txt(x)) || /close|dismiss/i.test(x.getAttribute('aria-label') || ''));
      if (b) { b.click(); acted = txt(b) || 'close'; } else { box.style.setProperty('display', 'none', 'important'); acted = 'hidden'; }
    }
    return { share: Math.round(share * 100), acted, found: boxes.length };
  }).catch(() => ({ share: 0, acted: '', found: 0 }));
}

// ---------- the run ----------
async function runAudit(job, hooks = {}) {
  const t0 = Date.now();
  const cfg = Object.assign({ maxPages: 25, viewports: ['desktop', 'laptop', 'tablet', 'mobile'], languages: 'auto', lenses: ['visual', 'content', 'links', 'seo', 'a11y', 'perf'], include: [], exclude: [], ignore: [],
    ai: null, aiPages: 10, concurrency: 3, budgetMin: 45, sweepScreens: 10 }, job);
  const lens = l => cfg.lenses.includes(l);
  const start = normUrl(cfg.startUrl); if (!start) throw new Error('The start address is not valid.');
  const origin = new URL(start).origin, host = new URL(start).hostname;
  const F = new Findings(cfg.ignore, g => hooks.onFinding && hooks.onFinding(g)), notes = [];
  // Live view: a frame from each agent's browser now and then, only while someone is watching.
  const lastFrame = {};
  async function frame(page, slot, meta, buf) {
    if (!hooks.onFrame || (hooks.wantFrames && !hooks.wantFrames())) return;
    const now = Date.now(); if (!buf && now - (lastFrame[slot] || 0) < 2200) return; lastFrame[slot] = now;
    if (!buf) buf = await page.screenshot({ type: 'jpeg', quality: 45, timeout: 5000 }).catch(() => null);
    if (buf) hooks.onFrame(buf, Object.assign({ slot }, meta));
  }
  const budget = cfg.budgetMin * 60e3, overTime = () => Date.now() - t0 > budget;
  const stop = () => (hooks.shouldStop && hooks.shouldStop()) || overTime();
  let lastProg = 0; const state = { phase: 'Starting', done: 0, total: 1, pages: 0, renders: 0, current: '', aiCalls: 0 };
  const progress = (force) => { if (!hooks.onProgress) return; if (!force && Date.now() - lastProg < 2500) return; lastProg = Date.now(); hooks.onProgress(Object.assign({}, state, { findings: F.map.size, elapsedMs: Date.now() - t0 })); };
  const log = (...a) => { if (hooks.log) hooks.log(a.join(' ')); };

  const primary = langOfPath(start) || null;
  const otherLang = primary === 'en' ? 'ar' : primary === 'ar' ? 'en' : null;
  const langs = cfg.languages === 'auto' ? [primary || 'default'].concat(otherLang ? [otherLang] : []) : [].concat(cfg.languages);
  const vps = cfg.viewports.filter(v => VIEWPORTS[v]); if (!vps.length) vps.push('desktop');
  const mainVp = vps.includes('desktop') ? 'desktop' : vps[0];
  const allowed = u => { if (!u || !u.startsWith(origin)) return false; if (SKIP_EXT.test(u)) return false; const p = pathOf(u);
    if (/\/(wp-admin|wp-login|logout|signout|login|signin|cart|checkout|account|backend)(\/|$|\?)/i.test(p)) return false;
    if (primary && langOfPath(u) && langOfPath(u) !== primary) return false;
    if (cfg.include.length && !cfg.include.some(x => p.includes(x))) return false; if (cfg.exclude.some(x => x && p.includes(x))) return false; return true; };

  // ----- site-level checks: robots.txt, sitemap, llms.txt (run alongside the crawl) -----
  const get = async (u, opt = {}) => { try { const r = await fetch(u, { redirect: opt.redirect || 'follow', headers: { 'user-agent': UA, 'accept-language': opt.lang || 'en' }, signal: AbortSignal.timeout(opt.timeout || 20000), method: opt.method || 'GET' }); let text = ''; if (opt.body === false) { try { await r.body?.cancel(); } catch {} } else text = await r.text(); return { status: r.status, url: r.url, text, headers: r.headers, redirected: r.redirected }; } catch (e) { return { status: 0, error: String(e.cause && e.cause.code || e.message).slice(0, 120), text: '' }; } };
  const devHost = /(^|[.-])(dev|dv|stg|stage|staging|uat|test|qa|preview|sandbox)([.-]|\d|$)/i.test(host);
  let sitemapUrls = [];
  const siteChecks = (async () => {
  if (lens('seo')) {
    const robots = await get(origin + '/robots.txt');
    if (robots.status === 200) {
      const groups = []; let cur = null;
      for (const line of robots.text.split(/\r?\n/)) { const m = /^\s*(user-agent|disallow|allow)\s*:\s*(.*?)\s*$/i.exec(line.replace(/#.*/, '')); if (!m) continue; const k = m[1].toLowerCase();
        if (k === 'user-agent') { if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(m[2].toLowerCase()); } else if (cur) cur.rules.push([k, m[2]]); }
      const blocksAll = g => g.rules.some(([k, v]) => k === 'disallow' && v === '/') && !g.rules.some(([k, v]) => k === 'allow' && v === '/');
      const star = groups.find(g => g.agents.includes('*'));
      if (star && blocksAll(star)) F.add({ rule: 'robots-blocks-all', scope: 'site', url: origin + '/robots.txt', severity: devHost ? 'low' : 'critical', title: 'robots.txt blocks every crawler from the whole site',
        detail: devHost ? 'This looks like a development address, where blocking is normal. Make sure the live site does not copy this robots.txt.' : 'Search engines and AI crawlers are told to stay away from every page.', evidence: { robots: robots.text.slice(0, 1500) } });
      const AIB = ['gptbot', 'chatgpt-user', 'oai-searchbot', 'claudebot', 'claude-web', 'anthropic-ai', 'perplexitybot', 'google-extended', 'ccbot', 'bytespider', 'applebot-extended'];
      const blockedAi = AIB.filter(b => groups.some(g => g.agents.includes(b) && blocksAll(g)));
      if (blockedAi.length) F.add({ rule: 'robots-blocks-ai', scope: 'site', url: origin + '/robots.txt', title: 'robots.txt blocks AI crawlers: ' + blockedAi.join(', '), evidence: { blocked: blockedAi } });
    }
    const sm = await get(origin + '/sitemap.xml');
    if (sm.status !== 200 || !/<(urlset|sitemapindex)/i.test(sm.text)) F.add({ rule: 'sitemap-missing', scope: 'site', url: origin + '/sitemap.xml', title: 'No XML sitemap at /sitemap.xml', evidence: { status: sm.status } });
    else {
      const locs = t => [...t.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1].replace(/&amp;/g, '&'));
      let urls = [];
      if (/<sitemapindex/i.test(sm.text)) { for (const child of locs(sm.text).slice(0, 8)) { const c = await get(child); if (c.status === 200) urls.push(...locs(c.text)); } }
      else urls = locs(sm.text);
      sitemapUrls = [...new Set(urls.map(u => normUrl(u)).filter(Boolean))];
      // A sample of sitemap addresses must open.
      const sample = sitemapUrls.filter(u => u.startsWith(origin)).sort(() => Math.random() - 0.5).slice(0, 30), bad = [];
      await pool(sample, 6, async u => { const r = await get(u, { body: false, timeout: 15000 }); if (r.status >= 400 || r.status === 0) bad.push({ url: u, status: r.status || r.error }); });
      if (bad.length) F.add({ rule: 'sitemap-broken', scope: 'site', url: origin + '/sitemap.xml', title: plural(bad.length, 'sitemap address') + ' out of a sample of ' + sample.length + ' do not open', evidence: { broken: bad, listed: sitemapUrls.length } });
    }
    const llms = await get(origin + '/llms.txt');
    if (llms.status !== 200 || llms.text.length < 20 || /<html/i.test(llms.text.slice(0, 300))) F.add({ rule: 'llms-missing', scope: 'site', url: origin + '/llms.txt', title: 'No llms.txt file for AI assistants' });
    else { const tests = [...llms.text.matchAll(/\[([^\]]*\b(test|dummy|sample|lorem|draft)\b[^\]]*)\]\(([^)]+)\)/gi)].map(m => ({ title: m[1], url: m[3] }));
      if (tests.length) F.add({ rule: 'llms-test-content', scope: 'site', url: origin + '/llms.txt', title: 'llms.txt lists ' + plural(tests.length, 'test page'), evidence: { pages: tests.slice(0, 20) } }); }
  }

  })().catch(e => log('site checks failed', e.message));

  // ----- browser -----
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu', '--hide-scrollbars'] });
  const contexts = new Map();
  const ctxFor = async (vp, lang) => {
    const k = vp + '|' + lang; if (contexts.has(k)) return contexts.get(k);
    const v = VIEWPORTS[vp];
    const c = await browser.newContext({ viewport: { width: v.width, height: v.height }, isMobile: !!v.isMobile, hasTouch: !!v.hasTouch, deviceScaleFactor: 1, userAgent: v.isMobile ? MOBILE_UA : UA, locale: lang === 'ar' ? 'ar-SA' : 'en-US', ignoreHTTPSErrors: true, reducedMotion: 'reduce' });
    await c.addInitScript(() => {
      window.__sf = { lcp: 0, cls: 0 };
      try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__sf.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
      try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__sf.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}
    });
    const o = { ctx: c, overlaySeen: false }; contexts.set(k, o); return o;
  };

  // ----- pages to test -----
  const pages = new Map(); // primary-language url -> { url, alts: {lang: url}, depth }
  const addPage = (u, depth) => { u = normUrl(u); if (!u || !allowed(u) || pages.has(u) || pages.size >= cfg.maxPages) return; pages.set(u, { url: u, alts: {}, depth }); };
  addPage(start, 0);
  const linkIndex = new Map(); // href -> { text, from:Set }
  const titles = new Map();    // lang|title -> [paths]
  const rawDone = new Set();
  let aiBudget = cfg.ai ? cfg.aiPages : 0;

  // One page at one screen size in one language.
  async function render(entry, vp, lang, discover, slot = 0) {
    const url = lang === (primary || 'default') ? entry.url : (entry.alts[lang] || swapLang(entry.url, lang));
    if (!url) return;
    const isMain = vp === mainVp, isMobile = !!VIEWPORTS[vp].isMobile, vpName = VIEWPORTS[vp].name, L = lang === 'default' ? '' : lang;
    state.current = vpName + ' ' + (L ? L.toUpperCase() + ' ' : '') + pathOf(url); progress();
    const c = await ctxFor(vp, lang), page = await c.ctx.newPage();
    const consoleErrors = [], failed = [];
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 400)); });
    page.on('pageerror', e => consoleErrors.push(String(e.message || e).slice(0, 400)));
    page.on('response', r => { const s = r.status(); if (s >= 400 && r.request().resourceType() !== 'document') failed.push({ url: r.url().slice(0, 300), status: s, type: r.request().resourceType() }); });
    page.on('requestfailed', r => { const t = r.failure() && r.failure().errorText || ''; if (!/ERR_ABORTED|NS_BINDING_ABORTED|ERR_BLOCKED_BY_CLIENT/.test(t)) failed.push({ url: r.url().slice(0, 300), status: t.slice(0, 60), type: r.resourceType() }); });
    const add = (f, boxes) => { const { group, isNew } = F.add(Object.assign({ url, vp: vpName, lang: L }, f)); if (isNew && boxes !== false) group._wantShot = boxes || (f.rect ? [Object.assign({ label: f.shotLabel || '' }, f.rect)] : []); return { group, isNew }; };
    const live = (action, extra) => frame(page, slot, Object.assign({ url: pathOf(url), vp: vpName, lang: L, action }, extra || {}));
    const shotFor = async (res, boxes) => { if (res && !res.group.ignored && !res.group.shot) { res.group.shot = await shoot(page, boxes || res.group._wantShot || []); if (res.group.shot) frame(page, slot, { url: pathOf(url), vp: vpName, lang: L, action: 'Found', title: res.group.title, severity: res.group.severity }, res.group.shot); } };
    try {
      const t1 = Date.now();
      let resp = null;
      try { resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); } catch (e) { add({ rule: 'page-error', scope: 'page', title: 'Page did not open: ' + pathOf(url), detail: String(e.message).split('\n')[0].slice(0, 200), evidence: { error: String(e.message).slice(0, 300) } }, false); return; }
      const ttfb = Date.now() - t1, status = resp ? resp.status() : 0;
      if (status >= 400) {
        if (lang !== (primary || 'default') && lens('content')) add({ rule: 'missing-translation', scope: 'page', title: (L === 'ar' ? 'Arabic' : 'English') + ' version does not open (' + status + '): ' + pathOf(url), evidence: { status, from: entry.url } }, false);
        else add({ rule: 'page-error', scope: 'page', title: 'Page returns ' + status + ': ' + pathOf(url), evidence: { status } }, false);
        return;
      }
      await page.waitForLoadState('load', { timeout: 20000 }).catch(() => {});
      await sleep(1300);
      live('Opened the page');
      const perfNow = lens('perf') && (isMain || isMobile) ? await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0] || {}; const res = performance.getEntriesByType('resource');
          const big = res.filter(r => r.initiatorType === 'img' && r.encodedBodySize > 400e3).map(r => ({ url: r.name.slice(0, 200), kb: Math.round(r.encodedBodySize / 1024) })).sort((a, b) => b.kb - a.kb).slice(0, 8);
          return { lcp: Math.round(window.__sf ? window.__sf.lcp : 0), cls: window.__sf ? Math.round(window.__sf.cls * 1000) / 1000 : 0, html: n.encodedBodySize || 0, htmlDecoded: n.decodedBodySize || 0, total: res.reduce((s, r) => s + (r.transferSize || r.encodedBodySize || 0), n.transferSize || 0), requests: res.length, big }; }).catch(() => null) : null;
      // redirects
      if (isMain && lens('links') && resp) { let hops = 0, rq = resp.request(); while (rq.redirectedFrom()) { hops++; rq = rq.redirectedFrom(); } if (hops > 1) add({ rule: 'redirect-chain', scope: 'element', key: 'all', many: '{n} addresses redirect more than once', title: 'Address redirects ' + hops + ' times before the page opens', evidence: { from: rq.url(), to: page.url(), hops } }, false); }
      // banners
      const ov = await clearOverlays(page);
      if (ov.found && !c.overlaySeen) { c.overlaySeen = true; if (ov.share >= 30 && lens('visual')) { const r = add({ rule: 'overlay-large', scope: 'element', key: 'cookie|' + vp, title: 'Cookie banner covers ' + ov.share + '% of the ' + vpName.toLowerCase() + ' screen on first visit', evidence: { share: ov.share, closedWith: ov.acted } }, []); if (r.isNew) { await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); await sleep(1500); r.group.shot = await shoot(page, []); await clearOverlays(page); } } }
      if (ov.found) await sleep(500);
      await scrollTo(page, 0); await sleep(250);

      // ----- layout at the top of the page (confirmed twice, so a passing animation is not reported) -----
      if (lens('visual') || lens('content')) {
        const opts = { occlusion: lens('visual'), stacked: lens('visual'), strayLines: lens('visual'), clipping: lens('visual'), overflow: lens('visual') };
        const r1 = await page.evaluate(scan, opts); await sleep(700); const r2 = await page.evaluate(scan, { occlusion: opts.occlusion, stacked: opts.stacked });
        const keep = (a, b, k) => a.filter(x => b.some(y => k(x) === k(y)));
        r1.occluded = keep(r1.occluded, r2.occluded, o => o.coverKey + '|' + o.targetKey); r1.stacked = keep(r1.stacked, r2.stacked, s => s.kind + s.a.key + s.b.key);
        await layoutFindings(r1, false);
      }
      // ----- scroll through the page: loads lazy content, and checks sticky bars at several positions -----
      const docH = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => 0), vh = VIEWPORTS[vp].height;
      const maxY = Math.min(docH - vh, vh * cfg.sweepScreens), checkAt = new Set([0.7, 1.6, 3, 5, 8].map(f => Math.round(f * vh)).filter(y => y <= maxY));
      for (let y = Math.round(vh * 0.7); y <= maxY + 1; y += Math.round(vh * 0.7)) {
        if (stop()) break;
        await scrollTo(page, y); await sleep(220); live('Scrolling and checking the layout');
        const near = [...checkAt].find(cy => Math.abs(cy - y) < vh * 0.36);
        if (near != null && lens('visual')) {
          checkAt.delete(near); await sleep(350);
          const o = { occlusion: true, stickyOnly: true, stacked: true, strayLines: true, clipping: false };
          const a = await page.evaluate(scan, o); await sleep(600); const b = await page.evaluate(scan, o);
          a.occluded = a.occluded.filter(x => b.occluded.some(z => z.coverKey === x.coverKey && z.targetKey === x.targetKey)); a.stacked = a.stacked.filter(x => b.stacked.some(z => z.kind === x.kind && z.a.key === x.a.key && z.b.key === x.b.key));
          a.strayLines = a.strayLines.filter(x => b.strayLines.some(z => z.lineKey === x.lineKey));
          await layoutFindings(a, true, y);
        }
      }
      await scrollTo(page, Math.max(0, docH)); await sleep(900);
      // ----- whole page after everything loaded: empty areas, images, text, language, links, phone checks -----
      const full = await page.evaluate(scan, { empty: lens('visual'), images: lens('visual'), content: isMain || isMobile, links: isMain && discover, mobile: isMobile && (lens('a11y') || lens('visual')) });
      const fullY = await page.evaluate(() => scrollY).catch(() => 0); live('Reading text, images and links');
      if (lens('visual')) {
        for (const e of full.empty.slice(0, 3)) {
          // Content that fades in when scrolled into view is not empty: look again with the area on screen.
          await scrollTo(page, Math.max(0, e.top - 120)); await sleep(900);
          const stillEmpty = await page.evaluate(([top, h]) => { let n = 0; for (const el of document.body.querySelectorAll('*')) { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) continue;
            const media = /^(img|svg|video|canvas|iframe|picture|input|button)$/i.test(el.tagName); let t = ''; for (const c of el.childNodes) if (c.nodeType === 3) t += c.nodeValue; if (!media && !t.trim()) continue;
            const r = el.getBoundingClientRect(), at = r.top + scrollY; if (r.width > 4 && r.height > 4 && at < top + h - 40 && at + r.height > top + 40) n++; if (n > 2) return false; } return true; }, [e.top, e.height]).catch(() => false);
          if (!stillEmpty) continue;
          const res = add({ rule: 'empty-area', scope: 'page', key: String(Math.round(e.top / 200)), title: 'Large empty area (' + e.height + ' px tall) on ' + vpName.toLowerCase(), evidence: { top: e.top, height: e.height, pageHeight: e.docH } });
          if (res.isNew) { const sy = await page.evaluate(() => scrollY); res.group.shot = await shoot(page, [{ x: 8, y: e.top - sy, w: VIEWPORTS[vp].width - 16, h: Math.min(e.height, vh - (e.top - sy) - 8), label: 'Empty area' }]); } }
        for (const im of full.brokenImages) { const res = add({ rule: 'broken-image', scope: 'element', key: im.src.split('?')[0], selector: im.sel, title: 'Image does not load' + (im.alt ? ': "' + im.alt.slice(0, 60) + '"' : ''), evidence: { src: im.src, alt: im.alt } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Broken image' }, await locate(page, im.sel) || im.rect)]); }
      }
      if (full.language && lens('content')) {
        const lg = full.language;
        if (L && !lg.lang.startsWith(L)) add({ rule: 'lang-attr', scope: 'element', key: L + '|' + lg.lang, title: (L === 'ar' ? 'Arabic' : 'English') + ' pages declare the language as "' + (lg.lang || 'none') + '"', evidence: { declared: lg.lang } }, false);
        if (L === 'ar' && lg.dir !== 'rtl') add({ rule: 'rtl-dir', scope: 'element', key: 'dir|' + lg.dir, title: 'Arabic page is not set to right-to-left (dir="' + (lg.dir || 'none') + '")' }, false);
        if (lg.untranslatedCount) { const s = lg.untranslated; const res = add({ rule: 'untranslated', scope: 'page', title: plural(lg.untranslatedCount, 'English text') + ' left on the Arabic page' + (s[0] ? ', e.g. "' + s[0].text.slice(0, 50) + '"' : ''), selector: s[0] && s[0].sel, evidence: { samples: s.slice(0, 15).map(x => x.text), count: lg.untranslatedCount } });
          if (res.isNew) await shotFor(res, [Object.assign({ label: 'Not translated' }, await locate(page, s[0].sel) || s[0].rect)]); }
        if (lg.wrongScriptCount) { const s = lg.wrongScript; const res = add({ rule: 'wrong-script', scope: 'page', title: plural(lg.wrongScriptCount, 'Arabic text') + ' on the English page' + (s[0] ? ', e.g. "' + s[0].text.slice(0, 40) + '"' : ''), selector: s[0] && s[0].sel, evidence: { samples: s.slice(0, 15).map(x => x.text) } });
          if (res.isNew) await shotFor(res, [Object.assign({ label: 'Arabic on English page' }, await locate(page, s[0].sel) || s[0].rect)]); }
        for (const h of full.hygiene.slice(0, 12)) {
          const id = /punctuation/.test(h.what) ? 'punctuation-spacing' : /Repeated/.test(h.what) ? 'repeated-word' : 'content-placeholder';
          const res = add({ rule: id, scope: 'element', key: h.key + '|' + h.text.slice(0, 40), selector: h.sel, title: h.what + ': "' + h.text.slice(0, 70) + '"', evidence: { text: h.text } });
          if (res.isNew) await shotFor(res, [Object.assign({ label: h.what }, await locate(page, h.sel) || h.rect)]);
        }
      }
      if (full.meta && isMain) {
        const m = full.meta;
        if (lens('seo')) {
          const tk = L + '|' + (m.title || '').trim(); if (m.title) { if (!titles.has(tk)) titles.set(tk, new Set()); titles.get(tk).add(pathOf(url)); }
          if (!m.h1) add({ rule: 'h1-missing', scope: 'element', key: 'all', many: '{n} pages have no main heading (H1)', title: 'No main heading (H1) on ' + pathOf(url) }, false);
          else if (m.h1 > 1) add({ rule: 'h1-multiple', scope: 'element', key: 'all', many: '{n} pages have more than one main heading (H1)', title: m.h1 + ' main headings (H1) on ' + pathOf(url), evidence: { headings: m.h1Text } }, false);
          if (!m.alternates.length && langs.length > 1) add({ rule: 'hreflang-missing', scope: 'element', key: 'all', many: '{n} pages have no language alternates (hreflang)', title: 'No language alternates (hreflang) on ' + pathOf(url) }, false);
        }
        for (const a of m.alternates) { const al = (a.lang || '').slice(0, 2).toLowerCase(); if (al && al !== primary && langs.includes(al) && lang === (primary || 'default')) entry.alts[al] = normUrl(a.href); }
      }
      if (full.links && full.links.length) {
        for (const l of full.links) { if (!linkIndex.has(l.href)) linkIndex.set(l.href, { text: l.text, from: new Set() }); linkIndex.get(l.href).from.add(pathOf(url)); }
        if (discover) for (const l of full.links.filter(l => l.nav).concat(full.links.filter(l => !l.nav))) addPage(l.href, entry.depth + 1);
      }
      if (full.deadLinks && full.deadLinks.length && lens('links')) for (const d of full.deadLinks.slice(0, 8)) { const res = add({ rule: 'dead-link', scope: 'element', key: d.key + '|' + d.label, selector: d.sel, title: 'Link goes nowhere: "' + (d.label || d.href || 'no text').slice(0, 60) + '"', evidence: { href: d.href } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Link goes nowhere' }, await locate(page, d.sel) || d.rect)]); }
      if (isMobile && full.taps && full.taps.length && lens('visual') && !lens('a11y')) { const t = full.taps; const res = add({ rule: 'tap-target', scope: 'element', key: 'all', many: 'Tap targets smaller than 24 px on phone on {n} pages', metric: t.length, selector: t[0].sel, title: plural(t.length, 'tap target') + ' smaller than 24 by 24 px on phone, e.g. "' + (t[0].label || t[0].sel).slice(0, 40) + '" (' + t[0].w + '×' + t[0].h + ')', evidence: { items: t.slice(0, 20).map(x => ({ label: x.label, size: x.w + '×' + x.h, selector: x.sel })) } }); if (res.isNew) await shotFor(res, [Object.assign({ label: t[0].w + '×' + t[0].h + ' px' }, await locate(page, t[0].sel) || t[0].rect)]); }
      if (isMobile && full.smallText && full.smallText.length && lens('a11y')) { const t = full.smallText; const res = add({ rule: 'small-text', scope: 'element', key: 'all', many: 'Text under 12 px on phone on {n} pages', metric: t.length, selector: t[0].sel, title: plural(t.length, 'text style') + ' under 12 px on phone, e.g. "' + t[0].label.slice(0, 40) + '" (' + t[0].size + ' px)', evidence: { items: t.slice(0, 15).map(x => ({ text: x.label, size: x.size })) } }); if (res.isNew) await shotFor(res, [Object.assign({ label: t[0].size + ' px' }, await locate(page, t[0].sel) || t[0].rect)]); }

      // ----- accessibility (axe-core, WCAG 2.2 AA) on desktop and phone -----
      if (lens('a11y') && (isMain || isMobile)) {
        await scrollTo(page, 0); live('Running accessibility checks');
        const res = await page.evaluate(async src => { if (!window.axe) { const s = document.createElement('script'); s.textContent = src; document.head.appendChild(s); }
          const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] });
          return r.violations.map(v => ({ id: v.id, impact: v.impact, help: v.help, url: v.helpUrl, tags: v.tags.filter(t => /^wcag\d/.test(t)), nodes: v.nodes.slice(0, 12).map(n => ({ target: n.target.join(' '), summary: (n.failureSummary || '').slice(0, 300), html: n.html.slice(0, 160) })), count: v.nodes.length })); }, AXE).catch(e => { log('axe failed', e.message); return []; });
        for (const v of res) {
          const sev = { critical: 'high', serious: 'high', moderate: 'medium', minor: 'low' }[v.impact] || 'medium';
          const r = add({ rule: 'axe-' + v.id, scope: 'element', key: 'all', severity: sev, selector: v.nodes[0] && v.nodes[0].target, title: v.help, many: v.help + ' ({n} pages)',
            ref: v.tags.join(', ') + ' · ' + v.url, fix: v.nodes[0] ? v.nodes[0].summary.replace(/\s+/g, ' ') : '', evidence: { impact: v.impact }, appendNodes: v.nodes });
          if (r.isNew) { const b = await locate(page, v.nodes[0] && v.nodes[0].target); await shotFor(r, b ? [Object.assign({ label: v.id }, b)] : []); }
        }
      }
      // ----- speed (measured right after load, before any scrolling) -----
      if (lens('perf') && (isMain || isMobile) && perfNow) {
        const pm = perfNow;
        if (pm) {
          const dev = vpName.toLowerCase();
          if (pm.lcp > 2500) add({ rule: 'lcp', scope: 'element', key: vp, metric: pm.lcp, many: 'Main content appears late on ' + dev + ' on {n} pages (worst ' + (pm.lcp / 1000).toFixed(1) + ' s)', severity: pm.lcp > 4000 ? 'high' : 'medium', title: 'Main content appears after ' + (pm.lcp / 1000).toFixed(1) + ' s on ' + dev, detail: 'Measured from Spotfix\'s server, without network throttling; real visitors on mobile networks will usually wait longer.', evidence: pm }, false);
          if (pm.cls > 0.1) add({ rule: 'cls', scope: 'element', key: vp, metric: pm.cls, many: 'Layout shifts while loading on ' + dev + ' on {n} pages', severity: pm.cls > 0.25 ? 'high' : 'medium', title: 'Layout shifts while loading (CLS ' + pm.cls + ') on ' + dev, evidence: pm }, false);
          const htmlBytes = pm.htmlDecoded || pm.html;
          if (isMain && htmlBytes > 600e3) add({ rule: 'html-size', scope: 'element', key: 'html', metric: htmlBytes, many: 'Page HTML over 0.6 MB on {n} pages', severity: htmlBytes > 1.5e6 ? 'high' : 'medium', title: 'Page HTML is ' + (htmlBytes / 1048576).toFixed(1) + ' MB' + (pm.html && pm.htmlDecoded ? ' (' + (pm.html / 1048576).toFixed(1) + ' MB compressed)' : ''), evidence: { html: pm.html, decoded: pm.htmlDecoded } }, false);
          if (pm.total > 5e6) add({ rule: 'page-weight', scope: 'element', key: vp, metric: pm.total, many: 'Pages download over 5 MB on ' + dev + ' ({n} pages)', severity: pm.total > 10e6 ? 'high' : 'medium', title: 'Page downloads ' + (pm.total / 1048576).toFixed(1) + ' MB on ' + dev + ' (' + pm.requests + ' files)', evidence: { bytes: pm.total, requests: pm.requests } }, false);
          if (pm.big.length && isMain) add({ rule: 'big-image', scope: 'element', key: 'img', metric: pm.big[0] && pm.big[0].kb, many: 'Images over 400 KB on {n} pages', title: plural(pm.big.length, 'image') + ' over 400 KB, largest ' + pm.big[0].kb + ' KB', evidence: { images: pm.big } }, false);
          if (isMain && ttfb > 1800) add({ rule: 'slow-response', scope: 'element', key: 'ttfb', metric: ttfb, many: 'Server is slow to respond on {n} pages', title: 'Server took ' + (ttfb / 1000).toFixed(1) + ' s to start sending the page', evidence: { ms: ttfb } }, false);
        }
      }
      // ----- raw HTML as crawlers see it (no JavaScript) -----
      if (lens('seo') && isMain && !rawDone.has(url)) {
        rawDone.add(url);
        const raw = await get(url, { lang: L || 'en' });
        if (raw.status === 200) {
          const h = raw.text, pick = re => { const m = re.exec(h); return m ? m[1].trim() : ''; };
          const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/i).replace(/\s+/g, ' ');
          const desc = pick(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i) || pick(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i);
          const canon = /<link[^>]+rel=["']canonical["']/i.test(h), robotsMeta = pick(/<meta[^>]+name=["']robots["'][^>]*content=["']([^"']*)["']/i);
          const ld = [...h.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(m => { try { const j = JSON.parse(m[1]); return [].concat(j['@graph'] || j).map(x => x['@type']).flat(); } catch { return ['(invalid JSON)']; } }).flat();
          const text = h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim();
          if (!title) add({ rule: 'title-missing', scope: 'element', key: 'all', many: '{n} pages have no title', title: 'No page title in the HTML of ' + pathOf(url) }, false);
          else if (title.length < 15 || title.length > 70) add({ rule: 'title-length', scope: 'element', key: 'all', many: '{n} pages have titles that are too short or too long', title: 'Page title is ' + title.length + ' characters: "' + title.slice(0, 80) + '"' }, false);
          if (!desc) add({ rule: 'description-missing', scope: 'element', key: 'all', many: '{n} pages have no meta description', title: 'No meta description on ' + pathOf(url) }, false);
          if (!canon) add({ rule: 'canonical-missing', scope: 'element', key: 'all', many: '{n} pages have no canonical address', title: 'No canonical address on ' + pathOf(url) }, false);
          if (!ld.length) add({ rule: 'schema-missing', scope: 'element', key: 'all', many: '{n} pages have no JSON-LD schema in their HTML', title: 'No JSON-LD schema in the HTML of ' + pathOf(url) }, false);
          if (/noindex/i.test(robotsMeta)) add({ rule: 'noindex', scope: 'element', key: 'all', many: '{n} pages are marked noindex', severity: devHost ? 'low' : 'high', title: 'Page is marked noindex: ' + pathOf(url) }, false);
          if (full.meta && full.meta.textLength > 800 && text.length < full.meta.textLength * 0.3) add({ rule: 'csr-only', scope: 'element', key: 'all', many: '{n} pages show most of their text only after JavaScript runs', title: 'Only ' + Math.round(100 * text.length / full.meta.textLength) + '% of the text is in the HTML crawlers receive: ' + pathOf(url), evidence: { rawChars: text.length, renderedChars: full.meta.textLength } }, false);
        }
      }
      // ----- console errors and failed files -----
      if (lens('links')) {
        const seenMsg = new Set();
        for (const m of consoleErrors) { const k = m.replace(/https?:\/\/\S+/g, 'URL').replace(/\d+/g, 'N').slice(0, 120); if (seenMsg.has(k)) continue; seenMsg.add(k);
          if (/favicon|third-party cookie|Failed to load resource/i.test(m)) continue;
          add({ rule: 'console-error', scope: 'element', key: k, title: 'JavaScript error: ' + m.split('\n')[0].slice(0, 110), evidence: { message: m } }, false); }
        const own = failed.filter(f => { try { return new URL(f.url).hostname.endsWith(host.split('.').slice(-2).join('.')); } catch { return false; } });
        for (const f of own.slice(0, 10)) add({ rule: 'failed-request', scope: 'element', key: f.url.split('?')[0], severity: /script|stylesheet|document|fetch|xhr/.test(f.type) ? 'high' : 'medium', title: 'File failed to load (' + f.status + '): ' + f.url.split('?')[0].slice(-90), evidence: f }, false);
      }
      // ----- vision and language agents (only when an AI service is set up) -----
      if (cfg.ai && aiBudget > 0 && (isMain || isMobile)) {
        aiBudget -= isMain ? 1 : 0.5; await scrollTo(page, 0); await sleep(400);
        const tops = [0, Math.min(Math.round(vh * 1.4), Math.max(0, docH - vh))].filter((y, i, a) => a.indexOf(y) === i);
        for (const y of tops) {
          if (stop()) break;
          await scrollTo(page, y); await sleep(500);
          const img = await page.screenshot({ type: 'jpeg', quality: 70 }).catch(() => null); if (!img) continue;
          state.aiCalls++;
          const defects = await ai.visualReview(cfg.ai, img, { url, width: VIEWPORTS[vp].width, height: vh, lang: L, scrollY: y }).catch(e => { notes.push('Vision agent: ' + e.message); return []; });
          for (const d of defects) {
            const res = add({ rule: 'ai-visual', scope: 'page', key: vp + '|' + d.title.toLowerCase().replace(/[^a-z؀-ۿ]+/g, ' ').trim().slice(0, 50), severity: d.severity, title: d.title, detail: d.detail, source: 'ai', confidence: d.confidence, evidence: { box: d.box, scrollY: y, category: d.category } });
            if (res.isNew) await shotFor(res, d.box ? [{ x: d.box[0], y: d.box[1], w: d.box[2], h: d.box[3], label: 'AI: ' + d.category }] : []);
          }
        }
        if (isMain && lens('content')) {
          const text = await page.evaluate(() => (document.body.innerText || '').replace(/\n{3,}/g, '\n\n').slice(0, 7000)).catch(() => '');
          state.aiCalls++;
          const probs = await ai.contentReview(cfg.ai, text, { url, lang: L }).catch(e => { notes.push('Language agent: ' + e.message); return []; });
          for (const p of probs) {
            const res = add({ rule: 'ai-content', scope: 'page', key: p.quote.slice(0, 60), severity: p.severity, title: p.title + ': "' + p.quote.slice(0, 60) + '"', detail: p.detail, fix: p.suggestion ? 'Change to: "' + p.suggestion + '"' : '', source: 'ai', confidence: p.confidence, evidence: p });
            if (res.isNew) { const b = await page.getByText(p.quote, { exact: false }).first().evaluate(el => { el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, null, { timeout: 2000 }).catch(() => null); await shotFor(res, b ? [Object.assign({ label: 'Text' }, b)] : []); }
          }
        }
      }
      state.renders++;
    } finally { await page.close().catch(() => {}); }

    // Turns raw layout observations into findings and takes their screenshots while the page is in that position.
    async function layoutFindings(r, scrolled, y) {
      const where = scrolled ? ' while scrolling' : '';
      for (const o of r.occluded || []) {
        if (o.overlay) { if (!scrolled) { const res = add({ rule: 'overlay-covers', scope: 'element', key: o.coverKey, selector: o.coverSel, title: o.coverName + ' covers ' + plural(o.count, 'item') + ' when the page opens on ' + vpName.toLowerCase(), evidence: o }); await shotFor(res, [Object.assign({ label: o.coverName }, o.coverRect)]); } continue; }
        if (scrolled && !o.coverFixed) continue; // a section scrolling over pinned content is usually intended
        const fab = o.coverFixed && !o.sameBar && o.coverRect.w * o.coverRect.h < 130 * 130;
        const strong = o.coverFixed && !fab && (o.interactive || o.maxFrac >= 0.4);
        const id = 'covered';
        const res = add({ rule: id, scope: 'element', key: o.coverKey + '|' + o.targetKey, selector: o.targetSel, severity: fab ? 'low' : strong ? 'high' : 'medium',
          title: (fab ? 'Floating button' : o.coverName) + ' covers ' + (o.count > 1 ? plural(o.count, 'item') + ' in the ' + o.targetName.toLowerCase() : '"' + (o.samples[0] || o.targetName).slice(0, 50) + '"') + where,
          detail: 'Covered: ' + o.samples.slice(0, 5).map(s => '"' + s.slice(0, 40) + '"').join(', ') + '. Covering element: ' + o.coverSel + (o.z && o.z !== 'auto' ? ' (z-index ' + o.z + ')' : '') + '.', evidence: Object.assign({ scrollY: y || 0 }, o) });
        await shotFor(res, [Object.assign({ label: 'Covered' }, o.rect), Object.assign({ label: o.coverName }, o.coverRect)].slice(0, o.coverRect.h < 400 ? 2 : 1));
      }
      for (const s of r.stacked || []) {
        if (s.kind === 'overlap') { const res = add({ rule: 'stacked-overlap', scope: 'element', key: s.a.key + '|' + s.b.key, selector: s.b.sel, title: s.a.name + ' overlaps the ' + s.b.name.toLowerCase() + ' by ' + s.px + ' px' + where, detail: s.b.name + ' starts ' + s.px + ' px under the ' + s.a.name.toLowerCase() + '. Upper: ' + s.a.sel + ' (z-index ' + s.a.z + '). Lower: ' + s.b.sel + ' (z-index ' + s.b.z + ').', evidence: Object.assign({ scrollY: y || 0 }, s) });
          await shotFor(res, [{ x: s.b.rect.x, y: s.b.rect.y, w: s.b.rect.w, h: s.px + 6, label: 'Overlap ' + s.px + ' px' }]); }
        else if (lens('visual')) { const res = add({ rule: 'bars-misaligned', scope: 'element', key: s.a.key + '|' + s.b.key, selector: s.b.sel, title: s.a.name + ' and ' + s.b.name.toLowerCase() + ' do not line up (' + Math.max(s.dl, s.dr) + ' px apart)' + where, evidence: s });
          await shotFor(res, [Object.assign({ label: s.a.name }, s.a.rect), Object.assign({ label: s.b.name }, s.b.rect)]); }
      }
      for (const l of r.strayLines || []) {
        const res = add({ rule: 'stray-line', scope: 'element', key: l.headerKey + '|' + l.lineKey, selector: l.lineSel, title: 'A line runs ' + Math.max(l.outL, l.outR) + ' px past the ' + l.header.toLowerCase() + ' edges' + where, detail: 'The ' + (l.border === 'element' ? 'line element' : l.border + ' border') + ' of ' + l.lineSel + ' extends beyond the floating ' + l.header.toLowerCase() + ' (' + l.outL + ' px on the left, ' + l.outR + ' px on the right).', evidence: Object.assign({ scrollY: y || 0 }, l) });
        await shotFor(res, [Object.assign({ label: 'Stray line' }, l.rect)]);
      }
      for (const c of r.clipped || []) {
        const id = c.how === 'parent' ? 'items-cut-off' : 'text-clipped';
        const res = add({ rule: id, scope: 'element', key: c.boxKey + '|' + c.how, selector: c.boxSel, title: (id === 'items-cut-off' ? plural(c.count, 'item') + ' cut off at the edge of the ' + c.boxName.toLowerCase() : 'Text cut off in the ' + c.boxName.toLowerCase()) + ': "' + (c.samples[0] || '').slice(0, 40) + '"', evidence: c });
        await shotFor(res, [Object.assign({ label: 'Cut off' }, c.rect)]);
      }
      for (const o of r.overflow || []) {
        const res = add({ rule: 'horizontal-scroll', scope: 'element', key: vp + '|' + (o.culprits[0] ? o.culprits[0].key : ''), selector: o.culprits[0] && o.culprits[0].sel, severity: isMobile || vp === 'tablet' ? 'high' : 'medium', title: 'Page is ' + (o.pageWidth - o.screen) + ' px wider than the ' + vpName.toLowerCase() + ' screen' + (o.culprits[0] ? '; widest element: ' + o.culprits[0].name.toLowerCase() : ''), evidence: o });
        await shotFor(res, o.culprits.slice(0, 2).map(c => Object.assign({ label: '+' + c.by + ' px' }, c.rect)));
      }
    }
  }

  // ----- run: crawl on the main screen size first (finds pages), then every other screen size and language -----
  try {
    state.phase = 'Exploring the site'; progress(true);
    const crawled = new Set();
    while (!stop()) {
      const batch = [...pages.values()].filter(p => !crawled.has(p.url)).slice(0, cfg.concurrency);
      if (!batch.length) break;
      batch.forEach(p => crawled.add(p.url));
      state.total = Math.max(state.total, pages.size * vps.length * langs.length);
      await Promise.all(batch.map((p, i) => render(p, mainVp, primary || 'default', true, i).catch(e => log('render failed', p.url, e.message)).then(() => { state.done++; state.pages = crawled.size; progress(); })));
    }
    await siteChecks;
    // Pages listed in the sitemap but not linked from the pages crawled count too, up to the limit.
    for (const u of sitemapUrls) { if (pages.size >= cfg.maxPages) break; addPage(u, 9); }
    const late = [...pages.values()].filter(p => !crawled.has(p.url));
    for (let i = 0; i < late.length && !stop(); i += cfg.concurrency) await Promise.all(late.slice(i, i + cfg.concurrency).map((p, k) => { crawled.add(p.url); return render(p, mainVp, primary || 'default', false, k).catch(e => log('render failed', e.message)).then(() => { state.done++; state.pages = crawled.size; progress(); }); }));

    state.phase = 'Checking every screen size and language'; state.total = pages.size * vps.length * langs.length; progress(true);
    const jobs = [];
    for (const p of pages.values()) for (const lang of langs) for (const vp of vps) { if (vp === mainVp && lang === (primary || 'default')) continue; jobs.push([p, vp, lang]); }
    let ji = 0;
    await Promise.all(Array.from({ length: cfg.concurrency }, async (_, w) => { while (ji < jobs.length && !stop()) { const [p, vp, lang] = jobs[ji++]; await render(p, vp, lang, false, w).catch(e => log('render failed', p.url, vp, lang, e.message)); state.done++; progress(); } }));

    // ----- links found on every page -----
    if (lens('links') && !stop()) {
      state.phase = 'Checking links'; progress(true);
      const all = [...linkIndex.entries()], internal = all.filter(([h]) => h.startsWith(origin)).slice(0, 500), external = all.filter(([h]) => !h.startsWith(origin)).slice(0, 150);
      let checked = 0; state.total = internal.length + external.length; state.done = 0;
      const testedOk = new Set([...pages.keys()]);
      const check = async ([href, info], ext) => {
        state.done = ++checked; progress();
        if (testedOk.has(normUrl(href))) return;
        // Only the status line is needed: the body is not downloaded.
        let r = await get(href, { body: false, timeout: 25000 });
        if (r.status === 0 || r.status >= 500) { await sleep(4000); r = await get(href, { body: false, timeout: 30000 }); } // a busy server gets a second chance
        const verifyBlocked = ext && [401, 403, 405, 429, 999].includes(r.status), slow = r.status === 0 && /timeout|abort/i.test(r.error || '');
        if ((r.status >= 400 && !verifyBlocked) || (r.status === 0 && !ext)) {
          F.add({ rule: ext ? 'broken-link-external' : 'broken-link', scope: 'element', key: href, url: origin + [...info.from][0], severity: slow ? 'medium' : undefined,
            title: slow ? 'Link did not respond within 30 s: "' + (info.text || href).slice(0, 50) + '" → ' + pathOf(href).slice(0, 80) : 'Broken link (' + (r.status || r.error) + '): "' + (info.text || href).slice(0, 50) + '" → ' + pathOf(href).slice(0, 80),
            evidence: { href, status: r.status || r.error, linkText: info.text, foundOn: [...info.from].slice(0, 15) } });
          const g = F.map.get(sha((ext ? 'broken-link-external' : 'broken-link') + '|' + href)); if (g) info.from.forEach(p => g.pages.add(p));
        }
      };
      await pool(internal, 4, x => stop() ? null : check(x, false)); await pool(external, 6, x => stop() ? null : check(x, true)); // gentle on the site under test
    }
    if (lens('seo')) for (const [k, set] of titles) if (set.size > 1) F.add({ rule: 'title-duplicate', scope: 'element', key: k, url: origin + [...set][0], title: plural(set.size, 'page') + ' share the title "' + k.split('|').slice(1).join('|').slice(0, 60) + '"', evidence: { pages: [...set] } });
    if (overTime()) notes.push('Stopped at the time limit of ' + cfg.budgetMin + ' minutes; results cover the pages checked so far.');
  } finally { await browser.close().catch(() => {}); }

  const list = F.list().map(f => { delete f._wantShot; return f; });
  const counts = {}; for (const s of SEV) counts[s] = list.filter(f => f.severity === s && !f.ignored).length;
  return { findings: list, summary: { pages: pages.size, renders: state.renders, durationMs: Date.now() - t0, scores: scores(list), counts, viewports: vps.map(v => VIEWPORTS[v].name), languages: langs, lenses: cfg.lenses, ai: !!cfg.ai, aiCalls: state.aiCalls, notes: [...new Set(notes.filter(Boolean))], pagesTested: [...pages.keys()].map(pathOf), stopped: overTime() ? 'time' : (hooks.shouldStop && hooks.shouldStop()) ? 'cancelled' : '' } };
}
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } })); }

module.exports = { runAudit, VIEWPORTS };
