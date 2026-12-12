'use strict';
// Run: start Spotfix with DATABASE_URL=postgres://review:review@localhost:5432/sfresp PORT=3312 ADMIN_PASSWORD=resp-test-pw-2026, run tests/responsive-seed.js, then node tests/responsive.js (SIZES, LANGS, ONLY, SHOTW to narrow it).
// Screen-size test of the AI Agents page and the HTML report on a local Spotfix (port 3312, seeded by tests/responsive-seed.js): phones, tablets and
// desktops, English and Arabic. For each screen it measures what sticks out of the screen (outside a scrolling box), the page
// scrolling sideways, controls smaller than WCAG 2.2's 24 px target size, text under 11 px, and modals that cut content.
const pw = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs');
const OUT = process.env.OUT || '/tmp/responsive', BASE = process.env.BASE || 'http://localhost:3312';
fs.mkdirSync(OUT, { recursive: true });
const SIZES = (process.env.SIZES || '360x780,390x844,768x1024,1024x768,1366x900').split(',').map(s => s.split('x').map(Number));
const LANGS = (process.env.LANGS || 'en,ar').split(',');
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const SHOTW = (process.env.SHOTW || '390,768').split(',').map(Number);

function audit(DW) {
  const W = DW || innerWidth, H = innerHeight, out = { pageOverflow: Math.max(0, document.documentElement.scrollWidth - W), offenders: [], small: 0, smallEx: [], tiny: 0, tinyEx: [] };
  const vis = el => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0'; };
  const scroller = el => { for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(s.overflowX)) return p; } return null; };
  const desc = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + ' "' + String(el.innerText || el.value || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 38) + '"';
  const sticks = el => { const r = el.getBoundingClientRect(); if (r.right <= W + 1 && r.left >= -1) return false; const sc = scroller(el); if (!sc) return true; const sr = sc.getBoundingClientRect(); return sr.right > W + 1 || sr.left < -1; };
  for (const el of document.querySelectorAll('body *')) {
    if (!vis(el) || !sticks(el)) continue;
    const p = el.parentElement; if (p && p !== document.body && vis(p) && sticks(p)) continue; // the outermost only
    const r = el.getBoundingClientRect(); out.offenders.push(desc(el) + ' [' + Math.round(r.left) + '..' + Math.round(r.right) + ' of ' + W + ']');
  }
  if (W <= 480) for (const el of document.querySelectorAll('button, a, input:not([type=hidden]), select, textarea, [role=button], [role=tab]')) {
    if (!vis(el)) continue; const r = el.getBoundingClientRect(); if (r.bottom < 0 || r.top > document.documentElement.scrollHeight) continue;
    // A link inside a sentence is exempt (WCAG 2.5.8 inline exception); so is a control hidden off-screen for screen readers.
    if (el.tagName === 'A' && el.parentElement && (el.parentElement.textContent || '').trim().length > (el.textContent || '').trim().length + 12) continue;
    if (el.tagName === 'INPUT' && /checkbox|radio/.test(el.type) && el.closest('label') && el.closest('label').getBoundingClientRect().height >= 24) continue;
    if (r.width < 24 || r.height < 24) { out.small++; if (out.smallEx.length < 6) out.smallEx.push(desc(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); }
  }
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
  while ((n = tw.nextNode())) { if (!n.textContent.trim()) continue; const el = n.parentElement; if (!el || !vis(el)) continue; const fs = parseFloat(getComputedStyle(el).fontSize); if (fs < 11) { out.tiny++; if (out.tinyEx.length < 4) out.tinyEx.push(desc(el) + ' ' + fs + 'px'); } }
  const m = document.querySelector('.mdl'); if (m) { const r = m.getBoundingClientRect(), s = getComputedStyle(m); out.modal = { w: Math.round(r.width), h: Math.round(r.height), sideways: m.scrollWidth - m.clientWidth, cut: !/(auto|scroll)/.test(s.overflowY) && m.scrollHeight > m.clientHeight + 2, offscreen: r.top < -1 || (r.bottom > H + 1 && !/(auto|scroll)/.test(getComputedStyle(m.parentElement).overflowY)) }; }
  return out;
}

(async () => {
  const b = await pw.chromium.launch();
  const report = [];
  for (const lang of LANGS) for (const [w, h] of SIZES) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, isMobile: w < 800, hasTouch: w < 800 });
    if (lang === 'ar') await ctx.addInitScript(() => { try { localStorage.setItem('__review_lang', 'ar'); } catch (e) {} });
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message));
    const r = await pg.request.post(BASE + '/__review/api/login', { data: { username: 'admin', password: 'resp-test-pw-2026' } });
    if (r.status() !== 200) throw new Error('login ' + r.status());
    const tag = lang + '-' + w;
    const shoot = async (name, full) => { if (!SHOTW.includes(w)) return; await pg.screenshot({ path: OUT + '/' + name + '-' + tag + '.png', fullPage: !!full }); };
    const shootModal = async name => { if (!SHOTW.includes(w)) return; const m = await pg.$('.mdl'); if (m) await pg.screenshot({ path: OUT + '/' + name + '-' + tag + '.png', fullPage: false }); };
    const run = async (name, fn, shot) => {
      if (ONLY && !ONLY.includes(name)) return;
      try { await fn(); await pg.waitForTimeout(700); const a = await pg.evaluate(audit, w); a.inner = await pg.evaluate(() => innerWidth); report.push(Object.assign({ screen: name, lang, w }, a)); if (shot) await shot(); }
      catch (e) { report.push({ screen: name, lang, w, error: e.message.split('\n')[0] }); }
    };
    await run('home', async () => { await pg.goto(BASE + '/__review/agents', { waitUntil: 'networkidle' }); await pg.evaluate(() => { const on = document.getElementById('sbOn'); if (on && !on.checked) { on.checked = true; on.onchange(); } }); await pg.waitForTimeout(800);
      await pg.evaluate(() => { const i = document.querySelector('#sbPersonas input[value=accountant]'); if (i && !i.checked) { i.checked = true; i.onchange(); } }); }, () => shoot('home', true));
    await run('skills', async () => { await pg.click('#sbSMgr'); await pg.waitForSelector('.mdl'); }, () => shootModal('skills'));
    await run('skill-editor', async () => { await pg.click('[data-se]'); await pg.waitForSelector('#skName'); }, () => shootModal('skill-editor'));
    await run('skill-import', async () => { await pg.evaluate(() => document.getElementById('skBack').click()); await pg.waitForSelector('#skImp'); await pg.click('#skImp'); await pg.waitForSelector('#skUrl'); }, () => shootModal('skill-import'));
    await run('role-picker', async () => { await pg.evaluate(() => document.getElementById('skIBack').click()); await pg.waitForSelector('[data-rk="cfo"]'); await pg.click('[data-rk="cfo"]'); await pg.waitForSelector('.rkS'); }, () => shootModal('role-picker'));
    await run('personas', async () => { await pg.keyboard.press('Escape'); await pg.waitForTimeout(200); await pg.click('#sbPMgr'); await pg.waitForSelector('[data-pe]'); }, () => shootModal('personas'));
    await run('persona-editor', async () => { await pg.click('[data-pe]'); await pg.waitForSelector('#peName'); }, () => shootModal('persona-editor'));
    await run('run-books', async () => { await pg.keyboard.press('Escape'); await pg.goto(BASE + '/__review/agents#run=1', { waitUntil: 'networkidle' }); await pg.waitForSelector('[data-sbt]', { timeout: 15000 }); }, () => shoot('run-books', true));
    await run('run-roles', async () => { await pg.click('[data-sbt="roles"]'); await pg.waitForTimeout(500); }, () => shoot('run-roles', true));
    await run('live', async () => { await pg.goto(BASE + '/__review/agents#run=2', { waitUntil: 'networkidle' }); await pg.waitForSelector('#live:not([hidden])', { timeout: 15000 }); await pg.waitForTimeout(1500); }, () => shoot('live', true));
    await run('report', async () => { await pg.goto(BASE + '/__review/report/demo.workdo.io/run/1', { waitUntil: 'networkidle' }); await pg.waitForTimeout(1500); }, () => shoot('report', true));
    report.filter(x => x.w === w && x.lang === lang).forEach(x => { if (errs.length) x.errors = errs.slice(0, 3); });
    await ctx.close();
  }
  await b.close();
  fs.writeFileSync(OUT + '/report.json', JSON.stringify(report, null, 1));
  for (const x of report) {
    const bad = x.error || x.pageOverflow > 0 || x.offenders.length || x.small || x.tiny || (x.modal && (x.modal.sideways > 0 || x.modal.cut || x.modal.offscreen)) || (x.errors || []).length;
    console.log((bad ? '!! ' : 'ok ') + (x.screen + ' ' + x.lang + ' ' + x.w).padEnd(24) + (x.error ? 'ERROR ' + x.error : 'inner ' + x.inner + ', sideways ' + x.pageOverflow + ', sticking out ' + x.offenders.length + ', small ' + x.small + ', tiny ' + x.tiny + (x.modal ? ', modal ' + JSON.stringify(x.modal) : '') + ((x.errors || []).length ? ', JS: ' + x.errors.join(' | ') : '')));
    for (const o of (x.offenders || []).slice(0, 4)) console.log('      out: ' + o);
    for (const o of (x.smallEx || []).slice(0, 3)) console.log('      small: ' + o);
    for (const o of (x.tinyEx || []).slice(0, 2)) console.log('      tiny: ' + o);
  }
})().catch(e => { console.error(e); process.exit(1); });
