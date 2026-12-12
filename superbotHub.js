'use strict';
// Super Bot, server side: the user's own AI keys (encrypted), persona packs, content proposals, human review of findings,
// pause and resume, and the extra exports (PDF summary, CSV, JSON, complete ZIP package).
// Keys are encrypted at rest with AES-256-GCM, shown only as their last four characters, never written to logs or audit entries,
// and decrypted only when a worker claims a run.
const crypto = require('crypto');
const personasLib = require('./agents/personas');
const llm = require('./agents/llm');
const SK = require('./agents/skills');

module.exports = function setupSuperbot(d) {
  const { q, json, send, readJson, str, audit, guard } = d;
  const secret = () => { const s = process.env.SUPERBOT_SECRET || (process.env.AGENT_TOKEN ? 'agent:' + process.env.AGENT_TOKEN : ''); return s ? crypto.createHash('sha256').update('spotfix-superbot|' + s).digest() : null; };
  function enc(text) {
    const k = secret(); if (!k) throw Object.assign(new Error('Keys cannot be stored: set SUPERBOT_SECRET (or AGENT_TOKEN) on the Spotfix service first.'), { code: 503 });
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', k, iv), data = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
    return 'v1:' + iv.toString('base64') + ':' + c.getAuthTag().toString('base64') + ':' + data.toString('base64');
  }
  function dec(blob) {
    if (!blob) return ''; const k = secret(); if (!k) return '';
    try { const [v, iv, tag, data] = String(blob).split(':'); if (v !== 'v1') return ''; const dd = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64')); dd.setAuthTag(Buffer.from(tag, 'base64')); return Buffer.concat([dd.update(Buffer.from(data, 'base64')), dd.final()]).toString('utf8'); } catch { return ''; }
  }
  const mask = k => k ? '••••' + String(k).slice(-4) : '';

  async function initDb() {
    await q(`
      ALTER TABLE agent_findings ADD COLUMN IF NOT EXISTS stage TEXT NOT NULL DEFAULT 'audit';
      ALTER TABLE agent_findings ADD COLUMN IF NOT EXISTS verify JSONB;
      ALTER TABLE agent_findings ADD COLUMN IF NOT EXISTS review TEXT NOT NULL DEFAULT 'pending';
      ALTER TABLE agent_findings ADD COLUMN IF NOT EXISTS reviewed_by INT REFERENCES users(id) ON DELETE SET NULL;
      ALTER TABLE agent_findings ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
      ALTER TABLE agent_findings ADD COLUMN IF NOT EXISTS review_note TEXT NOT NULL DEFAULT '';
      ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS checkpoint JSONB NOT NULL DEFAULT '{}';
      ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS pause BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS secrets TEXT NOT NULL DEFAULT '';
      CREATE TABLE IF NOT EXISTS agent_keys (id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id) ON DELETE SET NULL, name TEXT NOT NULL,
        provider TEXT NOT NULL, model TEXT NOT NULL DEFAULT '', base TEXT NOT NULL DEFAULT '', key_enc TEXT NOT NULL DEFAULT '', key_hint TEXT NOT NULL DEFAULT '',
        search_provider TEXT NOT NULL DEFAULT '', search_enc TEXT NOT NULL DEFAULT '', search_hint TEXT NOT NULL DEFAULT '', last_check JSONB, last_used TIMESTAMPTZ);
      CREATE TABLE IF NOT EXISTS agent_personas (id SERIAL PRIMARY KEY, slug TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by INT REFERENCES users(id) ON DELETE SET NULL, pack JSONB NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_proposals (id SERIAL PRIMARY KEY, run_id INT NOT NULL REFERENCES agent_runs(id) ON DELETE CASCADE, page TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL, title TEXT NOT NULL, current TEXT NOT NULL DEFAULT '', proposed TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', needs_source BOOLEAN NOT NULL DEFAULT FALSE, confidence REAL,
        status TEXT NOT NULL DEFAULT 'proposed', edited TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', decided_by INT REFERENCES users(id) ON DELETE SET NULL, decided_at TIMESTAMPTZ);
      CREATE INDEX IF NOT EXISTS agent_proposals_run ON agent_proposals(run_id);
      CREATE TABLE IF NOT EXISTS agent_skills (id SERIAL PRIMARY KEY, slug TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        created_by INT REFERENCES users(id) ON DELETE SET NULL, skill JSONB NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_role_skills (role TEXT PRIMARY KEY, skills JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id) ON DELETE SET NULL);`);
  }

  // ----- the Super Bot part of a run request -----
  async function cleanSuperbot(b) {
    const s = b && b.superbot; if (!s || !s.enabled) return { config: null, secrets: '' };
    const keyId = parseInt(s.key_id, 10); const key = keyId ? (await q('SELECT id, provider, model FROM agent_keys WHERE id = $1', [keyId])).rows[0] : null;
    if (!key) throw Object.assign(new Error('Choose an AI key for Super Bot (add one under AI Keys).'), { code: 400 });
    const custom = (await q('SELECT slug, pack FROM agent_personas')).rows;
    const known = new Set(personasLib.BUILT_IN.map(p => p.id).concat(custom.map(c => c.slug)));
    const personas = (Array.isArray(s.personas) ? s.personas : []).map(x => str(x, 40)).filter(x => known.has(x)).slice(0, 20);
    const lines = v => str(v, 3000).split(/\n|,/).map(x => x.trim()).filter(Boolean);
    const c = { enabled: true, keyId: key.id, personas, validate: s.validate !== false, enrich: s.enrich !== false, suggest: s.suggest !== false, judge: s.judge !== false, verify: s.verify !== false, security: !!s.security,
      spendCap: Math.max(0.5, Math.min(500, +s.spend_cap || 5)), pages: Math.max(1, Math.min(40, parseInt(s.pages, 10) || 10)), maxClaims: Math.max(1, Math.min(150, parseInt(s.max_claims, 10) || 25)),
      officialDomains: lines(s.official_domains).map(x => x.replace(/^https?:\/\//, '').replace(/\/.*$/, '').toLowerCase()).filter(x => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(x)).slice(0, 30),
      framework: lines(s.framework).slice(0, 20).map(x => x.slice(0, 160)), customPersonas: [] };
    // Skills: the library's own skills are written into the run, so the worker has each skill itself; a built-in role whose
    // skills were changed takes its changed list.
    const lib = (await q('SELECT skill FROM agent_skills')).rows.map(r => r.skill), ovr = (await q('SELECT role, skills FROM agent_role_skills')).rows;
    c.customPersonas = custom.filter(cp => personas.includes(cp.slug)).map(cp => cp.pack.skills ? Object.assign({}, cp.pack, { skills: SK.resolve(cp.pack.skills, lib) }) : cp.pack);
    for (const r of ovr) if (personas.includes(r.role) && personasLib.BUILT_IN.some(p => p.id === r.role)) (c.roleSkills = c.roleSkills || {})[r.role] = SK.resolve(r.skills, lib);
    let secrets = '';
    const doers = personas.map(id => personasLib.byId(id, c.customPersonas)).filter(p => p && p.kind === 'doer');
    if (doers.length && s.test_env && s.test_env.base_url) {
      const te = s.test_env; let base;
      try { base = new URL(/^https?:\/\//i.test(te.base_url) ? te.base_url : 'https://' + te.base_url); } catch { throw Object.assign(new Error('The test environment address is not valid.'), { code: 400 }); }
      if ((guard.privateName(base.hostname) && !process.env.ALLOW_PRIVATE) || !(await guard.publicHost(base.hostname))) throw Object.assign(new Error('The test environment must be on a public address the agents can reach.'), { code: 400 });
      if (te.confirmed !== true) throw Object.assign(new Error('Confirm that this is a test environment and that you are allowed to create test data in it.'), { code: 400 });
      let login = ''; if (te.login_url) { try { login = new URL(te.login_url, base).href; } catch {} }
      const accounts = {}; for (const [role, a] of Object.entries(te.accounts || {})) if (a && a.username) accounts[str(role, 40)] = { username: str(a.username, 200), password: str(a.password, 200) };
      c.testEnv = { baseUrl: base.origin + base.pathname, loginUrl: login, confirmed: true, roles: Object.keys(accounts) };
      // Prepare The Books: fill the test system with a synthetic month first, then tie the reports out (light, full or heavy).
      if (s.books && s.books.on) c.books = { on: true, volume: ['light', 'full', 'heavy'].includes(s.books.volume) ? s.books.volume : 'full', seed: 1 + Math.floor(Math.random() * 1e6) };
      secrets = enc(JSON.stringify({ accounts }));
    }
    return { config: c, secrets };
  }

  // ----- what the worker gets when it claims a run (keys decrypted only here) -----
  async function jobConfig(run, cfg) {
    const sb = cfg.superbot; if (!sb || !sb.enabled) return cfg;
    const k = (await q('SELECT * FROM agent_keys WHERE id = $1', [sb.keyId])).rows[0];
    const out = Object.assign({}, cfg, { superbot: Object.assign({}, sb), checkpoint: run.checkpoint && Object.keys(run.checkpoint).length ? run.checkpoint : undefined });
    if (!k || !dec(k.key_enc) && k.provider !== 'compatible') { out.superbot.keyMissing = true; return out; }
    out.ai = { provider: k.provider, model: k.model, base: k.base, key: dec(k.key_enc) };
    out.aiPages = cfg.aiPages || 10;
    if (k.search_enc) out.superbot.search = { provider: k.search_provider || 'brave', key: dec(k.search_enc) };
    if (sb.testEnv && run.secrets) { try { out.superbot.testEnv = Object.assign({}, sb.testEnv, JSON.parse(dec(run.secrets) || '{}')); } catch {} }
    await q('UPDATE agent_keys SET last_used = now() WHERE id = $1', [k.id]);
    return out;
  }

  // ----- worker endpoints (called from agentsHub after the token check) -----
  async function worker(kind, id, b) {
    if (kind === 'checkpoint') {
      const st = str(b.stage, 30), data = b.data || {};
      const cur = (await q('SELECT checkpoint FROM agent_runs WHERE id = $1', [id])).rows[0]; const cp = Object.assign({ stages: {}, data: {} }, cur ? cur.checkpoint : {});
      cp.stages[st] = { done: true, at: new Date().toISOString() };
      if (data.auditSummary) { cp.data.auditSummary = data.auditSummary; await q('UPDATE agent_runs SET summary = $1 WHERE id = $2', [JSON.stringify(data.auditSummary), id]); }
      if (data.out) cp.data.out = data.out; if (data.notes) cp.data.notes = data.notes; if (data.spent != null) cp.data.spent = +data.spent || 0;
      const s = JSON.stringify(cp); await q('UPDATE agent_runs SET checkpoint = $1, heartbeat = now() WHERE id = $2', [s.length < 8e6 ? s : JSON.stringify({ stages: cp.stages, data: { spent: cp.data.spent } }), id]);
      return { ok: true };
    }
    if (kind === 'proposals') {
      if (b.reset) await q("DELETE FROM agent_proposals WHERE run_id = $1 AND status = 'proposed'", [id]);
      for (const p of (Array.isArray(b.proposals) ? b.proposals : []).slice(0, 60))
        await q('INSERT INTO agent_proposals (run_id, page, url, lang, kind, title, current, proposed, reason, needs_source, confidence) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
          [id, str(p.page, 500), str(p.url, 1000), str(p.lang, 5), ['correct', 'enrich', 'suggest'].includes(p.kind) ? p.kind : 'suggest', str(p.title, 200) || 'Proposal', str(p.current, 1000), str(p.proposed, 3000), str(p.reason, 600), !!p.needsSource, Number.isFinite(+p.confidence) ? +p.confidence : null]);
      return { ok: true };
    }
    if (kind === 'state') {
      const rows = (await q('SELECT fp, rule, lens, severity, title, detail, url, path, viewport, lang, selector, pages, evidence, source, confidence, stage, state FROM agent_findings WHERE run_id = $1', [id])).rows;
      return { findings: rows.map(r => Object.assign(r, { ignored: r.state === 'ignored' })) };
    }
    if (kind === 'verify') {
      const map = b.verify || {}; let n = 0;
      for (const [fp, v] of Object.entries(map).slice(0, 3000)) { if (!v || !v.status) continue; await q('UPDATE agent_findings SET verify = $1 WHERE run_id = $2 AND fp = $3', [JSON.stringify({ status: str(v.status, 20), how: str(v.how, 500), at: str(v.at, 40) }), id, str(fp, 40)]); n++; }
      return { ok: true, saved: n };
    }
    return null;
  }

  const personaSummary = personasLib.personaSummary;

  // ----- administrator API -----
  async function admin(req, res, u, ap, me, m) {
    let mt;
    if (ap === '/agents/keys' && m === 'GET') {
      const keys = (await q('SELECT id, name, provider, model, base, key_hint, search_provider, search_hint, last_check, last_used, created_at, (SELECT display_name FROM users WHERE id = created_by) AS by_name FROM agent_keys ORDER BY id')).rows;
      return json(res, 200, { keys, providers: llm.PROVIDERS, defaults: llm.DEFAULT_MODEL, canStore: !!secret() });
    }
    if ((ap === '/agents/keys' && m === 'POST') || ((mt = /^\/agents\/keys\/(\d+)$/.exec(ap)) && m === 'POST')) {
      const b = await readJson(req), id = mt ? +mt[1] : null, cur = id ? (await q('SELECT * FROM agent_keys WHERE id = $1', [id])).rows[0] : null;
      if (id && !cur) return json(res, 404, { error: 'Key not found.' });
      const provider = llm.PROVIDERS.includes(b.provider) ? b.provider : cur ? cur.provider : ''; if (!provider) return json(res, 400, { error: 'Choose the AI provider.' });
      const key = str(b.key, 500).trim(), skey = str(b.search_key, 300).trim();
      if (!cur && !key && provider !== 'compatible') return json(res, 400, { error: 'Paste the API key.' });
      // Optional for Claude, OpenAI and Gemini (Azure OpenAI, a regional or in-Kingdom deployment); required for a compatible model.
      let base = str(b.base, 300).trim().replace(/\/+$/, '');
      if (provider === 'compatible' && !base) return json(res, 400, { error: 'Give the address of the compatible endpoint (ending in /v1).' });
      if (base) { let bu; try { bu = new URL(base); if (!/^https?:$/.test(bu.protocol)) throw 0; } catch { return json(res, 400, { error: 'The endpoint address is not valid.' }); }
        if (guard.privateName(bu.hostname) && !process.env.ALLOW_PRIVATE) return json(res, 400, { error: 'The endpoint must be on an address the agents can reach.' }); }
      const name = str(b.name, 80).trim() || (provider + ' ' + (str(b.model, 80) || llm.DEFAULT_MODEL[provider]));
      const model = str(b.model, 100).trim() || llm.DEFAULT_MODEL[provider];
      const sp = ['brave', 'tavily'].includes(b.search_provider) ? b.search_provider : '';
      if (cur) await q('UPDATE agent_keys SET name = $1, provider = $2, model = $3, base = $4, key_enc = COALESCE($5, key_enc), key_hint = COALESCE($6, key_hint), search_provider = $7, search_enc = CASE WHEN $10 THEN \'\' ELSE COALESCE($8, search_enc) END, search_hint = CASE WHEN $10 THEN \'\' ELSE COALESCE($9, search_hint) END, last_check = NULL WHERE id = $11',
        [name, provider, model, base, key ? enc(key) : null, key ? mask(key) : null, sp, skey ? enc(skey) : null, skey ? mask(skey) : null, !sp, id]);
      else await q('INSERT INTO agent_keys (created_by, name, provider, model, base, key_enc, key_hint, search_provider, search_enc, search_hint) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [me.id, name, provider, model, base, key ? enc(key) : '', mask(key), sp, skey ? enc(skey) : '', mask(skey)]);
      audit(req, me, 'superbot_key', name, (cur ? 'updated ' : 'added ') + provider + ' ' + model); // never the key itself
      return json(res, 200, { ok: true });
    }
    if ((mt = /^\/agents\/keys\/(\d+)$/.exec(ap)) && m === 'DELETE') { const r = (await q('DELETE FROM agent_keys WHERE id = $1 RETURNING name', [+mt[1]])).rows[0]; if (r) audit(req, me, 'superbot_key_delete', r.name, ''); return json(res, 200, { ok: true }); }
    if ((mt = /^\/agents\/keys\/(\d+)\/test$/.exec(ap)) && m === 'POST') {
      const k = (await q('SELECT * FROM agent_keys WHERE id = $1', [+mt[1]])).rows[0]; if (!k) return json(res, 404, { error: 'Key not found.' });
      const cfg = { provider: k.provider, model: k.model, base: k.base, key: dec(k.key_enc), meter: new llm.Meter(0), search: k.search_enc ? { provider: k.search_provider, key: dec(k.search_enc) } : null };
      const cap = await llm.capabilities(cfg, { probeVision: k.provider === 'compatible', probeSearch: true }).catch(e => ({ ok: false, error: e.message }));
      cap.cost = cfg.meter.report().spentUsd; cap.at = new Date().toISOString();
      await q('UPDATE agent_keys SET last_check = $1 WHERE id = $2', [JSON.stringify(cap), k.id]);
      return json(res, 200, cap);
    }
    // Persona packs: built-in (read-only, can be copied) and custom.
    if (ap === '/agents/personas' && m === 'GET') {
      const custom = (await q('SELECT id, slug, pack, updated_at FROM agent_personas ORDER BY id')).rows.map(r => Object.assign({}, r.pack, { id: r.slug, dbId: r.id, custom: true, updated_at: r.updated_at }));
      const own = (await q('SELECT id, slug, skill, updated_at FROM agent_skills ORDER BY id')).rows.map(r => Object.assign({}, r.skill, { dbId: r.id, updated_at: r.updated_at, own: true }));
      const roleSkills = Object.fromEntries((await q('SELECT role, skills FROM agent_role_skills')).rows.map(r => [r.role, r.skills]));
      return json(res, 200, { builtIn: personasLib.BUILT_IN, custom, oracles: personasLib.ORACLES, lenses: personasLib.LENSES, roleSkills, roleDefaults: SK.ROLE_SKILLS, uses: SK.USES,
        skills: SK.SKILLS.map(k => ({ id: k.id, name: k.name, area: k.area, summary: k.summary, checks: k.checks, tasks: k.tasks })).concat(own) });
    }
    // Skills of your own: a library shared by all roles, written by hand, copied from a built-in skill or read from a SKILL.md.
    if (ap === '/agents/skills' && m === 'POST') {
      const b = await readJson(req, 100000), v = SK.cleanOwn(b.skill); if (v.error) return json(res, 400, { error: v.error });
      const dbId = parseInt(b.db_id, 10), k = v.skill;
      if (dbId) { const cur = (await q('SELECT slug FROM agent_skills WHERE id = $1', [dbId])).rows[0]; if (!cur) return json(res, 404, { error: 'Skill not found.' });
        k.id = cur.slug; await q('UPDATE agent_skills SET skill = $1, updated_at = now() WHERE id = $2', [JSON.stringify(k), dbId]); }
      else { let id = k.id, n = 2; while ((await q('SELECT 1 FROM agent_skills WHERE slug = $1', [id])).rows.length) id = k.id.slice(0, 40) + '-' + n++;
        k.id = id; await q('INSERT INTO agent_skills (slug, skill, created_by) VALUES ($1,$2,$3)', [id, JSON.stringify(k), me.id]); }
      // The roles that should have it: added to or taken off each built-in role's list.
      if (b.roles && typeof b.roles === 'object') for (const p of personasLib.BUILT_IN) {
        if (!(p.id in b.roles)) continue;
        const row = (await q('SELECT skills FROM agent_role_skills WHERE role = $1', [p.id])).rows[0], list = row ? row.skills.slice() : (SK.ROLE_SKILLS[p.id] || []).slice(), has = list.includes(k.id);
        if (!!b.roles[p.id] === has) continue;
        // A copy of a built-in skill takes its place in the roles that get the copy.
        const rep = str(b.replaces, 50), next = b.roles[p.id] ? list.filter(x => x !== rep).concat(k.id) : list.filter(x => x !== k.id);
        await q('INSERT INTO agent_role_skills (role, skills, updated_by) VALUES ($1,$2,$3) ON CONFLICT (role) DO UPDATE SET skills = EXCLUDED.skills, updated_at = now(), updated_by = EXCLUDED.updated_by', [p.id, JSON.stringify(next.slice(0, 24)), me.id]);
      }
      audit(req, me, 'superbot_skill', k.name, (dbId ? 'updated' : 'added') + (k.source && k.source.url ? ' from ' + k.source.url : '')); return json(res, 200, { ok: true, skill: k });
    }
    if ((mt = /^\/agents\/skills\/(\d+)$/.exec(ap)) && m === 'DELETE') {
      const r = (await q('DELETE FROM agent_skills WHERE id = $1 RETURNING slug, skill', [+mt[1]])).rows[0];
      if (r) { await q('UPDATE agent_role_skills SET skills = skills - $1::text, updated_at = now() WHERE skills ? $1::text', [r.slug]); audit(req, me, 'superbot_skill_delete', r.skill.name || r.slug, ''); }
      return json(res, 200, { ok: true });
    }
    // The skills a built-in role uses (built-in or your own); reset brings back the role's own list.
    if (ap === '/agents/role-skills' && m === 'POST') {
      const b = await readJson(req), role = str(b.role, 40), p = personasLib.BUILT_IN.find(x => x.id === role); if (!p) return json(res, 400, { error: 'Choose a built-in role.' });
      if (b.reset) { await q('DELETE FROM agent_role_skills WHERE role = $1', [role]); audit(req, me, 'superbot_role_skills', p.name, 'reset'); return json(res, 200, { ok: true }); }
      const own = new Set((await q('SELECT slug FROM agent_skills')).rows.map(r => r.slug));
      const list = [...new Set((Array.isArray(b.skills) ? b.skills : []).map(x => str(x, 50)))].filter(x => SK.byId(x) || own.has(x)).slice(0, 24);
      await q('INSERT INTO agent_role_skills (role, skills, updated_by) VALUES ($1,$2,$3) ON CONFLICT (role) DO UPDATE SET skills = EXCLUDED.skills, updated_at = now(), updated_by = EXCLUDED.updated_by', [role, JSON.stringify(list), me.id]);
      audit(req, me, 'superbot_role_skills', p.name, list.length + ' skills'); return json(res, 200, { ok: true, skills: list });
    }
    // A SKILL.md read into a draft skill (not saved): from GitHub, or pasted. Only GitHub addresses are fetched.
    if (ap === '/agents/skills/import' && m === 'POST') {
      const b = await readJson(req, 400000); let text = str(b.text, 300000), url = str(b.url, 500).trim();
      if (!text && url) {
        let x; try { x = new URL(url); } catch { return json(res, 400, { error: 'The address is not valid.' }); }
        if (x.protocol !== 'https:' || !['github.com', 'raw.githubusercontent.com', 'gist.github.com', 'gist.githubusercontent.com'].includes(x.hostname)) return json(res, 400, { error: 'Give a GitHub address of a SKILL.md, or paste its text.' });
        // A file page on github.com is read from its raw copy.
        if (x.hostname === 'github.com') { const mm = /^\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/.exec(x.pathname); if (!mm) return json(res, 400, { error: 'Give the address of the SKILL.md file itself (it has /blob/ in it).' }); x = new URL('https://raw.githubusercontent.com/' + mm[1] + '/' + mm[2] + '/' + mm[3]); }
        if (x.hostname === 'gist.github.com') x = new URL(x.href.replace('gist.github.com', 'gist.githubusercontent.com') + (/\/raw/.test(x.pathname) ? '' : '/raw'));
        const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 10000);
        try { const r = await fetch(x.href, { signal: ac.signal, headers: { 'user-agent': 'Spotfix' } }); if (!r.ok) return json(res, 400, { error: 'GitHub answered ' + r.status + ' for that address.' });
          const buf = Buffer.from(await r.arrayBuffer()); text = buf.slice(0, 300000).toString('utf8'); }
        catch (e) { return json(res, 400, { error: 'Could not read that address: ' + (e.name === 'AbortError' ? 'it took too long' : e.message) }); }
        finally { clearTimeout(tm); }
      }
      if (!text.trim()) return json(res, 400, { error: 'Give a GitHub address of a SKILL.md, or paste its text.' });
      const d = SK.fromSkillMd(text, url || ''); if (!d.checks.length) return json(res, 400, { error: 'No checks could be read from it: write them yourself in the skill editor.' });
      return json(res, 200, { skill: d });
    }
    if (ap === '/agents/personas' && m === 'POST') {
      const b = await readJson(req, 200000), v = personasLib.validatePack(Object.assign({}, b.pack, { custom: true }));
      if (v.error) return json(res, 400, { error: v.error });
      if (personasLib.BUILT_IN.some(p => p.id === v.pack.id)) v.pack.id = v.pack.id + '-custom';
      const dbId = parseInt(b.db_id, 10);
      if (dbId) await q('UPDATE agent_personas SET slug = $1, pack = $2, updated_at = now() WHERE id = $3', [v.pack.id, JSON.stringify(v.pack), dbId]);
      else await q('INSERT INTO agent_personas (slug, pack, created_by) VALUES ($1,$2,$3) ON CONFLICT (slug) DO UPDATE SET pack = EXCLUDED.pack, updated_at = now()', [v.pack.id, JSON.stringify(v.pack), me.id]);
      audit(req, me, 'superbot_persona', v.pack.name, v.pack.kind + ', ' + (v.pack.tasks || []).length + ' tasks'); return json(res, 200, { ok: true, pack: v.pack });
    }
    if ((mt = /^\/agents\/personas\/(\d+)$/.exec(ap)) && m === 'DELETE') { await q('DELETE FROM agent_personas WHERE id = $1', [+mt[1]]); audit(req, me, 'superbot_persona_delete', 'Persona #' + mt[1], ''); return json(res, 200, { ok: true }); }
    // Proposed content: a person approves, edits or rejects each proposal.
    if ((mt = /^\/agents\/runs\/(\d+)\/proposals$/.exec(ap)) && m === 'GET') {
      const rows = (await q('SELECT p.*, (SELECT display_name FROM users WHERE id = p.decided_by) AS decided_name FROM agent_proposals p WHERE run_id = $1 ORDER BY page, id', [+mt[1]])).rows;
      return json(res, 200, { proposals: rows });
    }
    if ((mt = /^\/agents\/proposals\/(\d+)$/.exec(ap)) && m === 'POST') {
      const b = await readJson(req), st = ['proposed', 'approved', 'rejected'].includes(b.status) ? b.status : null; if (!st) return json(res, 400, { error: 'Choose approve or reject.' });
      await q('UPDATE agent_proposals SET status = $1, edited = $2, note = $3, decided_by = $4, decided_at = CASE WHEN $1 = \'proposed\' THEN NULL ELSE now() END WHERE id = $5', [st, str(b.edited, 3000), str(b.note, 500), st === 'proposed' ? null : me.id, +mt[1]]);
      audit(req, me, 'superbot_proposal', 'Proposal #' + mt[1], st); return json(res, 200, { ok: true });
    }
    // Human review: a finding counts in the approved report once a person approves it.
    if ((mt = /^\/agents\/findings\/(\d+)\/review$/.exec(ap)) && m === 'POST') {
      const b = await readJson(req), dcs = ['approved', 'rejected', 'pending'].includes(b.decision) ? b.decision : null; if (!dcs) return json(res, 400, { error: 'Choose approve or reject.' });
      await q('UPDATE agent_findings SET review = $1, reviewed_by = $2, reviewed_at = CASE WHEN $1 = \'pending\' THEN NULL ELSE now() END, review_note = $3 WHERE id = $4', [dcs, dcs === 'pending' ? null : me.id, str(b.note, 500), +mt[1]]);
      audit(req, me, 'superbot_review', 'Finding #' + mt[1], dcs); return json(res, 200, { ok: true });
    }
    if ((mt = /^\/agents\/runs\/(\d+)\/review$/.exec(ap)) && m === 'POST') {
      const b = await readJson(req), dcs = ['approved', 'rejected'].includes(b.decision) ? b.decision : null; if (!dcs) return json(res, 400, { error: 'Choose approve or reject.' });
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Number.isInteger).slice(0, 5000);
      const r = ids.length ? await q('UPDATE agent_findings SET review = $1, reviewed_by = $2, reviewed_at = now() WHERE run_id = $3 AND id = ANY($4::int[]) AND review = \'pending\'', [dcs, me.id, +mt[1], ids])
        : await q("UPDATE agent_findings SET review = $1, reviewed_by = $2, reviewed_at = now() WHERE run_id = $3 AND review = 'pending' AND state <> 'ignored' AND COALESCE(verify->>'status', 'confirmed') = 'confirmed'", [dcs, me.id, +mt[1]]);
      audit(req, me, 'superbot_review', 'Run #' + mt[1], dcs + ' ' + r.rowCount + ' findings'); return json(res, 200, { ok: true, changed: r.rowCount });
    }
    // Pause and resume. Pausing takes effect at the end of the current stage; resuming continues from the last finished stage.
    if ((mt = /^\/agents\/runs\/(\d+)\/pause$/.exec(ap)) && m === 'POST') { await q("UPDATE agent_runs SET pause = TRUE WHERE id = $1 AND status IN ('running','queued')", [+mt[1]]); await q("UPDATE agent_runs SET status = 'paused' WHERE id = $1 AND status = 'queued'", [+mt[1]]); audit(req, me, 'superbot_pause', 'Run #' + mt[1], ''); return json(res, 200, { ok: true }); }
    if ((mt = /^\/agents\/runs\/(\d+)\/resume$/.exec(ap)) && m === 'POST') {
      const r = (await q("UPDATE agent_runs SET status = 'queued', pause = FALSE, cancel = FALSE, worker = '', started_at = NULL, heartbeat = NULL, attempts = 0, error = '' WHERE id = $1 AND status = 'paused' RETURNING id", [+mt[1]])).rows[0];
      if (!r) return json(res, 400, { error: 'Only a paused run can be resumed.' });
      audit(req, me, 'superbot_resume', 'Run #' + mt[1], ''); return json(res, 200, { ok: true });
    }
    // Exports: PDF summary, CSV, JSON, complete package (ZIP).
    if ((mt = /^\/agents\/runs\/(\d+)\/export\/(pdf|csv|json|zip|proposals)$/.exec(ap)) && m === 'GET') {
      const run = (await q('SELECT * FROM agent_runs WHERE id = $1', [+mt[1]])).rows[0]; if (!run) return json(res, 404, { error: 'Run not found.' });
      if (!['done', 'paused'].includes(run.status)) return json(res, 400, { error: 'The export is ready when the run has finished or is paused.' });
      const fs_ = (await q(`SELECT f.*, CASE WHEN f.issue_id IS NOT NULL THEN 'ISS-' || lpad(f.issue_id::text, 4, '0') END AS issue_code FROM agent_findings f WHERE f.run_id = $1 ORDER BY f.id`, [run.id])).rows;
      const props = (await q('SELECT * FROM agent_proposals WHERE run_id = $1 ORDER BY page, id', [run.id])).rows;
      const P = require('./superbotExport'), kind = mt[2];
      const persona = str(u.searchParams.get('persona') || '', 40);
      let h = 'site'; try { h = new URL(run.start_url).host.replace(/[^a-z0-9.-]/gi, ''); } catch {}
      const pk_ = persona ? personasLib.byId(persona, ((run.config || {}).superbot || {}).customPersonas) : null;
      const ui = u.searchParams.get('ui') === 'ar' ? 'ar' : ''; // the language the report is written in
      const nameBase = 'Spotfix Super Bot ' + h + ' Run ' + run.id + (pk_ ? ' ' + pk_.name.replace(/[^A-Za-z0-9 ]+/g, '') + ' View' : '') + (ui ? ' Arabic' : '');
      const pre = P.prepare(run, fs_, personaSummary, persona, ui);
      let buf, type, ext = kind;
      if (kind === 'pdf') { buf = await P.toPdf(run, pre, props, ui); type = 'application/pdf'; }
      else if (kind === 'csv') { buf = Buffer.from(P.toCsv(pre.findings, ui, ((run.config || {}).superbot || {}).customPersonas)); type = 'text/csv; charset=utf-8'; }
      else if (kind === 'proposals') { buf = Buffer.from(P.proposalsCsv(props, ui)); type = 'text/csv; charset=utf-8'; ext = 'csv'; }
      else if (kind === 'json') { buf = Buffer.from(JSON.stringify(P.toJson(run, pre, props), null, 2)); type = 'application/json'; }
      else { buf = await P.toZip(run, fs_, pre, props, { prevRun: null, q, lang: ui }); type = 'application/zip'; }
      audit(req, me, 'agents_export', 'Run #' + run.id, 'super bot ' + kind + (persona ? ' (' + persona + ')' : '') + (ui ? ', Arabic' : ''));
      return send(res, 200, buf, { 'content-type': type, 'content-disposition': 'attachment; filename="' + nameBase + (kind === 'proposals' ? ' Proposed Content' : '') + '.' + ext + '"', 'cache-control': 'no-store' });
    }
    return false;
  }

  return { initDb, cleanSuperbot, jobConfig, worker, admin, personaSummary, enc, dec };
};
