'use strict';
// Menu and navigation agent. Finds the main menu, opens every item (hover first, then click for buttons and
// dropdown toggles), records what opens, and returns the menu tree plus the problems seen. On phones it opens
// the menu button. It never follows a link while exploring: clicks are only made on items that are not links.
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Visible links and buttons right now, as label + address + box.
function visibleLinks(withButtons) {
  const out = [];
  const vis = el => { for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) return false; } const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight * 1.5 && r.right > 4 && r.left < innerWidth - 4; };
  for (const a of document.querySelectorAll(withButtons ? 'a,button,[role=menuitem],[role=link],[role=button]' : 'a,[role=menuitem],[role=link]')) {
    if (a.closest('[data-sf-nav-top]') && a.closest('[data-sf-item]')) continue;
    if (!vis(a)) continue;
    const r = a.getBoundingClientRect(), full = (a.innerText || a.getAttribute('aria-label') || a.getAttribute('title') || '').trim(), label = (full.split('\n').map(t => t.trim()).filter(Boolean)[0] || '').slice(0, 80);
    out.push({ label, text: full.replace(/\s+/g, ' ').slice(0, 200), href: a.href || '', raw: a.getAttribute('href') || '', x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) });
  }
  return out;
}

// Marks the main menu and its top-level items; returns them.
function markMenu(mobile) {
  document.querySelectorAll('[data-sf-item]').forEach(e => e.removeAttribute('data-sf-item'));
  document.querySelectorAll('[data-sf-nav-top]').forEach(e => e.removeAttribute('data-sf-nav-top'));
  const vis = el => { const s = getComputedStyle(el); if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity) < 0.05) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
  const inTop = el => { const r = el.getBoundingClientRect(); return r.top < 260 && r.bottom > 0; };
  const label = el => ((el.innerText || el.getAttribute('aria-label') || '').trim().split('\n').map(t => t.trim()).filter(Boolean)[0] || '').slice(0, 60);
  const cands = [...document.querySelectorAll('header nav, [role=banner] nav, nav, header [role=menubar], header ul')].filter(n => vis(n) && inTop(n));
  let best = null, bestN = 0;
  for (const n of cands) {
    const items = [...n.querySelectorAll('a,button,[role=menuitem]')].filter(x => vis(x) && inTop(x) && label(x).length > 1);
    // Prefer a menu whose items are not language switches, search, sign-in or sign-up.
    const real = items.filter(x => !/^(en|ar|english|العربية|search|بحث|log ?in|sign ?in|sign ?up|investor sign up|register|تسجيل.*)$/i.test(label(x)));
    if (real.length > bestN) { best = n; bestN = real.length; }
  }
  if (!best || bestN < 2) return { found: false, items: [] };
  best.setAttribute('data-sf-nav-top', '1');
  // Top-level items: the shallowest layer of links and buttons in the menu.
  let items = [...best.querySelectorAll('a,button,[role=menuitem]')].filter(x => vis(x) && inTop(x) && label(x).length > 1 && !/^(en|ar|english|العربية|search|بحث|log ?in|sign ?in|sign ?up|investor sign up|register|تسجيل الدخول|تسجيل المستثمر|تسجيل|دخول)$/i.test(label(x)));
  items = items.filter(x => !items.some(o => o !== x && o.contains(x)));
  const r0 = best.getBoundingClientRect();
  return { found: true, rect: { x: Math.round(r0.left), y: Math.round(r0.top), w: Math.round(r0.width), h: Math.round(r0.height) },
    items: items.slice(0, 16).map((x, i) => { x.setAttribute('data-sf-item', String(i)); const r = x.getBoundingClientRect();
      const arrow = x.getAttribute('aria-haspopup') === 'true' || x.hasAttribute('aria-expanded') || !!x.querySelector('svg') && x.tagName === 'BUTTON' || /chevron|caret|arrow|dropdown/i.test(x.className && x.className.baseVal !== undefined ? x.className.baseVal : x.className || '') || !!x.querySelector('[class*="chevron" i],[class*="caret" i],[class*="arrow" i]');
      return { i, label: label(x), tag: x.tagName.toLowerCase(), href: x.href || '', raw: x.getAttribute('href') || '', arrow, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }) };
}

async function exploreDesktop(page, shoot) {
  const vp = page.viewportSize();
  const menu = await page.evaluate(markMenu, false).catch(() => ({ found: false, items: [] }));
  const tree = [], problems = [];
  if (!menu.found) return { found: false, tree, problems: [{ kind: 'no-menu' }] };
  const startUrl = page.url();
  const key = l => l.label + '|' + l.href;
  for (const it of menu.items) {
    const node = { label: it.label, href: it.href, children: [], opens: 'none', arrow: it.arrow };
    const before = new Set((await page.evaluate(visibleLinks)).map(key));
    const sel = '[data-sf-item="' + it.i + '"]';
    let opened = [];
    await page.hover(sel, { timeout: 3000 }).catch(() => {}); await sleep(550);
    opened = (await page.evaluate(visibleLinks)).filter(l => !before.has(key(l)));
    if (opened.length) node.opens = 'hover';
    const isLink = it.tag === 'a' && it.href && !/^(#|javascript:)/i.test(it.raw) && it.raw !== '';
    if (!opened.length && !isLink) {
      await page.click(sel, { timeout: 3000 }).catch(() => {}); await sleep(650);
      if (page.url() !== startUrl) { await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {}); await sleep(1200); await page.evaluate(markMenu, false).catch(() => {}); }
      else { opened = (await page.evaluate(visibleLinks)).filter(l => !before.has(key(l))); if (opened.length) node.opens = 'click'; }
    }
    // A dropdown is the set of links that appeared, without the menu's own neighbours.
    const seen = new Set();
    node.children = opened.filter(l => { const k = key(l); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 80).map(l => ({ label: l.label, text: l.text, href: l.href, raw: l.raw, x: l.x, y: l.y, w: l.w, h: l.h }));
    if (node.children.length) {
      const u = { x: Math.min(...node.children.map(c => c.x)), y: Math.min(...node.children.map(c => c.y)), r: Math.max(...node.children.map(c => c.x + c.w)), b: Math.max(...node.children.map(c => c.y + c.h)) };
      node.box = { x: u.x, y: u.y, w: u.r - u.x, h: u.b - u.y };
      node.shot = await shoot([{ x: it.x, y: it.y, w: it.w, h: it.h, label: it.label }, Object.assign({ label: node.children.length + ' links' }, node.box)]);
      if (u.r > vp.width + 2 || u.x < -2) problems.push({ kind: 'offscreen', item: it.label, by: Math.round(Math.max(u.r - vp.width, -u.x)), shot: node.shot });
      const labels = node.children.map(c => c.label.toLowerCase()).filter(Boolean), dup = labels.filter((l, k) => labels.indexOf(l) !== k);
      if (dup.length) problems.push({ kind: 'duplicate', item: it.label, labels: [...new Set(dup)].slice(0, 6), shot: node.shot });
      const empty = node.children.filter(c => !c.label); if (empty.length) problems.push({ kind: 'empty-label', item: it.label, count: empty.length, shot: node.shot });
      const dead = node.children.filter(c => !c.href || /^(#|javascript:)/i.test(c.raw) || c.raw === ''); if (dead.length) problems.push({ kind: 'dead-child', item: it.label, labels: dead.map(c => c.label).slice(0, 8), shot: node.shot });
    } else if (!isLink && !(await (async () => { // second try with a clean start, so a slow menu is not reported
        await page.keyboard.press('Escape').catch(() => {}); await page.mouse.move(vp.width / 2, vp.height - 4).catch(() => {}); await sleep(900); await page.evaluate(markMenu, false).catch(() => {});
        const b2 = new Set((await page.evaluate(visibleLinks)).map(key)); await page.hover(sel, { timeout: 3000 }).catch(() => {}); await sleep(800);
        let o2 = (await page.evaluate(visibleLinks)).filter(l => !b2.has(key(l)));
        if (!o2.length) { await page.click(sel, { timeout: 3000 }).catch(() => {}); await sleep(900); o2 = (await page.evaluate(visibleLinks)).filter(l => !b2.has(key(l))); }
        if (o2.length) { node.opens = 'retry'; node.children = o2.slice(0, 80).map(l => ({ label: l.label, text: l.text, href: l.href, raw: l.raw, x: l.x, y: l.y, w: l.w, h: l.h })); return true; } return false; })())) problems.push({ kind: it.arrow ? 'dropdown-broken' : 'dead-item', item: it.label, rect: { x: it.x, y: it.y, w: it.w, h: it.h }, shot: await shoot([{ x: it.x, y: it.y, w: it.w, h: it.h, label: it.arrow ? 'Nothing opens' : 'Goes nowhere' }]) });
    tree.push(node);
    // Close what opened before the next item.
    await page.keyboard.press('Escape').catch(() => {}); await page.mouse.move(vp.width / 2, vp.height - 4).catch(() => {}); await sleep(350);
    if (node.opens === 'click') { const still = (await page.evaluate(visibleLinks)).filter(l => !before.has(key(l))).length; if (still) { await page.click(sel, { timeout: 2000 }).catch(() => {}); await sleep(350); } }
  }
  if (menu.items.length > 9) problems.push({ kind: 'too-many', count: menu.items.length });
  // The same label leading to different pages, anywhere in the menu.
  const all = tree.flatMap(n => [{ label: n.label, href: n.href }].concat(n.children)).filter(x => x.label && x.href);
  const byLabel = {}; for (const x of all) { const k = x.label.toLowerCase(); (byLabel[k] = byLabel[k] || new Set()).add(x.href.split('#')[0].replace(/\/$/, '')); }
  const clash = Object.entries(byLabel).filter(([, s]) => s.size > 1).map(([l, s]) => ({ label: l, hrefs: [...s].slice(0, 4) }));
  if (clash.length) problems.push({ kind: 'label-clash', items: clash.slice(0, 8) });
  return { found: true, rect: menu.rect, tree, problems };
}

async function exploreMobile(page, shoot) {
  const btn = await page.evaluate(() => {
    const vis = el => { const s = getComputedStyle(el); const r = el.getBoundingClientRect(); return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 8 && r.height > 8 && r.top < 200; };
    const cands = [...document.querySelectorAll('button,[role=button],a')].filter(vis).filter(b => {
      const t = ((b.getAttribute('aria-label') || '') + ' ' + (b.className && b.className.baseVal !== undefined ? b.className.baseVal : b.className || '') + ' ' + (b.id || '') + ' ' + (b.innerText || '')).toLowerCase();
      return /menu|burger|hamburger|nav-toggle|navbar-toggler|القائمة|toggle navigation/.test(t) && !/close|إغلاق/.test(t); });
    const b = cands[0]; if (!b) return null; b.setAttribute('data-sf-burger', '1'); const r = b.getBoundingClientRect();
    return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), label: (b.getAttribute('aria-label') || b.innerText || 'menu').trim().slice(0, 40) };
  }).catch(() => null);
  if (!btn) return { found: false, problems: [{ kind: 'no-burger' }] };
  const before = new Set((await page.evaluate(visibleLinks, true)).map(l => l.label + '|' + l.href));
  await page.click('[data-sf-burger="1"]', { timeout: 3000 }).catch(() => {}); await sleep(900);
  const opened = (await page.evaluate(visibleLinks, true)).filter(l => l.label && !before.has(l.label + '|' + l.href));
  const shot = await shoot([Object.assign({ label: 'Menu button' }, btn)]);
  const problems = [];
  if (opened.length < 3) problems.push({ kind: 'burger-broken', count: opened.length, shot });
  const small = opened.filter(l => l.h < 24 && l.label); if (small.length > 2) problems.push({ kind: 'burger-small', count: small.length, sample: small.slice(0, 4).map(l => l.label + ' (' + l.h + ' px)'), shot });
  await page.keyboard.press('Escape').catch(() => {});
  return { found: true, links: opened.slice(0, 60).map(l => ({ label: l.label, href: l.href })), shot, problems };
}

// Short signature of the menu labels on a page, to check the menu is the same everywhere.
function menuSignature() {
  const n = document.querySelector('header nav, [role=banner] nav, nav'); if (!n) return '';
  return [...n.querySelectorAll('a,button')].filter(x => { const r = x.getBoundingClientRect(); return r.width > 2 && r.height > 2 && r.top < 260; })
    .map(x => (x.innerText || '').replace(/\s+/g, ' ').trim()).filter(t => t.length > 1).slice(0, 16).join(' | ');
}
module.exports = { exploreDesktop, exploreMobile, menuSignature };
