'use strict';
// Interaction agent: physically clicks the parts of a page that only work when used, and records each as a test (passed or failed)
// with evidence. Section navigation (does each item reach its section, with the heading visible below the sticky header, and is
// the active state updated), tabs, accordions, forms (empty and invalid input; every non-GET request is blocked at the network, so
// nothing is ever sent to the site) and site search (a real query and a nonsense query). Read-only towards the website.

const sleep = ms => new Promise(r => setTimeout(r, ms));

// Section navigation: groups of 3+ links to sections of the same page.
async function sectionNav(page) {
  const groups = await page.evaluate(() => {
    const out = [], seen = new Set();
    for (const a of document.querySelectorAll('a[href^="#"]')) {
      const id = decodeURIComponent((a.getAttribute('href') || '').slice(1)); if (!id || id.length > 80) continue;
      const box = a.closest('nav,[role=tablist],ul,ol,div'); if (!box || seen.has(box)) continue;
      const links = [...box.querySelectorAll('a[href^="#"]')].filter(x => { const t = decodeURIComponent((x.getAttribute('href') || '').slice(1)); return t && document.getElementById(t) && x.getBoundingClientRect().width > 0; });
      if (links.length < 3) continue; seen.add(box);
      out.push(links.slice(0, 10).map((x, i) => { x.setAttribute('data-spotfix-sn', out.length + '-' + i); return { key: out.length + '-' + i, id: decodeURIComponent(x.getAttribute('href').slice(1)), text: (x.innerText || x.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 60) }; }));
      if (out.length >= 2) break;
    }
    return out;
  }).catch(() => []);
  const results = [];
  for (const g of groups) for (const it of g) {
    const loc = page.locator('[data-spotfix-sn="' + it.key + '"]').first();
    const ok = await loc.click({ timeout: 4000 }).then(() => true).catch(() => false);
    if (!ok) { results.push({ test: 'Section link "' + it.text + '" can be clicked', pass: false, item: it.text, why: 'The link could not be clicked (hidden or covered).' }); continue; }
    await sleep(900);
    const m = await page.evaluate(({ id, key }) => {
      const t = document.getElementById(id); if (!t) return null; const r = t.getBoundingClientRect(), H = innerHeight;
      // the bottom of anything fixed or sticky at the top of the screen
      let cover = 0; for (const el of document.querySelectorAll('header,nav,div,section')) { const s = getComputedStyle(el); if (!/fixed|sticky/.test(s.position)) continue; const b = el.getBoundingClientRect(); if (b.top <= 2 && b.bottom > 0 && b.bottom < H * 0.5 && b.width > innerWidth * 0.5) cover = Math.max(cover, b.bottom); }
      const link = document.querySelector('[data-spotfix-sn="' + key + '"]'), active = link && (link.getAttribute('aria-current') || link.classList.contains('active') || link.classList.contains('is-active') || link.getAttribute('aria-selected') === 'true' || /active|current|selected/i.test(link.className + ' ' + (link.parentElement && link.parentElement.className)));
      return { top: Math.round(r.top), cover: Math.round(cover), H, active: !!active };
    }, { id: it.id, key: it.key }).catch(() => null);
    if (!m) continue;
    const reached = m.top < m.H * 0.6 && m.top > -40, hidden = reached && m.top < m.cover - 4;
    results.push({ test: 'Section link "' + it.text + '" reaches its section', pass: reached && !hidden, item: it.text, why: !reached ? 'The section did not come into view (it stayed ' + m.top + ' px from the top of a ' + m.H + ' px screen).' : hidden ? 'The section heading ends up ' + (m.cover - m.top) + ' px behind the sticky bar.' : '', active: m.active });
  }
  return results;
}

// Tabs: clicking a tab must select it and change the visible panel.
async function tabs(page) {
  const tabs = await page.evaluate(() => [...document.querySelectorAll('[role=tab]')].filter(t => t.getBoundingClientRect().width > 0).slice(0, 8).map((t, i) => { t.setAttribute('data-spotfix-tab', i); return { i, text: (t.innerText || t.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 60) }; })).catch(() => []);
  const out = [];
  for (const t of tabs) {
    const before = await page.evaluate(() => [...document.querySelectorAll('[role=tabpanel]')].map(p => p.getBoundingClientRect().height > 0 && getComputedStyle(p).display !== 'none' ? (p.innerText || '').slice(0, 80) : '').join('|')).catch(() => '');
    const ok = await page.locator('[data-spotfix-tab="' + t.i + '"]').first().click({ timeout: 4000 }).then(() => true).catch(() => false);
    await sleep(500);
    const after = await page.evaluate(i => { const el = document.querySelector('[data-spotfix-tab="' + i + '"]'); return { sel: el && el.getAttribute('aria-selected') === 'true', panels: [...document.querySelectorAll('[role=tabpanel]')].map(p => p.getBoundingClientRect().height > 0 && getComputedStyle(p).display !== 'none' ? (p.innerText || '').slice(0, 80) : '').join('|') }; }, t.i).catch(() => ({}));
    out.push({ test: 'Tab "' + t.text + '" opens its panel', pass: ok && (after.sel || after.panels !== before), item: t.text, why: !ok ? 'The tab could not be clicked.' : 'Clicking it changed nothing: it was not marked selected and no panel changed.' });
  }
  // The first tab click on an already selected tab changes nothing: do not count that one as a failure.
  if (out.length && !out[0].pass && out.slice(1).some(x => x.pass)) out[0] = Object.assign(out[0], { pass: true, why: '' });
  return out;
}

// Accordions: a button with aria-expanded must toggle it and show or hide content.
async function accordions(page) {
  const list = await page.evaluate(() => [...document.querySelectorAll('button[aria-expanded],[role=button][aria-expanded],summary')].filter(b => b.getBoundingClientRect().width > 0 && !b.closest('header,nav,[role=navigation],[role=menubar],[role=dialog]')).slice(0, 8).map((b, i) => { b.setAttribute('data-spotfix-acc', i); return { i, text: (b.innerText || b.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 60) }; })).catch(() => []);
  const out = [];
  for (const a of list) {
    const before = await page.evaluate(i => { const b = document.querySelector('[data-spotfix-acc="' + i + '"]'); return { exp: b.getAttribute('aria-expanded') || (b.parentElement && b.parentElement.open ? 'true' : 'false'), h: document.body.scrollHeight }; }, a.i).catch(() => null);
    if (!before) continue;
    const ok = await page.locator('[data-spotfix-acc="' + a.i + '"]').first().click({ timeout: 4000 }).then(() => true).catch(() => false);
    await sleep(600);
    const after = await page.evaluate(i => { const b = document.querySelector('[data-spotfix-acc="' + i + '"]'); return { exp: b.getAttribute('aria-expanded') || (b.parentElement && b.parentElement.open ? 'true' : 'false'), h: document.body.scrollHeight }; }, a.i).catch(() => null);
    const changed = after && (after.exp !== before.exp || Math.abs(after.h - before.h) > 8);
    out.push({ test: 'Expandable item "' + a.text + '" opens and closes', pass: ok && changed, item: a.text, why: !ok ? 'It could not be clicked.' : 'Clicking it changed nothing: its expanded state and the page height stayed the same.' });
    if (ok) await page.locator('[data-spotfix-acc="' + a.i + '"]').first().click({ timeout: 3000 }).catch(() => {}); // put it back
  }
  return out;
}

// Forms: empty and invalid input. Every non-GET request is aborted while testing, so nothing reaches the site.
async function forms(page) {
  const list = await page.evaluate(() => [...document.forms].filter(f => f.getBoundingClientRect().width > 0 && f.querySelectorAll('input:not([type=hidden]),textarea,select').length >= 2 && !/search/i.test(f.getAttribute('role') + ' ' + f.className + ' ' + f.action)).slice(0, 2).map((f, i) => { f.setAttribute('data-spotfix-form', i); const req = f.querySelectorAll('[required],[aria-required=true]').length; const email = f.querySelector('input[type=email],input[name*=mail i],input[id*=mail i]');
    return { i, name: (f.getAttribute('aria-label') || f.getAttribute('name') || f.id || (f.querySelector('h1,h2,h3,legend') || {}).innerText || 'Form').trim().slice(0, 60), required: req, hasEmail: !!email }; })).catch(() => []);
  const out = [];
  for (const f of list) {
    let sent = 0; const block = route => { if (route.request().method() !== 'GET') { sent++; return route.abort(); } return route.continue(); };
    await page.route('**/*', block);
    try {
      const sub = page.locator('[data-spotfix-form="' + f.i + '"] [type=submit], [data-spotfix-form="' + f.i + '"] button:not([type=button])').first();
      const clicked = await sub.click({ timeout: 4000 }).then(() => true).catch(() => false);
      await sleep(900);
      const st = await page.evaluate(i => { const f = document.querySelector('[data-spotfix-form="' + i + '"]'); if (!f) return {}; return { invalid: !f.checkValidity(), shown: !!f.querySelector('[aria-invalid=true],.error,.invalid,.is-invalid,[class*="error" i]:not(:empty),[role=alert]:not(:empty)') }; }, f.i).catch(() => ({}));
      if (clicked) out.push({ test: 'Form "' + f.name + '" refuses empty required fields', pass: !sent || st.shown || st.invalid, item: f.name, why: sent ? 'With every field empty, the form tried to send (' + sent + ' request' + (sent === 1 ? '' : 's') + ', blocked by Spotfix so nothing was sent) and showed no error message.' : '' });
      if (f.hasEmail) {
        sent = 0;
        await page.locator('[data-spotfix-form="' + f.i + '"] input[type=email], [data-spotfix-form="' + f.i + '"] input[name*=mail i], [data-spotfix-form="' + f.i + '"] input[id*=mail i]').first().fill('not-an-email', { timeout: 3000 }).catch(() => {});
        await sub.click({ timeout: 4000 }).catch(() => {}); await sleep(800);
        const st2 = await page.evaluate(i => { const f = document.querySelector('[data-spotfix-form="' + i + '"]'); const e = f && f.querySelector('input[type=email],input[name*=mail i],input[id*=mail i]'); return { invalid: e && !e.checkValidity(), shown: !!(f && f.querySelector('[aria-invalid=true],.error,.invalid,.is-invalid,[class*="error" i]:not(:empty),[role=alert]:not(:empty)')) }; }, f.i).catch(() => ({}));
        out.push({ test: 'Form "' + f.name + '" rejects an invalid email address', pass: !sent || st2.invalid || st2.shown, item: f.name, why: sent ? 'With the email "not-an-email", the form tried to send (blocked by Spotfix, nothing was sent) and showed no error.' : '' });
      }
    } finally { await page.unroute('**/*', block).catch(() => {}); }
  }
  return out;
}

// Site search: a real query must give results; a nonsense query must say there are none. GET requests only.
async function search(page, lang) {
  const found = await page.evaluate(() => { const i = document.querySelector('input[type=search],input[name*=search i],input[placeholder*=search i],input[aria-label*=search i],input[placeholder*="بحث"]'); if (i && i.getBoundingClientRect().width > 0) { i.setAttribute('data-spotfix-search', '1'); return 'input'; }
    const b = document.querySelector('[aria-label*=search i],button[class*=search i],a[class*=search i],[aria-label*="بحث"]'); if (b) { b.setAttribute('data-spotfix-search-btn', '1'); return 'button'; } return null; }).catch(() => null);
  if (!found) return { tests: [], present: false };
  if (found === 'button') { await page.locator('[data-spotfix-search-btn="1"]').first().click({ timeout: 3000 }).catch(() => {}); await sleep(700);
    const ok = await page.evaluate(() => { const i = [...document.querySelectorAll('input[type=search],input[name*=search i],input[placeholder*=search i],input[aria-label*=search i],input[placeholder*="بحث"],input[type=text]')].find(x => x.getBoundingClientRect().width > 0); if (i) { i.setAttribute('data-spotfix-search', '1'); return true; } return false; }).catch(() => false);
    if (!ok) return { tests: [{ test: 'Search opens when its button is clicked', pass: false, item: 'Search', why: 'The search button was found but no search box appeared after clicking it.' }], present: true }; }
  const run = async q => { const startUrl = page.url(); const box = page.locator('[data-spotfix-search="1"]').first(); await box.fill(q, { timeout: 3000 }).catch(() => {}); await box.press('Enter').catch(() => {});
    await page.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {}); await sleep(2500);
    return page.evaluate(() => { const t = (document.body.innerText || ''); const none = /no results|nothing found|0 results|no matching|لا توجد نتائج|لم يتم العثور/i.test(t); const links = [...document.querySelectorAll('main a[href], [class*="result" i] a[href]')].filter(a => a.getBoundingClientRect().width > 0).length; return { none, links, url: location.href }; }).catch(() => ({})); };
  const real = lang === 'ar' ? 'استثمار' : 'investment';
  const r1 = await run(real);
  const tests = [{ test: 'Search for "' + real + '" shows results', pass: !r1.none && r1.links >= 3, item: real, why: r1.none ? 'The search said there were no results for a common word.' : 'No result links appeared after searching.', url: r1.url }];
  await page.goBack({ timeout: 10000 }).catch(() => {}); await sleep(800);
  await page.evaluate(() => { const i = [...document.querySelectorAll('input[type=search],input[name*=search i],input[placeholder*=search i],input[aria-label*=search i],input[placeholder*="بحث"]')].find(x => x.getBoundingClientRect().width > 0); if (i) i.setAttribute('data-spotfix-search', '1'); }).catch(() => {});
  const r2 = await run('zzqxjvk');
  tests.push({ test: 'Search for a word with no matches says so', pass: !!r2.none, item: 'zzqxjvk', why: 'Searching for a nonsense word gave no "no results" message, so visitors cannot tell whether search worked.', url: r2.url });
  return { tests, present: true };
}

module.exports = { sectionNav, tabs, accordions, forms, search };
