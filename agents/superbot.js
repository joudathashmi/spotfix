'use strict';
// Super Bot: the stages that run after the website audit, with the user's own AI key.
//   capabilities -> pages -> security -> validate -> content -> judge -> personas -> doers -> verify
// Each stage reports its findings and a small checkpoint, so a run that is paused or restarted continues where it stopped.
const playwright = require('playwright');
const SK = require('./skills');
const { Findings, VIEWPORTS, normUrl, pathOf } = require('./engine');
const llm = require('./llm');
const personasLib = require('./personas');
const security = require('./security');
const { validateClaims } = require('./validate');
const judge = require('./judge');
const { runDoers } = require('./doer');
const MONTH = require('./month');
const { verifyAll } = require('./verify');

const STAGES = ['capabilities', 'pages', 'security', 'validate', 'content', 'judge', 'personas', 'doers', 'verify'];
const STAGE_NAMES = { capabilities: 'Checking the AI key', pages: 'Reading the key pages', security: 'Security, speed and privacy checks', validate: 'Checking figures against official sources', content: 'Proposing content improvements', judge: 'AI judgement (images, links, completeness)', personas: 'Persona reviews', doers: 'Persona tasks in the test environment', verify: 'Re-checking every finding' };
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 SpotfixSuperBot/1.0';
const GENERIC = /^(read more|more|learn more|view|view all|see more|details|click here|here|next|previous|back|\d+|اقرأ المزيد|المزيد|عرض الكل|التالي|السابق)$/i;

const PACKET = () => {
  const vis = el => { const r = el.getBoundingClientRect(); const st = getComputedStyle(el); return r.width > 1 && r.height > 1 && st.visibility !== 'hidden' && st.display !== 'none'; };
  const near = el => { let e = el; for (let k = 0; k < 5 && e; k++, e = e.parentElement) { const h = e.querySelector && e.querySelector('h1,h2,h3,h4'); if (h && h.innerText.trim()) return h.innerText.trim(); const t = (e.innerText || '').trim(); if (t.length > 20) return t.slice(0, 200); } return ''; };
  return {
    title: document.title, lang: document.documentElement.lang || '',
    heads: [...document.querySelectorAll('h1,h2,h3')].filter(vis).slice(0, 30).map(h => h.innerText.replace(/\s+/g, ' ').trim().slice(0, 100)).filter(Boolean),
    // Main content only: menus, headers and footers repeat on every page and are not what a content owner edits page by page.
    text: (() => { const root = document.querySelector('main, [role=main], article') || document.body; const c = root.cloneNode(true); c.querySelectorAll('nav, header, footer, script, style, noscript, [role=navigation], [aria-hidden=true]').forEach(e => e.remove()); const box = document.createElement('div'); box.style.cssText = 'position:absolute;left:-99999px;top:0;width:1200px'; box.appendChild(c); document.body.appendChild(box); const t = (c.innerText || c.textContent || ''); box.remove(); return t.replace(/\n{3,}/g, '\n\n').trim().slice(0, 9000) || (document.body.innerText || '').slice(0, 9000); })(),
    images: [...document.images].filter(vis).slice(0, 40).map(i => { const r = i.getBoundingClientRect(); return { src: i.currentSrc || i.src, alt: (i.alt || '').slice(0, 120), near: near(i), box: { x: r.left, y: r.top + scrollY, w: r.width, h: r.height } }; }),
    links: [...document.querySelectorAll('a[href]')].filter(vis).slice(0, 300).map(a => ({ text: (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80), href: a.href })).filter(l => l.text && /^https?:/.test(l.href)),
  };
};

async function run(job, audit, hooks = {}) {
  const cfg = job.config || {}, sb = cfg.superbot || {}, t0 = Date.now();
  const startUrl = normUrl(job.startUrl), origin = new URL(startUrl).origin;
  const cp = Object.assign({ stages: {}, data: {} }, cfg.checkpoint || {});
  const ai = Object.assign({}, cfg.ai || {}, { meter: (cfg.ai && cfg.ai.meter) || new llm.Meter(sb.spendCap || 0) });
  if (!(cfg.ai && cfg.ai.meter) && cp.data.spent) ai.meter.spent = cp.data.spent; // spending carries over a pause
  const stopFlag = () => (hooks.shouldStop && hooks.shouldStop()) || (hooks.shouldPause && hooks.shouldPause());
  const log = m => hooks.log && hooks.log('superbot: ' + m);
  const notes = [].concat(cp.data.notes || []);
  // Progress for the live view: the stage, the stages this run will go through (plan), AI spending, and stage details (roles at work).
  let plan = null, team = null;
  const progress = (stage, current, extra) => hooks.onProgress && hooks.onProgress(Object.assign({ phase: 'Super Bot: ' + STAGE_NAMES[stage], current: current || '', stage, stages: STAGES, plan, team, spent: +ai.meter.spent.toFixed(4), cap: ai.meter.cap }, extra || {}));
  // Super Bot findings appear in the live feed the moment they are found, like the website agents' findings.
  const liveF = () => new Findings(cfg.ignore, g => { try { hooks.onFinding && hooks.onFinding(g); } catch {} });
  // A built-in role whose skills were changed in Spotfix uses its changed list (your own skills arrive whole in the run).
  const packs = (sb.personas || []).map(id => personasLib.byId(id, sb.customPersonas)).filter(Boolean).map(p => sb.roleSkills && Array.isArray(sb.roleSkills[p.id]) ? Object.assign({}, p, { skills: sb.roleSkills[p.id] }) : p);
  // A role can review pages (questions), do tasks in the test environment, or both (the CEO does both).
  const reviewers = packs.filter(p => (p.rubric || []).length && !['none', 'tasks'].includes(p.pages) || p.kind === 'reviewer'), doers = packs.filter(p => (p.tasks || []).length || (sb.books && sb.books.on && MONTH.hasWork(p)));
  const want = { security: packs.some(p => ['security', 'cto', 'cdo'].includes(p.id)) || sb.security, validate: !!sb.validate, content: !!(sb.enrich || sb.suggest), judge: sb.judge !== false, personas: reviewers.length > 0, doers: doers.length > 0 };
  team = packs.map(p => ({ id: p.id, name: p.name, review: reviewers.includes(p), tasks: (p.tasks || []).length, skills: SK.forRole(p).map(k => k.name) }));
  plan = STAGES.filter(s => s === 'capabilities' || (s === 'pages' && (want.validate || want.content || want.judge || want.personas)) || want[s] || (s === 'verify' && sb.verify !== false));
  // Preparing the books runs at the start of the roles' work; the live view shows it as its own stage.
  if (sb.books && sb.books.on && want.doers && plan.includes('doers')) plan.splice(plan.indexOf('doers'), 0, 'books');
  const out = Object.assign({ stages: {}, personas: {}, validation: [], capabilities: null, verify: {} }, cp.data.out || {});
  const proposals = [];
  const summary = audit ? audit.summary : (cp.data.auditSummary || {});
  const packets = new Map(); // lang|path -> packet

  let browser = null;
  const getBrowser = async () => browser || (browser = await playwright.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--disable-dev-shm-usage', '--no-sandbox', '--disable-gpu', '--hide-scrollbars'] }));
  const packetFor = async (url, lang) => {
    const b = await getBrowser(), ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, ignoreHTTPSErrors: true, userAgent: UA, locale: lang === 'ar' ? 'ar-SA' : 'en-US' });
    try {
      const page = await ctx.newPage(); const resp = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => null); if (!resp || resp.status() >= 400) return null;
      await page.waitForLoadState('load', { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(1500);
      const d = await page.evaluate(PACKET); const shot = await page.screenshot({ type: 'jpeg', quality: 70 }).catch(() => null);
      const p = pathOf(url), L = (/^\/(en|ar)(\/|$)/i.exec(new URL(url).pathname) || [])[1] || d.lang.slice(0, 2) || '';
      const pk = Object.assign({ url, path: p, lang: L.toLowerCase(), shot }, d); packets.set(pk.lang + '|' + p, pk); packets.set('|' + p, pk); return pk;
    } finally { await ctx.close().catch(() => {}); }
  };
  // Post the findings of one stage and remember that the stage is done.
  async function finishStage(stage, F, extra) {
    const list = F ? F.list().map(f => Object.assign(f, { stage })) : [];
    out.stages[stage] = { done: true, findings: list.length, ms: Date.now() - stageT0, spent: +ai.meter.spent.toFixed(4) };
    if (hooks.onStage) await hooks.onStage(stage, list, { out, notes, spent: ai.meter.spent, auditSummary: audit ? undefined : summary }, extra || {});
    return list;
  }
  let stageT0 = Date.now();
  const doStage = name => !(cp.stages[name] && cp.stages[name].done);

  try {
    // ----- 1. what the key can do -----
    stageT0 = Date.now();
    if (doStage('capabilities')) {
      progress('capabilities');
      out.capabilities = sb.keyMissing || !cfg.ai ? { ok: false, error: 'the key could not be read; add it again under AI Keys' } : await llm.capabilities(ai, {}).catch(e => ({ ok: false, error: e.message }));
      if (!out.capabilities.ok) { notes.push('The AI key did not work (' + (out.capabilities.error || 'no answer') + '), so the AI stages were skipped. Security, speed, privacy and the website audit still ran.'); }
      out.skipped = [];
      if (out.capabilities.ok && !out.capabilities.vision) out.skipped.push('Picture checks (image relevance and screenshot reviews): this model cannot read images.');
      if (out.capabilities.ok && want.validate && !out.capabilities.webSearch) out.skipped.push('Web validation: this model has no web search and no search key was given.');
      await finishStage('capabilities', null);
    }
    const aiOk = !!(out.capabilities && out.capabilities.ok);
    ai.vision = !!(out.capabilities && out.capabilities.vision);

    // ----- 2. read the key pages once (text, headings, pictures, links, a screenshot) -----
    stageT0 = Date.now();
    const tested = (summary.pagesTested || []).slice(0, 400);
    const claimsBy = {}; for (const c of summary.claims || []) claimsBy[c.page] = (claimsBy[c.page] || 0) + 1;
    const menuPaths = Object.entries(summary.pageInfo || {}).filter(([, v]) => v && v.nav).map(([k]) => k);
    const key = [...new Set([pathOf(startUrl)].concat(menuPaths, tested))].slice(0, sb.pages || 10);
    const figures = Object.entries(claimsBy).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, Math.max(3, Math.round((sb.pages || 10) / 2)));
    const sector = tested.filter(p => /sector|opportunit|region|industr|قطاع|فرص/i.test(p)).slice(0, 6);
    const twin = p => { const m = /^\/(en|ar)(\/.*|$)/i.exec(p); return m ? '/' + (m[1].toLowerCase() === 'en' ? 'ar' : 'en') + (m[2] || '') : null; };
    if (aiOk && (want.content || want.judge || want.personas)) {
      progress('pages');
      const paths = [...new Set(key.concat(figures, sector))];
      for (const p of paths) { if (stopFlag()) break; progress('pages', p); await packetFor(origin + p).catch(() => null); const tw = twin(p); if (tw && (want.content || sb.arabic !== false) && tested.includes(tw)) await packetFor(origin + tw).catch(() => null); }
      for (const pk of new Set(packets.values())) { const tw = twin(pk.path); const t = tw && packets.get('|' + tw); if (t) pk.twinText = t.text; }
    }
    const uniqPk = () => [...new Set(packets.values())];
    const pkOf = list => list.map(p => packets.get('|' + p)).filter(Boolean);

    // ----- 3. security, speed and privacy (no AI needed) -----
    stageT0 = Date.now();
    if (want.security && doStage('security') && !stopFlag()) {
      progress('security'); const F = liveF();
      const add = f => F.add(Object.assign({ source: 'rules' }, f));
      const net = await security.networkChecks(await getBrowser(), [startUrl].concat(key.slice(1, 5).map(p => origin + p)), add, { stop: stopFlag }).catch(e => { notes.push('Speed and privacy checks: ' + e.message); return { cookies: [], scripts: [], forms: [], pages: [] }; });
      const sec = await security.securityChecks(startUrl, add, { cookies: net.cookies, scripts: net.scripts, forms: net.forms }).catch(e => { notes.push('Security checks: ' + e.message); return { checks: [] }; });
      out.security = { checks: sec.checks, cert: sec.cert, network: net.pages };
      await finishStage('security', F);
    }

    // ----- 4. figures and claims checked on the web, official sources first -----
    stageT0 = Date.now();
    if (aiOk && want.validate && doStage('validate') && !stopFlag()) {
      progress('validate'); const F = liveF();
      const v = await validateClaims({ ai: Object.assign({}, ai, { search: sb.search }), claims: summary.claims || [], F, stop: stopFlag, log, maxClaims: sb.maxClaims || 25, officialDomains: sb.officialDomains || [], origin, progress: c => progress('validate', c) });
      out.validation = v.results; notes.push(...v.notes);
      await finishStage('validate', F);
    }

    // ----- 5. content power-ups: enrich and suggest (proposals, never findings) -----
    stageT0 = Date.now();
    if (aiOk && want.content && doStage('content') && !stopFlag()) {
      progress('content');
      for (const pk of uniqPk().slice(0, sb.contentPages || sb.pages || 10)) {
        if (stopFlag() || !ai.meter.ok()) break; progress('content', pk.path);
        const list = await judge.contentProposals(ai, pk, sb.perPage || 6).catch(e => { notes.push('Content proposals on ' + pk.path + ': ' + e.message); return []; });
        for (const p of list) { if (p.kind === 'enrich' && !sb.enrich) continue; if (p.kind === 'suggest' && !sb.suggest) continue; proposals.push(Object.assign({ page: pk.path, url: pk.url, lang: pk.lang }, p)); }
      }
      out.proposals = proposals.length;
      await finishStage('content', null, { proposals });
    }

    // ----- 6. AI judgement: pictures fit, links go where they say, sector pages complete -----
    stageT0 = Date.now();
    if (aiOk && want.judge && doStage('judge') && !stopFlag()) {
      progress('judge'); const F = liveF();
      if (ai.vision) for (const pk of uniqPk().slice(0, 8)) { if (stopFlag() || !ai.meter.ok()) break; progress('judge', 'Pictures on ' + pk.path);
        const mm = await judge.imageRelevance(ai, pk).catch(e => { notes.push('Image relevance: ' + e.message); return []; });
        for (const m of mm) { const r = F.add({ rule: 'ai-image-relevance', scope: 'element', key: m.image.src.split('?')[0], url: pk.url, lang: pk.lang, source: 'ai', confidence: m.confidence, title: 'Picture does not fit its content: ' + m.title, detail: m.detail, evidence: { src: m.image.src, alt: m.image.alt, near: m.image.near } }); if (r.isNew) r.group.shot = pk.shot; } }
      // Links: label against the title and heading of the page it opens.
      const seen = new Set(), links = [];
      for (const pk of uniqPk()) for (const l of pk.links) { if (!l.href.startsWith(origin) || GENERIC.test(l.text) || l.text.length < 4) continue; const k = l.text.toLowerCase() + '|' + l.href.split('#')[0]; if (seen.has(k)) continue; seen.add(k); links.push(Object.assign({ page: pk.path, lang: pk.lang }, l)); if (links.length >= (sb.maxLinks || 40)) break; }
      for (const l of links) { if (stopFlag()) break; try { const r = await fetch(l.href, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(15000) }); const t = (await r.text()).slice(0, 200000); l.destTitle = ((/<title[^>]*>([^<]*)/i.exec(t) || [])[1] || '').trim().slice(0, 120); l.destHead = ((/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(t) || [])[1] || '').replace(/<[^>]+>/g, '').trim().slice(0, 120); } catch {} }
      for (let i = 0; i < links.length; i += 20) { if (stopFlag() || !ai.meter.ok()) break; progress('judge', 'Link labels'); const mm = await judge.linkLabels(ai, links.slice(i, i + 20).filter(l => l.destTitle || l.destHead)).catch(e => { notes.push('Link labels: ' + e.message); return []; });
        for (const m of mm) F.add({ rule: 'ai-link-label', scope: 'element', key: m.href.split('#')[0] + '|' + m.text.toLowerCase(), url: origin + m.page, lang: m.lang, source: 'ai', confidence: m.confidence, title: 'Link "' + m.text.slice(0, 50) + '" opens a different page than its label says', detail: m.detail + ' It opens: "' + (m.destTitle || m.destHead) + '".', evidence: { href: m.href, linkText: m.text, opens: m.destTitle, heading: m.destHead } }); }
      for (const pk of pkOf(sector)) { if (stopFlag() || !ai.meter.ok()) break; progress('judge', 'Completeness of ' + pk.path);
        const c = await judge.completeness(ai, pk, sb.framework).catch(e => { notes.push('Completeness: ' + e.message); return null; });
        if (c && c.missing.length && c.checked) { const r = F.add({ rule: 'ai-page-incomplete', scope: 'page', url: pk.url, lang: pk.lang, source: 'ai', confidence: c.confidence, severity: c.missing.length >= 4 ? 'high' : 'medium', title: 'Page is missing ' + c.missing.length + ' of ' + c.checked + ' parts of the content framework', detail: 'Missing: ' + c.missing.join('; ') + '.', evidence: { missing: c.missing, framework: sb.framework || judge.FRAMEWORK } }); if (r.isNew) r.group.shot = pk.shot; } }
      await finishStage('judge', F);
    }

    // ----- 7. reviewer personas: each role judges its pages by its own questions -----
    stageT0 = Date.now();
    if (aiOk && want.personas && doStage('personas') && !stopFlag()) {
      const F = liveF();
      for (const p of reviewers) {
        if (stopFlag() || !ai.meter.ok()) break;
        const res = out.personas[p.id] = { id: p.id, name: p.name, kind: p.kind, pages: [], score: null, verdict: '' };
        if (!(p.rubric || []).length || p.pages === 'none') { res.verdict = 'Judged by the findings that matter to this role (no page review questions).'; continue; }
        const list = p.pages === 'figures' ? pkOf(figures).concat(pkOf(key)).filter((x, i, a) => a.indexOf(x) === i).slice(0, 5) : p.pages === 'all' ? uniqPk().slice(0, 10) : pkOf(key).slice(0, 5);
        for (const pk of list) {
          if (stopFlag() || !ai.meter.ok()) break; progress('personas', p.name + ': ' + pk.path);
          const r = await personaReview(ai, p, pk, notes);
          if (!r) continue; res.pages.push({ path: pk.path, lang: pk.lang, score: r.score, verdict: r.verdict });
          // The same remark from several roles, or on several pages, becomes one finding that names every role and page.
          for (const pr of r.problems) { const key = pr.title.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim().slice(0, 70);
            const g = F.add({ rule: 'persona-review', scope: 'element', key, url: pk.url, lang: pk.lang, severity: pr.severity, source: 'persona', confidence: pr.confidence, title: pr.title, detail: pr.detail, evidence: { personas: [], questions: [], remark: pr.title, skills: [] } });
            const ev = g.group.evidence; if (!ev.personas.includes(p.id)) { ev.personas.push(p.id); ev.questions.push(p.name + ': ' + (pr.question || pr.title)); }
            if (pr.skill) { ev.skills = ev.skills || []; if (!ev.skills.includes(pr.skill)) ev.skills.push(pr.skill); }
            g.group.title = ev.personas.map(id => (reviewers.find(x => x.id === id) || {}).name || id).join(', ') + ': ' + ev.remark;
            if (!g.group.lens || g.group.lens === 'content') g.group.lens = { cto: 'perf', designer: 'visual', cdo: 'accuracy', security: 'security' }[ev.personas[0]] || 'content';
            if (g.isNew) g.group.shot = pk.shot; }
        }
        const sc = res.pages.map(x => x.score).filter(Number.isFinite); res.score = sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length * 10) / 10 : null;
        res.verdict = res.pages.length ? res.pages.slice().sort((a, b) => a.score - b.score)[0].verdict : 'Not reviewed.';
      }
      await finishStage('personas', F);
    }

    // ----- 8. doer personas: real tasks in the confirmed test environment -----
    stageT0 = Date.now();
    if (want.doers && doStage('doers') && !stopFlag()) {
      progress('doers'); const F = liveF();
      const env = sb.testEnv || null;
      const res = aiOk ? await runDoers({ browser: await getBrowser(), personas: doers, env, ai, F, stop: stopFlag, log, progress: (c, extra) => progress('doers', c, extra), books: sb.books && sb.books.on ? sb.books : null,
        frame: (buf, meta) => { if (hooks.onFrame && (!hooks.wantFrames || hooks.wantFrames())) hooks.onFrame(buf, meta); } }).catch(e => { notes.push('Persona tasks: ' + e.message); return []; })
        : doers.map(p => ({ persona: p.id, status: 'not run', why: 'The AI key did not work.' }));
      if (res.books) out.books = res.books;
      for (const r of res) { const p = doers.find(x => x.id === r.persona); out.personas[r.persona] = Object.assign({ id: r.persona, name: p ? p.name : r.persona }, out.personas[r.persona] || {}, r, { kind: 'doer', passed: (r.tasks || []).filter(t => t.check && t.check.pass).length, total: (p && p.tasks || []).length }); }
      await finishStage('doers', F);
    }

    // ----- 9. verifier: every finding is checked again before it counts -----
    stageT0 = Date.now();
    if (doStage('verify') && sb.verify !== false && !(hooks.shouldStop && hooks.shouldStop())) {
      progress('verify');
      const all = hooks.allFindings ? await hooks.allFindings() : [];
      out.verify = await verifyAll({ findings: all, browser: await getBrowser(), ai: aiOk ? ai : null, packets, packetFor: aiOk ? packetFor : null, VIEWPORTS, stop: () => hooks.shouldStop && hooks.shouldStop(), max: sb.maxVerify || 250, origin });
      const vals = Object.values(out.verify); out.verifyCounts = { confirmed: vals.filter(v => v.status === 'confirmed').length, notReproduced: vals.filter(v => v.status === 'not-reproduced').length, notRechecked: vals.filter(v => v.status === 'not-rechecked').length };
      if (hooks.onVerify) await hooks.onVerify(out.verify);
      await finishStage('verify', null);
    }
  } finally { if (browser) await browser.close().catch(() => {}); }
  const paused = hooks.shouldPause && hooks.shouldPause() && STAGES.some(s => !(out.stages[s] && out.stages[s].done) && (s === 'capabilities' || s === 'verify' || want[s]));
  return { paused, superbot: Object.assign(out, { spend: ai.meter.report(), notes: [...new Set(notes.filter(Boolean))], durationMs: Date.now() - t0, personaList: packs.map(p => ({ id: p.id, name: p.name, kind: p.kind })), want }) };
}

async function personaReview(ai, p, pk, notes) { try { return await judge.personaReview(ai, p, pk); } catch (e) { notes.push(p.name + ' review of ' + pk.path + ': ' + e.message); return null; } }

module.exports = { run, STAGES, STAGE_NAMES };
