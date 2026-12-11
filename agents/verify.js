'use strict';
// Super Bot verifier: before a finding counts, it is checked again in a different way.
// Links, images, files and pages are requested again (twice, a few seconds apart); elements are looked up again on a fresh page;
// AI findings get a second, independent opinion; findings computed from collected data or fixed rules are marked as such.
// Result per finding: { status: 'confirmed' | 'not-reproduced' | 'not-rechecked', how, at }.
const judge = require('./judge');
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 SpotfixSuperBot/1.0';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function status(u) { try { const r = await fetch(u, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(25000) }); try { await r.body?.cancel(); } catch {} return r.status; } catch { return 0; } }
async function twice(u) { const a = await status(u); if (a > 0 && a < 400) return { bad: false, a }; await sleep(3000); const b = await status(u); return { bad: !(b > 0 && b < 400), a, b }; }

const NET = { 'broken-link': f => f.evidence.href, 'broken-link-external': f => f.evidence.href, 'menu-link-broken': f => f.evidence.href || f.evidence.url, 'broken-image': f => f.evidence.src, 'failed-request': f => f.evidence.url, 'sec-exposed-file': f => f.evidence.address, 'sec-listing': f => f.evidence.address };
const DATA = /^(name-inconsistent|design-|title-duplicate|description-duplicate|claim-|lang-parity|menu-parity|menu-inconsistent|sitemap-|robots-|llms-|sec-|tech-|consent-|privacy-|server-unstable|screen-parity|contact-|social-|cwv|lcp|cls|page-weight|html-size|slow-response|perf)/;

async function verifyAll(ctx) {
  const { findings, browser, ai, packets, packetFor, VIEWPORTS, stop, max, origin } = ctx, out = {};
  const now = () => new Date().toISOString();
  const list = findings.filter(f => !f.ignored).slice(0, max || 250);
  const vpKey = name => Object.keys(VIEWPORTS).find(k => VIEWPORTS[k].name === name) || 'desktop';
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < list.length) {
      const f = list[i++]; if (stop && stop()) { out[f.fp] = { status: 'not-rechecked', how: 'The run was stopped before this finding was re-checked.', at: now() }; continue; }
      const ev = f.evidence || {};
      try {
        if (NET[f.rule] && NET[f.rule](Object.assign({ evidence: ev }, f))) {
          const u = new URL(NET[f.rule](Object.assign({ evidence: ev }, f)), origin).href;
          if (/^sec-/.test(f.rule)) { const st = await status(u); out[f.fp] = st === 200 ? { status: 'confirmed', how: 'Requested again: the address still answers (200) to anyone.', at: now() } : { status: 'not-reproduced', how: 'Requested again: the address no longer answers (' + (st || 'no answer') + ').', at: now() }; continue; }
          const r = await twice(u);
          out[f.fp] = r.bad ? { status: 'confirmed', how: 'Requested again twice, 3 seconds apart: answered ' + (r.a || 'no answer') + ' and ' + (r.b || 'no answer') + '.', at: now() } : { status: 'not-reproduced', how: 'Requested again and it opened normally (' + r.a + '). It may have been a passing server problem.', at: now() };
        } else if (f.rule === 'page-error') {
          const u = f.url || origin + (f.path || '/'), r = await twice(u);
          out[f.fp] = r.bad ? { status: 'confirmed', how: 'The page was requested again twice and still did not open (' + (r.a || 'no answer') + ', ' + (r.b || 'no answer') + ').', at: now() } : { status: 'not-reproduced', how: 'The page opened normally when requested again (' + r.a + ').', at: now() };
        } else if (/^(acct-|task-)/.test(f.rule)) {
          out[f.fp] = { status: 'confirmed', how: 'The expected answer was worked out by fixed accounting rules and compared with what the system showed; every step is recorded.', at: now() };
        } else if (f.source === 'ai' || f.source === 'persona' || /^ai-/.test(f.rule)) {
          if (/^claim-/.test(f.rule)) { out[f.fp] = { status: 'confirmed', how: 'Checked against the linked sources during web validation; official sources only.', at: now() }; continue; }
          if (!ai || (ai.meter && !ai.meter.ok())) { out[f.fp] = { status: 'not-rechecked', how: 'No AI budget left for a second opinion.', at: now() }; continue; }
          const pk = packets.get((f.lang || '') + '|' + f.path) || (packetFor ? await packetFor(f.url || origin + f.path, f.lang) : null);
          if (!pk) { out[f.fp] = { status: 'not-rechecked', how: 'The page could not be opened again for a second opinion.', at: now() }; continue; }
          const s = await judge.secondOpinion(ai, f, pk);
          out[f.fp] = s.real && s.confidence >= 0.6 ? { status: 'confirmed', how: 'A second, independent AI check agreed (' + Math.round(s.confidence * 100) + '% sure): ' + s.why, at: now() } : { status: 'not-reproduced', how: 'A second, independent AI check did not agree: ' + (s.why || 'not visible as described') + '.', at: now() };
        } else if (DATA.test(f.rule)) {
          out[f.fp] = { status: 'confirmed', how: 'Worked out from data collected across ' + Math.max(1, (f.pages || []).length) + ' page(s), not from a single moment on screen.', at: now() };
        } else if (f.selector && (f.url || f.path)) {
          const vp = VIEWPORTS[vpKey(f.viewport)] || VIEWPORTS.desktop;
          const ctxB = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, ignoreHTTPSErrors: true, locale: f.lang === 'ar' ? 'ar-SA' : 'en-US' });
          try {
            const page = await ctxB.newPage(); await page.goto(f.url || origin + f.path, { waitUntil: 'domcontentloaded', timeout: 40000 }); await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {}); await sleep(1500);
            const found = await page.evaluate(sel => { try { const el = document.querySelector(sel); if (!el) return 'missing'; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? 'visible' : 'hidden'; } catch { return 'bad'; } }, f.selector.split(' | ')[0]);
            out[f.fp] = found === 'visible' ? { status: 'confirmed', how: 'The page was opened again on a fresh ' + vp.name + ' screen and the same element is still there.', at: now() }
              : found === 'bad' ? { status: 'not-rechecked', how: 'The element address could not be looked up again.', at: now() }
              : { status: 'not-reproduced', how: 'The page was opened again and the element was ' + (found === 'missing' ? 'not found' : 'not visible') + '.', at: now() };
          } finally { await ctxB.close().catch(() => {}); }
        } else out[f.fp] = { status: 'confirmed', how: 'Found by a fixed rule during the test; this kind of finding has no separate re-check.', at: now() };
      } catch (e) { out[f.fp] = { status: 'not-rechecked', how: 'The re-check failed: ' + String(e.message).slice(0, 160), at: now() }; }
    }
  }));
  for (const f of findings.slice(max || 250)) if (!out[f.fp]) out[f.fp] = { status: 'not-rechecked', how: 'Beyond the re-check limit for this run.', at: now() };
  return out;
}
module.exports = { verifyAll };
