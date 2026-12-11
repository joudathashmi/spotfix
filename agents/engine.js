'use strict';
// Spotfix Agents engine: opens a website in a real browser at several screen sizes and in each language,
// runs the checks, and returns grouped findings with highlighted screenshots.
const fs = require('fs'), crypto = require('crypto');
const playwright = require('playwright');
const ENGINES = { chromium: 'Chrome', firefox: 'Firefox', webkit: 'Safari' };
const { scan, highlight, clearHighlight } = require('./inpage');
const { rule, LENSES, SEV } = require('./rules');
const ai = require('./ai');
const menuAgent = require('./menu');
const interact = require('./interact');
const journeysAgent = require('./journeys');
// Spelling: US and UK English dictionaries plus common investment and web terms. Names and brands are not checked
// (only lower-case words are), and a word a person marks as ignored is remembered for the website.
const ALLOW = new Set(('capita biometric biometrics inclusivity industrials matcher matchmaking geospatial upskilling reskilling onshoring nearshoring offtake offtaker greenfield brownfield electrolyser electrolysers decarbonisation circularity hyperscale hyperscaler hyperscalers datacenter giga gigaprojects fintech fintechs ecommerce startup startups edtech proptech healthtech agritech agrifood biotech medtech cleantech cybersecurity localisation localization localised localized onboarding dashboard dashboards login logout signup webinar webinars roadshow roadshows ecosystem ecosystems upskilling reskilling offtake downstream upstream midstream petrochemical petrochemicals desalination semiconductor semiconductors esg smes saudization saudisation nitaqat iqama zakat sukuk hajj umrah gcc mena misa cookies analytics microsite microsites chatbot chatbots metaverse blockchain hyperscale hyperscaler hyperscalers datacenter datacentres datacenters gigawatt gigawatts megawatt megawatts nearshoring reshoring greenfield brownfield brownfields offshore onshore incentivise incentivize incentivised incentivized licences licenses licence license mobilise mobilize programme programmes centre centres organisation organisations optimise optimize favour favourable colour honour labour behaviour judgement enrol enrolment fulfil fulfilment instalment whilst amongst towards transformative multimodal roadmap roadmaps sectoral subsector subsectors recaptcha investsaudi scalable stakeholder stakeholders workforce nationwide interoperability digitalization digitalisation digitization digitisation geospatial renewables decarbonization decarbonisation electrification gigaproject gigaprojects pharma opex capex headquartered upskill reskill omnichannel cloud saas paas iaas fintech insurtech regtech legaltech logtech foodtech traveltech gametech gaming esports netzero carbon biodiversity circularity recyclability').split(' '));
function editDistance(a, b) { const d = Array.from({ length: a.length + 1 }, (_, i) => [i].concat(Array(b.length).fill(0))); for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) { d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1); } return d[a.length][b.length]; }
// The 13 regions of Saudi Arabia, with the spellings in common use. Maps and region lists are checked against them.
const KSA_REGIONS = [
  { id: 'riyadh', en: ['Riyadh', 'Ar Riyad'], ar: ['الرياض', 'منطقة الرياض'] }, { id: 'makkah', en: ['Makkah', 'Mecca', 'Makkah Al-Mukarramah', 'Makkah Al Mukarramah'], ar: ['مكة', 'مكة المكرمة', 'منطقة مكة المكرمة'] },
  { id: 'madinah', en: ['Madinah', 'Medina', 'Al-Madinah', 'Al Madinah', 'Al-Madinah Al-Munawwarah'], ar: ['المدينة', 'المدينة المنورة', 'منطقة المدينة المنورة'] }, { id: 'qassim', en: ['Qassim', 'Al-Qassim', 'Al Qassim', 'Al-Qasim'], ar: ['القصيم', 'منطقة القصيم'] },
  { id: 'eastern', en: ['Eastern Province', 'Eastern Region', 'Sharqia', 'Sharqiya', 'Ash Sharqiyah', 'Eastern'], ar: ['الشرقية', 'المنطقة الشرقية'] }, { id: 'asir', en: ['Asir', 'Aseer', 'Assir'], ar: ['عسير', 'منطقة عسير'] },
  { id: 'tabuk', en: ['Tabuk'], ar: ['تبوك', 'منطقة تبوك'] }, { id: 'hail', en: ['Hail', "Ha'il", 'Haʼil'], ar: ['حائل', 'منطقة حائل'] }, { id: 'northern', en: ['Northern Borders', 'Northern Border', 'Al-Hudud Ash-Shamaliyah'], ar: ['الحدود الشمالية', 'منطقة الحدود الشمالية'] },
  { id: 'jazan', en: ['Jazan', 'Jizan', 'Gizan'], ar: ['جازان', 'جيزان', 'منطقة جازان'] }, { id: 'najran', en: ['Najran'], ar: ['نجران', 'منطقة نجران'] }, { id: 'baha', en: ['Al-Baha', 'Al Baha', 'Baha', 'Albaha'], ar: ['الباحة', 'منطقة الباحة'] },
  { id: 'jouf', en: ['Al-Jouf', 'Al Jouf', 'Jouf', 'Al-Jawf', 'Al Jawf'], ar: ['الجوف', 'منطقة الجوف'] }];
const ANALYTICS = [[/google-analytics\.com|analytics\.google\.com|googletagmanager\.com\/gtag/, 'Google Analytics'], [/googletagmanager\.com\/gtm/, 'Google Tag Manager'], [/clarity\.ms/, 'Microsoft Clarity'], [/hotjar/, 'Hotjar'], [/connect\.facebook\.net/, 'Meta Pixel'], [/omtrdc|demdex|adobedtm/, 'Adobe Analytics'], [/segment\.(io|com)/, 'Segment'], [/mixpanel/, 'Mixpanel'], [/snap\.licdn|linkedin\.com\/px/, 'LinkedIn Insight'], [/static\.ads-twitter|analytics\.twitter/, 'X Pixel'], [/tiktok\.com\/i18n\/pixel|analytics\.tiktok/, 'TikTok Pixel']];
let speller = null;
async function getSpeller() {
  if (speller !== null) return speller;
  try { const nspell = require('nspell'); const us = nspell((await import('dictionary-en')).default), uk = nspell((await import('dictionary-en-gb')).default);
    speller = { ok: w => ALLOW.has(w) || us.correct(w) || uk.correct(w) || (w.endsWith("'s") && (us.correct(w.slice(0, -2)) || uk.correct(w.slice(0, -2)))), suggest: w => us.suggest(w).slice(0, 3) };
  } catch (e) { speller = false; }
  return speller;
}

const AXE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const VIEWPORTS = {
  desktop: { name: 'Desktop', width: 1440, height: 900 },
  laptop: { name: 'Laptop', width: 1366, height: 768 },
  'laptop-s': { name: 'Small Laptop', width: 1280, height: 720 },
  wide: { name: 'Large Screen', width: 1920, height: 1080 },
  'phone-s': { name: 'Small Phone', width: 320, height: 640, hasTouch: true, isMobile: true },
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

// Lighthouse-equivalent performance score from measured lab metrics.
// Same log-normal scoring curve and metric control points Lighthouse uses; Speed Index is not
// measured here, so its weight is dropped and the remaining four weights are renormalised.
function erfc(x) { // Abramowitz & Stegun 7.1.26
  const z = Math.abs(x), t = 1 / (1 + z / 2);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
function logNormalScore(value, median, p10) {
  if (value <= 0) return 1;
  const INV_ERFC_0_2 = 0.9061938024368232; // erfc^-1(0.2), so value=p10 scores 0.9
  const shape = Math.abs(Math.log(p10 / median)) / (Math.SQRT2 * INV_ERFC_0_2);
  const x = (Math.log(value) - Math.log(median)) / (Math.SQRT2 * shape);
  return Math.min(1, Math.max(0, erfc(x) / 2));
}
// Lighthouse v10 mobile weights (SI 10% dropped): FCP 10, LCP 25, TBT 30, CLS 25 -> renormalised.
const PERF_METRICS = [
  { k: 'fcp', w: 10, median: 3000, p10: 1800 },
  { k: 'lcp', w: 25, median: 4000, p10: 2500 },
  { k: 'tbt', w: 30, median: 600, p10: 200 },
  { k: 'cls', w: 25, median: 0.25, p10: 0.1 },
];
function perfScore(m) {
  let sum = 0, wsum = 0, parts = {};
  for (const d of PERF_METRICS) {
    const v = d.k === 'cls' ? (m[d.k] || 0) : Math.max(0, m[d.k] || 0);
    if (m[d.k] == null) continue;
    const s = d.k === 'cls' && v === 0 ? 1 : logNormalScore(Math.max(v, d.k === 'cls' ? 0.000001 : 1), d.median, d.p10);
    parts[d.k] = Math.round(s * 100); sum += s * d.w; wsum += d.w;
  }
  return { score: wsum ? Math.round(100 * sum / wsum) : null, parts };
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
  const cfg = Object.assign({ maxPages: 25, viewports: ['desktop', 'laptop', 'tablet', 'mobile'], languages: 'auto', lenses: ['nav', 'visual', 'content', 'links', 'seo', 'a11y', 'perf'], include: [], exclude: [], ignore: [],
    ai: null, aiPages: 10, concurrency: 3, budgetMin: 45, sweepScreens: 10, browsers: ['chromium'] }, job);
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
  // ----- launch basics: a missing page must say "not found", http must move to https -----
  if (lens('links')) {
    const lp = (new URL(start).pathname.match(/^\/(en|ar)(\/|$)/i) || [])[1];
    const probe = origin + (lp ? '/' + lp : '') + '/spotfix-check-' + Math.random().toString(36).slice(2, 8);
    const nf = await get(probe, { timeout: 25000 });
    if (nf.status === 200) F.add({ rule: 'soft-404', scope: 'site', key: 'soft404', url: probe, title: 'An address that does not exist shows a normal page instead of "page not found"', evidence: { probe, status: nf.status, landed: nf.url } });
    if (origin.startsWith('https:')) { const h = await get(origin.replace(/^https:/, 'http:') + '/', { redirect: 'manual', body: false, timeout: 15000 }); const loc = h.headers && h.headers.get ? h.headers.get('location') || '' : '';
      if (h.status === 200 || (h.status >= 300 && h.status < 400 && /^http:/i.test(loc))) F.add({ rule: 'https-redirect', scope: 'site', key: 'https', url: origin.replace(/^https:/, 'http:') + '/', title: 'The insecure address (http://) does not move visitors to the secure site (https://)', evidence: { status: h.status, location: loc } }); }
  }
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
  const browsers = {};
  const browserFor = async eng => { if (!browsers[eng]) browsers[eng] = eng === 'chromium' ? playwright.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu', '--hide-scrollbars'] }) : playwright[eng].launch(); return browsers[eng]; };
  const browser = await browserFor('chromium');
  const contexts = new Map();
  const ctxFor = async (vp, lang, eng = 'chromium') => {
    const k = vp + '|' + lang + '|' + eng; if (contexts.has(k)) return contexts.get(k);
    const v = VIEWPORTS[vp], br = await browserFor(eng);
    const c = await br.newContext({ viewport: { width: v.width, height: v.height }, isMobile: eng === 'firefox' ? undefined : !!v.isMobile, hasTouch: !!v.hasTouch, deviceScaleFactor: 1, userAgent: v.isMobile ? MOBILE_UA : UA, locale: lang === 'ar' ? 'ar-SA' : 'en-US', ignoreHTTPSErrors: true, reducedMotion: 'no-preference' });
    await c.addInitScript(() => {
      window.__sf = { lcp: 0, cls: 0, fcp: 0, tbt: 0 };
      try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__sf.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch {}
      try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__sf.cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {}
      try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === 'first-contentful-paint' && !window.__sf.fcp) window.__sf.fcp = e.startTime; }).observe({ type: 'paint', buffered: true }); } catch {}
      try { new PerformanceObserver(l => { for (const e of l.getEntries()) { const b = e.duration - 50; if (b > 0) window.__sf.tbt += b; } }).observe({ type: 'longtask', buffered: true }); } catch {}
    });
    const o = { ctx: c, overlaySeen: false }; contexts.set(k, o); return o;
  };

  // ----- pages to test -----
  const pages = new Map(); // primary-language url -> { url, alts: {lang: url}, depth }
  const addPage = (u, depth, from) => { u = normUrl(u); if (!u || !allowed(u) || pages.has(u) || pages.size >= cfg.maxPages) return; pages.set(u, { url: u, alts: {}, depth, from: from || null }); }; // from: where the page was first found, for the reports
  addPage(start, 0);
  const linkIndex = new Map(); // href -> { text, from:Set }
  const menuHrefs = new Map();  // href -> 'Sectors > Mining', for links found in the main menu
  const menuData = {};          // language -> menu tree, and 'mobile:<lang>' -> phone menu
  const navSigs = {};           // language -> { signature -> [pages] }
  const parity = {};            // page without /en or /ar -> { lang: counts }
  const design = { fonts: {}, sizes: new Set(), buttons: {} };
  let spellGroups = 0;
  const inv = {};               // page -> lang -> screen -> { heads, media }
  const descs = new Map();      // lang|description -> pages
  const contacts = { tel: new Map(), mail: new Map(), social: new Map() };
  const integrations = new Set(); const keyboard = {}; const formsSeen = { count: 0, pages: new Set() };
  const vitals = []; const vitalsSeen = new Set(); // Core Web Vitals, one row per page+device+language
  // Audit registers: tests run per page view (passed, failed, blocked), every image, every numeric claim, interaction tests, journeys.
  const cov = {}, imageReg = [], claimReg = [], itests = [], tmplSeen = {}; let journeys = [];
  const tmplOf = p => { const seg = p.split('/').filter(Boolean); return seg.length >= 3 ? '/' + seg.slice(0, -1).join('/') + '/*' : p; };
  const srv = { fails: 0, backoffUntil: 0, retry: new Map(), retrying: false, recovered: new Set(), stillDown: new Set() }; // server health during the run
  let faviconChecked = false;
  const enText = new Map();   // English text of each page, to compare with its Arabic translation (AI review)
  const nameSeen = new Map();  // capitalised word -> { pages, n, text }, for spelling consistency across pages
  const titles = new Map();    // lang|title -> [paths]
  const rawDone = new Set();
  let aiBudget = cfg.ai ? cfg.aiPages : 0;

  // One page at one screen size in one language.
  async function render(entry, vp, lang, discover, slot = 0, eng = 'chromium') {
    const url = lang === (primary || 'default') ? entry.url : (entry.alts[lang] || swapLang(entry.url, lang));
    if (!url) return;
    const isMain = vp === mainVp && eng === 'chromium', isMobile = !!VIEWPORTS[vp].isMobile && vp === 'mobile' && eng === 'chromium', vpName = VIEWPORTS[vp].name + (eng !== 'chromium' ? ' (' + ENGINES[eng] + ')' : ''), L = lang === 'default' ? '' : lang;
    state.current = vpName + ' ' + (L ? L.toUpperCase() + ' ' : '') + pathOf(url); progress();
    const c = await ctxFor(vp, lang, eng), page = await c.ctx.newPage();
    const assets = [], hosts = new Set();
    page.on('request', rq => { try { hosts.add(rq.url()); } catch {} });
    page.on('response', r => { try { const t = r.request().resourceType(); if (['script', 'stylesheet', 'image', 'font', 'document'].includes(t) && assets.length < 400) { const h = r.headers(); assets.push({ url: r.url(), type: t, status: r.status(), cc: h['cache-control'] || '', enc: h['content-encoding'] || '', ct: h['content-type'] || '', len: +h['content-length'] || 0, cdn: !!(h['cf-ray'] || h['x-cache'] || h['x-amz-cf-id'] || h['x-served-by'] || h['akamai-grn'] || h['x-akamai-transformed'] || /cloudflare|akamai|cloudfront|fastly|varnish|edge|cdn/i.test((h.server || '') + ' ' + (h.via || ''))) }); } } catch {} });
    const consoleErrors = [], failed = [];
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 400)); });
    page.on('pageerror', e => consoleErrors.push(String(e.message || e).slice(0, 400)));
    page.on('response', r => { const s = r.status(); if (s >= 400 && r.request().resourceType() !== 'document') failed.push({ url: r.url().slice(0, 300), status: s, type: r.request().resourceType() }); });
    page.on('requestfailed', r => { const t = r.failure() && r.failure().errorText || ''; if (!/ERR_ABORTED|NS_BINDING_ABORTED|ERR_BLOCKED_BY_CLIENT|cancel/i.test(t)) failed.push({ url: r.url().slice(0, 300), status: t.slice(0, 60), type: r.resourceType() }); });
    const viewLenses = new Set(); let viewLoaded = false, viewBlocked = '', viewNotFound = false;
    const add = (f, boxes) => { viewLenses.add(rule(f.rule).lens); const { group, isNew } = F.add(Object.assign({ url, vp: vpName, lang: L }, f)); if (isNew && boxes !== false) group._wantShot = boxes || (f.rect ? [Object.assign({ label: f.shotLabel || '' }, f.rect)] : []); return { group, isNew }; };
    const live = (action, extra) => frame(page, slot, Object.assign({ url: pathOf(url), vp: vpName, lang: L, action }, extra || {}));
    const shotFor = async (res, boxes) => { if (res && !res.group.ignored && !res.group.shot) { res.group.shot = await shoot(page, boxes || res.group._wantShot || []); if (res.group.shot) frame(page, slot, { url: pathOf(url), vp: vpName, lang: L, action: 'Found', title: res.group.title, severity: res.group.severity }, res.group.shot); } };
    try {
      const t1 = Date.now();
      let resp = null;
      // A busy server gets breathing room: after several failures in a row, wait before the next page.
      if (Date.now() < srv.backoffUntil) await sleep(srv.backoffUntil - Date.now());
      const rkey = url + '|' + vp + '|' + lang + '|' + eng, final = srv.retrying;
      const failOnce = why => { srv.fails++; if (srv.fails >= 3) srv.backoffUntil = Date.now() + Math.min(60000, 10000 * (srv.fails - 2));
        if (!final) { srv.retry.set(rkey, [entry, vp, lang, eng, why]); return true; } return false; }; // the first failure is not proof: retry at the end
      try { resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }); } catch (e) { viewBlocked = 'no answer'; if (failOnce('no answer')) return; add({ rule: 'page-error', scope: 'page', title: 'Page did not open: ' + pathOf(url), detail: 'No answer within 45 seconds, also on a second, slower try.', evidence: { error: String(e.message).slice(0, 300), retried: true } }, false); return; }
      const ttfb = Date.now() - t1, status = resp ? resp.status() : 0;
      if (status >= 500 && failOnce('error ' + status)) { viewBlocked = 'error ' + status + ' (retried later)'; return; }
      viewLoaded = status < 400; if (!viewLoaded) { viewBlocked = 'error ' + status; viewNotFound = status < 500; }
      if (status < 500) srv.fails = 0; if (final && status >= 400) srv.stillDown.add(pathOf(url));
      if (status >= 400) {
        if (lang !== (primary || 'default') && lens('content')) add({ rule: 'missing-translation', scope: 'page', title: (L === 'ar' ? 'Arabic' : 'English') + ' version does not open (' + status + '): ' + pathOf(url), evidence: { status, from: entry.url } }, false);
        else add({ rule: 'page-error', scope: 'page', title: 'Page returns ' + status + ': ' + pathOf(url), detail: status >= 500 ? 'The server answered with an error, also on a second, slower try.' : '', evidence: { status, retried: status >= 500 } }, false);
        return;
      }
      await page.waitForLoadState('load', { timeout: 20000 }).catch(() => {});
      await sleep(1300);
      live('Opened the page');
      const perfNow = lens('perf') && (isMain || isMobile) ? await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0] || {}; const res = performance.getEntriesByType('resource');
          const big = res.filter(r => r.initiatorType === 'img' && r.encodedBodySize > 400e3).map(r => ({ url: r.name.slice(0, 200), kb: Math.round(r.encodedBodySize / 1024) })).sort((a, b) => b.kb - a.kb).slice(0, 8);
          return { lcp: Math.round(window.__sf ? window.__sf.lcp : 0), cls: window.__sf ? Math.round(window.__sf.cls * 1000) / 1000 : 0, fcp: Math.round(window.__sf ? window.__sf.fcp : 0), tbt: Math.round(window.__sf ? window.__sf.tbt : 0), html: n.encodedBodySize || 0, htmlDecoded: n.decodedBodySize || 0, total: res.reduce((s, r) => s + (r.transferSize || r.encodedBodySize || 0), n.transferSize || 0), requests: res.length, big }; }).catch(() => null) : null;
      // redirects
      if (isMain && lens('links') && resp) { let hops = 0, rq = resp.request(), temp = []; while (rq.redirectedFrom()) { hops++; rq = rq.redirectedFrom(); const rr = await rq.response().catch(() => null); if (rr && [302, 303, 307].includes(rr.status())) temp.push(rr.status() + ' ' + rq.url()); }
        if (temp.length) add({ rule: 'redirect-temporary', scope: 'element', key: 'all', many: '{n} addresses use a temporary redirect (302 or 307) instead of 301', title: 'Temporary redirect (' + temp[0].split(' ')[0] + ') instead of 301 for ' + pathOf(temp[0].split(' ')[1]), evidence: { redirects: temp } }, false); if (hops > 1) add({ rule: 'redirect-chain', scope: 'element', key: 'all', many: '{n} addresses redirect more than once', title: 'Address redirects ' + hops + ' times before the page opens', evidence: { from: rq.url(), to: page.url(), hops } }, false); }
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
      const full = await page.evaluate(scan, { registers: isMain, empty: lens('visual'), images: lens('visual'), content: isMain || isMobile, links: isMain && discover, mobile: isMobile && (lens('a11y') || lens('visual')), inventory: eng === 'chromium', names: lens('content') ? KSA_REGIONS : null });
      if (isMain && full) { for (const im of full.imageList || []) if (imageReg.length < 4000) imageReg.push(Object.assign({ page: pathOf(url), lang: L }, im)); for (const c of full.claims || []) if (claimReg.length < 3000) claimReg.push(Object.assign({ page: pathOf(url), lang: L }, c)); }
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
        for (const im of (full.placeholders || []).slice(0, 6)) { const res = add({ rule: 'image-placeholder', scope: 'element', key: im.src.split('?')[0] + '|' + im.why, selector: im.sel, title: (im.why === 'placeholder' ? 'Placeholder image shown instead of the real picture' : 'Empty image slot, no picture uploaded') + (im.alt ? ': "' + im.alt.slice(0, 60) + '"' : ''), evidence: { src: im.src, alt: im.alt, kind: im.why } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Missing picture' }, await locate(page, im.sel) || im.rect)]); }
        if (isMain) for (const im of (full.dupImages || []).slice(0, 4)) { const res = add({ rule: 'image-duplicate', scope: 'element', key: im.src.split('?')[0], selector: im.sel, title: 'The same picture is used ' + im.n + ' times on one page' + (im.alts.length > 1 ? ' for different items ("' + im.alts.slice(0, 2).join('", "') + '")' : ''), evidence: { src: im.src, times: im.n, alts: im.alts } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Repeated picture' }, await locate(page, im.sel) || im.rect)]); }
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
        const pq = full.polish;
        if (pq && isMain) {
          for (const h of pq.hierarchy) { const res = add({ rule: 'heading-hierarchy', scope: 'element', key: h.upper + h.lower, selector: h.sel, title: h.lower + ' headings look bigger than ' + h.upper + ' headings (' + h.lowerSize + ' px against ' + h.upperSize + ' px)', evidence: h }); if (res.isNew) await shotFor(res, [Object.assign({ label: h.lower + ' bigger than ' + h.upper }, await locate(page, h.sel) || h.rect)]); }
          if (pq.longLines.length && vp === mainVp) { const l = pq.longLines[0]; const res = add({ rule: 'line-length', scope: 'element', key: 'all', many: 'Lines of text are too long to read comfortably on {n} pages', selector: l.sel, title: 'Lines of text are about ' + l.chars + ' characters long', evidence: { samples: pq.longLines.map(x => x.text) } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Long lines' }, await locate(page, l.sel) || l.rect)]); }
          if (pq.tight.length) { const l = pq.tight[0]; const res = add({ rule: 'line-height', scope: 'element', key: 'all', many: 'Text lines are packed too tightly on {n} pages', selector: l.sel, title: 'Text lines are packed too tightly (line height ' + l.ratio + ' times the text size)', evidence: { samples: pq.tight.map(x => x.text) } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Tight lines' }, await locate(page, l.sel) || l.rect)]); }
          if (L === 'ar' && pq.rtlAlign.length) { const l = pq.rtlAlign[0]; const res = add({ rule: 'rtl-align', scope: 'page', selector: l.sel, title: plural(pq.rtlAlign.length, 'Arabic text block') + ' ' + l.how + ' on the Arabic page', evidence: { samples: pq.rtlAlign.map(x => x.text + ' (' + x.how + ')') } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Arabic ' + l.how }, await locate(page, l.sel) || l.rect)]); }
          if (L === 'ar' && pq.arPunct.length) { const l = pq.arPunct[0]; const res = add({ rule: 'ar-punctuation', scope: 'element', key: 'all', many: 'English punctuation inside Arabic text on {n} pages', selector: l.sel, title: 'English punctuation ("' + l.mark + '") inside Arabic text', evidence: { samples: pq.arPunct.map(x => x.text) } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Punctuation' }, await locate(page, l.sel) || l.rect)]); }
          if (L === 'ar' && pq.arBroken.length) { const l = pq.arBroken[0]; const res = add({ rule: 'ar-broken', scope: 'page', selector: l.sel, title: 'Arabic letters are not joined properly in ' + plural(pq.arBroken.length, 'text'), evidence: { samples: pq.arBroken.map(x => x.text) } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Broken Arabic' }, await locate(page, l.sel) || l.rect)]); }
          if (L === 'ar' && pq.arMixed.length) { const l = pq.arMixed[0]; const res = add({ rule: 'ar-mixed', scope: 'page', selector: l.sel, title: 'English letters mixed into Arabic words, e.g. "' + l.bit + '"', evidence: { samples: pq.arMixed.map(x => x.text) } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Mixed letters' }, await locate(page, l.sel) || l.rect)]); }
          for (const a of pq.anchors.slice(0, 3)) add({ rule: 'anchor-missing', scope: 'element', key: a.id, selector: a.sel, title: 'Link "' + (a.text || '#' + a.id) + '" jumps to a section that does not exist (#' + a.id + ')', evidence: a }, false);
          if (pq.mixed.length) add({ rule: 'mixed-content', scope: 'element', key: 'all', many: 'Insecure (http) files on secure pages on {n} pages', title: plural(pq.mixed.length, 'file') + ' loaded over insecure http on a secure page', evidence: { files: pq.mixed } }, false);
          if (!pq.favicon && !faviconChecked) { faviconChecked = true; const fv = await get(origin + '/favicon.ico', { body: false, timeout: 15000 }); if (fv.status !== 200) add({ rule: 'favicon-missing', scope: 'site', key: 'favicon', title: 'No browser tab icon (favicon)' }, false); }
        }
        if (isMobile && full.stickyTall && full.stickyTall.length) { const st = full.stickyTall[0]; const res = add({ rule: 'sticky-tall', scope: 'element', key: st.where, selector: st.sel, title: 'A fixed bar covers ' + st.share + '% of the phone screen at the ' + st.where, evidence: st }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Fixed bar' }, st.rect)]); }
        for (const o of (full.offensive || []).slice(0, 5)) { const res = add({ rule: 'offensive-word', scope: 'element', key: o.word.toLowerCase(), selector: o.sel, severity: 'critical', title: 'Offensive word on the page: "' + o.word + '"', evidence: { word: o.word, text: o.text } }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Offensive word' }, await locate(page, o.sel) || o.rect)]); }
        if (isMain && full.properNames) for (const [w, info] of Object.entries(full.properNames)) { const e = nameSeen.get(w) || { pages: new Set(), n: 0, text: info.text }; e.pages.add(pathOf(url)); e.n += info.n; nameSeen.set(w, e); }
      }
      // ----- what this screen size shows (compared across sizes at the end) -----
      if (full.inventory) { const base = pathOf(url); ((inv[base] = inv[base] || {})[L || 'default'] = inv[base][L || 'default'] || {})[vp] = { heads: full.inventory.heads.map(h => h.t), media: full.inventory.media.map(m => m.k), url }; }
      // ----- maps and lists of regions: all 13 present, names spelled correctly -----
      if (full.names && full.names.length && lens('content')) for (const nm of full.names) {
        if (nm.missing.length) { const miss = nm.missing.map(g => (L === 'ar' ? g.ar : g.en)); const res = add({ rule: 'reference-missing', scope: 'page', key: nm.kind + '|' + miss.join(','), selector: nm.sel, severity: 'high', title: 'The region ' + nm.kind + ' shows ' + nm.found + ' of ' + nm.total + ' regions; missing: ' + miss.join(', '), evidence: { found: nm.found, missing: nm.missing.map(g => g.en + ' / ' + g.ar) } }); if (res.isNew) await shotFor(res, [Object.assign({ label: nm.found + ' of ' + nm.total + ' regions' }, await locate(page, nm.sel) || nm.rect)]); }
        for (const o of nm.odd) { const res = add({ rule: 'reference-wrong', scope: 'element', key: o.t, selector: nm.sel, title: 'Region name "' + o.t + '" is not a region of Saudi Arabia; did you mean "' + (L === 'ar' ? o.best.ar : o.best.en) + '"?', fix: 'Change "' + o.t + '" to "' + (L === 'ar' ? o.best.ar : o.best.en) + '" (' + o.best.en + ' / ' + o.best.ar + ').', evidence: { label: o.t, suggestion: o.best.en + ' / ' + o.best.ar } });
          if (res.isNew) { const b = await page.getByText(o.t, { exact: true }).first().evaluate(el => { el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, null, { timeout: 2000 }).catch(() => null); await shotFor(res, b ? [Object.assign({ label: 'Wrong name' }, b)] : [Object.assign({ label: 'Region names' }, await locate(page, nm.sel) || nm.rect)]); } }
      }
      // ----- contact details, social links, legal pages, copyright year, forms, videos -----
      if (isMain) {
        const extra = await page.evaluate(() => {
          const links = [...document.querySelectorAll('a[href]')].map(a => ({ href: a.getAttribute('href') || '', abs: a.href, text: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 80) }));
          const text = document.body.innerText || '';
          const cy = /(?:©|copyright|حقوق)[^\n]{0,40}?((?:19|20)\d{2})(?:\s*[-–]\s*((?:19|20)\d{2}))?/i.exec(text);
          const forms = [...document.forms].map(f => ({ fields: f.querySelectorAll('input:not([type=hidden]),select,textarea').length, emailWrong: [...f.querySelectorAll('input')].filter(i => /mail|بريد/i.test((i.name || '') + (i.placeholder || '') + (i.id || '')) && i.type !== 'email').length, action: f.getAttribute('action') || '' }));
          const videos = [...document.querySelectorAll('video')].filter(v => v.error || v.networkState === 3).map(v => (v.currentSrc || v.getAttribute('src') || (v.querySelector('source') || {}).src || '').slice(0, 200));
          return { links, copyright: cy ? (cy[2] || cy[1]) : null, forms, videos };
        }).catch(() => null);
        if (extra) {
          for (const l of extra.links) {
            if (/^tel:/i.test(l.href)) { const n = l.href.replace(/^tel:/i, '').replace(/[\s().-]/g, ''); if (!contacts.tel.has(n)) contacts.tel.set(n, new Set()); contacts.tel.get(n).add(pathOf(url)); }
            else if (/^mailto:/i.test(l.href)) { const m = l.href.replace(/^mailto:/i, '').split('?')[0].toLowerCase(); if (!contacts.mail.has(m)) contacts.mail.set(m, new Set()); contacts.mail.get(m).add(pathOf(url)); }
            else if (/(twitter|x|linkedin|instagram|facebook|youtube|tiktok|snapchat|whatsapp)\.com/i.test(l.abs || '')) { const k = (l.abs || '').split('?')[0].replace(/\/$/, ''); if (!contacts.social.has(k)) contacts.social.set(k, new Set()); contacts.social.get(k).add(pathOf(url)); }
          }
          if (entry.depth === 0 && lens('content')) {
            const has = re => extra.links.some(l => re.test(l.text + ' ' + l.href));
            const need = [['privacy policy', /privacy|خصوصي/i], ['terms of use', /terms|conditions|الشروط|الأحكام|شروط الاستخدام/i], ['cookie policy', /cookie|ملفات تعريف الارتباط|الكوكيز/i]].filter(([, re]) => !has(re)).map(x => x[0]);
            if (need.length) add({ rule: 'legal-missing', scope: 'element', key: L, title: 'No link to the ' + need.join(', ') + ' on the ' + (L === 'ar' ? 'Arabic' : 'English') + ' home page', evidence: { missing: need } }, false);
            const yr = new Date().getFullYear(); if (extra.copyright && +extra.copyright !== yr) add({ rule: 'copyright-year', scope: 'element', key: L, title: 'Copyright year shows ' + extra.copyright + ' instead of ' + yr, evidence: { found: extra.copyright } }, false);
          }
          if (extra.forms.length) { formsSeen.count += extra.forms.length; formsSeen.pages.add(pathOf(url)); }
          const ew = extra.forms.reduce((a, f) => a + f.emailWrong, 0); if (ew && lens('a11y')) add({ rule: 'form-email-type', scope: 'element', key: 'all', many: 'Email fields on {n} pages are not set as email fields', title: plural(ew, 'email field') + ' not set as type="email" on ' + pathOf(url) }, false);
          for (const v of extra.videos.slice(0, 3)) add({ rule: 'video-broken', scope: 'element', key: v, title: 'Video does not play: ' + (v.split('/').pop() || 'video'), evidence: { src: v } }, false);
        }
      }
      // ----- design signals, image quality, page structure for EN/AR comparison -----
      if (isMain && full.design) {
        for (const [f, n] of Object.entries(full.design.fonts)) design.fonts[f] = (design.fonts[f] || 0) + n;
        full.design.sizes.forEach(x => design.sizes.add(x));
        for (const [k, b] of Object.entries(full.design.buttons)) { if (!design.buttons[k]) design.buttons[k] = Object.assign({ pages: new Set() }, b); design.buttons[k].pages.add(pathOf(url)); }
        if (full.counts) { const base = pathOf(url).replace(LANG_RE, '') || '/'; (parity[base] = parity[base] || {})[L || 'default'] = Object.assign({ url }, full.counts); }
        if (full.navSig != null) { const g = (navSigs[L] = navSigs[L] || {}); (g[full.navSig] = g[full.navSig] || []).push(pathOf(url)); }
      }
      if (lens('visual')) {
        for (const im of (full.stretched || []).slice(0, 4)) { const res = add({ rule: 'image-stretched', scope: 'element', key: im.src.split('?')[0], selector: im.sel, title: 'Image is stretched (file ' + im.nat + ':1, shown ' + im.shown + ':1)', evidence: im }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Stretched' }, await locate(page, im.sel) || im.rect)]); }
        for (const im of (full.blurry || []).slice(0, 4)) { const res = add({ rule: 'image-blurry', scope: 'element', key: im.src.split('?')[0], selector: im.sel, title: 'Image looks blurry: file is ' + im.file + ' px, shown ' + im.shownW + ' px wide', evidence: im }); if (res.isNew) await shotFor(res, [Object.assign({ label: 'Low resolution' }, await locate(page, im.sel) || im.rect)]); }
      }
      // ----- spelling (English pages) -----
      if (isMain && lens('content') && full.words && Object.keys(full.words).length && spellGroups < 120) {
        const sp = await getSpeller();
        if (sp) {
          // A word is reported only when the dictionary knows a word one typo away (two for long words): that is what real typos look like.
          const bad = Object.entries(full.words).filter(([w]) => !sp.ok(w)).sort((a, b) => b[1].n - a[1].n).slice(0, 40)
            .map(([w, info]) => [w, info, sp.suggest(w).filter(x => { const dd = editDistance(w, x.toLowerCase()); return dd === 1 || (dd === 2 && w.length >= 9); })]).filter(x => x[2].length).slice(0, 15);
          for (const [w, info, sug] of bad) {
            spellGroups++;
            const res = add({ rule: 'spelling', scope: 'element', key: w, selector: info.sel, title: 'Possible spelling mistake: "' + w + '"' + (sug.length ? ' (did you mean "' + sug[0] + '"?)' : ''), fix: sug.length ? 'Change "' + w + '" to "' + sug[0] + '".' : '', evidence: { word: w, suggestions: sug, sentence: info.text } });
            if (res.isNew) { const b = await page.getByText(w, { exact: false }).first().evaluate(el => { el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, null, { timeout: 2000 }).catch(() => null); await shotFor(res, b ? [Object.assign({ label: 'Spelling: ' + w }, b)] : []); }
          }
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
        if (discover) for (const l of full.links.filter(l => l.nav).concat(full.links.filter(l => !l.nav))) addPage(l.href, entry.depth + 1, { page: pathOf(url), text: String(l.text || '').trim().slice(0, 80), nav: !!l.nav });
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
          // record Core Web Vitals + a Lighthouse-equivalent score for this page/device/language
          const vk = pathOf(url) + '|' + vp + '|' + L;
          if (!vitalsSeen.has(vk)) { vitalsSeen.add(vk);
            const ps = perfScore(pm);
            vitals.push({ url, path: pathOf(url), lang: L, device: vpName, mobile: !!isMobile, score: ps.score, parts: ps.parts, lcp: pm.lcp, fcp: pm.fcp, tbt: pm.tbt, cls: pm.cls, ttfb, bytes: pm.total, requests: pm.requests });
          }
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
          else if (title.length < 45 || title.length > 65) add({ rule: 'title-length', scope: 'element', key: 'all', many: '{n} pages have titles outside 50 to 60 characters', title: 'Page title is ' + title.length + ' characters: "' + title.slice(0, 80) + '"' }, false);
          if (!desc) add({ rule: 'description-missing', scope: 'element', key: 'all', many: '{n} pages have no meta description', title: 'No meta description on ' + pathOf(url) }, false);
          else { if (desc.length < 110 || desc.length > 160) add({ rule: 'description-length', scope: 'element', key: 'all', many: '{n} pages have descriptions outside 120 to 155 characters', title: 'Meta description is ' + desc.length + ' characters on ' + pathOf(url), evidence: { description: desc } }, false);
            const dk = L + '|' + desc.trim(); if (!descs.has(dk)) descs.set(dk, new Set()); descs.get(dk).add(pathOf(url)); }
          const og = /property=["']og:title["']/i.test(h) && /property=["']og:image["']/i.test(h), tw = /name=["']twitter:card["']/i.test(h);
          if (!og || !tw) add({ rule: 'social-tags-missing', scope: 'element', key: 'all', many: '{n} pages are missing Open Graph or Twitter Card tags', title: 'Missing ' + [!og ? 'Open Graph (og:title, og:image)' : '', !tw ? 'Twitter Card' : ''].filter(Boolean).join(' and ') + ' tags on ' + pathOf(url) }, false);
          if (ld.includes('(invalid JSON)')) add({ rule: 'schema-invalid', scope: 'element', key: 'all', many: 'Structured data (JSON-LD) does not parse on {n} pages', title: 'Structured data (JSON-LD) does not parse on ' + pathOf(url) }, false);
          const canHref = (/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i.exec(h) || /<link[^>]+href=["']([^"']+)["'][^>]*rel=["']canonical["']/i.exec(h) || [])[1];
          if (canHref) { const cu = normUrl(canHref, url); if (cu && cu !== normUrl(url) && cu !== normUrl(page.url())) add({ rule: 'canonical-mismatch', scope: 'element', key: 'all', many: 'The canonical address points to another page on {n} pages', title: 'Canonical address of ' + pathOf(url) + ' points to ' + pathOf(cu), evidence: { page: url, canonical: cu } }, false); }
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
          if (/favicon|third-party cookie|Failed to load resource|ResizeObserver loop/i.test(m)) continue;
          add({ rule: 'console-error', scope: 'element', key: k, title: 'JavaScript error: ' + m.split('\n')[0].slice(0, 110), evidence: { message: m } }, false); }
        const own = failed.filter(f => { try { return new URL(f.url).hostname.endsWith(host.split('.').slice(-2).join('.')); } catch { return false; } });
        for (const f of own.slice(0, 10)) add({ rule: 'failed-request', scope: 'element', key: f.url.split('?')[0], severity: /script|stylesheet|document|fetch|xhr/.test(f.type) ? 'high' : 'medium', title: 'File failed to load (' + f.status + '): ' + f.url.split('?')[0].slice(0, 220), evidence: f }, false);
      }
      // ----- delivery: caching, compression, CDN, image formats, minified files, analytics (start page) -----
      if (isMain && entry.depth === 0 && L === (primary || '')) {
        const own = assets.filter(a => { try { return new URL(a.url).hostname.endsWith(host.split('.').slice(-2).join('.')); } catch { return false; } });
        const stat = own.filter(a => a.type !== 'document' && a.status === 200);
        if (lens('perf') && stat.length >= 5) {
          const noCache = stat.filter(a => !/max-age=([1-9]\d{4,}|[89]\d{3})|immutable/.test(a.cc)); if (noCache.length / stat.length > 0.3) add({ rule: 'cache-missing', scope: 'site', key: 'cache', url, title: noCache.length + ' of ' + stat.length + ' files on the home page are not cached by browsers for a day or more', evidence: { examples: noCache.slice(0, 10).map(a => (a.cc || 'no cache-control') + '  ' + a.url.slice(0, 120)) } }, false);
          const text = stat.filter(a => /script|stylesheet/.test(a.type) || /javascript|css|svg/.test(a.ct)); const unz = text.filter(a => !/gzip|br|zstd|deflate/.test(a.enc)); if (unz.length && unz.length / Math.max(1, text.length) > 0.2) add({ rule: 'compression-missing', scope: 'site', key: 'gzip', url, title: unz.length + ' of ' + text.length + ' script and style files are sent without compression', evidence: { examples: unz.slice(0, 10).map(a => a.url.slice(0, 140)) } }, false);
          if (!own.some(a => a.cdn)) add({ rule: 'cdn-missing', scope: 'site', key: 'cdn', url, title: 'No CDN detected for the site\'s pages and files', evidence: { checked: own.length } }, false);
          const oldImg = stat.filter(a => a.type === 'image' && /jpe?g|png|gif/i.test(a.ct) && a.len > 80e3); if (oldImg.length) add({ rule: 'image-format', scope: 'site', key: 'fmt', url, title: plural(oldImg.length, 'large image') + ' served as JPEG or PNG instead of WebP or AVIF', evidence: { images: oldImg.slice(0, 10).map(a => ({ kb: Math.round(a.len / 1024), url: a.url.slice(0, 160) })) } }, false);
          const big = stat.filter(a => /script|stylesheet/.test(a.type)).slice(0, 12), unmin = [];
          for (const a of big) { const r = await get(a.url, { timeout: 15000 }); if (r.text && r.text.length > 30e3) { const lines = r.text.split('\n').length; if (lines > r.text.length / 400) unmin.push(Math.round(r.text.length / 1024) + ' KB, ' + lines + ' lines: ' + a.url.slice(0, 120)); } }
          if (unmin.length) add({ rule: 'unminified', scope: 'site', key: 'min', url, title: plural(unmin.length, 'script or style file') + ' not minified', evidence: { files: unmin } }, false);
        }
        for (const u of hosts) for (const [re, nm] of ANALYTICS) if (re.test(u)) integrations.add(nm);
        if (lens('links') && !integrations.size) add({ rule: 'analytics-missing', scope: 'site', key: 'analytics', url, title: 'No analytics tag was seen loading on the home page', detail: 'Checked for Google Analytics, Tag Manager, Microsoft Clarity, Adobe, Meta, LinkedIn and others, after declining non-essential cookies. Analytics that waits for cookie consent would not load in this test.' }, false);
      }
      // ----- keyboard: Tab through the start page, check the focus moves and can be seen -----
      if (isMain && entry.depth === 0 && lens('a11y')) {
        const kp = await c.ctx.newPage();
        try {
          await kp.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await kp.waitForLoadState('load', { timeout: 20000 }).catch(() => {}); await sleep(1200); await clearOverlays(kp); await sleep(400);
          await kp.mouse.click(2, 2).catch(() => {}); await kp.evaluate(() => { if (document.activeElement) document.activeElement.blur(); }).catch(() => {});
          const seen = [], invisible = []; let same = 0, last = '';
          for (let i = 0; i < 40; i++) {
            await kp.keyboard.press('Tab'); await sleep(90);
            const f = await kp.evaluate(() => { const el = document.activeElement; if (!el || el === document.body) return null;
              const pick = e => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.boxShadow, s.borderColor, s.backgroundColor, s.color, s.textDecorationLine, s.transform].join('|'); };
              const on = pick(el); el.setAttribute('data-sf-f', '1'); el.blur(); const off = pick(el); el.focus({ preventScroll: true });
              const r = el.getBoundingClientRect(); const label = (el.innerText || el.getAttribute('aria-label') || el.getAttribute('title') || el.tagName).trim().slice(0, 50);
              return { id: el.tagName + '|' + label + '|' + Math.round(r.left) + ',' + Math.round(r.top), label, visible: on !== off, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), onScreen: r.bottom > 0 && r.top < innerHeight }; }).catch(() => null);
            if (!f) { if (i > 3 && !seen.length) break; continue; }
            same = f.id === last ? same + 1 : 0; last = f.id; if (same >= 4) break;
            seen.push(f); if (!f.visible) invisible.push(f);
          }
          keyboard[L || 'default'] = { reached: seen.length, invisible: invisible.length, trapped: same >= 4, skipLink: !!(seen[0] && /skip|تخط/i.test(seen[0].label)) };
          if (!seen.length) add({ rule: 'keyboard-none', scope: 'site', key: L, url, title: 'Pressing Tab does not move to any link or button on the ' + (L === 'ar' ? 'Arabic' : 'English') + ' home page' }, false);
          else if (same >= 4) add({ rule: 'keyboard-trap', scope: 'site', key: L, url, title: 'Keyboard focus gets stuck on "' + last.split('|')[1] + '" (' + (L === 'ar' ? 'Arabic' : 'English') + ' home page)', evidence: { after: seen.length } }, false);
          if (invisible.length >= 3 && invisible.length / seen.length > 0.25) { const iv = invisible.find(x => x.onScreen) || invisible[0]; await kp.evaluate(() => { const e = document.querySelector('[data-sf-f]'); }).catch(() => {});
            const res = add({ rule: 'focus-invisible', scope: 'site', key: L, url, severity: invisible.length / seen.length > 0.5 ? 'high' : 'medium', title: invisible.length + ' of ' + seen.length + ' links and buttons show no visible focus when reached with Tab (' + (L === 'ar' ? 'Arabic' : 'English') + ')', evidence: { examples: invisible.slice(0, 10).map(x => x.label) } }, false);
            if (res.isNew && iv.onScreen) res.group.shot = await shoot(kp, [{ x: iv.x, y: iv.y, w: iv.w, h: iv.h, label: 'Focus not visible' }]); }
        } finally { await kp.close().catch(() => {}); }
      }
      // ----- menu and navigation agent: on the start page, once per language and screen type -----
      if (lens('nav') && entry.depth === 0 && (isMain || isMobile)) {
        live(isMobile ? 'Opening the phone menu' : 'Opening every menu and dropdown');
        // A fresh tab at the top of the page, so the header is in its normal state and nothing is left open.
        const mp = await c.ctx.newPage();
        await mp.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {}); await mp.waitForLoadState('load', { timeout: 20000 }).catch(() => {}); await sleep(1500);
        await clearOverlays(mp); await sleep(600);
        const shootM = async boxes => shoot(mp, boxes);
        try {
        if (isMain) {
          const mr = await menuAgent.exploreDesktop(mp, shootM).catch(e => { log('menu agent', e.message); return null; });
          if (mr) {
            menuData[L || 'default'] = mr.tree.map(n => ({ label: n.label, href: n.href, opens: n.opens, children: n.children.map(c => ({ label: c.label, text: c.text, href: c.href })) }));
            for (const n of mr.tree) { if (n.href) menuHrefs.set(n.href.split('#')[0], n.label); for (const c of n.children) if (c.href && /^https?:/.test(c.href)) { const h = c.href.split('#')[0]; menuHrefs.set(h, n.label + ' > ' + c.label); if (!linkIndex.has(h)) linkIndex.set(h, { text: c.label, from: new Set() }); linkIndex.get(h).from.add(pathOf(url)); } }
            const where = (L === 'ar' ? 'Arabic' : 'English') + ' menu';
            for (const pr of mr.problems) {
              const ev = Object.assign({}, pr); delete ev.shot; let res = null;
              if (pr.kind === 'no-menu') res = add({ rule: 'menu-missing', scope: 'site', key: L, title: 'No main menu found on the ' + vpName.toLowerCase() + ' (' + where + ')' }, false);
              if (pr.kind === 'dead-item') res = add({ rule: 'menu-dead-item', scope: 'element', key: L + '|' + pr.item, title: where + ': "' + pr.item + '" does nothing when hovered or clicked', evidence: ev }, false);
              if (pr.kind === 'dropdown-broken') res = add({ rule: 'menu-dropdown-broken', scope: 'element', key: L + '|' + pr.item, title: where + ': the "' + pr.item + '" dropdown does not open', evidence: ev }, false);
              if (pr.kind === 'dead-child') res = add({ rule: 'menu-dead-child', scope: 'element', key: L + '|' + pr.item, title: where + ': ' + plural(pr.labels.length, 'link') + ' under "' + pr.item + '" have no real address, e.g. "' + pr.labels[0].slice(0, 50) + '"', evidence: ev }, false);
              if (pr.kind === 'offscreen') res = add({ rule: 'menu-offscreen', scope: 'element', key: L + '|' + pr.item, title: where + ': the "' + pr.item + '" dropdown runs ' + pr.by + ' px off the screen', evidence: ev }, false);
              if (pr.kind === 'duplicate') res = add({ rule: 'menu-duplicate', scope: 'element', key: L + '|' + pr.item, title: where + ': "' + pr.item + '" lists the same link twice: ' + pr.labels.join(', '), evidence: ev }, false);
              if (pr.kind === 'empty-label') res = add({ rule: 'menu-empty-label', scope: 'element', key: L + '|' + pr.item, title: where + ': ' + plural(pr.count, 'link') + ' under "' + pr.item + '" have no text', evidence: ev }, false);
              if (pr.kind === 'too-many') res = add({ rule: 'menu-too-many', scope: 'element', key: L, title: where + ' has ' + pr.count + ' top-level items', evidence: ev }, false);
              if (pr.kind === 'label-clash') res = add({ rule: 'menu-label-clash', scope: 'element', key: L, title: where + ': ' + plural(pr.items.length, 'label') + ' lead to different pages, e.g. "' + pr.items[0].label + '"', evidence: ev }, false);
              if (res && pr.shot && !res.group.shot) res.group.shot = pr.shot;
            }
            // English text inside the Arabic menu (dropdowns are hidden until opened, so the page scan misses them).
            if (L === 'ar') { const eng = mr.tree.flatMap(n => [{ label: n.label, text: n.label, parent: '' }].concat(n.children.map(c => ({ label: c.label, text: c.text || c.label, parent: n.label })))).filter(x => /[A-Za-z]{3,}.*[A-Za-z]{3,}/.test(x.text) && !/[\u0600-\u06FF]/.test(x.label) || /[A-Za-z]{4,}\s+[A-Za-z]{4,}\s+[A-Za-z]{3,}/.test(x.text));
              if (eng.length) { const n0 = mr.tree.find(n => n.children.some(c => eng.includes(c))); add({ rule: 'menu-untranslated', scope: 'element', key: 'ar', title: 'Arabic menu: ' + plural(eng.length, 'item') + ' show English text, e.g. "' + eng[0].text.replace(/[\u0600-\u06FF]+/g, '').trim().slice(0, 60) + '"', evidence: { samples: eng.slice(0, 12).map(x => (x.parent ? x.parent + ' > ' : '') + x.text.slice(0, 140)) } }, false).group.shot = (n0 && n0.shot) || null; } }
          }
        } else {
          const mm = await menuAgent.exploreMobile(mp, shootM).catch(e => { log('phone menu agent', e.message); return null; });
          if (mm) {
            menuData['mobile:' + (L || 'default')] = { found: mm.found, links: mm.links || [] };
            const where = (L === 'ar' ? 'Arabic' : 'English') + ' phone menu';
            for (const pr of mm.problems) {
              let res = null;
              if (pr.kind === 'no-burger') res = add({ rule: 'menu-mobile-missing', scope: 'site', key: L, title: 'No menu button on phones (' + (L === 'ar' ? 'Arabic' : 'English') + ')' }, []);
              if (pr.kind === 'burger-broken') res = add({ rule: 'menu-mobile-broken', scope: 'site', key: L, title: where + ' opens only ' + plural(pr.count, 'link'), evidence: { opened: pr.count } }, false);
              if (pr.kind === 'burger-small') res = add({ rule: 'menu-mobile-small', scope: 'site', key: L, title: where + ': ' + plural(pr.count, 'link') + ' under 24 px tall, e.g. ' + pr.sample[0], evidence: pr }, false);
              if (res && pr.shot && !res.group.shot) res.group.shot = pr.shot;
              if (res && pr.kind === 'no-burger' && res.isNew) res.group.shot = await shoot(mp, []);
            }
          }
        }
          // Reduce motion: many visitors turn it on (iPhone and Windows settings). Content must still appear without animation.
          if (lens('a11y')) {
            const visibleText = () => { let n = 0; for (const el of document.body.querySelectorAll('*')) { let t = ''; for (const c of el.childNodes) if (c.nodeType === 3) t += c.nodeValue; t = t.trim(); if (!t) continue;
              let ok = true; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const st = getComputedStyle(e); if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) < 0.1) { ok = false; break; } } const r = el.getBoundingClientRect(); if (ok && r.width > 1 && r.height > 1 && r.right > 0 && r.left < innerWidth) n += t.length; } return n; };
            const normal = await mp.evaluate(visibleText).catch(() => 0);
            const rp = await c.ctx.newPage(); await rp.emulateMedia({ reducedMotion: 'reduce' });
            try {
              const rmResp = await rp.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => null); await rp.waitForLoadState('load', { timeout: 20000 }).catch(() => {}); await sleep(1800); await clearOverlays(rp); await sleep(500);
              const reduced = await rp.evaluate(visibleText).catch(() => 0), wide = await rp.evaluate(() => document.documentElement.scrollWidth - innerWidth).catch(() => 0);
              let menuOk = true; if (isMobile) { const m2 = await menuAgent.exploreMobile(rp, async () => null).catch(() => null); const mNorm = menuData['mobile:' + (L || 'default')]; menuOk = !(m2 && m2.problems.some(p2 => p2.kind === 'burger-broken') && mNorm && (mNorm.links || []).length >= 3); }
              const lost = normal > 400 ? 1 - reduced / normal : 0;
              // A page that did not load (server error, timeout) says nothing about motion: skip it rather than report a false failure.
              if (rmResp && rmResp.status() < 400 && reduced > 0 && (lost > 0.3 || !menuOk || wide > 40)) {
                const parts = []; if (lost > 0.3) parts.push(Math.round(lost * 100) + '% of the text does not appear'); if (!menuOk) parts.push('the menu does not open'); if (wide > 40) parts.push('the page is ' + wide + ' px wider than the screen');
                await rp.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); await sleep(1800); await clearOverlays(rp); await scrollTo(rp, 0);
                const res = add({ rule: 'reduced-motion', scope: 'element', key: vp + '|' + L, severity: (!menuOk || lost > 0.5) ? 'critical' : 'high', title: 'With "reduce motion" turned on, ' + parts.join(' and ') + ' (' + vpName + (L ? ' ' + L.toUpperCase() : '') + ')',
                  detail: [lost > 0.3 ? 'Visible text with normal motion: ' + normal + ' characters; with reduce motion: ' + reduced + ' characters, so content that only appears through an animation stays hidden.' : '', !menuOk ? 'The phone menu button opens ' + ((menuData['mobile:' + (L || 'default')] || {}).links || []).length + ' links normally, but almost none with reduce motion on.' : '', wide > 40 ? 'With reduce motion on, the page is ' + wide + ' px wider than the screen.' : ''].filter(Boolean).join(' '), evidence: { normal, reduced, lostShare: Math.round(lost * 100), menuOpens: menuOk, extraWidth: wide } }, false);
                if (res.isNew) res.group.shot = await rp.screenshot({ type: 'jpeg', quality: 62 }).catch(() => null);
              }
            } finally { await rp.close().catch(() => {}); }
          }
        } finally { await mp.close().catch(() => {}); }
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
          const base = pathOf(url).replace(/^\/(en|ar)(?=\/|$)/i, '') || '/';
          if (L !== 'ar') enText.set(base, text);
          else if (enText.has(base) && ai.translationReview) {
            state.aiCalls++;
            const tp = await ai.translationReview(cfg.ai, enText.get(base), text, { url }).catch(e => { notes.push('Translation agent: ' + e.message); return []; });
            for (const t of tp) {
              const res = add({ rule: 'ai-translation', scope: 'page', key: t.arabic.slice(0, 60), severity: t.severity, title: t.title + ': "' + t.arabic.slice(0, 60) + '"', detail: t.detail + (t.english ? ' English original: "' + t.english + '".' : ''), fix: t.suggestion ? 'Change to: "' + t.suggestion + '"' : '', source: 'ai', confidence: t.confidence, evidence: t });
              if (res.isNew) { const b = await page.getByText(t.arabic, { exact: false }).first().evaluate(el => { el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, null, { timeout: 2000 }).catch(() => null); await shotFor(res, b ? [Object.assign({ label: 'Translation' }, b)] : []); }
            }
          }
          for (const p of probs) {
            const res = add({ rule: 'ai-content', scope: 'page', key: p.quote.slice(0, 60), severity: p.severity, title: p.title + ': "' + p.quote.slice(0, 60) + '"', detail: p.detail, fix: p.suggestion ? 'Change to: "' + p.suggestion + '"' : '', source: 'ai', confidence: p.confidence, evidence: p });
            if (res.isNew) { const b = await page.getByText(p.quote, { exact: false }).first().evaluate(el => { el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, null, { timeout: 2000 }).catch(() => null); await shotFor(res, b ? [Object.assign({ label: 'Text' }, b)] : []); }
          }
        }
      }
      // ----- interaction tests: click section links, tabs, expandable items, forms (nothing is sent) and search; up to 3 pages per page template -----
      if (isMain && viewLoaded) {
        const p = pathOf(url), tk = tmplOf(p) + '|' + L; tmplSeen[tk] = (tmplSeen[tk] || 0) + 1;
        if (tmplSeen[tk] <= 3) {
          live('Testing section links, tabs, forms and search');
          const recs = [];
          if (lens('nav')) recs.push(...(await interact.sectionNav(page).catch(() => [])).map(r => Object.assign({ kind: 'Section navigation', rule: 'section-nav' }, r)));
          if (lens('nav') || lens('visual')) { recs.push(...(await interact.tabs(page).catch(() => [])).map(r => Object.assign({ kind: 'Tabs', rule: 'tab-broken' }, r))); recs.push(...(await interact.accordions(page).catch(() => [])).map(r => Object.assign({ kind: 'Expandable sections', rule: 'accordion-broken' }, r))); }
          if (lens('links') || lens('a11y')) recs.push(...(await interact.forms(page).catch(() => [])).map(r => Object.assign({ kind: 'Forms', rule: /email/.test(r.test) ? 'form-email-validation' : 'form-no-validation' }, r)));
          if (lens('nav') && /^\/(en|ar)?\/?$/i.test(p)) { const sr = await interact.search(page, L).catch(() => ({ tests: [] })); recs.push(...sr.tests.map(r => Object.assign({ kind: 'Search', rule: /no matches/.test(r.test) ? 'search-empty-state' : 'search-broken' }, r))); if (!sr.present) itests.push({ page: p, lang: L, vp: vpName, kind: 'Search', test: 'Site search is available', status: 'Not applicable', why: 'No search box or search button was found on the home page.' }); }
          for (const r of recs) {
            itests.push({ page: p, lang: L, vp: vpName, kind: r.kind, test: r.test, status: r.pass ? 'Passed' : 'Failed', why: r.pass ? '' : (r.why || ''), active: r.active });
            if (!r.pass) add({ rule: r.rule, scope: 'element', key: r.item, title: r.test.replace(/ (reaches its section|opens its panel|opens and closes|refuses empty required fields|rejects an invalid email address|shows results|says so)$/, (m) => ({ ' reaches its section': ' does not reach its section properly', ' opens its panel': ' does not open its panel', ' opens and closes': ' does not open', ' refuses empty required fields': ' sends with empty required fields', ' rejects an invalid email address': ' accepts an invalid email address', ' shows results': ' shows no results', ' says so': ' gives no "no results" message' })[m]), detail: r.why, evidence: { test: r.test, item: r.item } }, false);
          }
        }
      }
      state.renders++;
    } finally {
      // Test register: every lens checked on this page view passed or failed; a view that did not load is blocked.
      const p = pathOf(url), cp = cov[p] = cov[p] || { lang: L, views: [], dims: {} };
      cp.views.push({ vp: vpName, lang: L, loaded: viewLoaded, blocked: viewBlocked, notFound: viewNotFound });
      for (const l of cfg.lenses) { const d = cp.dims[l] = cp.dims[l] || { run: 0, pass: 0, fail: 0, blocked: 0 }; if (viewNotFound) { if (l === 'links') { d.run++; d.fail++; } continue; } /* a 404 page was tested: it failed the links check; other checks do not apply */ if (!viewLoaded) { if (!srv.retry.has(url + '|' + vp + '|' + lang + '|' + eng)) d.blocked++; } else { d.run++; if (viewLenses.has(l)) d.fail++; else d.pass++; } }
      await page.close().catch(() => {});
    }

    // Turns raw layout observations into findings and takes their screenshots while the page is in that position.
    async function layoutFindings(r, scrolled, y) {
      const where = scrolled ? ' while scrolling' : '';
      for (const o of r.occluded || []) {
        if (o.overlay) { if (!scrolled) { const res = add({ rule: 'overlay-covers', scope: 'element', key: o.coverKey, selector: o.coverSel, title: o.coverName + ' covers ' + plural(o.count, 'item') + ' when the page opens on ' + vpName.toLowerCase(), evidence: o }); await shotFor(res, [Object.assign({ label: o.coverName }, o.coverRect)]); } continue; }
        if (scrolled && !o.coverFixed) continue; // a section scrolling over pinned content is usually intended
        const fab = o.coverFixed && !o.sameBar && o.coverRect.w * o.coverRect.h < 130 * 130;
        const strong = o.coverFixed && !fab && (o.interactive || o.maxFrac >= 0.4);
        // While scrolling, a bar over content of a pinned section is a layering problem, not a bar collision.
        const id = scrolled && !o.targetBar && !o.sameBar ? 'covered-scroll' : 'covered';
        const res = add({ rule: id, scope: 'element', key: o.coverKey + '|' + o.targetKey, selector: o.targetSel, severity: fab ? 'low' : id === 'covered-scroll' ? 'medium' : strong ? 'high' : 'medium',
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
      if (!batch.length) {
        // Pages that failed while exploring are retried now, one at a time, so the links on them are still found.
        const again = [...srv.retry.entries()].filter(([k, v]) => v[1] === mainVp && v[2] === (primary || 'default') && v[3] === 'chromium' && !v.crawlRetried);
        if (!again.length || stop()) break;
        await sleep(10000); srv.fails = 0;
        for (const [k, v] of again) { v.crawlRetried = true; srv.retry.delete(k); srv.retrying = true; await render(v[0], mainVp, primary || 'default', true, 0).catch(e => log('retry failed', e.message)); srv.retrying = false;
          const p = pathOf(v[0].url); if (!srv.stillDown.has(p)) srv.recovered.add(p); await sleep(2500); }
        continue;
      }
      batch.forEach(p => crawled.add(p.url));
      state.total = Math.max(state.total, pages.size * vps.length * langs.length);
      await Promise.all(batch.map((p, i) => render(p, mainVp, primary || 'default', true, i).catch(e => log('render failed', p.url, e.message)).then(() => { state.done++; state.pages = crawled.size; progress(); })));
    }
    await siteChecks;
    // Pages listed in the sitemap but not linked from the pages crawled count too, up to the limit.
    for (const u of sitemapUrls) { if (pages.size >= cfg.maxPages) break; addPage(u, 9, { page: '/sitemap.xml', text: 'sitemap', nav: false }); }
    const late = [...pages.values()].filter(p => !crawled.has(p.url));
    for (let i = 0; i < late.length && !stop(); i += cfg.concurrency) await Promise.all(late.slice(i, i + cfg.concurrency).map((p, k) => { crawled.add(p.url); return render(p, mainVp, primary || 'default', false, k).catch(e => log('render failed', e.message)).then(() => { state.done++; state.pages = crawled.size; progress(); }); }));

    state.phase = 'Checking every screen size and language'; state.total = pages.size * vps.length * langs.length; progress(true);
    const jobs = [];
    for (const p of pages.values()) for (const lang of langs) for (const vp of vps) { if (vp === mainVp && lang === (primary || 'default')) continue; jobs.push([p, vp, lang, 'chromium']); }
    // Other browser engines: the main desktop size and, for Safari, the phone.
    for (const eng of (cfg.browsers || []).filter(b => b !== 'chromium' && ENGINES[b])) for (const p of pages.values()) for (const lang of langs) { jobs.push([p, mainVp, lang, eng]); if (eng === 'webkit' && vps.includes('mobile')) jobs.push([p, 'mobile', lang, eng]); }
    state.total = state.done + jobs.length;
    let ji = 0;
    await Promise.all(Array.from({ length: cfg.concurrency }, async (_, w) => { while (ji < jobs.length && !stop()) { const [p, vp, lang, eng] = jobs[ji++]; await render(p, vp, lang, false, w, eng).catch(e => log('render failed', p.url, vp, lang, e.message)); state.done++; progress(); } }));

    // ----- second chance: pages that failed once are tried again, one at a time, after a pause -----
    const retriedEarly = srv.recovered.size;
    if ((srv.retry.size || retriedEarly) && !stop()) {
      state.phase = 'Re-checking pages that did not open'; state.total = srv.retry.size; state.done = 0; progress(true);
      srv.retrying = true; srv.fails = 0; await sleep(15000);
      for (const [k, [entry, vp, lang, eng]] of [...srv.retry]) { if (stop()) break; const before = F.list().length; await render(entry, vp, lang, false, 0, eng).catch(e => log('retry failed', e.message)); state.done++; progress();
        const p = pathOf(lang === (primary || 'default') ? entry.url : (entry.alts[lang] || swapLang(entry.url, lang) || entry.url)); if (!srv.stillDown.has(p)) srv.recovered.add(p); await sleep(2500); }
      srv.retrying = false;
      if (srv.recovered.size) F.add({ rule: 'server-unstable', scope: 'site', key: 'unstable', url: start, title: srv.recovered.size + (srv.recovered.size === 1 ? ' page address' : ' page addresses') + ' failed at first and opened on a second, slower try',
        detail: 'The agents use at most three browsers at a time. A server that fails under that light load is likely to fail when real visitors arrive together.', evidence: { pages: [...srv.recovered].slice(0, 60) } });
      const g = F.map.get(sha('server-unstable|site|unstable')); if (g) srv.recovered.forEach(p => g.pages.add(p));
      notes.push((srv.retry.size + retriedEarly) + ' page views failed at first and were re-checked slowly; ' + srv.recovered.size + ' page addresses opened on the second try and were tested normally.');
    }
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
        if ((r.status === 0 || r.status >= 500) && !ext && !info.final) { slowLinks.push([href, info]); return; } // confirmed later, one at a time
        info.status = r.status || r.error || 'no answer'; info.final = info.final; info.checked = true; info.finalUrl = r.url || href;
        const verifyBlocked = ext && [401, 403, 405, 429, 999].includes(r.status), slow = r.status === 0 && /timeout|abort/i.test(r.error || '');
        if ((r.status >= 400 && !verifyBlocked) || (r.status === 0 && !ext)) {
          const inMenu = menuHrefs.get(href) || menuHrefs.get(href.replace(/\/$/, ''));
          if (inMenu && !slow) F.add({ rule: 'menu-link-broken', scope: 'element', key: href, url: origin + [...info.from][0], title: 'Menu link is broken (' + (r.status || r.error) + '): ' + inMenu + ' → ' + pathOf(href).slice(0, 80), evidence: { href, status: r.status || r.error, menu: inMenu, foundOn: [...info.from].slice(0, 15) } });
          F.add({ rule: ext ? 'broken-link-external' : 'broken-link', scope: 'element', key: href, url: origin + [...info.from][0], severity: slow ? 'medium' : undefined,
            title: slow ? 'Link did not respond within 30 s: "' + (info.text || href).slice(0, 50) + '" → ' + pathOf(href).slice(0, 80) : 'Broken link (' + (r.status || r.error) + '): "' + (info.text || href).slice(0, 50) + '" → ' + pathOf(href).slice(0, 80),
            evidence: { href, status: r.status || r.error, linkText: info.text, foundOn: [...info.from].slice(0, 15) } });
          const g = F.map.get(sha((ext ? 'broken-link-external' : 'broken-link') + '|' + href)); if (g) info.from.forEach(p => g.pages.add(p));
        }
      };
      const slowLinks = [];
      await pool(internal, 4, x => stop() ? null : check(x, false)); await pool(external, 6, x => stop() ? null : check(x, true)); // gentle on the site under test
      if (slowLinks.length && !stop()) { await sleep(10000); for (const [href, info] of slowLinks.slice(0, 80)) { if (stop()) break; info.final = true; await check([href, info], false); await sleep(1500); } } // only links that still fail are reported
    }
    // ----- the same claim with different figures on different pages (exact same leading words, different value) -----
    if (lens('content') && claimReg.length) {
      const by = new Map();
      for (const c of claimReg) { const lead = c.text.slice(0, c.text.indexOf(c.value)).toLowerCase().replace(/[^a-z\u0600-\u06ff ]+/g, ' ').trim().split(/\s+/).slice(-4).join(' '); if (lead.split(' ').length < 3 || lead.length < 12) continue; const k = c.lang + '|' + lead; if (!by.has(k)) by.set(k, []); by.get(k).push(c); }
      for (const [k, list] of by) { const vals = [...new Set(list.map(c => c.value.replace(/\s+/g, ' ').toLowerCase()))]; const pagesC = new Set(list.map(c => c.page)); if (vals.length < 2 || pagesC.size < 2 || vals.length > 3) continue;
        F.add({ rule: 'claim-conflict', scope: 'site', key: k, url: origin + list[0].page, title: 'The same statement gives different figures: "…' + k.split('|')[1] + '" ' + vals.slice(0, 3).map(v => '"' + v + '"').join(' and '), evidence: { claims: list.slice(0, 10).map(c => ({ page: c.page, value: c.value, text: c.text })) } });
        const g = F.map.get(sha('claim-conflict|site|' + k)); if (g) pagesC.forEach(p => g.pages.add(p)); }
    }
    // ----- investor journeys -----
    if (lens('nav') && !stop()) { state.phase = 'Walking investor journeys'; progress(true);
      try { const jc = await ctxFor(mainVp, primary || 'default'); journeys = await journeysAgent.runJourneys(jc.ctx, start, origin, { stop });
        for (const j of journeys) if (j.status === 'Broken') { const st = j.steps[j.steps.length - 1]; F.add({ rule: 'journey-broken', scope: 'site', key: j.id, url: st.from || start, title: 'Investor journey "' + j.objective + '" breaks at "' + st.want + '"', detail: 'The link "' + st.link + '" opens ' + st.url + ', which answers ' + st.http + '.', evidence: { journey: j } }); } }
      catch (e) { notes.push('Investor journeys: ' + e.message); } }
    // ----- after every page: menu consistency and parity, EN/AR content parity, design consistency -----
    if (lens('nav')) {
      for (const [lg, groups] of Object.entries(navSigs)) { const list = Object.entries(groups).sort((a, b) => b[1].length - a[1].length); if (list.length > 1 && list[0][0]) { const odd = list.slice(1).flatMap(x => x[1]);
        if (odd.length) F.add({ rule: 'menu-inconsistent', scope: 'element', key: lg, url: origin + odd[0], title: 'The ' + (lg === 'ar' ? 'Arabic' : 'English') + ' menu is different on ' + plural(odd.length, 'page'), evidence: { usual: list[0][0], different: list.slice(1, 4).map(x => ({ menu: x[0], pages: x[1].slice(0, 8) })) } }); } }
      const en = menuData.en, ar = menuData.ar;
      if (en && ar) { const diffs = []; if (en.length !== ar.length) diffs.push('top-level items: English ' + en.length + ', Arabic ' + ar.length); en.forEach((n, i) => { const m = ar[i]; if (m && Math.abs(n.children.length - m.children.length) >= 2) diffs.push('"' + n.label + '": English ' + n.children.length + ' links, Arabic ' + m.children.length); });
        if (diffs.length) F.add({ rule: 'menu-parity', scope: 'site', key: 'en-ar', url: start, title: 'English and Arabic menus differ: ' + diffs[0], evidence: { differences: diffs } }); }
    }
    // ----- the same page at different screen sizes must show the same content -----
    if (lens('visual')) {
      const DESK = ['wide', 'desktop', 'laptop', 'laptop-s'], SMALL = ['tablet', 'mobile', 'phone-s'];
      for (const [base, byLang] of Object.entries(inv)) for (const [lg, bySize] of Object.entries(byLang)) {
        const sizes = Object.keys(bySize); const desk = DESK.filter(v => sizes.includes(v)); if (desk.length < 2 && !SMALL.some(v => sizes.includes(v))) continue;
        const ref = desk[0] || sizes[0], R0 = bySize[ref];
        for (const v of sizes) { if (v === ref) continue; const cur = bySize[v], isDesk = DESK.includes(v);
          const mh = R0.heads.filter(t => !cur.heads.includes(t)), mm = isDesk ? R0.media.filter(k => !cur.media.includes(k) && /map or chart|video|embedded/.test(k)) : [];
          if ((isDesk && (mh.length || mm.length)) || (!isDesk && mh.length >= 2)) {
            const what = mm.map(k => k.replace(/^map or chart/, 'the map or chart')).concat(mh.map(t => 'the heading "' + t.slice(0, 50) + '"'));
            F.add({ rule: 'screen-parity', scope: 'page', key: v + '|' + lg, url: cur.url, vp: VIEWPORTS[v].name, lang: lg === 'default' ? '' : lg, severity: isDesk ? 'high' : 'medium',
              title: 'At ' + VIEWPORTS[v].width + ' px (' + VIEWPORTS[v].name + ') ' + base + ' does not show ' + what.slice(0, 2).join(' and ') + (what.length > 2 ? ' and ' + (what.length - 2) + ' more' : '') + ', shown at ' + VIEWPORTS[ref].width + ' px',
              evidence: { reference: VIEWPORTS[ref].name + ' ' + VIEWPORTS[ref].width + ' px', missingMedia: mm, missingHeadings: mh.slice(0, 20) } }); } }
      }
    }
    // ----- the same name spelled differently on different pages (Asir and Aseer, Alexander and Alexandar) -----
    if (lens('content') && nameSeen.size) {
      const sp = await getSpeller().catch(() => null), done = new Set(), out = [];
      const regionOf = w => { const lw = w.toLowerCase().replace(/^al-/, ''); const g = KSA_REGIONS.find(r => r.en.some(v => !/\s/.test(v) && v.toLowerCase().replace(/^al-/, '') === lw)); return g ? g.id : null; };
      // Official region names: two different spellings of one region anywhere on the site.
      const byRegion = {}; for (const [w, e] of nameSeen) { const id = regionOf(w); if (id) (byRegion[id] = byRegion[id] || []).push([w, e]); }
      for (const list of Object.values(byRegion)) { const forms = [...new Set(list.map(x => x[0].replace(/^Al-/, '')))]; if (forms.length > 1) out.push(list.map(x => x[0]).filter((v, i, a) => a.indexOf(v) === i).map(w => [w, nameSeen.get(w)])); }
      // Other names: words a typo apart that are not dictionary words, both used at least twice.
      const cand = [...nameSeen.entries()].filter(([w, e]) => e.n >= 2 && w.length >= 5 && !regionOf(w) && !(sp && sp.ok(w.toLowerCase())));
      for (let i = 0; i < cand.length; i++) for (let j = i + 1; j < cand.length; j++) {
        const [a, ea] = cand[i], [b, eb] = cand[j]; if (a[0] !== b[0] || Math.abs(a.length - b.length) > 2) continue;
        const la = a.toLowerCase(), lb = b.toLowerCase(), sh = la.length <= lb.length ? la : lb, lo = sh === la ? lb : la;
        if (lo.startsWith(sh) && /^(s|n|c|a|an|ns|ia|ian|ic|ese|i)$/.test(lo.slice(sh.length))) continue; // Arabia and Arabian: a word and its adjective
        if (sh.slice(0, -1) === lo.slice(0, -1) && /[aicn]$/.test(sh) && /[aicn]$/.test(lo)) continue; // Arabia and Arabic
        if (['saudi|saudia'].includes([la, lb].sort().join('|'))) continue; // Saudia is the airline
        const skel = w => w.replace(/^al-?/, '').replace(/[aeiouyw'’-]/g, '').replace(/(.)\1+/g, '$1'); if (skel(la) !== skel(lb)) continue; // different consonants: different names (Khalid and Khalil), not two spellings
        if (la.replace(/['’]s$/, '') === lb.replace(/['’]s$/, '')) continue;
        const d = editDistance(la, lb); if (!(d === 1 || (d === 2 && Math.min(a.length, b.length) >= 8))) continue;
        const k = [a, b].sort().join('|'); if (done.has(k)) continue; done.add(k); out.push([[a, ea], [b, eb]]);
        if (out.length > 30) break;
      }
      for (const forms of out.slice(0, 20)) {
        const sorted = forms.sort((x, y) => y[1].n - x[1].n), main = sorted[0];
        F.add({ rule: 'name-inconsistent', scope: 'site', key: sorted.map(x => x[0]).sort().join('|'), url: origin + [...main[1].pages][0], title: 'Name spelled in ' + sorted.length + ' ways: ' + sorted.map(x => '"' + x[0] + '" (' + plural(x[1].pages.size, 'page') + ')').join(' and '),
          evidence: { forms: sorted.map(x => ({ word: x[0], pages: [...x[1].pages].slice(0, 15), times: x[1].n, example: x[1].text })) } });
        const g = F.map.get(sha('name-inconsistent|site|' + sorted.map(x => x[0]).sort().join('|'))); if (g) sorted.forEach(x => x[1].pages.forEach(p => g.pages.add(p)));
      }
    }
    if (lens('seo')) for (const [k, set] of descs) if (set.size > 1) F.add({ rule: 'description-duplicate', scope: 'element', key: k, url: origin + [...set][0], title: plural(set.size, 'page') + ' share the same meta description', evidence: { pages: [...set], description: k.split('|').slice(1).join('|').slice(0, 200) } });
    if (lens('content')) {
      const badTel = [...contacts.tel.keys()].filter(n => !/^\+?\d{7,15}$/.test(n)), badMail = [...contacts.mail.keys()].filter(m => !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(m));
      if (badTel.length || badMail.length) F.add({ rule: 'contact-invalid', scope: 'site', key: 'contact', url: start, title: 'Malformed contact details: ' + badTel.concat(badMail).slice(0, 3).join(', '), evidence: { phones: badTel, emails: badMail } });
      const generic = [...contacts.social.keys()].filter(k => { try { const u = new URL(k); return u.pathname.replace(/\//g, '') === '' || /^(share|sharer|intent)/.test(u.pathname.slice(1)); } catch { return false; } }).filter(k => !/sharer|intent|share/.test(k));
      if (generic.length) F.add({ rule: 'social-generic', scope: 'site', key: 'social', url: start, title: plural(generic.length, 'social media link') + ' open the network\'s home page instead of the organisation\'s profile', evidence: { links: generic } });
    }
    if (lens('content')) for (const [base, v] of Object.entries(parity)) {
      if (!v.en || !v.ar) continue; const out = [];
      for (const [k, name, min] of [['sections', 'sections', 3], ['h2', 'headings', 3], ['img', 'images', 3], ['links', 'links', 10], ['forms', 'forms', 1]]) { const a = v.en[k], b = v.ar[k], hi = Math.max(a, b); if (Math.abs(a - b) >= min && Math.abs(a - b) / hi >= 0.3) out.push({ name, en: a, ar: b }); }
      if (out.length) { const fewer = out[0].ar < out[0].en ? 'Arabic' : 'English'; F.add({ rule: 'lang-parity', scope: 'page', url: v[fewer === 'Arabic' ? 'ar' : 'en'].url, title: fewer + ' version of ' + base + ' has fewer ' + out.map(o => o.name + ' (' + (fewer === 'Arabic' ? o.ar + ' vs ' + o.en : o.en + ' vs ' + o.ar) + ')').join(', '), evidence: { english: v.en, arabic: v.ar } }); }
    }
    if (lens('visual')) {
      const fonts = Object.entries(design.fonts).sort((a, b) => b[1] - a[1]);
      if (fonts.length > 3) F.add({ rule: 'design-fonts', scope: 'site', key: 'fonts', url: start, title: fonts.length + ' different fonts in use: ' + fonts.slice(0, 5).map(f => f[0]).join(', '), evidence: { fonts: fonts.slice(0, 12).map(f => f[0] + ' (' + f[1] + ' text elements)') } });
      if (design.sizes.size > 14) F.add({ rule: 'design-sizes', scope: 'site', key: 'sizes', url: start, title: design.sizes.size + ' different text sizes in use', evidence: { sizes: [...design.sizes].sort((a, b) => a - b).map(x => x + ' px') } });
      const btns = Object.values(design.buttons); if (btns.length > 6) F.add({ rule: 'design-buttons', scope: 'site', key: 'buttons', url: start, title: btns.length + ' different button styles in use', evidence: { examples: btns.sort((a, b) => b.n - a.n).slice(0, 12).map(b => '"' + (b.label || '').slice(0, 30) + '" on ' + b.pages.size + ' page(s)') } });
    }
    if (lens('seo')) for (const [k, set] of titles) if (set.size > 1) F.add({ rule: 'title-duplicate', scope: 'element', key: k, url: origin + [...set][0], title: plural(set.size, 'page') + ' share the title "' + k.split('|').slice(1).join('|').slice(0, 60) + '"', evidence: { pages: [...set] } });
    if (overTime()) notes.push('Stopped at the time limit of ' + cfg.budgetMin + ' minutes; results cover the pages checked so far.');
  } finally { for (const b of Object.values(browsers)) await (await b).close().catch(() => {}); }

  const list = F.list().map(f => { delete f._wantShot; return f; });
  const counts = {}; for (const s of SEV) counts[s] = list.filter(f => f.severity === s && !f.ignored).length;
  return { findings: list, summary: { pages: pages.size, renders: state.renders, durationMs: Date.now() - t0, scores: scores(list), counts, viewports: vps.map(v => VIEWPORTS[v].name), languages: langs, lenses: cfg.lenses, ai: !!cfg.ai, aiCalls: state.aiCalls, notes: [...new Set(notes.filter(Boolean))], coverage: cov, images: imageReg, claims: claimReg, interactions: itests, journeys, links: [...linkIndex.entries()].slice(0, 2000).map(([href, i]) => ({ href, text: String(i.text || '').slice(0, 100), from: [...i.from].slice(0, 5), status: i.checked ? i.status : 'Not tested', external: !href.startsWith(origin) })), pagesTested: [...pages.keys()].map(pathOf), pageInfo: Object.fromEntries([...pages.values()].filter(p => p.from).map(p => [pathOf(p.url), { from: p.from.page, text: p.from.text, nav: p.from.nav }])), menu: menuData, integrations: [...integrations], keyboard, forms: { count: formsSeen.count, pages: [...formsSeen.pages] }, webvitals: vitals, contacts: { phones: [...contacts.tel.keys()].slice(0, 20), emails: [...contacts.mail.keys()].slice(0, 20), social: [...contacts.social.keys()].slice(0, 20) }, browsers: cfg.browsers, stopped: overTime() ? 'time' : (hooks.shouldStop && hooks.shouldStop()) ? 'cancelled' : '' } };
}
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const x = items[i++]; await fn(x); } })); }

module.exports = { runAudit, VIEWPORTS, Findings, normUrl, pathOf };
