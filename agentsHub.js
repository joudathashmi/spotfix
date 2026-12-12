'use strict';
// Spotfix Agents, server side. Administrators launch sweeps; separate agent workers (the agents/ folder, run as their own
// service with a real browser) claim them, test the website, and send back findings with screenshots. Here we keep the
// queue, store findings, compare each run with the one before, remember what people decided about a finding (filed or
// ignored), file findings to the issue board, re-check filed issues on the next run, and run sweeps on a schedule.
const crypto = require('crypto');

module.exports = function setupAgents(d) {
  const { q, inOrg, ORGS, ST, P, json, send, readJson, str, audit, notify, triageSoon, rulesSoon, setting, aiConfig, slaDays, defaultProject, code, guard, addSite } = d;
  const LENSES = ['nav', 'visual', 'content', 'links', 'seo', 'a11y', 'perf', 'security', 'business', 'accuracy'];
  const SB = require('./superbotHub')(d); // Super Bot: own AI keys, personas, proposals, review, pause and resume, extra exports
  const MAX_ATTEMPTS = 4; // how many times a run may be (re)started before it is given up as failed
  const VIEWPORTS = ['wide', 'desktop', 'laptop', 'laptop-s', 'tablet', 'mobile', 'phone-s'];
  const SEV = ['critical', 'high', 'medium', 'low'], sevOk = (s, min) => SEV.indexOf(s) >= 0 && SEV.indexOf(s) <= SEV.indexOf(min);
  const TYPE_OF = { nav: 'functional', visual: 'design', content: 'content', links: 'functional', seo: 'functional', a11y: 'design', perf: 'functional', security: 'functional', business: 'functional', accuracy: 'content' };
  let lastPoll = 0, lastWorker = '';
  // Live view, kept in memory only: the latest frame from each agent's browser and the findings as they appear.
  const LIVE = new Map(); // 'org:run' -> { slots: {n: {frame, meta, at}}, events: [], viewedAt, n }
  const liveOf = (org, id) => { const k = org + ':' + id; if (!LIVE.has(k)) LIVE.set(k, { slots: {}, events: [], viewedAt: 0, n: 0, sev: {}, made: Date.now() }); return LIVE.get(k); };
  setInterval(() => { for (const [k, v] of LIVE) if (Date.now() - v.made > 6 * 3600e3) LIVE.delete(k); }, 600e3).unref();

  async function initDb() {
    await q(`
      CREATE TABLE IF NOT EXISTS agent_runs (id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id) ON DELETE SET NULL,
        site_id INT REFERENCES sites(id) ON DELETE SET NULL, start_url TEXT NOT NULL, config JSONB NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'queued',
        progress JSONB NOT NULL DEFAULT '{}', summary JSONB, compare JSONB, error TEXT NOT NULL DEFAULT '', started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ, heartbeat TIMESTAMPTZ,
        worker TEXT NOT NULL DEFAULT '', schedule_id INT, cancel BOOLEAN NOT NULL DEFAULT FALSE);
      CREATE INDEX IF NOT EXISTS agent_runs_status ON agent_runs(status, id);
      ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS attempts INT NOT NULL DEFAULT 0;
      CREATE TABLE IF NOT EXISTS agent_findings (id SERIAL PRIMARY KEY, run_id INT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE, fp TEXT NOT NULL, rule TEXT NOT NULL, lens TEXT NOT NULL,
        severity TEXT NOT NULL, title TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', why TEXT NOT NULL DEFAULT '', fix TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL DEFAULT '', path TEXT NOT NULL DEFAULT '', viewport TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT '', selector TEXT NOT NULL DEFAULT '',
        pages JSONB NOT NULL DEFAULT '[]', viewports JSONB NOT NULL DEFAULT '[]', langs JSONB NOT NULL DEFAULT '[]', occurrences INT NOT NULL DEFAULT 1, evidence JSONB NOT NULL DEFAULT '{}',
        source TEXT NOT NULL DEFAULT 'rules', confidence REAL, shot BYTEA, state TEXT NOT NULL DEFAULT 'open', issue_id INT REFERENCES issues(id) ON DELETE SET NULL, trend TEXT NOT NULL DEFAULT 'new');
      CREATE INDEX IF NOT EXISTS agent_findings_run ON agent_findings(run_id);
      CREATE INDEX IF NOT EXISTS agent_findings_fp ON agent_findings(fp);
      CREATE TABLE IF NOT EXISTS agent_memory (site_id INT NOT NULL DEFAULT 0, fp TEXT NOT NULL, decision TEXT NOT NULL, issue_id INT REFERENCES issues(id) ON DELETE SET NULL,
        by_user INT REFERENCES users(id) ON DELETE SET NULL, at TIMESTAMPTZ NOT NULL DEFAULT now(), note TEXT NOT NULL DEFAULT '', PRIMARY KEY (site_id, fp));
      CREATE TABLE IF NOT EXISTS agent_schedules (id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id) ON DELETE SET NULL,
        site_id INT REFERENCES sites(id) ON DELETE CASCADE, start_url TEXT NOT NULL, config JSONB NOT NULL DEFAULT '{}', every_hours INT NOT NULL DEFAULT 24, next_at TIMESTAMPTZ NOT NULL,
        active BOOLEAN NOT NULL DEFAULT TRUE, last_run INT);
      ALTER TABLE agent_schedules ADD COLUMN IF NOT EXISTS secrets TEXT NOT NULL DEFAULT '';`);
    await SB.initDb();
  }

  // ----- validation of a sweep request (from the page, or from a schedule) -----
  function cleanConfig(b) {
    const arr = (v, all) => Array.isArray(v) ? [...new Set(v.filter(x => all.includes(x)))] : null;
    const c = {
      maxPages: Math.max(1, Math.min(200, parseInt(b.max_pages, 10) || 25)),
      viewports: arr(b.viewports, VIEWPORTS) || ['desktop', 'laptop', 'laptop-s', 'tablet', 'mobile'],
      browsers: ['chromium'].concat(arr(b.browsers, ['firefox', 'webkit']) || []),
      lenses: arr(b.lenses, LENSES) || LENSES.slice(),
      languages: 'auto',
      ai: b.ai === true,
      aiPages: Math.max(1, Math.min(60, parseInt(b.ai_pages, 10) || 10)),
      autoFile: ['off', 'critical', 'high', 'medium'].includes(b.auto_file) ? b.auto_file : 'off',
      include: str(b.include, 300).split(',').map(s => s.trim()).filter(Boolean).slice(0, 10),
      exclude: str(b.exclude, 300).split(',').map(s => s.trim()).filter(Boolean).slice(0, 10),
      budgetMin: Math.max(5, Math.min(180, parseInt(b.budget_min, 10) || 60)),
    };
    if (!c.viewports.length) c.viewports = ['desktop']; if (!c.lenses.length) c.lenses = LENSES.slice();
    return c;
  }
  // Any public address can be tested. If its website is not listed yet, it is added (one entry per address, as elsewhere).
  async function siteAndUrl(b, me, req) {
    const chosen = ST().SITES.get(parseInt(b.site_id, 10));
    const raw = str(b.start_url, 1000).trim() || (chosen ? chosen.url.origin + '/' : '');
    if (!raw) throw Object.assign(new Error('Enter the address to test.'), { code: 400 });
    let start; try { start = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw); } catch { throw Object.assign(new Error('That is not a valid address. Include https://'), { code: 400 }); }
    if (!/^https?:$/.test(start.protocol)) throw Object.assign(new Error('Only http and https addresses can be tested.'), { code: 400 });
    if ((guard.privateName(start.hostname) && !process.env.ALLOW_PRIVATE) || !(await guard.publicHost(start.hostname))) throw Object.assign(new Error('The website must be on a public address.'), { code: 400 });
    start.hash = '';
    let site = chosen && chosen.url.origin === start.origin ? chosen : [...ST().SITES.values()].find(x => x.url.origin === start.origin);
    let added = false;
    if (!site) { site = await addSite(start.origin, me, req); added = true; }
    return { site, url: start.href, added };
  }
  async function enqueue(siteId, url, config, userId, scheduleId, secrets) {
    return (await q('INSERT INTO agent_runs (created_by, site_id, start_url, config, schedule_id, secrets) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id', [userId, siteId, url, JSON.stringify(config), scheduleId || null, secrets || ''])).rows[0].id;
  }

  // ----- filing a finding to the issue board -----
  async function agentUser() {
    const r = (await q("SELECT id FROM users WHERE username = 'spotfix-agent'")).rows[0]; if (r) return r.id;
    return (await q(`INSERT INTO users (username, display_name, pw_hash, role, active, designation, department) VALUES ('spotfix-agent', 'Spotfix Agent', 'disabled:agent', 'tester', FALSE, 'Automated tester', 'Spotfix Agents')
      ON CONFLICT (username) DO UPDATE SET display_name = EXCLUDED.display_name RETURNING id`)).rows[0].id;
  }
  async function fileFinding(f, by, why) {
    if (f.issue_id) return f.issue_id;
    const run = (await q('SELECT id, site_id, start_url, summary FROM agent_runs WHERE id = $1', [f.run_id])).rows[0];
    const site = run && ST().SITES.get(run.site_id);
    const projId = (site && site.project_id) || await defaultProject(), due = String((await slaDays())[f.severity] || 7);
    const issueSev = f.severity; // the issue board uses the same four levels
    const pages = (f.pages || []).slice(0, 12), ev = f.evidence || {};
    const samples = ev.samples || (ev.nodes ? ev.nodes.slice(0, 5).map(n => (n.page ? n.page + ': ' : '') + n.target) : null);
    // The issue text uses the same plain words as the reports: definition, problem, full addresses, how to check.
    let plain = null; try { const X = require('./explain'); plain = X.explain(f, X.makeCtx(run)); } catch {}
    const comment = plain ? [plain.head, plain.meaning ? 'What it means: ' + plain.meaning : '', 'The problem found: ' + plain.what, plain.why ? 'Why it matters: ' + plain.why : '', plain.fix ? 'How to fix: ' + plain.fix : '', 'Who usually fixes it: ' + plain.owner,
      'Where it happens:\n' + plain.rows.slice(0, 12).map(r => '- ' + r.name + ': ' + r.url + ' (reached from: ' + r.from + ')').join('\n') + (plain.rows.length > 12 ? '\n- and ' + (plain.rows.length - 12) + ' more' : '') + (plain.target && plain.target.url ? '\n' + plain.target.label + ': ' + plain.target.url + (plain.target.status ? ' (' + plain.target.status + ')' : '') : ''),
      plain.steps.length ? 'How to check:\n' + plain.steps.map((t, i) => (i + 1) + '. ' + t).join('\n') : '', (plain.screens || plain.langs) ? 'Seen on: ' + [plain.screens, plain.langs].filter(Boolean).join(' · ') : '',
      'Technical details: ' + plain.technical + (f.selector ? ' · Element: ' + f.selector.slice(0, 300) : ''), 'Found by Spotfix Agents, run #' + f.run_id + ' (check: ' + f.rule + ')'].filter(Boolean).join('\n\n').slice(0, 4000) : [f.title, f.detail, f.why ? 'Why it matters: ' + f.why : '', f.fix ? 'How to fix: ' + f.fix : '', samples && samples.length ? 'Examples: ' + samples.slice(0, 6).map(s => typeof s === 'string' ? s : JSON.stringify(s)).join(' | ') : '',
      'Seen on ' + (f.pages || []).length + ' page' + ((f.pages || []).length === 1 ? '' : 's') + (pages.length ? ': ' + pages.join(', ') + ((f.pages || []).length > pages.length ? ', ...' : '') : '') + (f.viewports && f.viewports.length ? ' · Screens: ' + f.viewports.join(', ') : '') + (f.langs && f.langs.length ? ' · Languages: ' + f.langs.join(', ').toUpperCase() : ''),
      'Found by Spotfix Agents, run #' + f.run_id + ' (check: ' + f.rule + (f.source === 'ai' ? ', AI' + (f.confidence ? ' ' + Math.round(f.confidence * 100) + '% sure' : '') : '') + ')' + (f.ref ? '. Reference: ' + f.ref : '')].filter(Boolean).join('\n\n').slice(0, 4000);
    const uid = await agentUser(), url = f.url || (site ? site.url.origin + (f.path || '/') : '');
    const vp = { auto: true, screens: f.viewports }, tech = { screen: null, lang: str(f.lang, 20), errors: ev.message ? [{ m: str(ev.message, 300) }] : [], failed: ev.url && ev.status ? [{ u: str(ev.url, 300).split('?')[0], s: +ev.status || null, k: str(ev.type, 12) }] : [] };
    const c = await q("SELECT value FROM settings WHERE key = 'cycle'");
    const r = await q(`INSERT INTO issues (user_id, cycle, page_url, page_path, page_title, selector, element_tag, element_text, expected_text, comment, type, severity, rect, viewport, user_agent, page_lang, site_id, project_id, due_at, tech, priority)
      VALUES ($1,$2,$3,$4,$5,$6,'',$7,$8,$9,$10,$11,NULL,$12,'Spotfix Agents',$13,$14,$15, now() + ($16 || ' days')::interval, $17, $18) RETURNING id`,
      [uid, c.rows[0] ? c.rows[0].value : '', str(url, 2000), str(f.path || '/', 2000), str(plain ? plain.head : f.title, 300), str(f.selector, 2000), str(samples && samples[0] ? (typeof samples[0] === 'string' ? samples[0] : '') : '', 4000), f.fix && /^Change to:/.test(f.fix) ? str(f.fix.replace(/^Change to: "|"$/g, ''), 4000) : '',
       comment, TYPE_OF[f.lens] || 'other', issueSev, JSON.stringify(vp), str(f.lang, 10), run ? run.site_id : null, projId, due, JSON.stringify(tech), f.severity === 'critical' ? 'urgent' : f.severity === 'high' ? 'high' : 'normal']);
    const id = r.rows[0].id;
    if (f.shot) await q('INSERT INTO screenshots (issue_id, mime, width, height, data) VALUES ($1,$2,0,0,$3)', [id, 'image/jpeg', f.shot]);
    await q('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,NULL,$3,$4)', [id, by ? by.id : uid, 'new', why || ('Filed from Spotfix Agents run #' + f.run_id)]);
    await q("UPDATE agent_findings SET state = 'filed', issue_id = $1 WHERE id = $2", [id, f.id]);
    await q(`INSERT INTO agent_memory (site_id, fp, decision, issue_id, by_user) VALUES ($1,$2,'filed',$3,$4) ON CONFLICT (site_id, fp) DO UPDATE SET decision = 'filed', issue_id = EXCLUDED.issue_id, by_user = EXCLUDED.by_user, at = now()`, [run ? run.site_id || 0 : 0, f.fp, id, by ? by.id : null]);
    triageSoon(id); rulesSoon('created', id);
    return id;
  }

  // ----- after a run: compare with the run before, apply memory, re-check filed issues, file automatically -----
  async function afterRun(runId) {
    const run = (await q('SELECT * FROM agent_runs WHERE id = $1', [runId])).rows[0]; if (!run) return;
    const siteKey = run.site_id || 0;
    const prev = (await q("SELECT id, summary FROM agent_runs WHERE id < $1 AND site_id IS NOT DISTINCT FROM $2 AND start_url = $3 AND status = 'done' ORDER BY id DESC LIMIT 1", [runId, run.site_id, run.start_url])).rows[0];
    const cur = (await q('SELECT id, fp, title, severity, pages, issue_id FROM agent_findings WHERE run_id = $1', [runId])).rows;
    const mem = new Map((await q('SELECT fp, decision, issue_id FROM agent_memory WHERE site_id = $1', [siteKey])).rows.map(m => [m.fp, m]));
    const curFps = new Set(cur.map(f => f.fp)), tested = new Set(((run.summary || {}).pagesTested) || []);
    const cmp = { prevRun: prev ? prev.id : null, new: 0, recurring: 0, fixed: [] };
    let prevFps = new Set();
    if (prev) {
      const pf = (await q('SELECT fp, title, severity, rule, lens, pages, viewports, issue_id FROM agent_findings WHERE run_id = $1', [prev.id])).rows; prevFps = new Set(pf.map(f => f.fp));
      // A finding from the last run that is gone now counts as fixed, if this run looked at one of the pages it was on.
      // Only when this run used the same agent, the same screen and one of the same pages; otherwise it simply was not looked at.
      const lensesNow = new Set(((run.summary || {}).lenses) || (run.config || {}).lenses || []), screensNow = new Set(((run.summary || {}).viewports) || []);
      for (const f of pf) if (!curFps.has(f.fp) && lensesNow.has(f.lens) && (!(f.viewports || []).length || (f.viewports || []).some(v => screensNow.has(v))) && ((f.pages || []).length === 0 || (f.pages || []).some(p => tested.has(p)))) cmp.fixed.push({ fp: f.fp, title: f.title, severity: f.severity, rule: f.rule, issue_id: f.issue_id || (mem.get(f.fp) || {}).issue_id || null });
    }
    for (const f of cur) {
      const trend = prevFps.has(f.fp) ? 'recurring' : 'new'; cmp[trend]++;
      const m = mem.get(f.fp);
      if (m && m.decision === 'ignored') await q("UPDATE agent_findings SET trend = $1, state = 'ignored' WHERE id = $2", [trend, f.id]);
      else if (m && m.decision === 'filed' && m.issue_id) {
        await q("UPDATE agent_findings SET trend = $1, state = 'filed', issue_id = $2 WHERE id = $3", [trend, m.issue_id, f.id]);
        // Still there: if the developers marked it fixed, the agent's retest fails and the issue opens again.
        const iss = (await q('SELECT status, assignee_id FROM issues WHERE id = $1', [m.issue_id])).rows[0];
        if (iss && iss.status === 'fixed') {
          await q("UPDATE issues SET status = 'confirmed' WHERE id = $1", [m.issue_id]);
          await q("INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1, NULL, 'fixed', 'confirmed', $2)", [m.issue_id, 'Retest failed: Spotfix Agents still found this in run #' + runId]);
          await q('INSERT INTO issue_comments (issue_id, user_id, body) VALUES ($1, NULL, $2)', [m.issue_id, 'Spotfix Agents re-checked in run #' + runId + ' and still found this problem, so the issue is open again.']);
          if (iss.assignee_id) await notify(iss.assignee_id, m.issue_id, 'retest', code(m.issue_id) + ' failed the agents\' retest and is open again.');
          rulesSoon('status', m.issue_id);
        }
      } else await q('UPDATE agent_findings SET trend = $1 WHERE id = $2', [trend, f.id]);
    }
    // Gone now: an issue the developers marked fixed passes its retest.
    for (const g of cmp.fixed) {
      if (!g.issue_id) continue;
      const iss = (await q('SELECT status, user_id, assignee_id FROM issues WHERE id = $1', [g.issue_id])).rows[0]; if (!iss) continue;
      if (iss.status === 'fixed') {
        await q("UPDATE issues SET status = 'retest_passed' WHERE id = $1", [g.issue_id]);
        await q("INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1, NULL, 'fixed', 'retest_passed', $2)", [g.issue_id, 'Retest passed: Spotfix Agents no longer found this in run #' + runId]);
        if (iss.assignee_id) await notify(iss.assignee_id, g.issue_id, 'retest', code(g.issue_id) + ' passed the agents\' retest.');
        rulesSoon('status', g.issue_id); g.verified = true;
      } else if (!['retest_passed', 'rejected', 'duplicate'].includes(iss.status)) {
        await q('INSERT INTO issue_comments (issue_id, user_id, body) VALUES ($1, NULL, $2)', [g.issue_id, 'Spotfix Agents no longer found this problem in run #' + runId + '. It may already be fixed; mark it Fixed to have the next run confirm it.']);
      }
    }
    await q('UPDATE agent_runs SET compare = $1 WHERE id = $2', [JSON.stringify(cmp), runId]);
    // Automatic filing at or above the chosen severity.
    const auto = (run.config || {}).autoFile || 'off'; let filed = 0;
    if (auto !== 'off') {
      const open = (await q("SELECT * FROM agent_findings WHERE run_id = $1 AND state = 'open' ORDER BY id", [runId])).rows;
      for (const f of open) if (sevOk(f.severity, auto) && (f.source !== 'ai' || (f.confidence || 0) >= 0.75)) { await fileFinding(f, null, 'Filed automatically by Spotfix Agents, run #' + runId); filed++; }
    }
    const s = run.summary || {}, counts = s.counts || {};
    if (run.created_by) await notify(run.created_by, null, 'agent', 'Agents finished run #' + runId + ': ' + (counts.critical || 0) + ' critical, ' + (counts.high || 0) + ' high, ' + (counts.medium || 0) + ' medium' + (cmp.fixed.length ? ', ' + cmp.fixed.length + ' fixed since last run' : '') + (filed ? ', ' + filed + ' filed to the board' : '') + '.', P + '/agents#run=' + runId);
  }

  // ----- the worker API (token protected) -----
  const TOKEN = () => process.env.AGENT_TOKEN || '';
  function authorized(req) {
    const t = TOKEN(); if (t.length < 24) return false;
    const got = String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''); const a = Buffer.from(got), b = Buffer.from(t);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  async function worker(req, res, u) {
    if (!TOKEN()) return json(res, 503, { error: 'Agents are not set up on this server (AGENT_TOKEN is missing).' });
    if (!authorized(req)) return json(res, 401, { error: 'Not allowed.' });
    if (req.method !== 'POST') return json(res, 405, { error: 'Use POST.' });
    const p = u.pathname.slice((P + '/agentapi').length);
    const b = await readJson(req, 40e6);
    if (p === '/claim') {
      lastPoll = Date.now(); lastWorker = str(b.worker, 80);
      for (const o of ORGS.values()) {
        if (!o.active) continue;
        const job = await inOrg(o.id, async () => {
          const r = (await q(`UPDATE agent_runs SET status = 'running', started_at = now(), heartbeat = now(), worker = $1, attempts = attempts + 1 WHERE id = (SELECT id FROM agent_runs WHERE status = 'queued' ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`, [lastWorker])).rows[0];
          if (!r) return null;
          const cfg = r.config || {}, ai = cfg.ai ? await aiConfig() : null;
          const ignore = (await q("SELECT fp FROM agent_memory WHERE site_id = $1 AND decision = 'ignored'", [r.site_id || 0])).rows.map(x => x.fp);
          const conf = Object.assign({}, cfg, { ai: ai ? { provider: ai.provider, base: ai.base, model: ai.model, key: ai.key } : null, ignore });
          return { org: o.id, id: r.id, startUrl: r.start_url, config: await SB.jobConfig(r, conf) };
        });
        if (job) return json(res, 200, { job });
      }
      return json(res, 200, { job: null });
    }
    const m = /^\/runs\/(\d+)\/(\d+)\/(progress|findings|finish|frame|event|relinquish|checkpoint|proposals|state|verify)$/.exec(p); if (!m) return json(res, 404, { error: 'Not found.' });
    const org = ORGS.get(+m[1]); if (!org) return json(res, 404, { error: 'Not found.' });
    return inOrg(org.id, async () => {
      const id = +m[2], run = (await q('SELECT id, status, cancel, pause FROM agent_runs WHERE id = $1', [id])).rows[0];
      if (!run) return json(res, 404, { error: 'Not found.' });
      if (['checkpoint', 'proposals', 'state', 'verify'].includes(m[3])) return json(res, 200, await SB.worker(m[3], id, b));
      if (m[3] === 'frame' || m[3] === 'event') {
        const L = liveOf(org.id, id), watch = Date.now() - L.viewedAt < 25000;
        if (m[3] === 'frame') { const slot = Math.max(0, Math.min(7, parseInt(b.meta && b.meta.slot, 10) || 0)); if (typeof b.frame === 'string' && b.frame.length < 3e6) L.slots[slot] = { frame: Buffer.from(b.frame, 'base64'), meta: b.meta || {}, at: Date.now() }; }
        else { const f = b.finding || {}, sv = SEV.includes(f.severity) ? f.severity : 'medium'; L.sev[sv] = (L.sev[sv] || 0) + 1; L.events.unshift({ n: ++L.n, at: Date.now(), title: str(f.title, 300), severity: sv, lens: str(f.lens, 20), rule: str(f.rule, 60), viewport: str(f.viewport, 20), lang: str(f.lang, 5), path: str(f.path, 300), source: f.source === 'ai' ? 'ai' : 'rules', shot: typeof f.shot === 'string' && f.shot.length < 3e6 ? Buffer.from(f.shot, 'base64') : null }); L.events.length = Math.min(L.events.length, 120); }
        return json(res, 200, { ok: true, watch });
      }
      if (m[3] === 'progress') { lastPoll = Date.now();
        if (b.progress && b.progress.heartbeat) await q("UPDATE agent_runs SET heartbeat = now() WHERE id = $1 AND status = 'running'", [id]);
        else await q("UPDATE agent_runs SET heartbeat = now(), progress = $1 WHERE id = $2 AND status = 'running'", [JSON.stringify(b.progress || {}), id]); return json(res, 200, { cancel: run.cancel || run.status !== 'running', pause: !!run.pause, watch: Date.now() - liveOf(org.id, id).viewedAt < 25000 }); }
      if (m[3] === 'findings') {
        const list = Array.isArray(b.findings) ? b.findings.slice(0, 50) : [];
        const stage = str(b.stage, 30) || 'audit';
        if (b.reset) await q('DELETE FROM agent_findings WHERE run_id = $1 AND stage = $2', [id, stage]);
        for (const f of list) {
          const shot = typeof f.shot === 'string' && f.shot.length < 4e6 ? Buffer.from(f.shot, 'base64') : null;
          await q(`INSERT INTO agent_findings (run_id, fp, rule, lens, severity, title, detail, why, fix, ref, url, path, viewport, lang, selector, pages, viewports, langs, occurrences, evidence, source, confidence, shot, state, stage)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25)`,
            [id, str(f.fp, 40), str(f.rule, 80), LENSES.includes(f.lens) ? f.lens : 'visual', SEV.includes(f.severity) ? f.severity : 'medium', str(f.title, 400) || 'Finding', str(f.detail, 3000), str(f.why, 1000), str(f.fix, 2000), str(f.ref, 600),
             str(f.url, 2000), str(f.path, 1000), str(f.viewport, 40), str(f.lang, 10), str(f.selector, 2000), JSON.stringify((f.pages || []).slice(0, 300).map(x => str(x, 400))), JSON.stringify((f.viewports || []).slice(0, 6)), JSON.stringify((f.langs || []).slice(0, 4)),
             Math.min(+f.occurrences || 1, 1e6), JSON.stringify(f.evidence || {}).length < 60000 ? JSON.stringify(f.evidence || {}) : '{"note":"too large"}', ['ai', 'persona'].includes(f.source) ? f.source : 'rules', Number.isFinite(+f.confidence) && f.confidence !== null ? +f.confidence : null, shot, f.ignored ? 'ignored' : 'open', stage]);
        }
        await q('UPDATE agent_runs SET heartbeat = now() WHERE id = $1', [id]);
        return json(res, 200, { ok: true, saved: list.length });
      }
      if (m[3] === 'relinquish') {
        // The worker is shutting down (redeploy, restart) and is handing the run back. Re-queue it so
        // another worker runs it again right away, rather than waiting for the stall watchdog.
        const a = (await q('SELECT attempts, cancel FROM agent_runs WHERE id = $1', [id])).rows[0] || {};
        if (run.cancel) await q("UPDATE agent_runs SET status = 'cancelled', finished_at = now() WHERE id = $1 AND status = 'running'", [id]);
        else if ((a.attempts || 0) < MAX_ATTEMPTS) await q("UPDATE agent_runs SET status = 'queued', worker = '', started_at = NULL, heartbeat = NULL, progress = '{}', error = 'The agent restarted; the run was automatically re-queued.' WHERE id = $1 AND status = 'running'", [id]);
        else await q("UPDATE agent_runs SET status = 'failed', error = 'The agent stopped after several attempts.', finished_at = now() WHERE id = $1 AND status = 'running'", [id]);
        return json(res, 200, { ok: true });
      }
      // finish
      if (b.paused && !b.error && !run.cancel) {
        await q("UPDATE agent_runs SET status = 'paused', summary = $1, heartbeat = now() WHERE id = $2", [JSON.stringify(b.summary || null), id]);
        const cr = (await q('SELECT created_by FROM agent_runs WHERE id = $1', [id])).rows[0]; if (cr && cr.created_by) await notify(cr.created_by, null, 'agent', 'Run #' + id + ' is paused. Resume it to continue from the last finished stage.', P + '/agents#run=' + id);
        return json(res, 200, { ok: true });
      }
      const status = b.error ? 'failed' : run.cancel ? 'cancelled' : 'done';
      await q('UPDATE agent_runs SET status = $1, finished_at = now(), summary = $2, error = $3, heartbeat = now() WHERE id = $4', [status, JSON.stringify(b.summary || null), str(b.error, 1000), id]);
      if (status !== 'failed') await afterRun(id).catch(e => console.error('agents after-run', e.message));
      else { const cr = (await q('SELECT created_by FROM agent_runs WHERE id = $1', [id])).rows[0]; if (cr && cr.created_by) await notify(cr.created_by, null, 'agent', 'Agents could not finish run #' + id + ': ' + str(b.error, 200), P + '/agents#run=' + id); }
      return json(res, 200, { ok: true });
    });
  }

  // ----- background: stalled runs and schedules (every minute, every organization) -----
  async function tick() {
    // A run whose worker went silent (crash, redeploy, restart): put it back in the queue so another
    // worker picks it up and runs it again, instead of losing the work. Give up only after MAX_ATTEMPTS.
    await q("UPDATE agent_runs SET status = 'queued', worker = '', started_at = NULL, heartbeat = NULL, progress = '{}', error = 'The agent restarted; the run was automatically re-queued.' WHERE status = 'running' AND attempts < " + MAX_ATTEMPTS + " AND heartbeat < now() - interval '4 minutes'");
    await q("UPDATE agent_runs SET status = 'failed', error = 'The agent stopped responding after several attempts.', finished_at = now() WHERE status = 'running' AND attempts >= " + MAX_ATTEMPTS + " AND heartbeat < now() - interval '4 minutes'");
    const due = (await q('SELECT * FROM agent_schedules WHERE active AND next_at <= now() ORDER BY id LIMIT 5')).rows;
    for (const s of due) {
      const busy = (await q("SELECT 1 FROM agent_runs WHERE schedule_id = $1 AND status IN ('queued','running')", [s.id])).rows[0];
      await q("UPDATE agent_schedules SET next_at = now() + (every_hours || ' hours')::interval WHERE id = $1", [s.id]);
      if (busy || !ST().SITES.get(s.site_id)) continue;
      const id = await enqueue(s.site_id, s.start_url, s.config, s.created_by, s.id, s.secrets);
      await q('UPDATE agent_schedules SET last_run = $1 WHERE id = $2', [id, s.id]);
    }
  }

  // ----- administrator API: /api/admin/agents/... -----
  const RUN_COLS = `r.id, r.created_at, r.site_id, r.start_url, r.config, r.status, r.progress, r.summary, r.compare, r.error, r.started_at, r.finished_at, r.schedule_id, r.cancel, r.pause, (r.checkpoint->'stages') AS stages_done,
    (SELECT display_name FROM users WHERE id = r.created_by) AS by_name, (SELECT name FROM sites WHERE id = r.site_id) AS site_name,
    (SELECT json_object_agg(severity, n) FROM (SELECT severity, count(*)::int AS n FROM agent_findings WHERE run_id = r.id AND state <> 'ignored' GROUP BY severity) x) AS live_counts,
    (SELECT count(*)::int FROM agent_findings WHERE run_id = r.id AND state = 'filed') AS filed,
    (SELECT count(*)::int FROM agent_proposals WHERE run_id = r.id) AS proposals,
    (SELECT json_object_agg(review, n) FROM (SELECT review, count(*)::int AS n FROM agent_findings WHERE run_id = r.id AND state <> 'ignored' GROUP BY review) y) AS reviews`;
  const F_COLS = `f.id, f.run_id, f.fp, f.rule, f.lens, f.severity, f.title, f.detail, f.why, f.fix, f.ref, f.url, f.path, f.viewport, f.lang, f.selector, f.pages, f.viewports, f.langs, f.occurrences, f.evidence, f.source, f.confidence,
    (f.shot IS NOT NULL) AS has_shot, f.state, f.issue_id, f.trend, (SELECT status FROM issues WHERE id = f.issue_id) AS issue_status,
    f.stage, f.verify, f.review, f.reviewed_at, f.review_note, (SELECT display_name FROM users WHERE id = f.reviewed_by) AS reviewed_name`;
  async function admin(req, res, u, ap, me, m) {
    let mt;
    const handled = await SB.admin(req, res, u, ap, me, m); if (handled !== false) return handled;
    if (ap === '/agents' && m === 'GET') {
      const runs = (await q(`SELECT ${RUN_COLS} FROM agent_runs r ORDER BY r.id DESC LIMIT 60`)).rows;
      const schedules = (await q(`SELECT s.*, (SELECT name FROM sites WHERE id = s.site_id) AS site_name FROM agent_schedules s ORDER BY s.id`)).rows;
      const sites = [...ST().SITES.values()].map(s => ({ id: s.id, name: s.name, origin: s.url.origin }));
      const keys = (await q('SELECT id, name, provider, model, key_hint, last_check FROM agent_keys ORDER BY id')).rows;
      return json(res, 200, { runs, schedules, sites, keys, worker: { online: Date.now() - lastPoll < 90e3, lastSeen: lastPoll ? new Date(lastPoll).toISOString() : null, name: lastWorker, configured: !!TOKEN() }, aiReady: !!(await aiConfig()) });
    }
    if (ap === '/agents/runs' && m === 'POST') {
      const b = await readJson(req); const { site, url, added } = await siteAndUrl(b, me, req); const cfg = cleanConfig(b);
      if (cfg.ai && !(await aiConfig())) cfg.ai = false;
      const sbc = await SB.cleanSuperbot(b); if (sbc.config) { cfg.superbot = sbc.config; cfg.ai = true; }
      const id = await enqueue(site.id, url, cfg, me.id, null, sbc.secrets);
      let schedule = null;
      const every = { daily: 24, weekly: 168, twice: 12 }[b.repeat];
      if (every) schedule = (await q("INSERT INTO agent_schedules (created_by, site_id, start_url, config, every_hours, next_at, last_run, secrets) VALUES ($1,$2,$3,$4,$5, now() + ($5 || ' hours')::interval, $6, $7) RETURNING id", [me.id, site.id, url, JSON.stringify(cfg), every, id, sbc.secrets || ''])).rows[0].id;
      await q('UPDATE agent_runs SET schedule_id = $1 WHERE id = $2', [schedule, id]);
      audit(req, me, 'agents_run', 'Run #' + id, url + ' · ' + cfg.maxPages + ' pages · ' + cfg.viewports.join(',') + ' · ' + cfg.lenses.join(',') + (cfg.superbot ? ' · Super Bot: ' + (cfg.superbot.personas.join(',') || 'no personas') + ', cap $' + cfg.superbot.spendCap : '') + (schedule ? ' · repeats every ' + every + ' h' : ''));
      return json(res, 200, { id, schedule, site_id: site.id, site_added: added, site_name: site.name });
    }
    if ((mt = /^\/agents\/runs\/(\d+)$/.exec(ap)) && m === 'GET') {
      const run = (await q(`SELECT ${RUN_COLS} FROM agent_runs r WHERE r.id = $1`, [+mt[1]])).rows[0]; if (!run) return json(res, 404, { error: 'Run not found.' });
      const findings = (await q(`SELECT ${F_COLS} FROM agent_findings f WHERE f.run_id = $1 ORDER BY array_position(ARRAY['critical','high','medium','low'], f.severity), jsonb_array_length(f.pages) DESC, f.id`, [run.id])).rows;
      // ?ui=ar reads the run in Arabic: the agents' findings in Arabic words (explain-ar.js), with English kept where no Arabic is known.
      const ui = u.searchParams.get('ui') === 'ar' ? 'ar' : '';
      // Plain words for every finding (full addresses, how to reach the page, what it means), noise set apart, and the verdict.
      let health = null; try { const X = require('./explain').prepare(run, findings, { state: 'all' }, ui); health = X.health; } catch (e) { console.error('explain', e.message); }
      let checklist = null; try { const AR = ui ? require('./explain-ar') : null; checklist = require('./agents/checklist').evaluate((AR ? findings.map(f => Object.assign({}, f, { title: AR.title(f) || f.title })) : findings).filter(f => !f.noise), ((run.summary || {}).lenses) || (run.config || {}).lenses); } catch {}
      let personas = []; try { personas = SB.personaSummary(run, findings); } catch (e) { console.error('personas', e.message); }
      if (run.config && run.config.superbot) run.config = Object.assign({}, run.config, { superbot: Object.assign({}, run.config.superbot, { customPersonas: undefined }) });
      return json(res, 200, { run, checklist, health, personas, findings: findings.map(f => Object.assign(f, { issue_code: f.issue_id ? code(f.issue_id) : null })) });
    }
    if ((mt = /^\/agents\/runs\/(\d+)\/live$/.exec(ap)) && m === 'GET') {
      const id = +mt[1], run = (await q('SELECT status, progress, started_at FROM agent_runs WHERE id = $1', [id])).rows[0]; if (!run) return json(res, 404, { error: 'Run not found.' });
      const L = liveOf(d.orgNow ? d.orgNow() : 1, id); L.viewedAt = Date.now();
      return json(res, 200, { status: run.status, progress: run.progress, started_at: run.started_at, worker: { online: Date.now() - lastPoll < 90e3, name: lastWorker }, found: L.n, sev: L.sev,
        slots: Object.entries(L.slots).map(([k, v]) => ({ slot: +k, at: v.at, meta: v.meta })).sort((a, b) => a.slot - b.slot),
        events: L.events.slice(0, 60).map(e => ({ n: e.n, at: e.at, title: (u.searchParams.get('ui') === 'ar' && require('./explain-ar').title(e)) || e.title, severity: e.severity, lens: e.lens, rule: e.rule, viewport: e.viewport, lang: e.lang, path: e.path, source: e.source, has_shot: !!e.shot })) });
    }
    if ((mt = /^\/agents\/runs\/(\d+)\/live\/(frame|shot)\/(\d+)$/.exec(ap)) && m === 'GET') {
      const L = liveOf(d.orgNow ? d.orgNow() : 1, +mt[1]), k = +mt[3];
      const buf = mt[2] === 'frame' ? (L.slots[k] || {}).frame : (L.events.find(e => e.n === k) || {}).shot;
      if (!buf) return json(res, 404, { error: 'Not available.' });
      return send(res, 200, buf, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' });
    }
    // Word report, PowerPoint deck or Excel list of a run, to share with developers without filing issues.
    // Independent QA audit workbook (enterprise audit structure), compared with the previous finished run of the same website.
    if ((mt = /^\/agents\/runs\/(\d+)\/export\/audit$/.exec(ap)) && m === 'GET') {
      const run = (await q('SELECT * FROM agent_runs WHERE id = $1', [+mt[1]])).rows[0]; if (!run) return json(res, 404, { error: 'Run not found.' });
      if (run.status !== 'done') return json(res, 400, { error: 'The audit is ready when the run has finished.' });
      const fs_ = (await q(`SELECT f.*, CASE WHEN f.issue_id IS NOT NULL THEN 'ISS-' || lpad(f.issue_id::text, 4, '0') END AS issue_code FROM agent_findings f WHERE f.run_id = $1 ORDER BY f.id`, [run.id])).rows;
      const A = require('./auditReport'); let prev = null;
      const ui = u.searchParams.get('ui') === 'ar' ? 'ar' : ''; // the language the report is written in (?lang= is a site-language filter)
      const pr = (await q(`SELECT * FROM agent_runs WHERE status = 'done' AND id < $1 AND start_url = $2 ORDER BY id DESC LIMIT 1`, [run.id, run.start_url])).rows[0];
      if (pr) { const pf = (await q('SELECT id, run_id, fp, rule, lens, severity, title, detail, pages, viewports, langs, selector, evidence, state, occurrences FROM agent_findings WHERE run_id = $1', [pr.id])).rows; const groups = A.defectIndex(pr, pf, ui); prev = { run: pr, groups, groupIds: groups.map(g => g.id), findings: pf }; }
      const buf = await A.toAuditXlsx(run, fs_, prev, ui);
      let h = 'site'; try { h = new URL(run.start_url).host.replace(/[^a-z0-9.-]/gi, ''); } catch {}
      audit(req, me, 'agents_export', 'Run #' + run.id, 'audit workbook, ' + fs_.length + ' findings' + (ui ? ', Arabic' : ''));
      return send(res, 200, Buffer.from(buf), { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': 'attachment; filename="Independent QA Audit ' + h + ' Run ' + run.id + (ui ? ' Arabic' : '') + '.xlsx"', 'cache-control': 'no-store' });
    }
    if ((mt = /^\/agents\/runs\/(\d+)\/export\/(docx|pptx|xlsx)$/.exec(ap)) && m === 'GET') {
      const run = (await q('SELECT * FROM agent_runs WHERE id = $1', [+mt[1]])).rows[0]; if (!run) return json(res, 404, { error: 'Run not found.' });
      if (run.status !== 'done') return json(res, 400, { error: 'The report is ready when the run has finished.' });
      // A section of the run can be exported on its own: the same filters as the run screen (area, severity, state, trend, screen, language, search).
      const sp = u.searchParams, all = sp.get('all') === '1', LENS_OK = LENSES;
      const filter = { lens: LENS_OK.includes(sp.get('lens')) ? sp.get('lens') : '', sev: SEV.includes(sp.get('sev')) ? sp.get('sev') : '', state: all ? 'all' : (['open', 'filed', 'ignored', 'all'].includes(sp.get('state')) ? sp.get('state') : ''),
        trend: ['new', 'recurring'].includes(sp.get('trend')) ? sp.get('trend') : '', vp: str(sp.get('vp') || '', 40), lang: str(sp.get('lang') || '', 5), q: str(sp.get('q') || '', 100) };
      if (filter.state === 'open') filter.state = ''; // "to review" on screen means everything not ignored in a report
      let fs_ = (await q(`SELECT f.*, CASE WHEN f.issue_id IS NOT NULL THEN 'ISS-' || lpad(f.issue_id::text, 4, '0') END AS issue_code FROM agent_findings f WHERE f.run_id = $1 ORDER BY f.id`, [run.id])).rows;
      // Super Bot sections: one role's report, only approved findings, or only what the re-check confirmed.
      const persona = str(sp.get('persona') || '', 40), review = sp.get('review'), verified = sp.get('verified') === '1';
      if (persona) { const PL = require('./agents/personas'), pk = PL.byId(persona, ((run.config || {}).superbot || {}).customPersonas); if (pk) { fs_ = fs_.filter(f => PL.personasFor(f, [pk]).includes(pk.id)); filter.persona = pk.name; } }
      if (review === 'approved') { fs_ = fs_.filter(f => f.review === 'approved'); filter.review = 'approved'; }
      if (verified) { fs_ = fs_.filter(f => !f.verify || f.verify.status === 'confirmed'); filter.verified = true; }
      const R = require('./agentsReport'), kind = mt[2];
      const extra = { proposals: (await q('SELECT p.*, (SELECT display_name FROM users WHERE id = p.decided_by) AS decided_name FROM agent_proposals p WHERE run_id = $1 ORDER BY page, id', [run.id])).rows };
      const ui = sp.get('ui') === 'ar' ? 'ar' : ''; // the language the report is written in (?lang= is a site-language filter)
      const buf = kind === 'docx' ? await R.toDocx(run, fs_, filter, extra, ui) : kind === 'pptx' ? await R.toPptx(run, fs_, filter, extra, ui) : await R.toXlsx(run, fs_, filter, extra, ui);
      let h = 'site'; try { h = new URL(run.start_url).host.replace(/[^a-z0-9.-]/gi, ''); } catch {}
      const sec = require('./explain').describeFilter(filter).replace(/[^A-Za-z0-9 ,.-]+/g, ' ').replace(/,/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
      const name = 'Spotfix Test Report ' + h + ' Run ' + run.id + (sec ? ' ' + sec : '') + (ui ? ' Arabic' : '') + '.' + kind;
      const types = { docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
      audit(req, me, 'agents_export', 'Run #' + run.id, kind + ', ' + fs_.length + ' findings' + (sec ? ', section: ' + sec : '') + (ui ? ', Arabic' : ''));
      return send(res, 200, Buffer.from(buf), { 'content-type': types[kind], 'content-disposition': 'attachment; filename="' + name + '"', 'cache-control': 'no-store' });
    }
    if ((mt = /^\/agents\/runs\/(\d+)\/cancel$/.exec(ap)) && m === 'POST') {
      await q("UPDATE agent_runs SET cancel = TRUE WHERE id = $1", [+mt[1]]);
      await q("UPDATE agent_runs SET status = 'cancelled', finished_at = now() WHERE id = $1 AND status = 'queued'", [+mt[1]]);
      audit(req, me, 'agents_cancel', 'Run #' + mt[1], ''); return json(res, 200, { ok: true });
    }
    if ((mt = /^\/agents\/runs\/(\d+)$/.exec(ap)) && m === 'DELETE') {
      const r = (await q("DELETE FROM agent_runs WHERE id = $1 AND status NOT IN ('running') RETURNING id", [+mt[1]])).rows[0];
      if (!r) return json(res, 400, { error: 'Stop the run before deleting it.' });
      audit(req, me, 'agents_delete', 'Run #' + mt[1], ''); return json(res, 200, { ok: true });
    }
    if ((mt = /^\/agents\/runs\/(\d+)\/file$/.exec(ap)) && m === 'POST') {
      const b = await readJson(req), min = SEV.includes(b.min_severity) ? b.min_severity : 'high';
      const open = (await q("SELECT * FROM agent_findings WHERE run_id = $1 AND state = 'open' ORDER BY id", [+mt[1]])).rows.filter(f => sevOk(f.severity, min));
      const ids = []; for (const f of open) ids.push(await fileFinding(f, me, 'Filed by ' + me.display_name + ' from Spotfix Agents run #' + f.run_id));
      audit(req, me, 'agents_file', 'Run #' + mt[1], ids.length + ' issues at ' + min + ' and above'); return json(res, 200, { filed: ids.length, codes: ids.map(code) });
    }
    if ((mt = /^\/agents\/shot\/(\d+)$/.exec(ap)) && m === 'GET') {
      const r = (await q('SELECT shot FROM agent_findings WHERE id = $1', [+mt[1]])).rows[0];
      if (!r || !r.shot) return json(res, 404, { error: 'No screenshot.' });
      return send(res, 200, r.shot, { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' });
    }
    if ((mt = /^\/agents\/findings\/(\d+)\/(file|ignore|reopen)$/.exec(ap)) && m === 'POST') {
      const f = (await q('SELECT f.*, r.site_id FROM agent_findings f JOIN agent_runs r ON r.id = f.run_id WHERE f.id = $1', [+mt[1]])).rows[0]; if (!f) return json(res, 404, { error: 'Finding not found.' });
      if (mt[2] === 'file') { const id = await fileFinding(f, me, 'Filed by ' + me.display_name + ' from Spotfix Agents run #' + f.run_id); audit(req, me, 'agents_file', code(id), f.title); return json(res, 200, { issue_id: id, code: code(id) }); }
      if (mt[2] === 'ignore') {
        const b = await readJson(req), note = str(b.note, 300);
        await q("UPDATE agent_findings SET state = 'ignored' WHERE fp = $1 AND run_id IN (SELECT id FROM agent_runs WHERE site_id IS NOT DISTINCT FROM $2) AND state = 'open'", [f.fp, f.site_id]);
        await q("INSERT INTO agent_memory (site_id, fp, decision, by_user, note) VALUES ($1,$2,'ignored',$3,$4) ON CONFLICT (site_id, fp) DO UPDATE SET decision = 'ignored', issue_id = NULL, by_user = EXCLUDED.by_user, note = EXCLUDED.note, at = now()", [f.site_id || 0, f.fp, me.id, note]);
        audit(req, me, 'agents_ignore', 'Run #' + f.run_id, f.title + (note ? ' · ' + note : '')); return json(res, 200, { ok: true });
      }
      await q("UPDATE agent_findings SET state = 'open' WHERE id = $1 AND state = 'ignored'", [f.id]);
      await q("DELETE FROM agent_memory WHERE site_id = $1 AND fp = $2 AND decision = 'ignored'", [f.site_id || 0, f.fp]);
      audit(req, me, 'agents_reopen', 'Run #' + f.run_id, f.title); return json(res, 200, { ok: true });
    }
    if ((mt = /^\/agents\/schedules\/(\d+)$/.exec(ap)) && (m === 'POST' || m === 'DELETE')) {
      if (m === 'DELETE') { await q('DELETE FROM agent_schedules WHERE id = $1', [+mt[1]]); audit(req, me, 'agents_schedule_delete', 'Schedule #' + mt[1], ''); return json(res, 200, { ok: true }); }
      const b = await readJson(req);
      if (typeof b.active === 'boolean') await q('UPDATE agent_schedules SET active = $1 WHERE id = $2', [b.active, +mt[1]]);
      if (b.run_now) await q('UPDATE agent_schedules SET next_at = now() WHERE id = $1', [+mt[1]]);
      audit(req, me, 'agents_schedule', 'Schedule #' + mt[1], JSON.stringify(b).slice(0, 200)); return json(res, 200, { ok: true });
    }
    return json(res, 404, { error: 'Not found.' });
  }
  return { initDb, worker, admin, tick };
};
