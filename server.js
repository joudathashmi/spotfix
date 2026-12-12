'use strict';
// Spotfix
// A gateway in front of the site under test. Testers sign in, browse the real site through this
// server, click any element and log an issue with a screenshot. Everything is stored in Postgres.
// Tool pages and API live under /__review ; every other path is passed through to TARGET_URL.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), net = require('net'), zlib = require('zlib');
const { Readable } = require('stream');
const { Pool } = require('pg');
const report = require('./report');
const ExcelJS = require('exceljs');

const PORT = +process.env.PORT || 3000;
// Sites under test. Each signed-in person chooses which one they are testing, so several can be tested at the same time.
// The first site comes from TARGET_URL; more are added from the home page.
const { AsyncLocalStorage } = require('async_hooks');
const als = new AsyncLocalStorage();           // per request: { user, site }
// Organizations. Each one has its own database schema, so its people, websites, issues, files and settings are fully separate.
// Organization 1 is the original space (schema "public"). Others live in schema org_<id>. A small shared schema holds the list
// of organizations and which organization each user name belongs to.
const ORGS = new Map();                        // id -> { id, name, active, pool, SITES, DEFAULT_SITE, CLOSED }
const orgNow = () => { const st = als.getStore(); return (st && st.org) || 1; };
const ST = () => ORGS.get(orgNow());           // per organization: SITES (id -> website), DEFAULT_SITE, CLOSED (members-only projects)
const inOrg = (id, fn) => als.run({ org: id, user: null, site: null }, fn);
const orgOfToken = t => { const m = /^o(\d{1,6})\./.exec(String(t || '')); return m ? +m[1] : 1; };
const tok = n => (orgNow() > 1 ? 'o' + orgNow() + '.' : '') + crypto.randomBytes(n).toString('base64url');
// Switch the rest of this request to the organization a link belongs to (invite, reset and join links carry it).
const useTok = t => { const o = ORGS.get(orgOfToken(t)), st = als.getStore(); if (o && o.active && st) st.org = o.id; else if (st && (!o || !o.active)) st.org = 1; return t; };
const SITE = () => { const st = als.getStore(); return (st && st.site) || ST().SITES.get(ST().DEFAULT_SITE); };
const P = '/__review';
const SESSION_DAYS = 14;
const DB_URL = process.env.DATABASE_URL || 'postgres://review:review@localhost:5432/review';
const basePool = new Pool({ connectionString: DB_URL, max: 10 });
const gq = (text, vals) => basePool.query(text, vals);   // shared tables, always named with their schema
const poolNow = () => { const o = ST(); if (!o) throw new Error('Unknown organization'); return o.pool; };
const q = (text, vals) => poolNow().query(text, vals);
function addOrg(row) {
  // Organization 1 uses the default schema. Every other one gets a pool whose connections can only see its own schema.
  const pool = row.id === 1 ? basePool : new Pool({ connectionString: DB_URL, max: 4, idleTimeoutMillis: 30000, options: '-c search_path=org_' + row.id });
  pool.on('error', e => console.error('database pool', row.id, e.message));
  const o = { id: row.id, name: row.name, active: row.active, pool, SITES: new Map(), DEFAULT_SITE: null, CLOSED: new Set() }; ORGS.set(row.id, o); return o;
}
async function initGlobal() {
  await gq(`CREATE SCHEMA IF NOT EXISTS spotfix_global;
    CREATE TABLE IF NOT EXISTS spotfix_global.orgs (id SERIAL PRIMARY KEY, name TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS spotfix_global.directory (username TEXT PRIMARY KEY, org_id INT NOT NULL);
    INSERT INTO spotfix_global.orgs (id, name) VALUES (1, 'Main') ON CONFLICT (id) DO NOTHING;
    SELECT setval(pg_get_serial_sequence('spotfix_global.orgs', 'id'), GREATEST((SELECT max(id) FROM spotfix_global.orgs), 1));`);
  for (const r of (await gq('SELECT id, name, active FROM spotfix_global.orgs ORDER BY id')).rows) if (!ORGS.has(r.id)) addOrg(r);
}
// A user name belongs to one organization only, so sign-in knows where to look.
async function claimName(name) {
  const r = await gq('INSERT INTO spotfix_global.directory (username, org_id) VALUES ($1,$2) ON CONFLICT (username) DO NOTHING RETURNING org_id', [name, orgNow()]);
  if (r.rows[0]) return;
  const o = (await gq('SELECT org_id FROM spotfix_global.directory WHERE username = $1', [name])).rows[0];
  if (o && o.org_id !== orgNow()) throw Object.assign(new Error('That user name is already in use.'), { code: '23505' });
}
const orgOfName = async name => { const r = (await gq('SELECT org_id FROM spotfix_global.directory WHERE username = $1', [name])).rows[0]; return r ? r.org_id : 1; };
// Create an organization: its own schema, tables, first website and first administrator (who gets an invite link).
async function createOrg(name, adminName, adminFull, adminEmail, website) {
  const id = (await gq('INSERT INTO spotfix_global.orgs (name, active) VALUES ($1, FALSE) RETURNING id', [name])).rows[0].id;
  await gq('CREATE SCHEMA IF NOT EXISTS org_' + id);
  addOrg({ id, name, active: false });
  return inOrg(id, async () => {
    await claimName(adminName);
    await initDb(); await agents.initDb();
    await q("INSERT INTO settings (key, value) VALUES ('target_url', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [website]);
    await seedSites(); await loadSites();
    const invite = newInvite();
    await q(`INSERT INTO users (username, display_name, pw_hash, role, invite_token, invite_expires, email) VALUES ($1,$2,'','admin',$3, now() + interval '14 days', $4)`, [adminName, adminFull || adminName, invite, adminEmail || '']);
    await gq('UPDATE spotfix_global.orgs SET active = TRUE WHERE id = $1', [id]); ORGS.get(id).active = true;
    return { id, invite };
  });
}

const TYPES = ['content', 'data', 'design', 'functional', 'translation', 'other'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];
const STATUSES = ['new', 'confirmed', 'needs_clarification', 'rejected', 'duplicate', 'sent_to_dev', 'in_progress', 'fixed', 'retest_passed'];
const PRIORITIES = ['urgent', 'high', 'normal', 'low'];
const ROLES = ['tester', 'developer', 'admin'];
const BEFORE_FIX = "('new','needs_clarification','confirmed','sent_to_dev','in_progress')"; // statuses where the fix deadline still runs
// Who may move an issue from one status to another. Administrators may make any move.
// A developer moves issues they own (or picks up an unowned one). The person who reported an issue answers a question on it.
const TRANSITIONS = {
  developer: { new: ['in_progress', 'needs_clarification'], confirmed: ['in_progress', 'needs_clarification'], sent_to_dev: ['in_progress', 'needs_clarification'], needs_clarification: ['in_progress'], in_progress: ['fixed', 'needs_clarification', 'confirmed'], fixed: ['in_progress'] },
  reporter: { needs_clarification: ['new'] },
};
const SLA_DEFAULT = { critical: 1, high: 3, medium: 7, low: 14 }; // days allowed to fix, by severity

// ---------- database ----------
async function initDb() {
  await q(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY, username TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL, pw_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'tester' CHECK (role IN ('tester','admin')), active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now());
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TIMESTAMPTZ NOT NULL);
    CREATE TABLE IF NOT EXISTS issues (
      id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), user_id INT NOT NULL REFERENCES users(id),
      cycle TEXT NOT NULL DEFAULT '', page_url TEXT NOT NULL, page_path TEXT NOT NULL, page_title TEXT NOT NULL DEFAULT '',
      selector TEXT NOT NULL DEFAULT '', element_tag TEXT NOT NULL DEFAULT '', element_text TEXT NOT NULL DEFAULT '',
      expected_text TEXT NOT NULL DEFAULT '', comment TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'content', severity TEXT NOT NULL DEFAULT 'medium', status TEXT NOT NULL DEFAULT 'new',
      admin_note TEXT NOT NULL DEFAULT '', assigned_to TEXT NOT NULL DEFAULT '', merged_into INT REFERENCES issues(id),
      rect JSONB, viewport JSONB, user_agent TEXT NOT NULL DEFAULT '', page_lang TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS screenshots (
      issue_id INT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE, mime TEXT NOT NULL, width INT NOT NULL, height INT NOT NULL, data BYTEA NOT NULL);
    CREATE TABLE IF NOT EXISTS replays (
      issue_id INT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE, events INT NOT NULL DEFAULT 0, duration_ms INT NOT NULL DEFAULT 0, bytes INT NOT NULL DEFAULT 0, data BYTEA NOT NULL);
    CREATE TABLE IF NOT EXISTS issue_history (
      id SERIAL PRIMARY KEY, issue_id INT NOT NULL REFERENCES issues(id) ON DELETE CASCADE, at TIMESTAMPTZ NOT NULL DEFAULT now(),
      user_id INT REFERENCES users(id), from_status TEXT, to_status TEXT, note TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS activity_log (
      id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(), user_id INT REFERENCES users(id) ON DELETE SET NULL,
      username TEXT NOT NULL DEFAULT '', action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS page_visits (
      id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(), user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      path TEXT NOT NULL, title TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS files (
      id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), user_id INT NOT NULL REFERENCES users(id),
      name TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('image','table','text')), mime TEXT NOT NULL, ext TEXT NOT NULL,
      shared BOOLEAN NOT NULL DEFAULT FALSE, size INT NOT NULL, content JSONB, data BYTEA NOT NULL);
    ALTER TABLE issues ADD COLUMN IF NOT EXISTS file_id INT REFERENCES files(id) ON DELETE SET NULL;
    CREATE TABLE IF NOT EXISTS sites (id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), name TEXT NOT NULL, origin TEXT NOT NULL UNIQUE, extra TEXT NOT NULL DEFAULT '', created_by INT REFERENCES users(id) ON DELETE SET NULL);
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS site_id INT;
    ALTER TABLE issues ADD COLUMN IF NOT EXISTS site_id INT;
    ALTER TABLE page_visits ADD COLUMN IF NOT EXISTS site_id INT;
    ALTER TABLE files ADD COLUMN IF NOT EXISTS title TEXT;
    ALTER TABLE files ADD COLUMN IF NOT EXISTS hash TEXT;
    ALTER TABLE files DROP CONSTRAINT IF EXISTS files_kind_check;
    ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('image','table','text','pdf','video'));
    ALTER TABLE files ALTER COLUMN data SET STORAGE EXTERNAL;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_token TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS invite_expires TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS designation TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS department TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS organization TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS wants_support BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_email BOOLEAN NOT NULL DEFAULT TRUE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_whatsapp BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_token TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_expires TIMESTAMPTZ;
    CREATE TABLE IF NOT EXISTS outbox (id SERIAL PRIMARY KEY, at TIMESTAMPTZ NOT NULL DEFAULT now(), channel TEXT NOT NULL, recipient TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', user_id INT);
    ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
    ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('tester','developer','admin'));
    CREATE TABLE IF NOT EXISTS projects (id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), name TEXT NOT NULL UNIQUE, description TEXT NOT NULL DEFAULT '',
      open BOOLEAN NOT NULL DEFAULT TRUE, active BOOLEAN NOT NULL DEFAULT TRUE, is_default BOOLEAN NOT NULL DEFAULT FALSE);
    CREATE TABLE IF NOT EXISTS project_members (project_id INT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (project_id, user_id));
    ALTER TABLE sites ADD COLUMN IF NOT EXISTS project_id INT REFERENCES projects(id) ON DELETE SET NULL;
    ALTER TABLE files ADD COLUMN IF NOT EXISTS project_id INT REFERENCES projects(id) ON DELETE SET NULL;
    ALTER TABLE issues ADD COLUMN IF NOT EXISTS project_id INT REFERENCES projects(id) ON DELETE SET NULL;
    ALTER TABLE issues ADD COLUMN IF NOT EXISTS assignee_id INT REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE issues ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ;
    ALTER TABLE issues ADD COLUMN IF NOT EXISTS due_manual BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE issues ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal';
    CREATE TABLE IF NOT EXISTS issue_comments (id SERIAL PRIMARY KEY, issue_id INT NOT NULL REFERENCES issues(id) ON DELETE CASCADE, user_id INT REFERENCES users(id) ON DELETE SET NULL, at TIMESTAMPTZ NOT NULL DEFAULT now(), body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS issue_comments_issue_idx ON issue_comments(issue_id);
    CREATE TABLE IF NOT EXISTS tasks (id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id) ON DELETE SET NULL, title TEXT NOT NULL, instructions TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL DEFAULT 'test', site_id INT REFERENCES sites(id) ON DELETE SET NULL, path TEXT NOT NULL DEFAULT '', due_at TIMESTAMPTZ, active BOOLEAN NOT NULL DEFAULT TRUE, fields JSONB NOT NULL DEFAULT '[]', audience JSONB NOT NULL DEFAULT '{}');
    CREATE TABLE IF NOT EXISTS task_assignees (task_id INT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      status TEXT NOT NULL DEFAULT 'pending', answers JSONB NOT NULL DEFAULT '{}', note TEXT NOT NULL DEFAULT '', done_at TIMESTAMPTZ, reminded_soon BOOLEAN NOT NULL DEFAULT FALSE, reminded_late BOOLEAN NOT NULL DEFAULT FALSE, PRIMARY KEY (task_id, user_id));
    CREATE INDEX IF NOT EXISTS task_assignees_user_idx ON task_assignees(user_id, status);
    CREATE TABLE IF NOT EXISTS issue_suggestions (issue_id INT PRIMARY KEY REFERENCES issues(id) ON DELETE CASCADE, at TIMESTAMPTZ NOT NULL DEFAULT now(), source TEXT NOT NULL DEFAULT 'rules',
      type TEXT, severity TEXT, priority TEXT, assignee_id INT REFERENCES users(id) ON DELETE SET NULL, duplicate_of INT REFERENCES issues(id) ON DELETE SET NULL, duplicate_score REAL,
      summary TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending');
    CREATE TABLE IF NOT EXISTS notifications (id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, issue_id INT REFERENCES issues(id) ON DELETE CASCADE, at TIMESTAMPTZ NOT NULL DEFAULT now(), kind TEXT NOT NULL, text TEXT NOT NULL, read_at TIMESTAMPTZ);
    CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications(user_id, read_at);
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link TEXT NOT NULL DEFAULT '';
    ALTER TABLE issues ADD COLUMN IF NOT EXISTS tech JSONB;
    CREATE TABLE IF NOT EXISTS site_sessions (token TEXT PRIMARY KEY, ticket TEXT UNIQUE, ticket_expires TIMESTAMPTZ, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE, site_id INT NOT NULL, parent TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL);
    CREATE TABLE IF NOT EXISTS fix_shots (id SERIAL PRIMARY KEY, issue_id INT NOT NULL REFERENCES issues(id) ON DELETE CASCADE, user_id INT REFERENCES users(id) ON DELETE SET NULL, at TIMESTAMPTZ NOT NULL DEFAULT now(), mime TEXT NOT NULL, data BYTEA NOT NULL, note TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS fix_shots_issue ON fix_shots(issue_id);
    CREATE TABLE IF NOT EXISTS rules (id SERIAL PRIMARY KEY, name TEXT NOT NULL, active BOOLEAN NOT NULL DEFAULT TRUE, trigger TEXT NOT NULL, conds JSONB NOT NULL DEFAULT '{}', acts JSONB NOT NULL DEFAULT '{}',
      position INT NOT NULL DEFAULT 0, created_by INT REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), runs INT NOT NULL DEFAULT 0, last_run TIMESTAMPTZ);
    CREATE TABLE IF NOT EXISTS rule_runs (id BIGSERIAL PRIMARY KEY, rule_id INT NOT NULL REFERENCES rules(id) ON DELETE CASCADE, issue_id INT NOT NULL REFERENCES issues(id) ON DELETE CASCADE, at TIMESTAMPTZ NOT NULL DEFAULT now(), summary TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS rule_runs_idx ON rule_runs(rule_id, issue_id);
    CREATE INDEX IF NOT EXISTS issues_assignee_idx ON issues(assignee_id);
    INSERT INTO projects (name, description, is_default) SELECT 'General', 'Everything that is not in another project.', TRUE WHERE NOT EXISTS (SELECT 1 FROM projects WHERE is_default);
    UPDATE sites SET project_id = (SELECT id FROM projects WHERE is_default) WHERE project_id IS NULL;
    UPDATE issues i SET project_id = COALESCE((SELECT project_id FROM sites WHERE id = i.site_id), (SELECT id FROM projects WHERE is_default)) WHERE project_id IS NULL;
    CREATE INDEX IF NOT EXISTS issues_file_idx ON issues(file_id);
    CREATE INDEX IF NOT EXISTS activity_at_idx ON activity_log(at DESC);
    CREATE INDEX IF NOT EXISTS visits_user_idx ON page_visits(user_id, path);
    CREATE INDEX IF NOT EXISTS issues_status_idx ON issues(status);
    CREATE INDEX IF NOT EXISTS issues_path_idx ON issues(page_path);
  `);
  await WS.init();
  const n = await q('SELECT count(*)::int AS n FROM users');
  if (n.rows[0].n === 0 && orgNow() === 1) {
    if (process.env.ADMIN_PASSWORD) {
      const user = (process.env.ADMIN_USER || 'admin').toLowerCase();
      await q('INSERT INTO users (username, display_name, pw_hash, role) VALUES ($1,$2,$3,$4)', [user, 'Administrator', hashPw(process.env.ADMIN_PASSWORD), 'admin']);
      console.log('First admin account created: ' + user + ' (password from ADMIN_PASSWORD)');
    } else console.log('No accounts yet. Open ' + P + '/setup in a browser to create the first administrator.');
  }
}
async function loadSites() {
  const r = await q('SELECT id, name, origin, extra, project_id FROM sites ORDER BY id');
  const mp = new Map();
  for (const x of r.rows) { try { mp.set(x.id, { id: x.id, name: x.name, project_id: x.project_id, url: new URL(x.origin), extra: x.extra.split(',').map(v => v.trim()).filter(Boolean) }); } catch {} }
  const o = ST(); o.SITES = mp; o.DEFAULT_SITE = mp.size ? [...mp.keys()][0] : null;
  o.CLOSED = new Set((await q('SELECT id FROM projects WHERE NOT open OR NOT active')).rows.map(x => x.id));
}
const siteName = u => u.hostname.replace(/^www\./, '');
async function seedSites() {
  if ((await q('SELECT 1 FROM sites LIMIT 1')).rows.length) return;
  let first; try { first = new URL((await setting('target_url', '')) || process.env.TARGET_URL || 'https://example.com'); } catch { first = new URL('https://example.com'); }
  const extra = (process.env.EXTRA_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean).map(v => { try { return new URL(v).origin; } catch { return ''; } }).filter(Boolean).join(',');
  await q('INSERT INTO sites (name, origin, extra) VALUES ($1,$2,$3) ON CONFLICT (origin) DO NOTHING', [process.env.TARGET_NAME || siteName(first), first.origin, extra]);
  await q('UPDATE sites SET project_id = (SELECT id FROM projects WHERE is_default) WHERE project_id IS NULL');
}
const guard = require('./netguard');
const INTERNAL = () => Object.assign(new Error('Internal network addresses cannot be used from this server.'), { code: 400 });
// checkSite plus a DNS check: a public-looking name that points at an internal address is refused too.
async function checkSiteDns(raw, req) { const u = checkSite(raw, req); if (!(await guard.publicHost(u.hostname))) throw INTERNAL(); return u; }
function checkSite(raw, req) {
  let u; try { u = new URL(String(raw).trim()); } catch { throw Object.assign(new Error('That is not a valid address. Include https://'), { code: 400 }); }
  if (!/^https?:$/.test(u.protocol)) throw Object.assign(new Error('Only http and https addresses can be used.'), { code: 400 });
  const priv = guard.privateName(u.hostname);
  if (priv && !process.env.ALLOW_PRIVATE) throw Object.assign(new Error('Internal network addresses cannot be used from this server.'), { code: 400 });
  if (req && u.host === req.headers.host) throw Object.assign(new Error('That is this tool\'s own address. Enter the address of the site to test.'), { code: 400 });
  return u;
}
const newInvite = () => tok(24);
// ----- who each person is: name, email, designation, department, ministry or organization. Phone is always optional. -----
const PROFILE_FIELDS = ['display_name', 'email', 'designation', 'department', 'organization'];
const PROFILE_LABEL = { display_name: 'full name', email: 'email address', designation: 'designation', department: 'department', organization: 'ministry or organization' };
async function profileRequired() { try { const v = JSON.parse(await setting('profile_required', JSON.stringify(PROFILE_FIELDS))); return PROFILE_FIELDS.filter(f => v.includes(f)); } catch { return PROFILE_FIELDS.slice(); } }
async function readProfile(b, forceEmail) {
  const req = await profileRequired(), o = {};
  for (const f of PROFILE_FIELDS) o[f] = str(b[f], f === 'email' ? 160 : 120).trim();
  o.email = o.email.toLowerCase();
  o.phone = str(b.phone, 40).trim(); o.wants_support = b.wants_support === true;
  o.notify_email = b.notify_email !== false; o.notify_whatsapp = b.notify_whatsapp === true;
  for (const f of PROFILE_FIELDS) if ((req.includes(f) || (forceEmail && f === 'email')) && !o[f]) throw Object.assign(new Error('Enter your ' + PROFILE_LABEL[f] + '.'), { code: 400, field: f });
  if (o.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(o.email)) throw Object.assign(new Error('That email address does not look right.'), { code: 400, field: 'email' });
  if (o.phone && !/^[+0-9 ()-]{6,40}$/.test(o.phone)) throw Object.assign(new Error('That phone number does not look right. Use digits, spaces and + only.'), { code: 400, field: 'phone' });
  if (o.notify_whatsapp && !o.phone) throw Object.assign(new Error('Enter a phone number to get alerts on WhatsApp, or untick that box.'), { code: 400, field: 'phone' });
  if (o.wants_support && !o.phone) throw Object.assign(new Error('Enter a phone number so the support team can call you, or choose No.'), { code: 400, field: 'phone' });
  return o;
}
const saveProfile = (id, o) => q('UPDATE users SET display_name = CASE WHEN $2 = \'\' THEN display_name ELSE $2 END, email = $3, designation = $4, department = $5, organization = $6, phone = $7, wants_support = $8, notify_email = $9, notify_whatsapp = $10, profile_at = now() WHERE id = $1',
  [id, o.display_name, o.email, o.designation, o.department, o.organization, o.phone, o.wants_support, o.notify_email, o.notify_whatsapp]);
const joins = new Map(); // sign-ups per network address, to slow down abuse of the shared join link
const startSession = async (req, res, userId) => { const token = tok(32);
  await q(`INSERT INTO sessions (token, user_id, expires_at) VALUES ($1,$2, now() + interval '${SESSION_DAYS} days')`, [token, userId]);
  res.setHeader('set-cookie', `${SID(req)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? '; Secure' : ''}`); };
// Accounts listed in SEED_USERS ("user:Full Name:role;user2:Name") are created without a password; each gets an invite link in the admin panel.
async function seedUsers() {
  for (const part of (process.env.SEED_USERS || '').split(';')) {
    const [u, n, role] = part.split(':').map(x => (x || '').trim()); const name = (u || '').toLowerCase();
    if (!/^[a-z0-9._@-]{2,80}$/.test(name)) continue;
    try { await claimName(name); } catch { continue; }
    await q(`INSERT INTO users (username, display_name, pw_hash, role, invite_token, invite_expires) VALUES ($1,$2,'',$3,$4, now() + interval '14 days') ON CONFLICT (username) DO NOTHING`, [name, n || name, role === 'admin' ? 'admin' : 'tester', newInvite()]);
  }
}
const hasUsers = async () => (await q("SELECT 1 FROM users WHERE pw_hash <> '' LIMIT 1")).rows.length > 0;
function hashPw(pw) { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 32).toString('hex'); }
function checkPw(pw, stored) {
  const [s, h] = String(stored).split(':'); if (!s || !h) return false;
  const a = crypto.scryptSync(pw, Buffer.from(s, 'hex'), 32), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ---------- small helpers ----------
const send = (res, code, body, headers) => { res.writeHead(code, Object.assign({ 'cache-control': 'no-store' }, headers)); res.end(body); };
const json = (res, code, obj) => send(res, code, JSON.stringify(obj), { 'content-type': 'application/json; charset=utf-8', 'x-content-type-options': 'nosniff' });
// ---------- a separate address for each tested website ----------
// With APP_DOMAIN set and SITE_HOSTS=1, Spotfix itself lives on the main address (spot-fix.com) and every tested website is shown
// on its own address (s<website>o<organization>.spot-fix.com). A tested page can then no longer reach Spotfix's own pages or
// admin functions as the signed-in person: the main sign-in cookie is never sent to a website's address, and the website's
// address gets a narrower pass that only allows the testing toolbar's own actions, for that one website.
const APP_DOMAIN = String(process.env.APP_DOMAIN || '').toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
const HOSTS_ON = !!APP_DOMAIN && process.env.SITE_HOSTS === '1';
const hostOf = req => String(req.headers.host || '').trim().toLowerCase();
const protoOf = req => (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim() === 'https' ? 'https' : 'http';
const SITE_HOST_RE = HOSTS_ON ? new RegExp('^s(\\d{1,9})o(\\d{1,6})\\.' + APP_DOMAIN.replace(/[.]/g, '\\.') + '$') : null;
const siteHostName = (siteId, org) => 's' + siteId + 'o' + org + '.' + APP_DOMAIN;
// On https the main cookie uses the "__Host-" prefix: browsers refuse to let any other address (a tested website included) set or replace it.
const SID = req => HOSTS_ON && protoOf(req) === 'https' ? '__Host-review_sid' : '__review_sid';
const sidOf = req => cookies(req)[SID(req)];
const OWN_COOKIE = /^(__review_sid|__review_ss|__Host-review_sid)=/i;
const str = (v, max) => String(v == null ? '' : v).slice(0, max);
function readBody(req, limit) {
  return new Promise((ok, bad) => {
    const chunks = []; let size = 0, over = false;
    // When the limit is passed, keep reading but discard, so the client gets a clear answer instead of a dropped connection.
    req.on('data', c => { size += c.length; if (size > limit) { over = true; chunks.length = 0; if (size > limit * 4) req.destroy(); } else if (!over) chunks.push(c); });
    req.on('end', () => over ? bad(Object.assign(new Error('That is too large to save.'), { code: 413 })) : ok(Buffer.concat(chunks))); req.on('error', bad);
  });
}
async function readJson(req, limit) {
  if (!/application\/json/i.test(req.headers['content-type'] || '')) throw Object.assign(new Error('Send JSON.'), { code: 415 });
  // Zero bytes are dropped from every text value (the database cannot store them), and a body that is not an object
  // (null, a list, bare text) is treated as empty, so no route has to guard against it.
  try { const v = JSON.parse((await readBody(req, limit || 1e6)).toString('utf8') || '{}', (k, x) => typeof x === 'string' && x.indexOf('\u0000') >= 0 ? x.replace(/\u0000/g, '') : x);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { if (e.code) throw e; throw Object.assign(new Error('Bad JSON.'), { code: 400 }); }
}
function cookies(req) { const o = {}; (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim(); }); return o; }
async function resolveCtx(req) {
  const t = sidOf(req); if (!t) return { user: null, site: ST().SITES.get(ST().DEFAULT_SITE) };
  const r = await q(`SELECT u.id, u.username, u.display_name, u.role, (u.role <> 'admin' AND u.profile_at IS NULL) AS profile_needed, s.site_id FROM sessions s JOIN users u ON u.id = s.user_id
                     WHERE s.token = $1 AND s.expires_at > now() AND u.active`, [t]);
  const row = r.rows[0]; if (!row) return { user: null, site: ST().SITES.get(ST().DEFAULT_SITE) };
  let site = ST().SITES.get(row.site_id) || ST().SITES.get(ST().DEFAULT_SITE); delete row.site_id;
  // A website in a members-only project is shown only to its members; anyone else falls back to an open website.
  if (site && row.role !== 'admin' && ST().CLOSED.has(site.project_id) && !(await q('SELECT 1 FROM project_members pm JOIN projects p ON p.id = pm.project_id WHERE pm.project_id = $1 AND pm.user_id = $2 AND p.active', [site.project_id, row.id])).rows[0])
    site = [...ST().SITES.values()].find(x => !ST().CLOSED.has(x.project_id)) || site;
  return { user: row, site };
}
// Which organization a request belongs to comes from its session cookie. A disabled organization has no sessions.
async function ctxFor(req) {
  let org = orgOfToken(sidOf(req)); const o = ORGS.get(org); if (!o || !o.active) org = 1;
  return inOrg(org, async () => { const c = await resolveCtx(req); c.org = org; return c; });
}
async function currentUser(req) { const st = als.getStore(); return st ? st.user : (await resolveCtx(req)).user; }
const fails = new Map(); // login throttle: key -> {n, until}
function throttled(key) { const f = fails.get(key); return f && f.until > Date.now(); }
function noteFail(key) { const f = fails.get(key) || { n: 0, until: 0 }; f.n++; if (f.n >= 5) { f.until = Date.now() + 5 * 60e3; f.n = 0; } fails.set(key, f); }
const code = id => 'ISS-' + String(id).padStart(4, '0');
const ipOf = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim().replace(/^::ffff:/, '').slice(0, 60);
// Activity log: who did what, when, from where. Never stores passwords. A failed write must not break the action itself.
function audit(req, user, action, target, detail) {
  q('INSERT INTO activity_log (user_id, username, action, target, detail, ip) VALUES ($1,$2,$3,$4,$5,$6)',
    [user && user.id ? user.id : null, str(user && user.username, 80), action, str(target, 200), str(detail, 2000), ipOf(req)]).catch(e => console.error('audit write failed', e.message));
}
// ----- workflow helpers: projects, deadlines, comments, notifications -----
// Workshop Mode (workshop.js): tables, figures, response cards, votes and the room screen.
const WS = require('./workshop')({ q, json: (...a) => json(...a), send: (...a) => send(...a), readJson: (...a) => readJson(...a), str: (...a) => str(...a), audit, code, SITE });
const defaultProject = async () => (await q('SELECT id FROM projects WHERE is_default')).rows[0].id;
async function slaDays() { try { const v = JSON.parse(await setting('sla_days', '{}')); const o = {}; for (const k of SEVERITIES) o[k] = Number.isFinite(+v[k]) && +v[k] > 0 ? Math.min(+v[k], 365) : SLA_DEFAULT[k]; return o; } catch { return Object.assign({}, SLA_DEFAULT); } }
// May this person see this project? Administrators see all; open projects are for everyone; closed ones are for their members.
const PROJ_VISIBLE = `(p.active AND (p.open OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = $1)))`;
async function canSeeProject(me, pid) { if (me.role === 'admin') return true; if (!pid) return true; return !!(await q(`SELECT 1 FROM projects p WHERE p.id = $2 AND ${PROJ_VISIBLE}`, [me.id, pid])).rows[0]; }
// May this person open this issue (detail, screenshot, comments)? The administrator, its owner, the person who reported it, or a developer in its project.
async function canSeeIssue(me, i) { if (me.role === 'admin' || i.user_id === me.id || i.assignee_id === me.id) return true; return me.role === 'developer' && await canSeeProject(me, i.project_id); }
// ----- email and WhatsApp: off until the administrator enters the details; every send is recorded in the delivery log -----
const channels = require('./channels');
const WA_KINDS = ['assigned', 'mention', 'task', 'retest', 'overdue']; // WhatsApp only for alerts that need the person to act
async function mailConfig() {
  if ((await setting('mail_on', '0')) !== '1') return null;
  const cfg = { host: await setting('mail_host', ''), port: +(await setting('mail_port', '587')) || 587, user: await setting('mail_user', ''), pass: await setting('mail_pass', ''), from: await setting('mail_from', ''), name: await setting('mail_name', 'Spotfix'), plain: !!process.env.ALLOW_PRIVATE };
  return cfg.host && cfg.from ? cfg : null;
}
async function waConfig() {
  if ((await setting('wa_on', '0')) !== '1') return null;
  const cfg = { token: await setting('wa_token', ''), phone_id: await setting('wa_phone_id', ''), template: await setting('wa_template', ''), lang: await setting('wa_lang', 'en'), version: await setting('wa_version', 'v26.0'), base: await setting('wa_base', '') };
  return cfg.token && cfg.phone_id && cfg.template ? cfg : null;
}
const logSend = (channel, recipient, subject, userId, err) => q('INSERT INTO outbox (channel, recipient, subject, status, error, user_id) VALUES ($1,$2,$3,$4,$5,$6)', [channel, str(recipient, 200), str(subject, 200), err ? 'failed' : 'sent', err ? str(err.message || String(err), 300) : '', userId || null]).catch(() => {});
async function emailTo(address, subject, text, link, button, userId) {
  const cfg = await mailConfig(); if (!cfg || !address) return false;
  const url = link ? (/^https?:/.test(link) ? link : (await setting('base_url', '')) + link) : '';
  try { if (!(await guard.publicHost(cfg.host))) throw new Error('The mail server address is not a public address.'); await channels.sendEmail(cfg, address, subject, text + (url ? '\n\n' + url : ''), channels.emailHtml(subject, text, url, button)); await logSend('email', address, subject, userId); return true; }
  catch (e) { await logSend('email', address, subject, userId, e); return false; }
}
const mailOf = u => u.email || (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(u.username) ? u.username : '');
// Sends one alert to a person's chosen channels. Never awaited by the request that caused it.
async function deliver(userId, kind, text, link) {
  try {
    const u = (await q('SELECT id, username, email, phone, notify_email, notify_whatsapp FROM users WHERE id = $1 AND active', [userId])).rows[0]; if (!u) return;
    if (u.notify_email && mailOf(u)) await emailTo(mailOf(u), 'Spotfix: ' + text.slice(0, 90), text, link || P + '/work', 'Open In Spotfix', u.id);
    const wa = u.notify_whatsapp && u.phone && WA_KINDS.includes(kind) ? await waConfig() : null;
    if (wa) { try { await channels.sendWhatsApp(wa, u.phone, text); await logSend('whatsapp', u.phone, text.slice(0, 90), u.id); } catch (e) { await logSend('whatsapp', u.phone, text.slice(0, 90), u.id, e); } }
  } catch (e) { console.error('deliver failed', e.message); }
}
async function notify(userId, issueId, kind, text, link) { if (!userId) return; setImmediate(() => deliver(userId, kind, str(text, 400), link || (issueId ? P + '/work#i=' + issueId : ''))); try { await q('INSERT INTO notifications (user_id, issue_id, kind, text, link) VALUES ($1,$2,$3,$4,$5)', [userId, issueId, kind, str(text, 400), link || '']); } catch (e) { console.error('notify failed', e.message); } }
// ----- assignments: a task given to people with a due date; either "test this" or "give us this data" through a small form -----
const FIELD_TYPES = ['number', 'text', 'longtext', 'yesno', 'choice', 'date'];
const TEST_FIELDS = [{ key: 'result', label: 'Result', type: 'choice', options: ['Works As Expected', 'Has Problems'], required: true }, { key: 'notes', label: 'Notes', type: 'longtext', required: false }];
function cleanFields(raw, kind) {
  const list = (Array.isArray(raw) ? raw : []).slice(0, 30).map((f, i) => {
    const type = FIELD_TYPES.includes(f && f.type) ? f.type : 'text', label = str(f && f.label, 120).trim();
    const o = { key: 'f' + (i + 1), label, type, required: !!(f && f.required) };
    if (f && f.unit) o.unit = str(f.unit, 20).trim();
    if (type === 'choice') o.options = [...new Set((Array.isArray(f.options) ? f.options : String(f.options || '').split(/[\n,]/)).map(x => str(x, 80).trim()).filter(Boolean))].slice(0, 20);
    return o;
  }).filter(f => f.label);
  for (const f of list) if (f.type === 'choice' && f.options.length < 2) throw Object.assign(new Error('The choice question "' + f.label + '" needs at least two options.'), { code: 400 });
  if (!list.length) { if (kind === 'collect') throw Object.assign(new Error('Add at least one question for people to answer.'), { code: 400 }); return TEST_FIELDS; }
  return list;
}
function cleanAudience(a) {
  const mode = ['all', 'users', 'org', 'dept', 'project'].includes(a && a.mode) ? a.mode : 'all', o = { mode };
  if (mode === 'users') o.users = [...new Set((Array.isArray(a.users) ? a.users : []).map(Number).filter(Number.isInteger))].slice(0, 2000);
  if (mode === 'org' || mode === 'dept') o.values = [...new Set((Array.isArray(a.values) ? a.values : []).map(x => str(x, 120).trim()).filter(Boolean))].slice(0, 200);
  if (mode === 'project') o.project_id = Number.isInteger(+a.project_id) ? +a.project_id : null;
  if ((mode === 'users' && !o.users.length) || ((mode === 'org' || mode === 'dept') && !o.values.length) || (mode === 'project' && !o.project_id)) throw Object.assign(new Error('Choose who this task is for.'), { code: 400 });
  return o;
}
// SQL condition for "this user is in the task's audience". Administrators are never given tasks.
const AUD_SQL = `(u.active AND u.role <> 'admin' AND (
  t.audience->>'mode' = 'all'
  OR (t.audience->>'mode' = 'users' AND t.audience->'users' @> to_jsonb(u.id))
  OR (t.audience->>'mode' = 'org' AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(t.audience->'values') v WHERE lower(v) = lower(u.organization)))
  OR (t.audience->>'mode' = 'dept' AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(t.audience->'values') v WHERE lower(v) = lower(u.department)))
  OR (t.audience->>'mode' = 'project' AND EXISTS (SELECT 1 FROM projects p WHERE p.id = (t.audience->>'project_id')::int AND (p.open OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = u.id))))))`;
// Gives the task to everyone in its audience who does not have it yet (new joiners included) and tells them.
async function syncTasks(where, vals) {
  const r = await q(`INSERT INTO task_assignees (task_id, user_id) SELECT t.id, u.id FROM tasks t JOIN users u ON ${AUD_SQL} WHERE t.active AND ${where} ON CONFLICT DO NOTHING RETURNING task_id, user_id`, vals);
  for (const x of r.rows) { const t = (await q('SELECT title, due_at FROM tasks WHERE id = $1', [x.task_id])).rows[0]; await notify(x.user_id, null, 'task', 'New task for you: ' + t.title + (t.due_at ? ' (due ' + new Date(t.due_at).toISOString().slice(0, 10) + ')' : ''), P + '/tasks#t=' + x.task_id); }
  return r.rows.length;
}
function checkAnswers(fields, raw) {
  const out = {}, a = raw && typeof raw === 'object' ? raw : {};
  for (const f of fields) {
    let v = a[f.key]; const empty = v === undefined || v === null || String(v).trim() === '';
    if (empty) { if (f.required) throw Object.assign(new Error('Answer: ' + f.label + '.'), { code: 400, field: f.key }); continue; }
    if (f.type === 'number') { v = Number(String(v).replace(/,/g, '')); if (!Number.isFinite(v)) throw Object.assign(new Error('"' + f.label + '" must be a number.'), { code: 400, field: f.key }); }
    else if (f.type === 'yesno') { v = String(v).toLowerCase(); if (v !== 'yes' && v !== 'no') throw Object.assign(new Error('"' + f.label + '" must be Yes or No.'), { code: 400, field: f.key }); }
    else if (f.type === 'choice') { v = String(v); if (!f.options.includes(v)) throw Object.assign(new Error('Pick one of the options for "' + f.label + '".'), { code: 400, field: f.key }); }
    else if (f.type === 'date') { v = String(v); if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v))) throw Object.assign(new Error('"' + f.label + '" must be a date.'), { code: 400, field: f.key }); }
    else v = str(v, f.type === 'longtext' ? 4000 : 500).trim();
    out[f.key] = v;
  }
  return out;
}
// Reminders inside the app: once when a task is due within a day, once when it is overdue.
async function taskReminders() {
  try {
    const soon = await q(`UPDATE task_assignees ta SET reminded_soon = TRUE FROM tasks t WHERE t.id = ta.task_id AND t.active AND ta.status = 'pending' AND NOT ta.reminded_soon AND t.due_at IS NOT NULL AND t.due_at > now() AND t.due_at < now() + interval '24 hours' RETURNING ta.task_id, ta.user_id, t.title`);
    for (const x of soon.rows) await notify(x.user_id, null, 'task', 'Due within a day: ' + x.title, P + '/tasks#t=' + x.task_id);
    const late = await q(`UPDATE task_assignees ta SET reminded_late = TRUE FROM tasks t WHERE t.id = ta.task_id AND t.active AND ta.status = 'pending' AND NOT ta.reminded_late AND t.due_at IS NOT NULL AND t.due_at < now() RETURNING ta.task_id, ta.user_id, t.title`);
    for (const x of late.rows) await notify(x.user_id, null, 'task', 'Overdue: ' + x.title, P + '/tasks#t=' + x.task_id);
    return soon.rows.length + late.rows.length;
  } catch (e) { console.error('task reminders failed', e.message); return 0; }
}
const TASK_COLS = `t.id, t.created_at, t.title, t.instructions, t.kind, t.site_id, t.path, t.due_at, t.active, t.fields, t.audience, (SELECT name FROM sites WHERE id = t.site_id) AS site, (t.due_at IS NOT NULL AND t.due_at < now()) AS past_due`;
// ----- suggestions: likely duplicates always; type, severity, priority, owner and wording when an AI service is set up -----
const assist = require('./assist');
async function aiConfig() {
  const provider = await setting('ai_provider', 'off'); if (provider !== 'anthropic' && provider !== 'openai') return null;
  const cfg = { provider, base: await setting('ai_base', ''), model: await setting('ai_model', ''), key: await setting('ai_key', ''), shots: (await setting('ai_shots', '0')) === '1' };
  if (!cfg.model || (provider === 'anthropic' && !cfg.key)) return null;
  return cfg;
}
async function aiHostOk(cfg) { const base = cfg.base || (cfg.provider === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'); let h; try { h = new URL(base); } catch { return false; } return /^https?:$/.test(h.protocol) && await guard.publicHost(h.hostname); }
const SUG_COLS = `sg.issue_id, sg.at, sg.source, sg.type, sg.severity, sg.priority, sg.assignee_id, sg.duplicate_of, sg.duplicate_score, sg.summary, sg.reason, sg.error, sg.status,
  (SELECT display_name FROM users WHERE id = sg.assignee_id) AS assignee, (SELECT comment FROM issues WHERE id = sg.duplicate_of) AS duplicate_comment`;
async function triage(id) {
  const issue = (await q(`SELECT ${ISSUE_COLS}, i.selector ${ISSUE_FROM} WHERE i.id = $1`, [id])).rows[0];
  if (!issue || issue.file_id || ['duplicate', 'rejected', 'retest_passed'].includes(issue.status)) return null;
  const others = (await q(`SELECT i.id, i.comment, i.page_path, i.site_id, i.selector, i.element_text, i.type FROM issues i WHERE i.id <> $1 AND i.project_id IS NOT DISTINCT FROM $2 AND i.file_id IS NULL
    AND i.status NOT IN ('rejected','duplicate') ORDER BY i.id DESC LIMIT 400`, [id, issue.project_id])).rows;
  const dup = assist.bestDuplicate(issue, others);
  const sg = { source: 'rules', type: null, severity: null, priority: null, assignee_id: null, duplicate_of: dup ? dup.id : null, duplicate_score: dup ? dup.score : null, summary: '', reason: dup ? 'Very similar wording' + (others.find(o => o.id === dup.id).page_path === issue.page_path ? ' on the same page.' : '.') : '', error: '' };
  const cfg = await aiConfig();
  if (cfg) {
    try {
      if (!(await aiHostOk(cfg))) throw new Error('The AI service address is not a public address.');
      const cands = others.map(o => ({ o, sc: assist.similarity(issue, o) })).sort((a, b) => b.sc - a.sc).slice(0, 12).map(x => x.o);
      const owners = (await q(`SELECT u.id, u.department, u.designation, (SELECT count(*)::int FROM issues i WHERE i.assignee_id = u.id AND i.status IN ${BEFORE_FIX}) AS open FROM users u
        WHERE u.active AND u.role = 'developer' AND ($1::int IS NULL OR EXISTS (SELECT 1 FROM projects p WHERE p.id = $1 AND (p.open OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = u.id)))) ORDER BY u.id LIMIT 40`, [issue.project_id])).rows;
      let image = null;
      if (cfg.shots && issue.has_shot) { const sh = (await q('SELECT mime, data FROM screenshots WHERE issue_id = $1', [id])).rows[0]; if (sh && sh.data.length < 3.5e6) image = { mime: sh.mime, b64: sh.data.toString('base64') }; }
      const a = assist.parseAnswer(await assist.callModel(cfg, assist.SYSTEM, assist.buildPrompt(issue, cands, owners), image), cands.map(c => c.id), owners.map(o => o.id));
      sg.source = 'ai'; sg.summary = a.summary; sg.reason = a.reason || sg.reason;
      if (a.type && a.type !== issue.type) sg.type = a.type;
      if (a.severity && a.severity !== issue.severity) sg.severity = a.severity;
      if (a.priority && a.priority !== issue.priority) sg.priority = a.priority;
      if (a.assignee_id && !issue.assignee_id) sg.assignee_id = a.assignee_id;
      if (a.duplicate_of) { sg.duplicate_of = a.duplicate_of; sg.duplicate_score = dup && dup.id === a.duplicate_of ? dup.score : null; }
    } catch (e) { sg.error = String(e.name === 'TimeoutError' ? 'The AI service did not answer in time.' : e.message).slice(0, 300); }
  }
  const useful = sg.type || sg.severity || sg.priority || sg.assignee_id || sg.duplicate_of || sg.error;
  if (!useful) { await q("DELETE FROM issue_suggestions WHERE issue_id = $1 AND status = 'pending'", [id]); return null; }
  await q(`INSERT INTO issue_suggestions (issue_id, at, source, type, severity, priority, assignee_id, duplicate_of, duplicate_score, summary, reason, error, status) VALUES ($1, now(), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending')
    ON CONFLICT (issue_id) DO UPDATE SET at = now(), source = EXCLUDED.source, type = EXCLUDED.type, severity = EXCLUDED.severity, priority = EXCLUDED.priority, assignee_id = EXCLUDED.assignee_id, duplicate_of = EXCLUDED.duplicate_of,
      duplicate_score = EXCLUDED.duplicate_score, summary = EXCLUDED.summary, reason = EXCLUDED.reason, error = EXCLUDED.error, status = 'pending'`,
    [id, sg.source, sg.type, sg.severity, sg.priority, sg.assignee_id, sg.duplicate_of, sg.duplicate_score, sg.summary, sg.reason, sg.error]);
  return sg;
}
const triageSoon = id => setImmediate(() => triage(id).catch(e => console.error('triage failed', e.message)));

// ---------- technical details sent with an issue ----------
// What the browser saw around the time of the report: page errors, failed requests, screen and device. It comes from the tester's
// browser, so it is treated as untrusted text: only known fields are kept, each cut to a safe length, and query strings are dropped
// from addresses so tokens in links are not stored.
function cleanTech(t) {
  if (!t || typeof t !== 'object') return null;
  const noQuery = v => str(v, 300).split('?')[0].split('#')[0];
  const list = (v, max, fn) => Array.isArray(v) ? v.slice(-max).map(fn).filter(Boolean) : [];
  const num = (v, hi) => { const n = Math.round(+v); return n >= 0 && n <= hi ? n : null; };
  const o = {
    errors: list(t.errors, 15, e => e && typeof e === 'object' ? { m: str(e.m, 300), at: noQuery(e.at), t: num(e.t, 864e5) } : null),
    failed: list(t.failed, 15, e => e && typeof e === 'object' ? { u: noQuery(e.u), s: num(e.s, 999), k: str(e.k, 12), t: num(e.t, 864e5) } : null),
    net: list(t.net, 25, e => e && typeof e === 'object' ? { m: str(e.m, 8), u: noQuery(e.u), s: num(e.s, 999), ms: num(e.ms, 6e5), t: num(e.t, 864e5) } : null),
    screen: t.screen && typeof t.screen === 'object' ? { w: num(t.screen.w, 20000), h: num(t.screen.h, 20000), vw: num(t.screen.vw, 20000), vh: num(t.screen.vh, 20000), dpr: Math.round((+t.screen.dpr || 0) * 100) / 100 || null } : null,
    lang: str(t.lang, 20), tz: str(t.tz, 60), online: t.online === false ? false : true, touch: t.touch === true, conn: str(t.conn, 20), load_ms: num(t.load_ms, 6e5), zoom: num(t.zoom, 1000), scroll_y: num(t.scroll_y, 1e7), ref: noQuery(t.ref)
  };
  const out = JSON.stringify(o); return out.length > 60000 ? null : o;
}
// A session replay from the widget (rrweb events). Stored gzipped; capped so a huge page cannot fill the database.
function saveReplay(r) {
  try {
    if (!r || !Array.isArray(r.events) || r.events.length < 2) return null;
    const json = JSON.stringify(r.events); if (json.length > 12e6) return null;
    const data = zlib.gzipSync(Buffer.from(json), { level: 6 });
    const dur = Math.max(0, Math.min(6e5, Math.round(+r.duration_ms || 0)));
    return { events: Math.min(r.events.length, 1e6), duration_ms: dur, bytes: json.length, data };
  } catch { return null; }
}

// ---------- weekly digest ----------
// One email a week to administrators (and any extra addresses): what was reported and fixed, what is open and overdue, who carries what.
const DIGEST_DEFAULT = { on: false, day: 0, hour: 8, extra: [] };
async function digestConfig() { try { return Object.assign({}, DIGEST_DEFAULT, JSON.parse(await setting('digest', '{}'))); } catch { return Object.assign({}, DIGEST_DEFAULT); } }
async function digestData() {
  const one = async (sql, v) => (await q(sql, v)).rows;
  const t = (await one(`SELECT
    (SELECT count(*)::int FROM issues WHERE created_at > now() - interval '7 days' AND status <> 'duplicate') AS reported,
    (SELECT count(DISTINCT issue_id)::int FROM issue_history WHERE at > now() - interval '7 days' AND to_status = 'fixed' AND from_status <> 'fixed') AS fixed,
    (SELECT count(DISTINCT issue_id)::int FROM issue_history WHERE at > now() - interval '7 days' AND to_status = 'retest_passed' AND from_status <> 'retest_passed') AS verified,
    (SELECT count(*)::int FROM issues WHERE status IN ${BEFORE_FIX}) AS open,
    (SELECT count(*)::int FROM issues WHERE status IN ${BEFORE_FIX} AND severity = 'critical') AS critical,
    (SELECT count(*)::int FROM issues WHERE status IN ${BEFORE_FIX} AND due_at IS NOT NULL AND due_at < now()) AS overdue,
    (SELECT count(*)::int FROM issues WHERE status = 'fixed') AS awaiting_retest,
    (SELECT count(*)::int FROM issues WHERE status IN ${BEFORE_FIX} AND assignee_id IS NULL) AS unowned,
    (SELECT count(DISTINCT user_id)::int FROM issues WHERE created_at > now() - interval '7 days') AS reporters`))[0];
  const owners = await one(`SELECT COALESCE(u.display_name, 'No owner') AS name, count(*)::int AS open, count(*) FILTER (WHERE i.due_at IS NOT NULL AND i.due_at < now())::int AS overdue FROM issues i LEFT JOIN users u ON u.id = i.assignee_id WHERE i.status IN ${BEFORE_FIX} GROUP BY 1 ORDER BY open DESC, name LIMIT 6`);
  const late = await one(`SELECT i.id, i.comment, i.severity, COALESCE(u.display_name, 'No owner') AS owner, GREATEST(1, floor(extract(epoch FROM now() - i.due_at) / 86400))::int AS days FROM issues i LEFT JOIN users u ON u.id = i.assignee_id WHERE i.status IN ${BEFORE_FIX} AND i.due_at IS NOT NULL AND i.due_at < now() ORDER BY i.due_at LIMIT 5`);
  const sites = await one(`SELECT s.name, count(*) FILTER (WHERE i.status IN ${BEFORE_FIX})::int AS open, count(*) FILTER (WHERE i.created_at > now() - interval '7 days')::int AS new FROM issues i JOIN sites s ON s.id = i.site_id WHERE i.status <> 'duplicate' GROUP BY s.name HAVING count(*) FILTER (WHERE i.status IN ${BEFORE_FIX}) > 0 OR count(*) FILTER (WHERE i.created_at > now() - interval '7 days') > 0 ORDER BY open DESC, s.name LIMIT 6`);
  return { totals: t, owners, late: late.map(x => Object.assign(x, { code: code(x.id), comment: String(x.comment || '').slice(0, 90) })), sites, org: ST().name };
}
function digestText(d) {
  const t = d.totals, L = [];
  L.push(`This week: ${t.reported} reported, ${t.fixed} fixed, ${t.verified} passed retest.`);
  L.push(`Right now: ${t.open} open` + (t.critical ? ` (${t.critical} critical)` : '') + `, ${t.overdue} overdue, ${t.awaiting_retest} waiting for retest, ${t.unowned} with no owner.`);
  if (d.late.length) { L.push('', 'Most overdue:'); d.late.forEach(x => L.push(`  ${x.code} (${x.severity}, ${x.days} day${x.days === 1 ? '' : 's'} late, ${x.owner}): ${x.comment}`)); }
  if (d.owners.length) { L.push('', 'Open issues by owner:'); d.owners.forEach(x => L.push(`  ${x.name}: ${x.open} open` + (x.overdue ? `, ${x.overdue} overdue` : ''))); }
  if (d.sites.length) { L.push('', 'By website:'); d.sites.forEach(x => L.push(`  ${x.name}: ${x.open} open, ${x.new} new this week`)); }
  if (!t.reported && !t.open) L.push('', 'Nothing was reported this week and nothing is open.');
  return L.join('\n');
}
// Send the digest now. Returns how many emails went out.
async function sendDigest(only) {
  const cfg = await digestConfig(), d = await digestData(), text = digestText(d), subject = 'Spotfix weekly summary' + (d.org && d.org !== 'Main' ? ': ' + d.org : '');
  const to = new Set(); if (only) to.add(only); else { for (const u of (await q("SELECT email, username FROM users WHERE active AND role = 'admin' AND pw_hash <> ''")).rows) { const m = mailOf(u); if (m) to.add(m.toLowerCase()); } (cfg.extra || []).forEach(m => to.add(m)); }
  let n = 0; for (const addr of to) if (await emailTo(addr, subject, text, P + '/admin', 'Open The Dashboard', null)) n++;
  return n;
}
// Called every 15 minutes: sends once, on the chosen day and hour (in the report time zone).
async function digestTick() {
  const cfg = await digestConfig(); if (!cfg.on || !(await mailConfig())) return;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: process.env.REPORT_TIMEZONE || 'Asia/Riyadh', weekday: 'short', hour: '2-digit', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), today = `${p.year}-${p.month}-${p.day}`;
  if (dow !== cfg.day || (+p.hour % 24) < cfg.hour) return;
  // Claim today's send first, so two checks at once cannot both send.
  const claim = await q("INSERT INTO settings (key, value) VALUES ('digest_last', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE settings.value <> EXCLUDED.value RETURNING key", [today]);
  if (!claim.rows[0]) return;
  await sendDigest();
}

// ---------- proof of fix: a screenshot attached when an issue is resolved, shown beside the original ----------
// Accepts only a real PNG or JPEG (checked by its first bytes, not by what the sender says), up to 5 MB.
function parseImage(v) {
  const mm = typeof v === 'string' && /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(v); if (!mm) return null;
  const data = Buffer.from(mm[2], 'base64'); if (!data.length || data.length > 5e6) return null;
  const png = data.length > 8 && data.readUInt32BE(0) === 0x89504e47, jpg = data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (!png && !jpg) return null;
  return { mime: png ? 'image/png' : 'image/jpeg', data };
}
async function saveFixShot(issueId, userId, img, note) {
  // One upload at a time per issue, so the limit of 10 holds even when many arrive together.
  const c = await poolNow().connect();
  try {
    await c.query('BEGIN'); await c.query('SELECT pg_advisory_xact_lock(7341, $1)', [issueId]);
    if ((await c.query('SELECT count(*)::int AS n FROM fix_shots WHERE issue_id = $1', [issueId])).rows[0].n >= 10) throw Object.assign(new Error('This issue already has 10 fix screenshots.'), { code: 400 });
    const id = (await c.query('INSERT INTO fix_shots (issue_id, user_id, mime, data, note) VALUES ($1,$2,$3,$4,$5) RETURNING id', [issueId, userId, img.mime, img.data, note || ''])).rows[0].id;
    await c.query('COMMIT'); return id;
  } catch (e) { try { await c.query('ROLLBACK'); } catch {} throw e; } finally { c.release(); }
}
const fixList = async id => (await q("SELECT f.id, f.at, f.note, COALESCE(u.display_name, 'Someone') AS by FROM fix_shots f LEFT JOIN users u ON u.id = f.user_id WHERE f.issue_id = $1 ORDER BY f.id", [id])).rows;

// ---------- automation rules ----------
// A rule is: when (trigger) + only if (conditions) + then (actions). Rules run in their listed order, in the background, and never
// block the person's action. What a rule changes does not set off other rules, so rules cannot loop.
const RULE_TRIGGERS = ['created', 'status', 'overdue'];
const idList = (v, max) => Array.isArray(v) ? [...new Set(v.map(x => parseInt(x, 10)).filter(x => x > 0))].slice(0, max || 50) : [];
// Check and tidy a rule sent by an admin. Returns { error } or the clean rule.
async function cleanRule(b) {
  const name = str(b.name, 80).trim(), trigger = str(b.trigger, 20), c = b.conds && typeof b.conds === 'object' ? b.conds : {}, a = b.acts && typeof b.acts === 'object' ? b.acts : {};
  if (name.length < 2) return { error: 'Give the rule a name.' };
  if (!RULE_TRIGGERS.includes(trigger)) return { error: 'Choose when the rule runs.' };
  const conds = {}, acts = {};
  const sites = idList(c.site_ids), projects = idList(c.project_ids); if (sites.length) conds.site_ids = sites; if (projects.length) conds.project_ids = projects;
  const sev = Array.isArray(c.severities) ? c.severities.filter(x => SEVERITIES.includes(x)) : []; if (sev.length) conds.severities = sev;
  const text = str(c.text, 80).trim(); if (text) conds.text = text;
  if (c.unassigned === true) conds.unassigned = true;
  if (trigger === 'status') { const to = Array.isArray(c.to) ? c.to.filter(x => STATUSES.includes(x)) : []; if (!to.length) return { error: 'Choose which status sets the rule off.' }; conds.to = to; }
  if (trigger === 'overdue') { const d = parseInt(c.overdue_days, 10); conds.overdue_days = d >= 0 && d <= 365 ? d : 0; }
  const people = async ids => ids.length ? (await q('SELECT id FROM users WHERE active AND id = ANY($1::int[])', [ids])).rows.map(r => r.id) : [];
  if (a.assign && typeof a.assign === 'object') { const ids = await people(idList(a.assign.user_ids, 20)); if (!ids.length) return { error: 'Choose who the issue is given to.' }; acts.assign = { user_ids: ids }; }
  if (a.priority) { if (!PRIORITIES.includes(a.priority)) return { error: 'That priority is not valid.' }; acts.priority = a.priority; }
  if (a.status) { if (trigger === 'status') return { error: 'A rule set off by a status change cannot change the status again.' }; if (!STATUSES.includes(a.status) || ['fixed', 'retest_passed', 'duplicate'].includes(a.status)) return { error: 'A rule cannot move an issue to that status.' }; acts.status = a.status; }
  if (a.due_days !== undefined && a.due_days !== null && a.due_days !== '') { const d = parseInt(a.due_days, 10); if (!(d >= 0 && d <= 365)) return { error: 'Days to fix must be between 0 and 365.' }; acts.due_days = d; }
  if (a.notify && typeof a.notify === 'object') { const n = {}; if (a.notify.admins === true) n.admins = true; if (a.notify.owner === true) n.owner = true; if (a.notify.reporter === true) n.reporter = true; const ids = await people(idList(a.notify.user_ids, 20)); if (ids.length) n.user_ids = ids; if (Object.keys(n).length) acts.notify = n; }
  const comment = str(a.comment, 500).trim(); if (comment) acts.comment = comment;
  if (!Object.keys(acts).length) return { error: 'Choose at least one thing for the rule to do.' };
  return { name, trigger, conds, acts, active: b.active !== false };
}
const ruleMatches = (rule, i) => { const c = rule.conds || {};
  if (c.site_ids && !c.site_ids.includes(i.site_id)) return false;
  if (c.project_ids && !c.project_ids.includes(i.project_id)) return false;
  if (c.severities && !c.severities.includes(i.severity)) return false;
  if (c.unassigned && i.assignee_id) return false;
  if (c.text && !String(i.comment || '').toLowerCase().includes(c.text.toLowerCase())) return false;
  if (rule.trigger === 'status' && !(c.to || []).includes(i.status)) return false;
  return true; };
// Carry out one rule on one issue. Every change is written to the issue's history as "Rule: name".
async function applyRule(rule, issueId) {
  const i = (await q('SELECT * FROM issues WHERE id = $1', [issueId])).rows[0]; if (!i || !ruleMatches(rule, i)) return null;
  const a = rule.acts || {}, done = [], sets = [], vals = [], set = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  let owner = i.assignee_id, newOwner = null, toStatus = null;
  if (a.assign && !(rule.trigger !== 'overdue' && i.assignee_id && !(rule.conds || {}).unassigned && a.assign.user_ids.includes(i.assignee_id))) {
    // With several people listed, the issue goes to whoever has the fewest open issues.
    const cand = (await q(`SELECT u.id, u.display_name, (SELECT count(*)::int FROM issues x WHERE x.assignee_id = u.id AND x.status IN ${BEFORE_FIX}) AS open FROM users u WHERE u.active AND u.id = ANY($1::int[]) ORDER BY open, u.id`, [a.assign.user_ids])).rows.filter(u => u.id !== i.assignee_id || a.assign.user_ids.length === 1);
    if (cand[0] && cand[0].id !== i.assignee_id) { set('assignee_id', cand[0].id); set('assigned_to', cand[0].display_name); owner = newOwner = cand[0].id; done.push('given to ' + cand[0].display_name); }
  }
  if (a.priority && a.priority !== i.priority) { set('priority', a.priority); done.push('priority ' + a.priority); }
  if (a.status && a.status !== i.status) { set('status', a.status); toStatus = a.status; done.push('status ' + a.status.replace(/_/g, ' ')); }
  if (a.due_days !== undefined) { set('due_at', new Date(Date.now() + a.due_days * 86400000).toISOString()); set('due_manual', true); done.push('due in ' + a.due_days + ' day' + (a.due_days === 1 ? '' : 's')); }
  if (sets.length) { vals.push(issueId); await q(`UPDATE issues SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals); }
  if (a.comment) { await q('INSERT INTO issue_comments (issue_id, user_id, body) VALUES ($1, NULL, $2)', [issueId, 'Rule "' + rule.name + '": ' + a.comment]); done.push('comment added'); }
  const why = rule.trigger === 'overdue' ? 'is overdue' : rule.trigger === 'created' ? 'was logged' : 'moved to ' + i.status.replace(/_/g, ' ');
  if (newOwner) await notify(newOwner, issueId, 'assigned', `${code(issueId)} was given to you by the rule "${rule.name}".`);
  if (a.notify) { const to = new Set(a.notify.user_ids || []);
    if (a.notify.admins) for (const r of (await q("SELECT id FROM users WHERE active AND role = 'admin'")).rows) to.add(r.id);
    if (a.notify.owner && owner) to.add(owner); if (a.notify.reporter && i.user_id) to.add(i.user_id); if (newOwner) to.delete(newOwner);
    for (const uid of to) await notify(uid, issueId, rule.trigger === 'overdue' ? 'overdue' : 'rule', `${code(issueId)} ${why}${done.length ? ' (' + done.join(', ') + ')' : ''}. Rule: ${rule.name}.`, P + '/work#i=' + issueId);
    if (to.size) done.push('alerted ' + to.size + (to.size === 1 ? ' person' : ' people')); }
  if (!done.length && rule.trigger !== 'overdue') return null;
  const summary = done.join('; ') || 'nothing to change';
  await q('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1, NULL, $2, $3, $4)', [issueId, i.status, toStatus || i.status, 'Rule "' + rule.name + '": ' + summary]);
  await q('INSERT INTO rule_runs (rule_id, issue_id, summary) VALUES ($1,$2,$3)', [rule.id, issueId, summary]);
  await q('UPDATE rules SET runs = runs + 1, last_run = now() WHERE id = $1', [rule.id]);
  return summary;
}
async function runRules(trigger, issueId) { let n = 0;
  for (const rule of (await q('SELECT * FROM rules WHERE active AND trigger = $1 ORDER BY position, id', [trigger])).rows) { try { if (await applyRule(rule, issueId)) n++; } catch (e) { console.error('rule failed', rule.id, e.message); } }
  return n; }
const ruleChains = new Map();
const rulesSoon = (trigger, id) => { const org = orgNow(), prev = ruleChains.get(org) || Promise.resolve();
  ruleChains.set(org, prev.then(() => inOrg(org, () => runRules(trigger, id))).catch(e => console.error('rules failed', e.message))); };
// Overdue rules: each rule acts once on each overdue issue.
async function overdueRules() { let n = 0;
  for (const rule of (await q("SELECT * FROM rules WHERE active AND trigger = 'overdue' ORDER BY position, id")).rows) {
    const days = (rule.conds || {}).overdue_days || 0;
    const rows = (await q(`SELECT i.id FROM issues i WHERE i.due_at IS NOT NULL AND i.due_at < now() - ($1 || ' days')::interval AND i.status IN ${BEFORE_FIX} AND NOT EXISTS (SELECT 1 FROM rule_runs r WHERE r.rule_id = $2 AND r.issue_id = i.id) ORDER BY i.due_at LIMIT 200`, [String(days), rule.id])).rows;
    for (const r of rows) { try { if (await applyRule(rule, r.id)) n++; } catch (e) { console.error('rule failed', rule.id, e.message); } }
  }
  return n; }
async function setting(key, dflt) { const r = await q('SELECT value FROM settings WHERE key = $1', [key]); return r.rows[0] ? r.rows[0].value : dflt; }

function issueFilter(sp) {
  const where = [], vals = [];
  const add = (sql, v) => { vals.push(v); where.push(sql.replace('?', '$' + vals.length)); };
  if (STATUSES.includes(sp.get('status'))) add('i.status = ?', sp.get('status'));
  else if (sp.get('status') === 'open') where.push("i.status NOT IN ('rejected','duplicate','retest_passed')");
  if (TYPES.includes(sp.get('type'))) add('i.type = ?', sp.get('type'));
  if (SEVERITIES.includes(sp.get('severity'))) add('i.severity = ?', sp.get('severity'));
  if (/^\d+$/.test(sp.get('user') || '')) add('i.user_id = ?', +sp.get('user'));
  if (sp.get('path')) add('i.page_path ILIKE ?', '%' + sp.get('path').replace(/[%_\\]/g, '\\$&') + '%');
  if (sp.get('cycle')) add('i.cycle = ?', sp.get('cycle'));
  if (/^\d+$/.test(sp.get('project') || '')) add('i.project_id = ?', +sp.get('project'));
  if (/^\d+$/.test(sp.get('assignee') || '')) add('i.assignee_id = ?', +sp.get('assignee')); else if (sp.get('assignee') === 'none') where.push('i.assignee_id IS NULL');
  if (PRIORITIES.includes(sp.get('priority'))) add('i.priority = ?', sp.get('priority'));
  if (sp.get('suggest') === '1') where.push(`EXISTS (SELECT 1 FROM issue_suggestions sg WHERE sg.issue_id = i.id AND sg.status = 'pending')`);
  if (sp.get('overdue') === '1') where.push(`(i.due_at IS NOT NULL AND i.due_at < now() AND i.status IN ${BEFORE_FIX})`);
  if (/^\d+$/.test(sp.get('site') || '')) add('i.site_id = ?', +sp.get('site'));
  else if (sp.get('site') === 'files') where.push('i.site_id IS NULL');
  if (sp.get('q')) { const v = '%' + sp.get('q').replace(/[%_\\]/g, '\\$&') + '%'; vals.push(v); const n = '$' + vals.length; where.push(`(i.comment ILIKE ${n} OR i.element_text ILIKE ${n} OR i.expected_text ILIKE ${n} OR i.admin_note ILIKE ${n})`); }
  return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', vals };
}
const ISSUE_COLS = `i.id, i.created_at, i.cycle, i.page_url, i.page_path, i.page_title, i.selector, i.element_tag, i.element_text, i.expected_text,
  i.comment, i.type, i.severity, i.status, i.admin_note, i.assigned_to, i.merged_into, i.rect, i.viewport, i.user_agent, i.page_lang, i.file_id, i.site_id, i.user_id, i.project_id, i.assignee_id, i.due_at, i.priority,
  (i.due_at IS NOT NULL AND i.due_at < now() AND i.status IN ${BEFORE_FIX}) AS overdue, pj.name AS project, au.display_name AS assignee,
  (SELECT count(*)::int FROM issue_comments c WHERE c.issue_id = i.id) AS comments,
  EXISTS (SELECT 1 FROM issue_suggestions sg WHERE sg.issue_id = i.id AND sg.status = 'pending') AS suggested,
  COALESCE(st.name, NULLIF(i.page_title, ''), 'File') AS item, CASE WHEN i.site_id IS NULL THEN 'file' ELSE 'site' END AS item_kind,
  u.display_name AS tester, u.username AS tester_username, (s.issue_id IS NOT NULL) AS has_shot, s.width AS shot_w, s.height AS shot_h,
  (SELECT max(f.id) FROM fix_shots f WHERE f.issue_id = i.id) AS fix_shot, (SELECT count(*)::int FROM fix_shots f WHERE f.issue_id = i.id) AS fix_shots,
  EXISTS (SELECT 1 FROM replays rp WHERE rp.issue_id = i.id) AS has_replay`;
const ISSUE_FROM = 'FROM issues i JOIN users u ON u.id = i.user_id LEFT JOIN screenshots s ON s.issue_id = i.id LEFT JOIN sites st ON st.id = i.site_id LEFT JOIN projects pj ON pj.id = i.project_id LEFT JOIN users au ON au.id = i.assignee_id';

// ---------- tool routes (/__review/...) ----------
// ---------- uploaded files: images to comment on, tables and text to correct ----------
const MAX_FILE = 15e6, MAX_CELLS = 150000, MAX_PDF = 40e6, MAX_VIDEO = 100e6;
// The size limit depends on the kind of file, judged by its extension before anything is read.
const VIDEO = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/mp4', webm: 'video/webm' };
const maxFor = name => { const ext = (String(name).split('.').pop() || '').toLowerCase(); return ext === 'pdf' ? MAX_PDF : VIDEO[ext] ? MAX_VIDEO : MAX_FILE; };
const mb = n => Math.round(n / 1e6) + ' MB';
const colName = n => { let x = ''; n++; while (n > 0) { const m = (n - 1) % 26; x = String.fromCharCode(65 + m) + x; n = (n - m - 1) / 26; } return x; };
function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/, 1)[0] || '';
  const d = [',', ';', '\t', '|'].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cur = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; } else cur += ch; }
    else if (ch === '"' && cur === '') inQ = true;
    else if (ch === d) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return { rows, delimiter: d };
}
const IMG = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
async function parseUpload(name, buf) {
  const ext = (name.split('.').pop() || '').toLowerCase(), bad = msg => Object.assign(new Error(msg), { code: 400 });
  if (ext === 'pdf') {
    if (buf.subarray(0, 1024).toString('latin1').indexOf('%PDF-') < 0) throw bad('That file is not a valid PDF.');
    return { kind: 'pdf', mime: 'application/pdf', ext, content: null };
  }
  if (VIDEO[ext]) {
    const isMp4 = buf.subarray(4, 8).toString('latin1') === 'ftyp', isWebm = buf.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    if (ext === 'webm' ? !isWebm : !isMp4) throw bad('That file is not a valid video. Upload MP4, MOV or WebM.');
    return { kind: 'video', mime: VIDEO[ext], ext, content: null };
  }
  if (IMG[ext]) {
    const sig = buf.subarray(0, 12).toString('latin1');
    if (!(sig.startsWith('\x89PNG') || sig.startsWith('\xff\xd8') || sig.startsWith('GIF8') || (sig.startsWith('RIFF') && sig.slice(8, 12) === 'WEBP'))) throw bad('That file is not a valid image.');
    return { kind: 'image', mime: IMG[ext], ext, content: null };
  }
  let sheets, kind = 'table', mime, delimiter;
  if (ext === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.load(buf); } catch { throw bad('That Excel file could not be read. Save it as .xlsx and try again.'); }
    mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    sheets = wb.worksheets.map(ws => {
      const rows = [];
      for (let r = 1; r <= ws.rowCount; r++) { const row = []; for (let c = 1; c <= ws.columnCount; c++) { let v = ''; try { v = ws.getCell(r, c).text || ''; } catch {} row.push(String(v)); } rows.push(row); }
      return { name: ws.name, rows };
    });
  } else if (ext === 'csv' || ext === 'tsv') { const r = parseCsv(buf.toString('utf8')); sheets = [{ name: name, rows: r.rows }]; mime = 'text/csv'; delimiter = r.delimiter; }
  else if (ext === 'txt') { kind = 'text'; mime = 'text/plain'; sheets = [{ name: name, rows: buf.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).map(l => [l]) }]; }
  else throw bad('This file type is not supported. Upload an image (PNG, JPG, GIF, WebP), a PDF, a video (MP4, MOV, WebM), an Excel file (.xlsx), a CSV file or a text file (.txt).');
  const cells = sheets.reduce((n, sh) => n + sh.rows.reduce((m, r) => m + r.length, 0), 0);
  if (!cells) throw bad('That file is empty.');
  if (cells > MAX_CELLS) throw bad('That file is too large to edit here: ' + cells + ' cells, and the limit is ' + MAX_CELLS + '. Split it and upload the parts.');
  return { kind, mime, ext, content: { sheets, delimiter } };
}
// Accepted corrections for a file: the latest one per cell wins; rejected and duplicate issues are left out.
async function fixesFor(fileId) {
  const r = await q(`SELECT i.id, i.rect, i.expected_text, i.element_text, u.display_name FROM issues i JOIN users u ON u.id = i.user_id
    WHERE i.file_id = $1 AND i.expected_text <> '' AND i.status NOT IN ('rejected','duplicate') AND i.rect ? 'row' ORDER BY i.id`, [fileId]);
  const m = new Map(); r.rows.forEach(x => m.set(x.rect.sheet + ':' + x.rect.row + ':' + x.rect.col, x)); return m;
}
const csvCell = (v, d) => (v.includes('"') || v.includes(d) || /[\r\n]/.test(v)) ? '"' + v.replace(/"/g, '""') + '"' : v;
const numLike = v => /^-?\d+(\.\d+)?$/.test(v.trim());

const STATIC = { '/workshops': ['public/workshops.html', 'text/html'], '/ws': ['public/ws.html', 'text/html'], '/room': ['public/room.html', 'text/html'], '/tasks': ['public/tasks.html', 'text/html'], '/work': ['public/work.html', 'text/html'], '/retest': ['public/retest.html', 'text/html'], '/logo.svg': ['public/logo.svg', 'image/svg+xml'], '/favicon.ico': ['public/favicon.ico', 'image/x-icon'], '/favicon-32.png': ['public/favicon-32.png', 'image/png'], '/apple-touch-icon.png': ['public/apple-touch-icon.png', 'image/png'], '/icon-192.png': ['public/icon-192.png', 'image/png'], '/shell.js': ['public/shell.js', 'text/javascript'], '/i18n.js': ['public/i18n.js', 'text/javascript'], '/i18n-agents.js': ['public/i18n-agents.js', 'text/javascript'], '/reset': ['public/reset.html', 'text/html'], '/platform': ['public/platform.html', 'text/html'], '/invite': ['public/profile.html', 'text/html'], '/join': ['public/profile.html', 'text/html'], '/profile': ['public/profile.html', 'text/html'], '/shell.css': ['public/shell.css', 'text/css'], '/home': ['public/home.html', 'text/html'], '/setup': ['public/setup.html', 'text/html'], '/files': ['public/files.html', 'text/html'], '/widget.js': ['public/widget.js', 'text/javascript'], '/vendor/pdf.min.mjs': ['public/vendor/pdf.min.mjs', 'text/javascript'], '/vendor/pdf.worker.min.mjs': ['public/vendor/pdf.worker.min.mjs', 'text/javascript'], '/vendor/html2canvas-pro.min.js': ['public/vendor/html2canvas-pro.min.js', 'text/javascript'], '/vendor/rrweb-record.min.js': ['public/vendor/rrweb-record.min.js', 'text/javascript'], '/vendor/rrweb.min.css': ['public/vendor/rrweb.min.css', 'text/css'], '/vendor/rrweb-player.min.js': ['public/vendor/rrweb-player.min.js', 'text/javascript'], '/vendor/rrweb-player.css': ['public/vendor/rrweb-player.css', 'text/css'],
  '/login': ['public/login.html', 'text/html'], '/guide': ['public/guide.html', 'text/html'], '/docs': ['public/docs.html', 'text/html'], '/admin': ['public/admin.html', 'text/html'], '/agents': ['public/agents.html', 'text/html'],
  '/theme.css': ['public/theme.css', 'text/css'], '/fonts/archivo.woff2': ['public/fonts/archivo.woff2', 'font/woff2'], '/fonts/source-sans-3.woff2': ['public/fonts/source-sans-3.woff2', 'font/woff2'], '/fonts/source-sans-3-ext.woff2': ['public/fonts/source-sans-3-ext.woff2', 'font/woff2'], '/fonts/plex-arabic-400.woff2': ['public/fonts/plex-arabic-400.woff2', 'font/woff2'], '/fonts/plex-arabic-600.woff2': ['public/fonts/plex-arabic-600.woff2', 'font/woff2'] };

// Spotfix Agents: autonomous website testing (queue, findings, filing, retests, schedules). See agentsHub.js and agents/.
// A website typed on the AI Agents page that is not listed yet is added under its address, named after its host.
async function agentAddSite(origin, me, req) {
  const had = (await q('SELECT id FROM sites WHERE origin = $1', [origin])).rows[0];
  if (!had) { await q('INSERT INTO sites (name, origin, created_by, project_id) VALUES ($1,$2,$3,$4) ON CONFLICT (origin) DO NOTHING', [siteName(new URL(origin)), origin, me ? me.id : null, await defaultProject()]); audit(req, me, 'site_added', siteName(new URL(origin)), origin + ' (from AI Agents)'); }
  await loadSites();
  return [...ST().SITES.values()].find(x => x.url.origin === origin);
}
const agents = require('./agentsHub')({ q, inOrg, ORGS, ST, P, json, send, readJson, str, audit, notify, triageSoon, rulesSoon, setting, aiConfig, slaDays, defaultProject, code, guard, addSite: agentAddSite, orgNow });

async function tool(req, res, u) {
  const p = u.pathname.slice(P.length) || '/', m = req.method;
  // First run: until an administrator exists, sign-in leads to the setup page; afterwards the setup page is closed for good.
  if (m === 'GET' && (p === '/login' || p === '/setup')) {
    const ready = await inOrg(1, hasUsers);
    if (p === '/login' && !ready) return send(res, 302, '', { location: P + '/setup' });
    if (p === '/setup' && ready) return send(res, 302, '', { location: P + '/login' });
  }
  if (p === '/api/setup' && m === 'POST') {
    als.getStore().org = 1;
    const b = await readJson(req), name = str(b.username, 80).trim().toLowerCase(), pw = str(b.password, 200);
    if (!/^[a-z0-9._@-]{2,80}$/.test(name)) return json(res, 400, { error: 'User names use letters, digits, dot, dash, underscore or @.' });
    if (pw.length < 10) return json(res, 400, { error: 'Use a password of at least 10 characters.' });
    await claimName(name).catch(() => {});
    // One statement, so two people racing cannot both become the first administrator.
    const r = await q(`INSERT INTO users (username, display_name, pw_hash, role) SELECT $1,$2,$3,'admin' WHERE NOT EXISTS (SELECT 1 FROM users WHERE pw_hash <> '') RETURNING id, username`, [name, str(b.display_name, 120).trim() || 'Administrator', hashPw(pw)]);
    if (!r.rows[0]) return json(res, 403, { error: 'Setup is already complete. Sign in instead.' });
    const token = tok(32);
    await q(`INSERT INTO sessions (token, user_id, expires_at) VALUES ($1,$2, now() + interval '${SESSION_DAYS} days')`, [token, r.rows[0].id]);
    res.setHeader('set-cookie', `${SID(req)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? '; Secure' : ''}`);
    audit(req, r.rows[0], 'user_created', name, 'First administrator created on the setup page');
    return json(res, 200, { ok: true });
  }
  // Forgotten password: a one-time link by email. The answer is the same whether or not the account exists.
  if (p === '/api/forgot' && m === 'POST') {
    const b = await readJson(req), name = str(b.username, 160).trim().toLowerCase(), ip = ipOf(req), j = joins.get('f' + ip) || { n: 0, until: Date.now() + 3600e3 };
    if (j.until < Date.now()) { j.n = 0; j.until = Date.now() + 3600e3; } j.n++; joins.set('f' + ip, j);
    if (j.n > 8) return json(res, 429, { error: 'Too many requests. Try again in an hour.' });
    // Find the organization: by user name, or by email address across organizations.
    let fo = name ? (await gq('SELECT org_id FROM spotfix_global.directory WHERE username = $1', [name])).rows[0] : null; fo = fo ? fo.org_id : 0;
    if (!fo && name.includes('@')) for (const o of ORGS.values()) if (o.active && (await inOrg(o.id, () => q("SELECT 1 FROM users WHERE active AND pw_hash <> '' AND lower(email) = $1 LIMIT 1", [name]))).rows[0]) { fo = o.id; break; }
    const fOrg = ORGS.get(fo || 1); als.getStore().org = fOrg && fOrg.active ? fOrg.id : 1;
    if (!(await mailConfig())) return json(res, 400, { error: 'Email is not set up on this Spotfix, so a reset link cannot be sent. Ask your administrator to reset your password.' });
    const u2 = name ? (await q("SELECT id, username, email, display_name FROM users WHERE active AND pw_hash <> '' AND (username = $1 OR lower(email) = $1) ORDER BY id LIMIT 1", [name])).rows[0] : null;
    if (u2 && mailOf(u2)) { const tok = newInvite(); await q("UPDATE users SET reset_token = $1, reset_expires = now() + interval '1 hour' WHERE id = $2", [tok, u2.id]);
      if ((await setting('base_url', '')) === '') await q("INSERT INTO settings (key, value) VALUES ('base_url', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [selfOrigin(req)]);
      setImmediate(() => emailTo(mailOf(u2), 'Spotfix: reset your password', 'Someone asked to reset the password for your Spotfix account "' + u2.username + '". The link works once and for one hour. If it was not you, ignore this email.', P + '/reset?t=' + tok, 'Choose A New Password', u2.id));
      audit(req, u2, 'password_reset_requested', u2.username, 'Reset link emailed'); }
    return json(res, 200, { ok: true });
  }
  if (p === '/api/reset' && m === 'GET') { const r = await q('SELECT username FROM users WHERE reset_token = $1 AND reset_expires > now() AND active', [useTok(str(u.searchParams.get('t'), 100)) || '-']); return r.rows[0] ? json(res, 200, { username: r.rows[0].username }) : json(res, 404, { error: 'This reset link is no longer valid. Ask for a new one.' }); }
  if (p === '/api/reset' && m === 'POST') {
    const b = await readJson(req), pw = str(b.password, 200); useTok(str(b.token, 100));
    if (pw.length < 10) return json(res, 400, { error: 'Use a password of at least 10 characters.' });
    const r = await q('UPDATE users SET pw_hash = $1, reset_token = NULL, reset_expires = NULL WHERE reset_token = $2 AND reset_expires > now() AND active RETURNING id, username, display_name, role', [hashPw(pw), str(b.token, 100) || '-']);
    if (!r.rows[0]) return json(res, 404, { error: 'This reset link is no longer valid. Ask for a new one.' });
    await q('DELETE FROM sessions WHERE user_id = $1', [r.rows[0].id]); await startSession(req, res, r.rows[0].id);
    audit(req, r.rows[0], 'password_changed', r.rows[0].username, 'Password set from an emailed reset link');
    return json(res, 200, { ok: true });
  }
  if (p === '/api/invite' && m === 'GET') {
    const r = await q('SELECT username, display_name, role, email, designation, department, organization FROM users WHERE invite_token = $1 AND active AND invite_expires > now()', [useTok(str(u.searchParams.get('t'), 100)) || '-']);
    return r.rows[0] ? json(res, 200, Object.assign(r.rows[0], { required: await profileRequired() })) : json(res, 404, { error: 'This invite link is no longer valid. Ask the administrator for a new one.' });
  }
  if (p === '/api/invite' && m === 'POST') {
    const b = await readJson(req), pw = str(b.password, 200); useTok(str(b.token, 100));
    if (pw.length < 10) return json(res, 400, { error: 'Use a password of at least 10 characters.' });
    const who = (await q('SELECT id, role FROM users WHERE invite_token = $1 AND active AND invite_expires > now()', [str(b.token, 100) || '-'])).rows[0];
    if (!who) return json(res, 404, { error: 'This invite link is no longer valid. Ask the administrator for a new one.' });
    const prof = who.role !== 'admin' ? await readProfile(b) : null; // checked before the link is used up
    const r = await q(`UPDATE users SET pw_hash = $1, invite_token = NULL, invite_expires = NULL WHERE id = $2 AND invite_token = $3 RETURNING id, username, role`, [hashPw(pw), who.id, str(b.token, 100)]);
    if (!r.rows[0]) return json(res, 404, { error: 'This invite link is no longer valid. Ask the administrator for a new one.' });
    if (prof) await saveProfile(who.id, prof);
    await startSession(req, res, r.rows[0].id);
    audit(req, r.rows[0], 'password_changed', r.rows[0].username, 'Password set from an invite link' + (prof ? '. Profile: ' + prof.organization + ', ' + prof.department : ''));
    return json(res, 200, { ok: true });
  }
  // What the sign-up forms must ask for.
  if (p === '/api/profile-form' && m === 'GET') return json(res, 200, { required: await profileRequired() });
  // One shared join link: anyone who has it creates their own tester account. The administrator turns it on, off, or replaces it.
  if (p === '/api/join' && (m === 'GET' || m === 'POST')) {
    const key = m === 'GET' ? str(u.searchParams.get('k'), 100) : str((await readJson(req).then(x => (req._b = x))).key, 100);
    useTok(key);
    const open = (await setting('join_open', '0')) === '1', real = await setting('join_key', '');
    if (!open || !real || key.length !== real.length || !crypto.timingSafeEqual(Buffer.from(key), Buffer.from(real))) return json(res, 404, { error: 'This join link is not active. Ask the administrator for a current one.' });
    if (m === 'GET') return json(res, 200, { ok: true, required: await profileRequired() });
    const b = req._b, ip = ipOf(req), j = joins.get(ip) || { n: 0, until: Date.now() + 3600e3 };
    if (j.until < Date.now()) { j.n = 0; j.until = Date.now() + 3600e3; }
    if (j.n >= 20) return json(res, 429, { error: 'Too many sign-ups from this network. Try again in an hour.' });
    const prof = await readProfile(b, true), pw = str(b.password, 200);
    if (!prof.display_name) return json(res, 400, { error: 'Enter your full name.' });
    if (pw.length < 10) return json(res, 400, { error: 'Use a password of at least 10 characters.' });
    if (!/^[a-z0-9._@+-]{2,80}$/.test(prof.email)) return json(res, 400, { error: 'That email address has characters that cannot be used as a user name.' });
    let id;
    try { await claimName(prof.email); id = (await q(`INSERT INTO users (username, display_name, pw_hash, role) VALUES ($1,$2,$3,'tester') RETURNING id`, [prof.email, prof.display_name, hashPw(pw)])).rows[0].id; }
    catch (e) { if (e.code === '23505') return json(res, 400, { error: 'An account with this email already exists. Sign in instead, or ask the administrator to reset your password.' }); throw e; }
    j.n++; joins.set(ip, j);
    await saveProfile(id, prof); await startSession(req, res, id);
    audit(req, { id, username: prof.email, display_name: prof.display_name }, 'user_created', prof.email, 'Joined with the shared link. ' + prof.organization + ', ' + prof.department + ', ' + prof.designation);
    return json(res, 200, { ok: true, username: prof.email });
  }
  // Guide media (walkthrough video and screenshots). Supports byte ranges so the video can be scrubbed on every browser.
  let gm;
  if ((m === 'GET' || m === 'HEAD') && (gm = /^\/media\/([a-z0-9-]+\.(mp4|jpg|png))$/.exec(p))) {
    const file = path.join(__dirname, 'public', 'media', gm[1]); let st; try { st = fs.statSync(file); } catch { return json(res, 404, { error: 'Not found.' }); }
    const type = gm[2] === 'mp4' ? 'video/mp4' : gm[2] === 'jpg' ? 'image/jpeg' : 'image/png', base = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' };
    const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (rg && (rg[1] || rg[2])) {
      let start = rg[1] ? +rg[1] : Math.max(0, st.size - +rg[2]), end = rg[1] && rg[2] ? Math.min(+rg[2], st.size - 1) : st.size - 1;
      if (start >= st.size || start > end) { res.writeHead(416, { 'content-range': 'bytes */' + st.size }); return res.end(); }
      res.writeHead(206, Object.assign(base, { 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 }));
      return m === 'HEAD' ? res.end() : fs.createReadStream(file, { start, end }).pipe(res);
    }
    res.writeHead(200, Object.assign(base, { 'content-length': st.size }));
    return m === 'HEAD' ? res.end() : fs.createReadStream(file).pipe(res);
  }
  // HTML report of an agents run, inside Spotfix, under the website's name: /report/<website>/run/<id> (administrators).
  if (m === 'GET' && /^\/report(\/[^/]+(\/run\/\d+)?)?\/?$/.test(p)) {
    const me = await currentUser(req); if (!me) return send(res, 302, '', { location: P + '/login?next=' + encodeURIComponent(P + p) }); if (me.role !== 'admin') return send(res, 302, '', { location: P + '/home' });
    return send(res, 200, fs.readFileSync(path.join(__dirname, 'public/report.html')), { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'cache-control': 'no-cache' });
  }
  if (m === 'GET' && STATIC[p]) {
    if (p === '/agents') { const me = await currentUser(req); if (!me) return send(res, 302, '', { location: P + '/login?next=' + encodeURIComponent(P + p) }); if (me.role !== 'admin') return send(res, 302, '', { location: P + '/home' }); }
    if (p === '/platform' || p === '/admin' || p === '/files' || p === '/home' || p === '/retest' || p === '/profile' || p === '/work' || p === '/tasks' || p === '/workshops' || p === '/ws' || p === '/room') { const me = await currentUser(req); if (!me) return send(res, 302, '', { location: P + '/login?next=' + encodeURIComponent(P + p) }); if (me.profile_needed && p !== '/profile') return send(res, 302, '', { location: P + '/profile' }); }
    return send(res, 200, fs.readFileSync(path.join(__dirname, STATIC[p][0])), { 'content-type': STATIC[p][1] + (/^(image\/(png|x-icon)|font\/)/.test(STATIC[p][1]) ? '' : '; charset=utf-8'), 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'cache-control': /^font\//.test(STATIC[p][1]) ? 'public, max-age=2592000, immutable' : 'no-cache' });
  }
  if (p === '/go' && m === 'GET' && HOSTS_ON && !(await currentUser(req))) return send(res, 302, '', { location: P + '/login?next=' + encodeURIComponent(P + '/go' + u.search) }); // sign in first, then continue to the website
  if (p === '/api/login' && m === 'POST') {
    const b = await readJson(req), name = str(b.username, 80).trim().toLowerCase(), key = name + '|' + ipOf(req);
    if (throttled(key)) { audit(req, { username: name }, 'login_locked', name, 'Too many wrong passwords'); return json(res, 429, { error: 'Too many attempts. Wait five minutes and try again.' }); }
    noteFail(key); // counted before the password is checked (and cleared on success), so many guesses sent at the same instant are limited too
    { const lo = ORGS.get(await orgOfName(name)); als.getStore().org = lo && lo.active ? lo.id : 1; }
    const r = await q('SELECT * FROM users WHERE username = $1 AND active', [name]);
    if (!r.rows[0] || !checkPw(str(b.password, 200), r.rows[0].pw_hash)) { audit(req, { username: name }, 'login_failed', name, r.rows[0] ? 'Wrong password' : 'Unknown or disabled user'); return json(res, 401, { error: 'Wrong user name or password.' }); }
    fails.delete(key);
    const token = tok(32);
    await q(`INSERT INTO sessions (token, user_id, expires_at) VALUES ($1,$2, now() + interval '${SESSION_DAYS} days')`, [token, r.rows[0].id]);
    await q('DELETE FROM sessions WHERE expires_at < now()');
    // Behind HTTPS (a reverse proxy or a host such as Railway) the session cookie is sent over HTTPS only.
    res.setHeader('set-cookie', `${SID(req)}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? '; Secure' : ''}`);
    audit(req, r.rows[0], 'login_ok', name, '');
    return json(res, 200, { ok: true, role: r.rows[0].role });
  }
  if (p === '/api/logout' && m === 'POST') {
    const who = await currentUser(req); if (who) audit(req, who, 'logout', who.username, '');
    const t = sidOf(req); if (t) { await q('DELETE FROM sessions WHERE token = $1', [t]); await q('DELETE FROM site_sessions WHERE parent = $1', [t]); }
    res.setHeader('set-cookie', SID(req) + '=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + (SID(req).startsWith('__Host-') ? '; Secure' : ''));
    return json(res, 200, { ok: true });
  }

  const me = await currentUser(req);
  if (!me) return json(res, 401, { error: 'Sign in first.' });
  if (p === '/api/profile' && m === 'GET') {
    const r = (await q('SELECT username, display_name, email, designation, department, organization, phone, wants_support, notify_email, notify_whatsapp, role FROM users WHERE id = $1', [me.id])).rows[0];
    return json(res, 200, { profile: r, required: await profileRequired(), needed: !!me.profile_needed, channels: { email: !!(await mailConfig()), whatsapp: !!(await waConfig()) } });
  }
  if (p === '/api/profile' && m === 'POST') {
    const prof = await readProfile(await readJson(req)); await saveProfile(me.id, prof);
    audit(req, me, 'user_updated', me.username, 'Updated own profile: ' + [prof.organization, prof.department, prof.designation].filter(Boolean).join(', '));
    return json(res, 200, { ok: true });
  }
  // A tester fills in who they are before doing anything else.
  if (me.profile_needed && p !== '/api/me') return json(res, 403, { error: 'Complete your profile first.', profile_needed: true });
  if (p === '/api/ws' || p.startsWith('/api/ws/')) return WS.handle(req, res, u, p, m, me);
  if (p === '/api/me' && m === 'GET') {
    const cs = SITE();
    return json(res, 200, { user: me, hosts: HOSTS_ON, org: { id: orgNow(), name: ST().name }, platform: orgNow() === 1 && me.role === 'admin', profile_needed: !!me.profile_needed, target: cs.url.origin, site: { id: cs.id, name: cs.name, origin: cs.url.origin }, cycle: await setting('cycle', ''), track: (await setting('track_visits', '1')) === '1' });
  }
  if (p === '/api/password' && m === 'POST') {
    const b = await readJson(req), r = await q('SELECT pw_hash FROM users WHERE id = $1', [me.id]);
    if (!checkPw(str(b.current, 200), r.rows[0].pw_hash)) return json(res, 400, { error: 'The current password is wrong.' });
    if (str(b.next, 200).length < 8) return json(res, 400, { error: 'Use at least 8 characters.' });
    await q('UPDATE users SET pw_hash = $1 WHERE id = $2', [hashPw(str(b.next, 200)), me.id]);
    audit(req, me, 'password_changed', me.username, 'Changed own password');
    return json(res, 200, { ok: true });
  }
  // The widget reports each page a signed-in person opens, so the administrator can see test coverage.
  if (p === '/api/visit' && m === 'POST') {
    const b = await readJson(req);
    if ((await setting('track_visits', '1')) === '1') await q('INSERT INTO page_visits (user_id, path, title, site_id) VALUES ($1,$2,$3,$4)', [me.id, str(b.path, 1000).split('?')[0].split('#')[0] || '/', str(b.title, 300), SITE().id]);
    return json(res, 200, { ok: true });
  }
  // A tester logs an issue.
  if (p === '/api/issues' && m === 'POST') {
    const b = await readJson(req, 20e6);
    const comment = str(b.comment, 4000).trim();
    if (!comment) return json(res, 400, { error: 'Write a comment before saving.' });
    let shot = null;
    if (typeof b.screenshot === 'string') {
      const mm = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(b.screenshot);
      if (mm) { const data = Buffer.from(mm[2], 'base64'); if (data.length > 0 && data.length <= 5e6) shot = { mime: mm[1], data, w: Math.min(+b.shot_w || 0, 10000), h: Math.min(+b.shot_h || 0, 10000) }; }
    }
    const c = await q("SELECT value FROM settings WHERE key = 'cycle'");
    // Looked up before a database connection is held for the save, so many saves at once cannot starve each other.
    const projId = SITE().project_id || await defaultProject(), dueDays = String((await slaDays())[SEVERITIES.includes(b.severity) ? b.severity : 'medium']);
    const client = await poolNow().connect();
    try {
      await client.query('BEGIN');
      const r = await client.query(`INSERT INTO issues (user_id, cycle, page_url, page_path, page_title, selector, element_tag, element_text, expected_text, comment, type, severity, rect, viewport, user_agent, page_lang, site_id, project_id, due_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18, now() + ($19 || ' days')::interval) RETURNING id`,
        [me.id, c.rows[0] ? c.rows[0].value : '', SITE().url.origin + str(b.path, 2000), str(b.path, 2000).split('?')[0].split('#')[0] || '/', str(b.title, 300), str(b.selector, 2000),
         str(b.tag, 20), str(b.element_text, 4000), str(b.expected_text, 4000), comment, TYPES.includes(b.type) ? b.type : 'content', SEVERITIES.includes(b.severity) ? b.severity : 'medium',
         JSON.stringify(b.rect || null), JSON.stringify(b.viewport || null), str(req.headers['user-agent'], 400), str(b.page_lang, 10), SITE().id, projId, dueDays]);
      const id = r.rows[0].id;
      { const tech = cleanTech(b.tech); if (tech) await client.query('UPDATE issues SET tech = $1 WHERE id = $2', [JSON.stringify(tech), id]); }
      if (shot) await client.query('INSERT INTO screenshots (issue_id, mime, width, height, data) VALUES ($1,$2,$3,$4,$5)', [id, shot.mime, shot.w, shot.h, shot.data]);
      { const rp = saveReplay(b.replay); if (rp) await client.query('INSERT INTO replays (issue_id, events, duration_ms, bytes, data) VALUES ($1,$2,$3,$4,$5)', [id, rp.events, rp.duration_ms, rp.bytes, rp.data]); }
      await client.query('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,NULL,$3,$4)', [id, me.id, 'new', 'Logged by tester']);
      await client.query('COMMIT');
      audit(req, me, 'issue_created', code(id), str(b.path, 300) + (shot ? '' : ' (no screenshot)'));
      triageSoon(id); rulesSoon('created', id);
      // Uses the connection this request already holds: asking the pool for a second one here can deadlock under load.
      try { await WS.tagIssue(id, me, b.path, (t, v) => client.query(t, v)); } catch (e) { console.error('workshop tag', e.message); }
      return json(res, 200, { id, code: code(id), screenshot_saved: !!shot });
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }
  // Issues already logged on a page. Administrators only: testers never see logged feedback.
  if (p === '/api/issues' && m === 'GET') {
    if (me.role !== 'admin') return json(res, 403, { error: 'Only an administrator can see logged issues.' });
    const r = await q(`SELECT i.id, i.created_at, i.comment, i.element_text, i.type, i.severity, i.status, i.selector, u.display_name AS tester
      ${ISSUE_FROM} WHERE i.page_path = $1 AND i.site_id = $2 AND i.status <> 'duplicate' ORDER BY i.id DESC LIMIT 100`, [(u.searchParams.get('path') || '/').split('?')[0], SITE().id]);
    return json(res, 200, { issues: r.rows.map(x => Object.assign(x, { code: code(x.id) })) });
  }
  let mt;
  if (m === 'GET' && (mt = /^\/shot\/(\d+)$/.exec(p))) {
    const r = await q('SELECT s.mime, s.data, i.user_id, i.assignee_id, i.project_id FROM screenshots s JOIN issues i ON i.id = s.issue_id WHERE s.issue_id = $1', [+mt[1]]);
    if (r.rows[0] && !(await canSeeIssue(me, r.rows[0]))) return json(res, 403, { error: 'Only an administrator can see this screenshot.' });
    if (!r.rows[0]) return json(res, 404, { error: 'No screenshot.' });
    return send(res, 200, r.rows[0].data, { 'content-type': r.rows[0].mime, 'cache-control': 'private, max-age=3600' });
  }
  // Session replay: the rrweb events recorded by the widget in the ~30 s before the issue was logged.
  if (m === 'GET' && (mt = /^\/api\/replay\/(\d+)$/.exec(p))) {
    const r = (await q('SELECT rp.data, i.user_id, i.assignee_id, i.project_id FROM replays rp JOIN issues i ON i.id = rp.issue_id WHERE rp.issue_id = $1', [+mt[1]])).rows[0];
    if (!r) return json(res, 404, { error: 'No replay.' });
    if (!(await canSeeIssue(me, r))) return json(res, 403, { error: 'Only an administrator can see this replay.' });
    let out; try { out = zlib.gunzipSync(r.data); } catch { return json(res, 500, { error: 'The replay could not be read.' }); }
    return send(res, 200, out, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'private, max-age=600', 'x-content-type-options': 'nosniff' });
  }
  // Translate a comment or issue text with the AI service the administrator set up.
  if (p === '/api/translate' && m === 'POST') {
    const b = await readJson(req), text = str(b.text, 6000).trim(); if (!text) return json(res, 400, { error: 'Nothing to translate.' });
    const cfg = await aiConfig(); if (!cfg) return json(res, 400, { error: 'Set up an AI service in Admin Panel, Settings first.' });
    const to = b.to === 'ar' ? 'Arabic' : 'English';
    try {
      const out = await assist.callModel(cfg, 'You are a translator for a website testing tool. Translate the text the user sends into ' + to + '. Keep technical terms, page names, URLs, numbers and code unchanged. Reply with only the translation, no quotes and no explanation.', text, null);
      return json(res, 200, { translation: str(out, 6000).trim(), to: b.to === 'ar' ? 'ar' : 'en' });
    } catch (e) { return json(res, 502, { error: String(e.message || e).slice(0, 200) }); }
  }

  // ----- sites under test -----
  if (p === '/api/sites' && m === 'GET') {
    const r = await q(`SELECT st.id, st.name, st.origin, st.extra, st.created_at, st.project_id, (SELECT name FROM projects WHERE id = st.project_id) AS project,
        (SELECT count(*)::int FROM issues i WHERE i.site_id = st.id AND ($2 OR i.user_id = $1)) AS issues,
        (SELECT count(*)::int FROM issues i WHERE i.site_id = st.id AND ($2 OR i.user_id = $1) AND i.status NOT IN ('rejected','duplicate','retest_passed')) AS open
      FROM sites st WHERE $2 OR st.project_id IS NULL OR EXISTS (SELECT 1 FROM projects p WHERE p.id = st.project_id AND ${PROJ_VISIBLE}) ORDER BY st.id`, [me.id, me.role === 'admin']);
    return json(res, 200, { sites: r.rows, current: SITE().id });
  }
  if (p === '/api/sites' && m === 'POST') {
    const b = await readJson(req), typed = await checkSiteDns(b.url, req);
    // The same address always leads to the same entry: a site is never listed twice.
    let had = (await q('SELECT id, name FROM sites WHERE origin = $1', [typed.origin])).rows[0], nu = typed;
    // A new website is saved under the address it really lives at, so it stays inside Spotfix when opened.
    if (!had) { nu = await settleOrigin(typed, req); if (nu.origin !== typed.origin) had = (await q('SELECT id, name FROM sites WHERE origin = $1', [nu.origin])).rows[0]; }
    let id = had && had.id;
    if (!had && me.role !== 'admin' && (await setting('testers_add_sites', '1')) !== '1') return json(res, 403, { error: 'Only an administrator can add a new website. Ask them to add it for you.' });
    if (!had) {
      const name = str(b.name, 80).trim();
      if (!name) return json(res, 400, { error: 'Give the website a name.', need_name: true, suggested: siteName(nu) });
      id = (await q('INSERT INTO sites (name, origin, created_by, project_id) VALUES ($1,$2,$3,$4) ON CONFLICT (origin) DO UPDATE SET origin = EXCLUDED.origin RETURNING id', [name, nu.origin, me.id, await defaultProject()])).rows[0].id;
      await loadSites(); audit(req, me, 'site_added', name, nu.origin);
    }
    const t = sidOf(req); if (t) await q('UPDATE sessions SET site_id = $1 WHERE token = $2', [id, t]);
    return json(res, 200, { id, existing: !!had, name: had ? had.name : str(b.name, 80).trim(), origin: nu.origin });
  }
  let sm;
  if ((sm = /^\/api\/sites\/(\d+)\/select$/.exec(p)) && m === 'POST') {
    if (!ST().SITES.has(+sm[1]) || !(await canSeeProject(me, ST().SITES.get(+sm[1]).project_id))) return json(res, 404, { error: 'That website is no longer listed.' });
    const t = sidOf(req); if (t) await q('UPDATE sessions SET site_id = $1 WHERE token = $2', [+sm[1], t]);
    return json(res, 200, { ok: true });
  }
  // ----- retest: issues marked Fixed, for the person who logged them (administrators see all) -----
  if (p === '/api/retests' && m === 'GET') {
    const r = await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} WHERE i.status = 'fixed' AND ($2 OR i.user_id = $1) ORDER BY i.id`, [me.id, me.role === 'admin']);
    return json(res, 200, { issues: r.rows.map(x => Object.assign(x, { code: code(x.id) })), me });
  }
  if ((sm = /^\/api\/retests\/(\d+)$/.exec(p)) && m === 'POST') {
    const b = await readJson(req), id = +sm[1], cur = (await q('SELECT status, user_id FROM issues WHERE id = $1', [id])).rows[0];
    if (!cur || (me.role !== 'admin' && cur.user_id !== me.id)) return json(res, 404, { error: 'Issue not found.' });
    if (cur.status !== 'fixed') return json(res, 400, { error: 'This issue is not waiting for a retest.' });
    const pass = b.result === 'pass', note = str(b.note, 1000).trim();
    if (!pass && !note) return json(res, 400, { error: 'Say what is still wrong, so the developers can fix it.' });
    const to = pass ? 'retest_passed' : 'confirmed';
    await q('UPDATE issues SET status = $1 WHERE id = $2', [to, id]);
    await q('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,$3,$4,$5)', [id, me.id, 'fixed', to, (pass ? 'Retest passed' : 'Retest failed, reopened') + (note ? ': ' + note : '')]); rulesSoon('status', id);
    audit(req, me, 'issue_retested', code(id), (pass ? 'Passed' : 'Failed, reopened') + (note ? ': ' + note : ''));
    { const own = (await q('SELECT assignee_id FROM issues WHERE id = $1', [id])).rows[0]; if (own && own.assignee_id !== me.id) await notify(own.assignee_id, id, 'retest', code(id) + (pass ? ' passed its retest.' : ' failed its retest and is open again' + (note ? ': ' + note : '.'))); }
    return json(res, 200, { ok: true, status: to });
  }

  // ----- my work: issues I own or reported, with comments and the status moves my role allows -----
  // Issues on the page being tested, for the toolbar. Admins see all; developers see the projects open to them; testers see their own.
  if (p === '/api/page-issues' && m === 'GET') {
    const path_ = (u.searchParams.get('path') || '/').split('?')[0], all = u.searchParams.get('scope') === 'site';
    const r = await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} WHERE i.site_id = $2 AND ($3 OR i.page_path = $4) AND i.status <> 'duplicate'
      AND ($5 OR i.user_id = $1 OR i.assignee_id = $1 OR ($6 AND (i.project_id IS NULL OR EXISTS (SELECT 1 FROM projects p WHERE p.id = i.project_id AND ${PROJ_VISIBLE}))))
      ORDER BY (i.status IN ${BEFORE_FIX}) DESC, (i.assignee_id = $1) DESC, i.id DESC LIMIT 100`, [me.id, SITE().id, all, path_, me.role === 'admin', me.role === 'developer']);
    return json(res, 200, { me: { id: me.id, role: me.role }, issues: r.rows.map(x => { const o = Object.assign(x, { code: code(x.id) }); if (me.role === 'tester') { delete o.admin_note; delete o.user_agent; } return o; }) });
  }
  // The people an issue can be handed to: active developers and administrators.
  if (p === '/api/team' && m === 'GET') {
    if (me.role === 'tester') return json(res, 403, { error: 'Only developers and administrators assign issues.' });
    const r = await q(`SELECT u.id, u.display_name, u.role, (SELECT count(*)::int FROM issues x WHERE x.assignee_id = u.id AND x.status IN ${BEFORE_FIX}) AS open FROM users u WHERE u.active AND u.pw_hash <> '' AND u.role IN ('developer','admin') ORDER BY u.display_name`);
    return json(res, 200, { team: r.rows });
  }
  if (p === '/api/work' && m === 'GET') {
    const mine = await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} WHERE i.assignee_id = $1 AND i.status NOT IN ('rejected','duplicate','retest_passed') ORDER BY (i.due_at IS NULL), i.due_at, i.id LIMIT 500`, [me.id]);
    const rep = await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} WHERE i.user_id = $1 ORDER BY i.id DESC LIMIT 500`, [me.id]);
    let pool_ = { rows: [] };
    if (me.role === 'developer' || me.role === 'admin') pool_ = await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} WHERE i.assignee_id IS NULL AND i.status IN ('confirmed','sent_to_dev') AND ($2 OR i.project_id IS NULL OR EXISTS (SELECT 1 FROM projects p WHERE p.id = i.project_id AND ${PROJ_VISIBLE})) ORDER BY (i.severity = 'critical') DESC, i.id LIMIT 200`, [me.id, me.role === 'admin']);
    const cz = x => Object.assign(x, { code: code(x.id) });
    return json(res, 200, { me, assigned: mine.rows.map(cz), reported: rep.rows.map(cz), unowned: pool_.rows.map(cz), rules: me.role === 'admin' ? 'any' : TRANSITIONS });
  }
  let wm;
  if (m === 'GET' && (mt = /^\/fixshot\/(\d+)$/.exec(p))) {
    const r = (await q('SELECT f.mime, f.data, i.user_id, i.assignee_id, i.project_id FROM fix_shots f JOIN issues i ON i.id = f.issue_id WHERE f.id = $1', [+mt[1]])).rows[0];
    if (!r || !(await canSeeIssue(me, r))) return json(res, 404, { error: 'No screenshot.' });
    return send(res, 200, r.data, { 'content-type': r.mime, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff', 'content-disposition': 'inline' });
  }
  if ((wm = /^\/api\/work\/issues\/(\d+)(\/comments|\/status|\/proof|\/assign)?$/.exec(p))) {
    const id = +wm[1], row = (await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} WHERE i.id = $1`, [id])).rows[0];
    if (!row || !(await canSeeIssue(me, row))) return json(res, 404, { error: 'Issue not found.' });
    const isDev = me.role === 'developer', isReporter = row.user_id === me.id;
    const moves = me.role === 'admin' ? STATUSES.filter(x => x !== 'duplicate' && x !== row.status)
      : [...new Set([...(isDev && (row.assignee_id === me.id || !row.assignee_id) ? (TRANSITIONS.developer[row.status] || []) : []), ...(isReporter ? (TRANSITIONS.reporter[row.status] || []) : [])])];
    if (!wm[2] && m === 'GET') {
      const h = await q('SELECT h.at, h.from_status, h.to_status, h.note, COALESCE(u.display_name, \'Automation\') AS by FROM issue_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.issue_id = $1 ORDER BY h.id', [id]);
      const c = await q('SELECT c.id, c.at, c.body, COALESCE(u.display_name, \'Automation\') AS by, u.username, u.role FROM issue_comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.issue_id = $1 ORDER BY c.id', [id]);
      // Internal reviewer notes are for administrators and developers, not for the tester who reported the issue.
      const issue = Object.assign({}, row, { code: code(id) }); if (me.role === 'tester') { delete issue.admin_note; delete issue.user_agent; } else issue.tech = (await q('SELECT tech FROM issues WHERE id = $1', [id])).rows[0].tech;
      await q('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND issue_id = $2 AND read_at IS NULL', [me.id, id]);
      const mayProve = me.role === 'admin' || (isDev && (row.assignee_id === me.id || !row.assignee_id)) || (row.assignee_id === me.id);
      return json(res, 200, { issue, history: h.rows, comments: c.rows, moves, me, fixes: await fixList(id), may_prove: mayProve, may_assign: me.role === 'admin' || (isDev && (!row.assignee_id || row.assignee_id === me.id)) });
    }
    if (wm[2] === '/comments' && m === 'POST') {
      const body = str((await readJson(req)).body, 4000).trim();
      if (!body) return json(res, 400, { error: 'Write a comment first.' });
      const cid = (await q('INSERT INTO issue_comments (issue_id, user_id, body) VALUES ($1,$2,$3) RETURNING id', [id, me.id, body])).rows[0].id;
      // Tell the people involved: the owner, the reporter, and anyone mentioned with @username.
      const told = new Set([me.id]), tell = async (uid, kind, text) => { if (uid && !told.has(uid)) { told.add(uid); await notify(uid, id, kind, text); } };
      const names = [...new Set((body.match(/@([a-z0-9._+-]+(?:@[a-z0-9.-]+)?)/gi) || []).map(x => x.slice(1).toLowerCase().replace(/[.,;:]+$/, '')))].slice(0, 20);
      if (names.length) for (const u2 of (await q('SELECT id, role FROM users WHERE username = ANY($1) AND active', [names])).rows) if (await canSeeIssue({ id: u2.id, role: u2.role }, row)) await tell(u2.id, 'mention', me.display_name + ' mentioned you on ' + code(id) + ': ' + body.slice(0, 160));
      await tell(row.assignee_id, 'comment', me.display_name + ' commented on ' + code(id) + ': ' + body.slice(0, 160));
      await tell(row.user_id, 'comment', me.display_name + ' commented on ' + code(id) + ': ' + body.slice(0, 160));
      audit(req, me, 'issue_commented', code(id), body.slice(0, 300));
      return json(res, 200, { id: cid });
    }
    // Hand an issue to a teammate. Administrators can give any issue to anyone on the team; a developer can take an unowned issue
    // or pass on one they own. Testers do not assign.
    if (wm[2] === '/assign' && m === 'POST') {
      if (!(me.role === 'admin' || (isDev && (!row.assignee_id || row.assignee_id === me.id)))) return json(res, 403, { error: me.role === 'tester' ? 'Only developers and administrators assign issues.' : 'This issue belongs to someone else. Ask them or an administrator to pass it on.' });
      const b = await readJson(req), to = b.user_id === null || b.user_id === '' ? null : parseInt(b.user_id, 10), anote = str(b.note, 300).trim();
      if (to === null) { if (me.role !== 'admin' && row.assignee_id !== me.id) return json(res, 403, { error: 'Only the owner or an administrator can release this issue.' });
        await q("UPDATE issues SET assignee_id = NULL, assigned_to = '' WHERE id = $1", [id]);
        await q('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,$3,$3,$4)', [id, me.id, row.status, 'Owner removed' + (anote ? ': ' + anote : '')]);
        audit(req, me, 'issue_updated', code(id), 'owner removed'); return json(res, 200, { ok: true, assignee: null }); }
      const au = (await q("SELECT id, display_name, role FROM users WHERE id = $1 AND active AND pw_hash <> '' AND role IN ('developer','admin')", [to || 0])).rows[0];
      if (!au) return json(res, 400, { error: 'Pick an active developer or administrator.' });
      if (!(await canSeeProject({ id: au.id, role: au.role }, row.project_id))) return json(res, 400, { error: au.display_name + ' is not a member of this issue\'s project.' });
      if (au.id === row.assignee_id) return json(res, 200, { ok: true, assignee: au.display_name });
      await q('UPDATE issues SET assignee_id = $1, assigned_to = $2 WHERE id = $3', [au.id, au.display_name, id]);
      await q('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,$3,$3,$4)', [id, me.id, row.status, 'Given to ' + au.display_name + (anote ? ': ' + anote : '')]);
      audit(req, me, 'issue_updated', code(id), 'owner: ' + (row.assignee || 'nobody') + ' -> ' + au.display_name);
      if (au.id !== me.id) await notify(au.id, id, 'assigned', code(id) + ' was given to you by ' + me.display_name + (anote ? ': ' + anote : '.'));
      if (row.assignee_id && row.assignee_id !== me.id && row.assignee_id !== au.id) await notify(row.assignee_id, id, 'status', code(id) + ' was passed to ' + au.display_name + ' by ' + me.display_name + '.');
      return json(res, 200, { ok: true, assignee: au.display_name });
    }
    // Add a screenshot of the fix: the owner, a developer working on it, or an administrator. It can be added when resolving or afterwards.
    if (wm[2] === '/proof' && m === 'POST') {
      if (!(me.role === 'admin' || row.assignee_id === me.id || (isDev && !row.assignee_id))) return json(res, 403, { error: 'Only the owner of this issue or an administrator can add a fix screenshot.' });
      const b = await readJson(req, 7.5e6), img = parseImage(b.image), pnote = str(b.note, 300).trim();
      if (!img) return json(res, 400, { error: 'Attach a PNG or JPEG image of up to 5 MB.' });
      const fid = await saveFixShot(id, me.id, img, pnote);
      await q('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,$3,$3,$4)', [id, me.id, row.status, 'Fix screenshot added' + (pnote ? ': ' + pnote : '')]);
      audit(req, me, 'issue_updated', code(id), 'fix screenshot added');
      if (row.user_id !== me.id && ['fixed', 'retest_passed'].includes(row.status)) await notify(row.user_id, id, 'status', code(id) + ': ' + me.display_name + ' added a screenshot of the fix.');
      return json(res, 200, { ok: true, id: fid });
    }
    if (wm[2] === '/status' && m === 'POST') {
      const b = await readJson(req, 7.5e6), to = String(b.status || ''), note = str(b.note, 1000).trim();
      const proof = b.proof ? parseImage(b.proof) : null; if (b.proof && !proof) return json(res, 400, { error: 'Attach a PNG or JPEG image of up to 5 MB.' });
      if (proof && to !== 'fixed') return json(res, 400, { error: 'A fix screenshot goes with marking the issue fixed.' });
      if (!moves.includes(to)) return json(res, 403, { error: 'You cannot move this issue to that status.', moves });
      if (to === 'needs_clarification' && !note) return json(res, 400, { error: 'Write the question you need answered.' });
      // A developer who starts work on an unowned issue becomes its owner.
      const take = isDev && !row.assignee_id && to === 'in_progress';
      await q('UPDATE issues SET status = $1, merged_into = NULL' + (take ? ', assignee_id = ' + me.id + ", assigned_to = (SELECT display_name FROM users WHERE id = " + me.id + ')' : '') + ' WHERE id = $2', [to, id]);
      await q('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,$3,$4,$5)', [id, me.id, row.status, to, note + (take ? (note ? ' ' : '') + '(picked up)' : '')]); rulesSoon('status', id);
      if (note) await q('INSERT INTO issue_comments (issue_id, user_id, body) VALUES ($1,$2,$3)', [id, me.id, note]);
      if (proof) await saveFixShot(id, me.id, proof, note.slice(0, 300));
      audit(req, me, 'issue_updated', code(id), `status: ${row.status} -> ${to}` + (proof ? ' with fix screenshot' : '') + (note ? ` (${note.slice(0, 200)})` : ''));
      const txt = code(id) + ' moved to ' + to.replace(/_/g, ' ') + ' by ' + me.display_name + (note ? ': ' + note.slice(0, 160) : '.') + (proof ? ' A screenshot of the fix is attached.' : '');
      if (row.user_id !== me.id && ['needs_clarification', 'fixed'].includes(to)) await notify(row.user_id, id, 'status', txt);
      if (row.assignee_id && row.assignee_id !== me.id) await notify(row.assignee_id, id, 'status', txt);
      return json(res, 200, { ok: true, status: to });
    }
  }
  if (p === '/api/tasks' && m === 'GET') {
    await syncTasks('u.id = $1', [me.id]);
    const r = await q(`SELECT ${TASK_COLS}, ta.status, ta.done_at, ta.assigned_at FROM task_assignees ta JOIN tasks t ON t.id = ta.task_id WHERE ta.user_id = $1 AND (t.active OR ta.status = 'done') ORDER BY (ta.status = 'done'), (t.due_at IS NULL), t.due_at, t.id DESC LIMIT 300`, [me.id]);
    return json(res, 200, { tasks: r.rows.map(x => Object.assign(x, { overdue: x.status === 'pending' && x.past_due })), pending: r.rows.filter(x => x.status === 'pending').length });
  }
  let tk;
  if ((tk = /^\/api\/tasks\/(\d+)(\/submit)?$/.exec(p))) {
    const r = (await q(`SELECT ${TASK_COLS}, ta.status, ta.done_at, ta.answers, ta.note FROM task_assignees ta JOIN tasks t ON t.id = ta.task_id WHERE ta.user_id = $1 AND t.id = $2`, [me.id, +tk[1]])).rows[0];
    if (!r) return json(res, 404, { error: 'This task is not on your list.' });
    if (!tk[2] && m === 'GET') return json(res, 200, { task: Object.assign(r, { overdue: r.status === 'pending' && r.past_due }) });
    if (tk[2] && m === 'POST') {
      if (!r.active) return json(res, 400, { error: 'This task is closed. Answers can no longer be changed.' });
      const b = await readJson(req), ans = checkAnswers(r.fields, b.answers);
      await q(`UPDATE task_assignees SET status = 'done', answers = $1, note = $2, done_at = now() WHERE task_id = $3 AND user_id = $4`, [JSON.stringify(ans), str(b.note, 2000).trim(), r.id, me.id]);
      audit(req, me, 'task_submitted', r.title, r.status === 'done' ? 'Answers updated' : 'Completed' + (r.past_due ? ' after the due date' : ''));
      return json(res, 200, { ok: true });
    }
  }
  if (p === '/api/notifications' && m === 'GET') {
    const r = await q(`SELECT n.id, n.at, n.kind, n.text, n.issue_id, n.read_at, n.link FROM notifications n WHERE n.user_id = $1 ORDER BY n.id DESC LIMIT 40`, [me.id]);
    const un = (await q('SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL', [me.id])).rows[0].n;
    return json(res, 200, { unread: un, items: r.rows.map(x => Object.assign(x, { code: x.issue_id ? code(x.issue_id) : '' })) });
  }
  if (p === '/api/notifications/read' && m === 'POST') { await q('UPDATE notifications SET read_at = now() WHERE user_id = $1 AND read_at IS NULL', [me.id]); return json(res, 200, { ok: true }); }
  if (p === '/api/projects' && m === 'GET') {
    const r = await q(`SELECT p.id, p.name, p.description, p.open, p.active, p.is_default, (SELECT count(*)::int FROM sites st WHERE st.project_id = p.id) AS sites,
        (SELECT count(*)::int FROM issues i WHERE i.project_id = p.id AND i.status NOT IN ('rejected','duplicate','retest_passed')) AS open_issues
      FROM projects p WHERE $2 OR ${PROJ_VISIBLE} ORDER BY p.is_default DESC, p.name`, [me.id, me.role === 'admin']);
    return json(res, 200, { projects: r.rows });
  }

  // ----- files -----
  const canSee = f => me.role === 'admin' || f.user_id === me.id || f.shared;
  // Two ways in: small files as JSON (base64), and large ones (PDF, video) as the raw file body with the name in the address.
  const saveUpload = async (rawName, rawTitle, buf) => {
    const name = str(rawName, 200).replace(/[\\/\x00-\x1f]/g, '_').trim() || 'file';
    if (!buf.length) return json(res, 400, { error: 'That file is empty.' });
    if (buf.length > maxFor(name)) return json(res, 413, { error: 'This kind of file can be up to ' + mb(maxFor(name)) + '.' });
    const title = str(rawTitle, 120).trim() || name, hash = crypto.createHash('sha256').update(buf).digest('hex');
    // The same file, or the same name, opens the existing entry instead of creating a second one.
    const dup = (await q(`SELECT id, title, (hash = $1) AS same FROM files WHERE (hash = $1 OR lower(COALESCE(title, name)) = lower($2)) AND ($4 OR user_id = $3 OR shared) ORDER BY (hash = $1) DESC, id LIMIT 1`, [hash, title, me.id, me.role === 'admin'])).rows[0];
    if (dup) return json(res, 200, { id: dup.id, existing: true, same_content: dup.same, title: dup.title });
    const f = await parseUpload(name, buf);
    const r = await q('INSERT INTO files (user_id, name, title, hash, kind, mime, ext, size, content, data) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id', [me.id, name, title, hash, f.kind, f.mime, f.ext, buf.length, f.content ? JSON.stringify(f.content) : null, buf]);
    audit(req, me, 'file_uploaded', title, f.kind + ', ' + Math.ceil(buf.length / 1024) + ' KB' + (title !== name ? ', file ' + name : ''));
    return json(res, 200, { id: r.rows[0].id, kind: f.kind });
  };
  if (p === '/api/files' && m === 'POST') {
    const b = await readJson(req, MAX_FILE * 1.4 + 1e5);
    if (typeof b.data !== 'string' || !/^[A-Za-z0-9+/=]*$/.test(b.data)) return json(res, 400, { error: 'The file did not arrive correctly. Try again.' });
    return saveUpload(b.name, b.title, Buffer.from(b.data, 'base64'));
  }
  if (p === '/api/files/upload' && m === 'POST') {
    const name = u.searchParams.get('name') || 'file', len = +(req.headers['content-length'] || 0);
    if (len > maxFor(name)) return json(res, 413, { error: 'This kind of file can be up to ' + mb(maxFor(name)) + '.' });
    return saveUpload(name, u.searchParams.get('title') || '', await readBody(req, maxFor(name)));
  }
  if (p === '/api/files' && m === 'GET') {
    const r = await q(`SELECT f.id, f.created_at, COALESCE(f.title, f.name) AS name, f.name AS filename, f.kind, f.ext, f.size, f.shared, f.user_id, u.display_name AS owner,
        (SELECT count(*)::int FROM issues i WHERE i.file_id = f.id AND ($2 OR i.user_id = $1)) AS notes
      FROM files f JOIN users u ON u.id = f.user_id WHERE $2 OR f.user_id = $1 OR f.shared ORDER BY f.id DESC LIMIT 500`, [me.id, me.role === 'admin']);
    return json(res, 200, { files: r.rows, me });
  }
  let fm;
  if ((fm = /^\/api\/files\/(\d+)$/.exec(p)) && m === 'GET') {
    const f = (await q('SELECT f.id, f.created_at, COALESCE(f.title, f.name) AS name, f.kind, f.ext, f.size, f.shared, f.user_id, f.content, u.display_name AS owner FROM files f JOIN users u ON u.id = f.user_id WHERE f.id = $1', [+fm[1]])).rows[0];
    if (!f || !canSee(f)) return json(res, 404, { error: 'File not found.' });
    // A tester sees only their own comments and corrections; an administrator sees everyone's.
    const n = await q(`SELECT i.id, i.created_at, i.rect, i.selector, i.element_text, i.expected_text, i.comment, i.type, i.severity, i.status, i.user_id, u.display_name AS tester
      FROM issues i JOIN users u ON u.id = i.user_id WHERE i.file_id = $1 AND ($3 OR i.user_id = $2) ORDER BY i.id`, [f.id, me.id, me.role === 'admin']);
    return json(res, 200, { file: f, notes: n.rows.map(x => Object.assign(x, { code: code(x.id) })), me });
  }
  if ((fm = /^\/files\/raw\/(\d+)$/.exec(p)) && m === 'GET') {
    const head = (await q('SELECT id, name, mime, kind, user_id, shared, octet_length(data) AS size FROM files WHERE id = $1', [+fm[1]])).rows[0];
    if (!head || !canSee(head)) return json(res, 404, { error: 'File not found.' });
    // Videos and PDFs are read in parts (seeking, page by page), so only the bytes asked for are fetched from the database.
    const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if ((head.kind === 'video' || head.kind === 'pdf') && u.searchParams.get('download') !== '1') {
      const size = +head.size, hdr = { 'content-type': head.mime, 'accept-ranges': 'bytes', 'cache-control': 'private, max-age=600', 'x-content-type-options': 'nosniff' };
      if (head.kind === 'pdf') hdr['content-disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(head.name)}`;
      if (rg && (rg[1] !== '' || rg[2] !== '')) {
        let a = rg[1] === '' ? Math.max(0, size - +rg[2]) : +rg[1], z = rg[1] === '' ? size - 1 : (rg[2] === '' ? size - 1 : Math.min(+rg[2], size - 1));
        z = Math.min(z, a + 8e6 - 1);
        if (a >= size || a > z) return send(res, 416, '', { 'content-range': 'bytes */' + size });
        const part = (await q('SELECT substring(data from $2 for $3) AS d FROM files WHERE id = $1', [head.id, a + 1, z - a + 1])).rows[0].d;
        return send(res, 206, part, Object.assign(hdr, { 'content-range': 'bytes ' + a + '-' + z + '/' + size }));
      }
      const all = (await q('SELECT data FROM files WHERE id = $1', [head.id])).rows[0].data;
      return send(res, 200, all, hdr);
    }
    const f = Object.assign(head, (await q('SELECT data FROM files WHERE id = $1', [head.id])).rows[0]);
    const dl = u.searchParams.get('download') === '1'; if (dl) audit(req, me, 'file_downloaded', f.name, 'Original');
    return send(res, 200, f.data, Object.assign({ 'content-type': f.mime, 'cache-control': 'private, max-age=600', 'x-content-type-options': 'nosniff' }, dl || f.kind !== 'image' ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}` } : {}));
  }
  if ((fm = /^\/api\/files\/(\d+)\/notes$/.exec(p)) && m === 'POST') {
    const b = await readJson(req, 8e6);
    const f = (await q('SELECT id, COALESCE(title, name) AS name, kind, user_id, shared, content FROM files WHERE id = $1', [+fm[1]])).rows[0];
    if (!f || !canSee(f)) return json(res, 404, { error: 'File not found.' });
    let rect, selector, oldV = '', newV = '', comment = str(b.comment, 4000).trim(), shot = null;
    if (f.kind === 'image' || f.kind === 'pdf' || f.kind === 'video') {
      const n = k => Math.max(0, Math.min(1, +((b.rect || {})[k]) || 0));
      rect = { x: n('x'), y: n('y'), w: n('w'), h: n('h') }; selector = 'Image area';
      if (f.kind === 'pdf') { rect.page = Math.max(1, Math.min(100000, parseInt((b.rect || {}).page, 10) || 1)); selector = 'Page ' + rect.page; }
      if (f.kind === 'video') { const tt = Math.max(0, Math.min(86400, +((b.rect || {}).t) || 0)); rect.t = Math.round(tt * 10) / 10; selector = 'At ' + Math.floor(tt / 60) + ':' + String(Math.floor(tt % 60)).padStart(2, '0'); }
      if (!comment) return json(res, 400, { error: 'Write a comment before saving.' });
      const mm = typeof b.screenshot === 'string' && /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(b.screenshot);
      if (mm) { const data = Buffer.from(mm[2], 'base64'); if (data.length && data.length <= 5e6) shot = { mime: mm[1], data, w: Math.min(+b.shot_w || 0, 10000), h: Math.min(+b.shot_h || 0, 10000) }; }
    } else {
      const si = +b.sheet | 0, ri = +b.row | 0, ci = +b.col | 0, sh = f.content.sheets[si];
      if (!sh || !sh.rows[ri] || ci < 0 || ci >= Math.max(1, sh.rows[ri].length + 50)) return json(res, 400, { error: 'That cell is not in the file.' });
      oldV = String(sh.rows[ri][ci] == null ? '' : sh.rows[ri][ci]); newV = str(b.new_value, 4000);
      if (b.new_value === undefined || (newV === oldV && !comment)) return json(res, 400, { error: 'Type the corrected value, or write a comment.' });
      if (newV === oldV) newV = '';
      rect = { sheet: si, row: ri, col: ci };
      selector = f.kind === 'text' ? 'Line ' + (ri + 1) : (f.content.sheets.length > 1 ? sh.name + '!' : '') + colName(ci) + (ri + 1);
      if (!comment) comment = 'Value corrected.';
    }
    const projId = await defaultProject(), dueDays = String((await slaDays())[SEVERITIES.includes(b.severity) ? b.severity : 'medium']), cycleNow = await setting('cycle', '');
    const client = await poolNow().connect();
    try {
      await client.query('BEGIN');
      const r = await client.query(`INSERT INTO issues (user_id, cycle, page_url, page_path, page_title, selector, element_tag, element_text, expected_text, comment, type, severity, rect, user_agent, file_id, project_id, due_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16, now() + ($17 || ' days')::interval) RETURNING id`,
        [me.id, cycleNow, P + '/files#f=' + f.id, 'file: ' + f.name, f.name, selector, f.kind, oldV, newV, comment,
         TYPES.includes(b.type) ? b.type : (f.kind === 'table' || f.kind === 'text' ? 'data' : f.kind === 'pdf' ? 'content' : 'design'), SEVERITIES.includes(b.severity) ? b.severity : 'medium', JSON.stringify(rect), str(req.headers['user-agent'], 400), f.id, projId, dueDays]);
      const id = r.rows[0].id;
      { const tech = cleanTech(b.tech); if (tech) await client.query('UPDATE issues SET tech = $1 WHERE id = $2', [JSON.stringify(tech), id]); }
      if (shot) await client.query('INSERT INTO screenshots (issue_id, mime, width, height, data) VALUES ($1,$2,$3,$4,$5)', [id, shot.mime, shot.w, shot.h, shot.data]);
      await client.query('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,NULL,$3,$4)', [id, me.id, 'new', 'Logged on uploaded file']);
      await client.query('COMMIT');
      audit(req, me, 'issue_created', code(id), f.name + ' · ' + selector + (newV ? ': "' + oldV.slice(0, 60) + '" -> "' + newV.slice(0, 60) + '"' : ''));
      return json(res, 200, { id, code: code(id) });
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }

  // Open a tested website on its own address: make a narrow pass for that website and hand it over with a one-time ticket.
  if (p === '/go' && m === 'GET' && HOSTS_ON) {
    const want = parseInt(u.searchParams.get('site'), 10), site = want > 0 ? ST().SITES.get(want) : SITE();
    let to = u.searchParams.get('to') || '/'; if (!/^\/(?!\/)/.test(to) || to.startsWith(P + '/') || to === P) to = '/';
    if (!site) return send(res, 302, '', { location: P + '/home' });
    const pid = (await q('SELECT project_id FROM sites WHERE id = $1', [site.id])).rows[0];
    if (!pid || !(await canSeeProject(me, pid.project_id))) return send(res, 302, '', { location: P + '/home' });
    const token = crypto.randomBytes(32).toString('base64url'), ticket = crypto.randomBytes(24).toString('base64url');
    await q("DELETE FROM site_sessions WHERE expires_at < now()");
    await q("INSERT INTO site_sessions (token, ticket, ticket_expires, user_id, site_id, parent, expires_at) VALUES ($1,$2, now() + interval '60 seconds', $3,$4,$5, now() + interval '12 hours')", [token, ticket, me.id, site.id, sidOf(req) || '']);
    return send(res, 302, '', { location: protoOf(req) + '://' + siteHostName(site.id, orgNow()) + P + '/enter?t=' + ticket + '&to=' + encodeURIComponent(to) });
  }
  // ----- platform owner: administrators of the first organization create and manage the other organizations -----
  if (p.startsWith('/api/platform/')) {
    if (me.role !== 'admin' || orgNow() !== 1) return json(res, 403, { error: 'Only the platform owner can do this.' });
    const pp = p.slice('/api/platform'.length); let om;
    if (pp === '/orgs' && m === 'GET') {
      const rows = [];
      for (const o of ORGS.values()) {
        const c = await inOrg(o.id, async () => (await q("SELECT (SELECT count(*)::int FROM users WHERE active) AS people, (SELECT count(*)::int FROM issues) AS issues, (SELECT count(*)::int FROM sites) AS websites, (SELECT string_agg(username, ', ' ORDER BY id) FROM users WHERE role = 'admin' AND active) AS admins, (SELECT max(at) FROM activity_log) AS last_activity")).rows[0]).catch(() => ({}));
        rows.push(Object.assign({ id: o.id, name: o.name, active: o.active, main: o.id === 1 }, c));
      }
      return json(res, 200, { orgs: rows });
    }
    if (pp === '/orgs' && m === 'POST') {
      const b = await readJson(req), name = str(b.name, 80).trim(), admin = str(b.admin_username, 80).trim().toLowerCase(), email = str(b.admin_email, 160).trim().toLowerCase();
      if (name.length < 2) return json(res, 400, { error: 'Enter a name for the organization.' });
      if ([...ORGS.values()].some(o => o.name.toLowerCase() === name.toLowerCase())) return json(res, 400, { error: 'An organization with this name already exists.' });
      if (!/^[a-z0-9._@-]{2,80}$/.test(admin)) return json(res, 400, { error: 'User names use letters, digits, dot, dash, underscore or @.' });
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(res, 400, { error: 'That email address does not look right.' });
      if ((await gq('SELECT 1 FROM spotfix_global.directory WHERE username = $1', [admin])).rows[0]) return json(res, 400, { error: 'That user name is already in use. Choose another for the new administrator.' });
      const site = str(b.website, 300).trim() ? (await checkSiteDns(b.website, req)).origin : 'https://example.com';
      const made = await createOrg(name, admin, str(b.admin_name, 120).trim(), email, site);
      let emailed = false;
      if (email && await mailConfig()) { if ((await setting('base_url', '')) === '') await q("INSERT INTO settings (key, value) VALUES ('base_url', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [selfOrigin(req)]);
        emailed = await emailTo(email, 'Spotfix: your organization is ready', 'A Spotfix space was created for "' + name + '" and you are its administrator. Your user name is "' + admin + '". Open the link to choose your password. The link works once and for 14 days.', P + '/invite?t=' + made.invite, 'Set Up Your Account', null).then(x => x !== false).catch(() => false); }
      audit(req, me, 'org_created', name, 'First administrator: ' + admin + (emailed ? ', invite emailed' : ''));
      return json(res, 200, { id: made.id, invite: made.invite, emailed });
    }
    if ((om = /^\/orgs\/(\d+)$/.exec(pp)) && m === 'PATCH') {
      const o = ORGS.get(+om[1]), b = await readJson(req); if (!o) return json(res, 404, { error: 'Organization not found.' });
      if (b.name !== undefined) { const nm = str(b.name, 80).trim(); if (nm.length < 2) return json(res, 400, { error: 'Enter a name for the organization.' });
        if ([...ORGS.values()].some(x => x.id !== o.id && x.name.toLowerCase() === nm.toLowerCase())) return json(res, 400, { error: 'An organization with this name already exists.' });
        await gq('UPDATE spotfix_global.orgs SET name = $1 WHERE id = $2', [nm, o.id]); audit(req, me, 'org_changed', nm, 'Renamed from ' + o.name); o.name = nm; }
      if (b.active !== undefined) { if (o.id === 1) return json(res, 400, { error: 'The main organization cannot be switched off.' });
        await gq('UPDATE spotfix_global.orgs SET active = $1 WHERE id = $2', [b.active === true, o.id]); o.active = b.active === true;
        audit(req, me, 'org_changed', o.name, o.active ? 'Switched on' : 'Switched off. Its people cannot sign in; its data is kept.'); }
      return json(res, 200, { ok: true });
    }
    // A fresh set-up link for an organization's administrator, for when they are locked out. It replaces their password.
    if ((om = /^\/orgs\/(\d+)\/admin-link$/.exec(pp)) && m === 'POST') {
      const o = ORGS.get(+om[1]); if (!o || o.id === 1) return json(res, 404, { error: 'Organization not found.' });
      const r = await inOrg(o.id, async () => { const a = (await q("SELECT id, username FROM users WHERE role = 'admin' AND active ORDER BY id LIMIT 1")).rows[0]; if (!a) return null; const tk = newInvite();
        await q("UPDATE users SET pw_hash = '', invite_token = $1, invite_expires = now() + interval '14 days' WHERE id = $2", [tk, a.id]); await q('DELETE FROM sessions WHERE user_id = $1', [a.id]); return { username: a.username, invite: tk }; });
      if (!r) return json(res, 400, { error: 'This organization has no active administrator.' });
      audit(req, me, 'org_changed', o.name, 'New set-up link made for administrator ' + r.username);
      return json(res, 200, r);
    }
    return json(res, 404, { error: 'Not found.' });
  }

  // ----- admin only below -----
  if (!p.startsWith('/api/admin/')) return json(res, 404, { error: 'Not found.' });
  if (me.role !== 'admin') return json(res, 403, { error: 'Only an administrator can do this.' });
  const ap = p.slice('/api/admin'.length);
  if (ap === '/agents' || ap.startsWith('/agents/')) return agents.admin(req, res, u, ap, me, m);

  if (ap === '/issues' && m === 'GET') {
    const f = issueFilter(u.searchParams);
    const r = await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} ${f.sql} ORDER BY i.id DESC LIMIT 2000`, f.vals);
    const counts = await q('SELECT status, count(*)::int AS n FROM issues GROUP BY status');
    return json(res, 200, { issues: r.rows.map(x => Object.assign(x, { code: code(x.id) })), counts: Object.fromEntries(counts.rows.map(x => [x.status, x.n])) });
  }
  if (m === 'GET' && (mt = /^\/issues\/(\d+)$/.exec(ap))) {
    const r = await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} WHERE i.id = $1`, [+mt[1]]);
    if (!r.rows[0]) return json(res, 404, { error: 'Issue not found.' });
    const h = await q('SELECT h.at, h.from_status, h.to_status, h.note, COALESCE(u.display_name, \'Automation\') AS by FROM issue_history h LEFT JOIN users u ON u.id = h.user_id WHERE h.issue_id = $1 ORDER BY h.id', [+mt[1]]);
    const d = await q(`SELECT i.id, i.comment, u.display_name AS tester FROM issues i JOIN users u ON u.id = i.user_id WHERE i.merged_into = $1 ORDER BY i.id`, [+mt[1]]);
    const sgq = await q(`SELECT ${SUG_COLS} FROM issue_suggestions sg WHERE sg.issue_id = $1 AND sg.status = 'pending'`, [r.rows[0].id]);
    return json(res, 200, { suggestion: sgq.rows[0] ? Object.assign(sgq.rows[0], { duplicate_code: sgq.rows[0].duplicate_of ? code(sgq.rows[0].duplicate_of) : '' }) : null, issue: Object.assign(r.rows[0], { code: code(r.rows[0].id), tech: (await q('SELECT tech FROM issues WHERE id = $1', [r.rows[0].id])).rows[0].tech }), fixes: await fixList(r.rows[0].id), history: h.rows, duplicates: d.rows.map(x => Object.assign(x, { code: code(x.id) })) });
  }
  if (m === 'PATCH' && (mt = /^\/issues\/(\d+)$/.exec(ap))) {
    const b = await readJson(req), id = +mt[1];
    const cur = await q('SELECT status, type, severity, admin_note, assigned_to FROM issues WHERE id = $1', [id]);
    if (!cur.rows[0]) return json(res, 404, { error: 'Issue not found.' });
    const sets = [], vals = [];
    const set = (col, v) => { vals.push(v); sets.push(col + ' = $' + vals.length); };
    if (b.status !== undefined) { if (!STATUSES.includes(b.status) || b.status === 'duplicate') return json(res, 400, { error: 'Unknown status. To mark a duplicate, use merge.' }); set('status', b.status); set('merged_into', null); }
    if (b.type !== undefined && TYPES.includes(b.type)) set('type', b.type);
    if (b.severity !== undefined && SEVERITIES.includes(b.severity)) set('severity', b.severity);
    if (b.admin_note !== undefined) set('admin_note', str(b.admin_note, 4000));
    if (b.assigned_to !== undefined) set('assigned_to', str(b.assigned_to, 120));
    let newOwner;
    if (b.assignee_id !== undefined) {
      if (b.assignee_id === null || b.assignee_id === '') { set('assignee_id', null); set('assigned_to', ''); newOwner = null; }
      else { const au = (await q('SELECT id, display_name FROM users WHERE id = $1 AND active', [+b.assignee_id])).rows[0]; if (!au) return json(res, 400, { error: 'That person cannot be given issues. Pick an active user.' }); set('assignee_id', au.id); set('assigned_to', au.display_name); newOwner = au; }
    }
    if (b.priority !== undefined) { if (!PRIORITIES.includes(b.priority)) return json(res, 400, { error: 'Unknown priority.' }); set('priority', b.priority); }
    if (b.due_at !== undefined) {
      if (b.due_at === null || b.due_at === '') { set('due_at', null); set('due_manual', true); }
      else { const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(b.due_at)) ? b.due_at + 'T23:59:59' : b.due_at); if (isNaN(d)) return json(res, 400, { error: 'That date does not look right.' }); set('due_at', d.toISOString()); set('due_manual', true); }
    }
    if (!sets.length) return json(res, 400, { error: 'Nothing to change.' });
    vals.push(id);
    await q(`UPDATE issues SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
    if (b.status !== undefined && b.status !== cur.rows[0].status)
    { await q('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,$3,$4,$5)', [id, me.id, cur.rows[0].status, b.status, str(b.note, 1000)]); rulesSoon('status', id); }
    const c0 = cur.rows[0], ch = [];
    if (b.status !== undefined && b.status !== c0.status) ch.push(`status: ${c0.status} -> ${b.status}` + (b.note ? ` (${str(b.note, 200)})` : ''));
    if (TYPES.includes(b.type) && b.type !== c0.type) ch.push(`type: ${c0.type} -> ${b.type}`);
    if (SEVERITIES.includes(b.severity) && b.severity !== c0.severity) ch.push(`severity: ${c0.severity} -> ${b.severity}`);
    if (b.assigned_to !== undefined && str(b.assigned_to, 120) !== c0.assigned_to) ch.push(`assigned to: "${c0.assigned_to}" -> "${str(b.assigned_to, 120)}"`);
    if (b.admin_note !== undefined && str(b.admin_note, 4000) !== c0.admin_note) ch.push('reviewer note changed');
    if (newOwner !== undefined) { ch.push('owner: ' + (newOwner ? newOwner.display_name : 'nobody')); if (newOwner && newOwner.id !== me.id) await notify(newOwner.id, id, 'assigned', code(id) + ' was given to you by ' + me.display_name + '.'); }
    if (b.priority !== undefined) ch.push('priority: ' + b.priority);
    if (b.due_at !== undefined) ch.push('due: ' + (b.due_at || 'none'));
    // A new severity moves the deadline, unless someone set the date by hand.
    if (SEVERITIES.includes(b.severity) && b.severity !== c0.severity && b.due_at === undefined) await q("UPDATE issues SET due_at = created_at + ($1 || ' days')::interval WHERE id = $2 AND NOT due_manual", [String((await slaDays())[b.severity]), id]);
    if (b.status !== undefined && b.status !== c0.status) { const who = (await q('SELECT user_id, assignee_id FROM issues WHERE id = $1', [id])).rows[0], txt = code(id) + ' moved to ' + b.status.replace(/_/g, ' ') + ' by ' + me.display_name + (b.note ? ': ' + str(b.note, 160) : '.');
      if (who.user_id !== me.id && ['needs_clarification', 'fixed', 'rejected'].includes(b.status)) await notify(who.user_id, id, 'status', txt); if (who.assignee_id && who.assignee_id !== me.id && !newOwner) await notify(who.assignee_id, id, 'status', txt); }
    if (ch.length) audit(req, me, 'issue_updated', code(id), ch.join('; '));
    return json(res, 200, { ok: true });
  }
  // ----- email and WhatsApp settings. Passwords and tokens are write-only. -----
  if (ap === '/messaging' && m === 'GET') {
    const g = k => setting(k, ''), ob = await q('SELECT at, channel, recipient, subject, status, error FROM outbox ORDER BY id DESC LIMIT 30');
    return json(res, 200, { mail: { on: (await g('mail_on')) === '1', host: await g('mail_host'), port: +(await setting('mail_port', '587')), user: await g('mail_user'), pass_set: !!(await g('mail_pass')), from: await g('mail_from'), name: await setting('mail_name', 'Spotfix'), ready: !!(await mailConfig()) },
      whatsapp: { on: (await g('wa_on')) === '1', phone_id: await g('wa_phone_id'), template: await g('wa_template'), lang: await setting('wa_lang', 'en'), version: await setting('wa_version', 'v26.0'), token_set: !!(await g('wa_token')), ready: !!(await waConfig()) },
      base_url: (await g('base_url')) || selfOrigin(req), outbox: ob.rows });
  }
  if (ap === '/messaging' && m === 'PUT') {
    const b = await readJson(req), up = (k, v) => q('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, String(v)]), mm = b.mail || {}, w = b.whatsapp || {};
    if (mm.host !== undefined) { const h = str(mm.host, 200).trim().toLowerCase(); if (h && (!/^[a-z0-9.-]+$/.test(h) || !(await guard.publicHost(h)))) return json(res, 400, { error: 'The mail server must be a public server name, for example smtp.example.com.' }); await up('mail_host', h); }
    if (mm.port !== undefined) { const pn = +mm.port; if (![25, 465, 587, 2525].includes(pn) && !process.env.ALLOW_PRIVATE) return json(res, 400, { error: 'Use mail port 587, 465, 2525 or 25.' }); await up('mail_port', pn); }
    if (mm.user !== undefined) await up('mail_user', str(mm.user, 200).trim());
    if (typeof mm.pass === 'string' && mm.pass) await up('mail_pass', mm.pass.slice(0, 400));
    if (mm.clear_pass === true) await up('mail_pass', '');
    if (mm.from !== undefined) { const f = str(mm.from, 200).trim().toLowerCase(); if (f && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f)) return json(res, 400, { error: 'The "from" address does not look right.' }); await up('mail_from', f); }
    if (mm.name !== undefined) await up('mail_name', str(mm.name, 80).replace(/[\r\n"<>]/g, '').trim() || 'Spotfix');
    if (typeof mm.on === 'boolean') await up('mail_on', mm.on ? '1' : '0');
    if (w.phone_id !== undefined) { const v = str(w.phone_id, 40).trim(); if (v && !/^\d{5,30}$/.test(v)) return json(res, 400, { error: 'The WhatsApp phone number ID is a number from Meta, digits only.' }); await up('wa_phone_id', v); }
    if (w.template !== undefined) { const v = str(w.template, 100).trim(); if (v && !/^[a-z0-9_]+$/.test(v)) return json(res, 400, { error: 'A WhatsApp template name uses lower-case letters, digits and underscores.' }); await up('wa_template', v); }
    if (w.lang !== undefined) { const v = str(w.lang, 12).trim(); if (v && !/^[a-z]{2}(_[A-Z]{2})?$/.test(v)) return json(res, 400, { error: 'Template language looks like en, ar or en_US.' }); await up('wa_lang', v || 'en'); }
    if (w.version !== undefined) { const v = str(w.version, 10).trim(); if (v && !/^v\d{1,3}\.\d$/.test(v)) return json(res, 400, { error: 'The API version looks like v26.0.' }); await up('wa_version', v || 'v26.0'); }
    if (typeof w.token === 'string' && w.token) await up('wa_token', w.token.trim().slice(0, 600));
    if (w.clear_token === true) await up('wa_token', '');
    if (typeof w.on === 'boolean') await up('wa_on', w.on ? '1' : '0');
    if (w.base !== undefined && process.env.ALLOW_PRIVATE) await up('wa_base', str(w.base, 200).trim());
    if (b.base_url !== undefined) { let o = ''; try { o = new URL(String(b.base_url)).origin; } catch {} if (!o) return json(res, 400, { error: 'The Spotfix address does not look right.' }); await up('base_url', o); } else if (!(await setting('base_url', ''))) await up('base_url', selfOrigin(req));
    audit(req, me, 'settings_changed', 'Email and WhatsApp', 'Email ' + ((await mailConfig()) ? 'on' : 'off') + ', WhatsApp ' + ((await waConfig()) ? 'on' : 'off') + ((typeof mm.pass === 'string' && mm.pass) ? ', mail password replaced' : '') + ((typeof w.token === 'string' && w.token) ? ', WhatsApp token replaced' : ''));
    return json(res, 200, { ok: true, mail_ready: !!(await mailConfig()), whatsapp_ready: !!(await waConfig()) });
  }
  if (ap === '/messaging/test' && m === 'POST') {
    const b = await readJson(req), to = str(b.to, 200).trim();
    if (b.channel === 'whatsapp') { const cfg = await waConfig(); if (!cfg) return json(res, 400, { error: 'Turn WhatsApp on and fill in the token, phone number ID and template first.' });
      try { await channels.sendWhatsApp(cfg, to, 'This is a test alert from Spotfix.'); await logSend('whatsapp', to, 'Test message', me.id); return json(res, 200, { ok: true }); } catch (e) { await logSend('whatsapp', to, 'Test message', me.id, e); return json(res, 502, { error: str(e.message, 300) }); } }
    const cfg = await mailConfig(); if (!cfg) return json(res, 400, { error: 'Turn email on and fill in the mail server and the "from" address first.' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) return json(res, 400, { error: 'Enter the email address to send the test to.' });
    if (!(await guard.publicHost(cfg.host))) return json(res, 400, { error: 'The mail server must be a public server name.' });
    try { await channels.sendEmail(cfg, to, 'Spotfix: test email', 'This is a test email from Spotfix. Email alerts are working.', channels.emailHtml('Spotfix: test email', 'This is a test email from Spotfix. Email alerts are working.', (await setting('base_url', '')) + P + '/home', 'Open Spotfix')); await logSend('email', to, 'Test email', me.id); return json(res, 200, { ok: true }); }
    catch (e) { await logSend('email', to, 'Test email', me.id, e); return json(res, 502, { error: 'The mail server refused: ' + str(e.message, 260) }); }
  }
  // ----- assignments -----
  if (ap === '/task-audience' && m === 'GET') {
    const org = await q("SELECT organization AS v, count(*)::int AS n FROM users WHERE active AND role <> 'admin' AND organization <> '' GROUP BY 1 ORDER BY 1"), dep = await q("SELECT department AS v, count(*)::int AS n FROM users WHERE active AND role <> 'admin' AND department <> '' GROUP BY 1 ORDER BY 1");
    const us = await q("SELECT id, display_name, organization, department, role FROM users WHERE active AND role <> 'admin' ORDER BY display_name"), pr = await q('SELECT id, name FROM projects WHERE active ORDER BY is_default DESC, name');
    return json(res, 200, { organizations: org.rows, departments: dep.rows, users: us.rows, projects: pr.rows, field_types: FIELD_TYPES });
  }
  // ----- weekly digest -----
  if (ap === '/digest' && m === 'GET') return json(res, 200, { config: await digestConfig(), mail_ready: !!(await mailConfig()), preview: digestText(await digestData()), data: await digestData(), last: await setting('digest_last', ''), timezone: process.env.REPORT_TIMEZONE || 'Asia/Riyadh' });
  if (ap === '/digest' && m === 'PUT') {
    const b = await readJson(req), cur = await digestConfig();
    const day = parseInt(b.day, 10), hour = parseInt(b.hour, 10);
    if (b.day !== undefined && !(day >= 0 && day <= 6)) return json(res, 400, { error: 'Choose a day of the week.' });
    if (b.hour !== undefined && !(hour >= 0 && hour <= 23)) return json(res, 400, { error: 'Choose an hour between 0 and 23.' });
    let extra = cur.extra;
    if (b.extra !== undefined) { extra = [...new Set((Array.isArray(b.extra) ? b.extra : String(b.extra).split(/[\s,;]+/)).map(x => String(x).trim().toLowerCase()).filter(Boolean))];
      if (extra.length > 20) return json(res, 400, { error: 'Up to 20 extra addresses.' });
      const bad = extra.find(x => !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(x) || x.length > 160); if (bad) return json(res, 400, { error: '"' + bad.slice(0, 60) + '" does not look like an email address.' }); }
    const next = { on: b.on === undefined ? cur.on : b.on === true, day: b.day === undefined ? cur.day : day, hour: b.hour === undefined ? cur.hour : hour, extra };
    if (next.on && !(await mailConfig())) return json(res, 400, { error: 'Set up and switch on email first. The digest is sent by email.' });
    await q("INSERT INTO settings (key, value) VALUES ('digest', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(next)]);
    audit(req, me, 'settings_changed', 'weekly digest', next.on ? 'On, day ' + next.day + ', ' + next.hour + ':00, ' + next.extra.length + ' extra recipients' : 'Off');
    return json(res, 200, { ok: true, config: next });
  }
  if (ap === '/digest/send' && m === 'POST') {
    if (!(await mailConfig())) return json(res, 400, { error: 'Set up and switch on email first.' });
    const b = await readJson(req), mine = mailOf((await q('SELECT email, username FROM users WHERE id = $1', [me.id])).rows[0]);
    if (b.scheduled === true) { await digestTick(); return json(res, 200, { checked: true, last: await setting('digest_last', '') }); } // run the weekly check now; it still sends only on its day, once
    if (b.everyone === true) { const n = await sendDigest(); audit(req, me, 'digest_sent', 'weekly digest', n + ' recipients'); return json(res, 200, { sent: n }); }
    if (!mine) return json(res, 400, { error: 'Add your email address under My Details to get a preview.' });
    const n = await sendDigest(mine); return json(res, n ? 200 : 502, n ? { sent: n, to: mine } : { error: 'The email could not be sent. See the delivery log.' });
  }

  // ----- automation rules -----
  if (ap === '/rules' && m === 'GET') {
    const rules = (await q('SELECT r.*, u.display_name AS by_name FROM rules r LEFT JOIN users u ON u.id = r.created_by ORDER BY r.position, r.id')).rows;
    const runs = (await q('SELECT rr.id, rr.at, rr.issue_id, rr.summary, r.name AS rule FROM rule_runs rr JOIN rules r ON r.id = rr.rule_id ORDER BY rr.id DESC LIMIT 40')).rows;
    const users = (await q("SELECT id, display_name, role FROM users WHERE active AND pw_hash <> '' ORDER BY display_name")).rows;
    const sites = (await q('SELECT id, name FROM sites ORDER BY name')).rows, projects = (await q('SELECT id, name FROM projects ORDER BY name')).rows;
    return json(res, 200, { rules, runs, users, sites, projects, severities: SEVERITIES, priorities: PRIORITIES, statuses: STATUSES });
  }
  if (ap === '/rules' && m === 'POST') {
    const r = await cleanRule(await readJson(req)); if (r.error) return json(res, 400, r);
    if ((await q('SELECT count(*)::int AS n FROM rules')).rows[0].n >= 50) return json(res, 400, { error: 'There can be up to 50 rules. Remove one first.' });
    const id = (await q('INSERT INTO rules (name, active, trigger, conds, acts, position, created_by) VALUES ($1,$2,$3,$4,$5,(SELECT coalesce(max(position), 0) + 1 FROM rules),$6) RETURNING id', [r.name, r.active, r.trigger, JSON.stringify(r.conds), JSON.stringify(r.acts), me.id])).rows[0].id;
    audit(req, me, 'rule_created', r.name, 'Runs when an issue ' + (r.trigger === 'created' ? 'is logged' : r.trigger === 'status' ? 'changes status' : 'is overdue'));
    return json(res, 200, { id });
  }
  if (ap === '/rules/run-overdue' && m === 'POST') return json(res, 200, { acted: await overdueRules() });
  if (ap === '/rules/preview' && m === 'POST') {
    const r = await cleanRule(Object.assign({ name: 'preview' }, await readJson(req))); if (r.error) return json(res, 400, r);
    const open = (await q(`SELECT * FROM issues WHERE status IN ${BEFORE_FIX}` + (r.trigger === 'overdue' ? ` AND due_at IS NOT NULL AND due_at < now() - ('${r.conds.overdue_days | 0} days')::interval` : ''))).rows;
    const hit = open.filter(i => ruleMatches(Object.assign({}, r, { trigger: r.trigger === 'status' ? 'created' : r.trigger }), i));
    return json(res, 200, { open: open.length, matching: hit.length, examples: hit.slice(0, 5).map(i => code(i.id)) });
  }
  let rm;
  if ((rm = /^\/rules\/(\d+)$/.exec(ap)) && m === 'PUT') {
    const b = await readJson(req), cur = (await q('SELECT * FROM rules WHERE id = $1', [+rm[1]])).rows[0]; if (!cur) return json(res, 404, { error: 'Rule not found.' });
    if (b.name === undefined && b.trigger === undefined) { // switch on or off, or move up or down
      if (b.active !== undefined) { await q('UPDATE rules SET active = $1 WHERE id = $2', [b.active === true, cur.id]); audit(req, me, 'rule_changed', cur.name, b.active === true ? 'Switched on' : 'Switched off'); }
      if (b.move === 'up' || b.move === 'down') { const o = (await q(`SELECT id, position FROM rules WHERE position ${b.move === 'up' ? '<' : '>'} $1 ORDER BY position ${b.move === 'up' ? 'DESC' : 'ASC'} LIMIT 1`, [cur.position])).rows[0];
        if (o) { await q('UPDATE rules SET position = $1 WHERE id = $2', [o.position, cur.id]); await q('UPDATE rules SET position = $1 WHERE id = $2', [cur.position, o.id]); } }
      return json(res, 200, { ok: true });
    }
    const r = await cleanRule(b); if (r.error) return json(res, 400, r);
    await q('UPDATE rules SET name = $1, active = $2, trigger = $3, conds = $4, acts = $5 WHERE id = $6', [r.name, r.active, r.trigger, JSON.stringify(r.conds), JSON.stringify(r.acts), cur.id]);
    audit(req, me, 'rule_changed', r.name, 'Edited'); return json(res, 200, { ok: true });
  }
  if (rm && m === 'DELETE') { const cur = (await q('DELETE FROM rules WHERE id = $1 RETURNING name', [+rm[1]])).rows[0]; if (!cur) return json(res, 404, { error: 'Rule not found.' }); audit(req, me, 'rule_deleted', cur.name, ''); return json(res, 200, { ok: true }); }

  if (ap === '/tasks' && m === 'GET') {
    const r = await q(`SELECT ${TASK_COLS}, (SELECT count(*)::int FROM task_assignees ta WHERE ta.task_id = t.id) AS assigned, (SELECT count(*)::int FROM task_assignees ta WHERE ta.task_id = t.id AND ta.status = 'done') AS done FROM tasks t ORDER BY t.active DESC, t.id DESC LIMIT 300`);
    return json(res, 200, { tasks: r.rows.map(x => Object.assign(x, { overdue: x.active && x.past_due ? x.assigned - x.done : 0 })) });
  }
  if (ap === '/tasks' && m === 'POST') {
    const b = await readJson(req), title = str(b.title, 160).trim(), kind = b.kind === 'collect' ? 'collect' : 'test';
    if (!title) return json(res, 400, { error: 'Give the task a title.' });
    const fields = cleanFields(b.fields, kind), aud = cleanAudience(b.audience || {});
    let due = null; if (b.due_at) { due = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(b.due_at)) ? b.due_at + 'T23:59:59' : b.due_at); if (isNaN(due)) return json(res, 400, { error: 'That due date does not look right.' }); }
    const site = b.site_id && ST().SITES.has(+b.site_id) ? +b.site_id : null, pth = str(b.path, 300).trim();
    const id = (await q('INSERT INTO tasks (created_by, title, instructions, kind, site_id, path, due_at, fields, audience) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id', [me.id, title, str(b.instructions, 4000).trim(), kind, site, pth && !pth.startsWith('/') ? '/' + pth : pth, due, JSON.stringify(fields), JSON.stringify(aud)])).rows[0].id;
    const n = await syncTasks('t.id = $1', [id]);
    audit(req, me, 'task_created', title, (kind === 'collect' ? 'Collect data' : 'Test') + ', given to ' + n + ' people' + (due ? ', due ' + due.toISOString().slice(0, 10) : ''));
    return json(res, 200, { id, assigned: n });
  }
  let tm;
  if ((tm = /^\/tasks\/(\d+)(\/remind|\/export\.xlsx)?$/.exec(ap))) {
    const id = +tm[1], t = (await q(`SELECT ${TASK_COLS} FROM tasks t WHERE t.id = $1`, [id])).rows[0];
    if (!t) return json(res, 404, { error: 'Task not found.' });
    const people = () => q(`SELECT u.id, u.display_name, u.username, u.email, u.organization, u.department, u.designation, ta.status, ta.done_at, ta.answers, ta.note, ta.assigned_at
      FROM task_assignees ta JOIN users u ON u.id = ta.user_id WHERE ta.task_id = $1 ORDER BY u.organization, u.department, u.display_name`, [id]);
    if (!tm[2] && m === 'GET') { await syncTasks('t.id = $1', [id]); return json(res, 200, { task: t, people: (await people()).rows }); }
    if (!tm[2] && m === 'PATCH') {
      const b = await readJson(req);
      if (b.title !== undefined) { const v = str(b.title, 160).trim(); if (!v) return json(res, 400, { error: 'Give the task a title.' }); await q('UPDATE tasks SET title = $1 WHERE id = $2', [v, id]); }
      if (b.instructions !== undefined) await q('UPDATE tasks SET instructions = $1 WHERE id = $2', [str(b.instructions, 4000).trim(), id]);
      if (b.due_at !== undefined) { let due = null; if (b.due_at) { due = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(b.due_at)) ? b.due_at + 'T23:59:59' : b.due_at); if (isNaN(due)) return json(res, 400, { error: 'That due date does not look right.' }); } await q('UPDATE tasks SET due_at = $1 WHERE id = $2', [due, id]); await q('UPDATE task_assignees SET reminded_soon = FALSE, reminded_late = FALSE WHERE task_id = $1 AND status = $2', [id, 'pending']); }
      if (typeof b.active === 'boolean') await q('UPDATE tasks SET active = $1 WHERE id = $2', [b.active, id]);
      if (b.fields !== undefined) { if ((await q("SELECT 1 FROM task_assignees WHERE task_id = $1 AND status = 'done' LIMIT 1", [id])).rows[0]) return json(res, 400, { error: 'People have already answered. The questions can no longer be changed; create a new task instead.' }); await q('UPDATE tasks SET fields = $1 WHERE id = $2', [JSON.stringify(cleanFields(b.fields, t.kind)), id]); }
      audit(req, me, 'task_changed', t.title, Object.keys(b).join(', ') + (b.active === false ? ' (closed)' : ''));
      return json(res, 200, { ok: true });
    }
    if (!tm[2] && m === 'DELETE') { await q('DELETE FROM tasks WHERE id = $1', [id]); audit(req, me, 'task_deleted', t.title, ''); return json(res, 200, { ok: true }); }
    if (tm[2] === '/remind' && m === 'POST') {
      if (!t.active) return json(res, 400, { error: 'This task is closed.' });
      const r = await q("SELECT user_id FROM task_assignees WHERE task_id = $1 AND status = 'pending'", [id]);
      for (const x of r.rows) await notify(x.user_id, null, 'task', 'Reminder: ' + t.title + (t.due_at ? ' (due ' + new Date(t.due_at).toISOString().slice(0, 10) + ')' : ''), P + '/tasks#t=' + id);
      audit(req, me, 'task_reminded', t.title, r.rows.length + ' people reminded'); return json(res, 200, { reminded: r.rows.length });
    }
    if (tm[2] === '/export.xlsx' && m === 'GET') {
      const rows = (await people()).rows, wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Answers'), safe = v => (typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" : '') + (v == null ? '' : v);
      ws.columns = [['Full Name', 26], ['Email', 28], ['Ministry Or Organization', 28], ['Department', 22], ['Designation', 22], ['Status', 12], ['Completed', 20], ...t.fields.map(f => [f.label + (f.unit ? ' (' + f.unit + ')' : ''), 24]), ['Comment', 40]].map(([header, width]) => ({ header, width }));
      rows.forEach(x => ws.addRow([safe(x.display_name), safe(x.email || x.username), safe(x.organization), safe(x.department), safe(x.designation), x.status === 'done' ? 'Done' : 'Pending', x.done_at, ...t.fields.map(f => { const v = (x.answers || {})[f.key]; return f.type === 'number' && typeof v === 'number' ? v : safe(v === undefined ? '' : f.type === 'yesno' ? (v === 'yes' ? 'Yes' : 'No') : String(v)); }), safe(x.note)]));
      ws.getRow(1).font = { bold: true }; ws.views = [{ state: 'frozen', ySplit: 1 }];
      const info = wb.addWorksheet('Task'); [['Title', t.title], ['Kind', t.kind === 'collect' ? 'Collect data' : 'Test'], ['Instructions', t.instructions], ['Website', t.site || ''], ['Page', t.path], ['Due', t.due_at], ['Given To', rows.length], ['Done', rows.filter(x => x.status === 'done').length]].forEach(rw => info.addRow(rw)); info.getColumn(1).width = 16; info.getColumn(2).width = 70;
      audit(req, me, 'export_excel', 'Task answers', t.title + ', ' + rows.length + ' people');
      return send(res, 200, Buffer.from(await wb.xlsx.writeBuffer()), { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="spotfix-task-${id}-${new Date().toISOString().slice(0, 10)}.xlsx"` });
    }
  }
  if (ap === '/tasks-remind-now' && m === 'POST') return json(res, 200, { sent: await taskReminders() });
  // ----- AI service settings. The key is write-only: it is stored, used by the server, and never sent back to a browser. -----
  if (ap === '/ai' && m === 'GET') return json(res, 200, { provider: await setting('ai_provider', 'off'), base: await setting('ai_base', ''), model: await setting('ai_model', ''), key_set: !!(await setting('ai_key', '')), shots: (await setting('ai_shots', '0')) === '1' });
  if (ap === '/ai' && m === 'PUT') {
    const b = await readJson(req), up = (k, v) => q('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, v]);
    if (b.provider !== undefined) { if (!['off', 'anthropic', 'openai'].includes(b.provider)) return json(res, 400, { error: 'Unknown AI service.' }); await up('ai_provider', b.provider); }
    if (b.base !== undefined) { const v = str(b.base, 300).trim(); if (v) { let h; try { h = new URL(v); } catch { return json(res, 400, { error: 'That service address does not look right.' }); } if (!/^https?:$/.test(h.protocol) || !(await guard.publicHost(h.hostname))) return json(res, 400, { error: 'The AI service address must be a public web address.' }); } await up('ai_base', v); }
    if (b.model !== undefined) await up('ai_model', str(b.model, 120).trim());
    if (typeof b.key === 'string' && b.key.trim()) await up('ai_key', b.key.trim().slice(0, 400));
    if (b.clear_key === true) await up('ai_key', '');
    if (typeof b.shots === 'boolean') await up('ai_shots', b.shots ? '1' : '0');
    audit(req, me, 'settings_changed', 'AI assistant', 'Service: ' + (await setting('ai_provider', 'off')) + ', model: ' + ((await setting('ai_model', '')) || 'none') + ', screenshots sent: ' + ((await setting('ai_shots', '0')) === '1' ? 'yes' : 'no') + (typeof b.key === 'string' && b.key.trim() ? ', key replaced' : '') + (b.clear_key === true ? ', key removed' : ''));
    return json(res, 200, { ok: true, ready: !!(await aiConfig()) });
  }
  if (ap === '/ai/test' && m === 'POST') {
    const cfg = await aiConfig(); if (!cfg) return json(res, 400, { error: 'Choose a service, a model and a key first.' });
    if (!(await aiHostOk(cfg))) return json(res, 400, { error: 'The AI service address must be a public web address.' });
    try { const a = assist.parseAnswer(await assist.callModel(cfg, assist.SYSTEM, assist.buildPrompt({ comment: 'The Submit button on the contact form does nothing when clicked.', page_path: '/contact', type: 'content', severity: 'low' }, [], []), null), [], []);
      return json(res, 200, { ok: true, sample: { type: a.type, severity: a.severity, summary: a.summary } }); }
    catch (e) { return json(res, 502, { error: String(e.name === 'TimeoutError' ? 'The AI service did not answer in time.' : e.message).slice(0, 300) }); }
  }
  if (ap === '/suggestions' && m === 'GET') {
    const r = await q(`SELECT ${SUG_COLS}, i.comment, i.type AS cur_type, i.severity AS cur_severity, i.priority AS cur_priority, i.page_path FROM issue_suggestions sg JOIN issues i ON i.id = sg.issue_id WHERE sg.status = 'pending' ORDER BY sg.at DESC LIMIT 300`);
    return json(res, 200, { suggestions: r.rows.map(x => Object.assign(x, { code: code(x.issue_id), duplicate_code: x.duplicate_of ? code(x.duplicate_of) : '' })) });
  }
  let sgm;
  if (m === 'POST' && (sgm = /^\/issues\/(\d+)\/suggest$/.exec(ap))) {
    if (!(await q('SELECT 1 FROM issues WHERE id = $1', [+sgm[1]])).rows[0]) return json(res, 404, { error: 'Issue not found.' });
    await triage(+sgm[1]); const r = await q(`SELECT ${SUG_COLS} FROM issue_suggestions sg WHERE sg.issue_id = $1 AND sg.status = 'pending'`, [+sgm[1]]);
    return json(res, 200, { suggestion: r.rows[0] ? Object.assign(r.rows[0], { duplicate_code: r.rows[0].duplicate_of ? code(r.rows[0].duplicate_of) : '' }) : null });
  }
  if (m === 'POST' && (sgm = /^\/suggestions\/(\d+)\/(apply|dismiss)$/.exec(ap))) {
    const id = +sgm[1], sg = (await q("SELECT * FROM issue_suggestions WHERE issue_id = $1 AND status = 'pending'", [id])).rows[0];
    if (!sg) return json(res, 404, { error: 'There is no open suggestion for this issue.' });
    if (sgm[2] === 'dismiss') { await q("UPDATE issue_suggestions SET status = 'dismissed' WHERE issue_id = $1", [id]); audit(req, me, 'suggestion_dismissed', code(id), ''); return json(res, 200, { ok: true }); }
    const b = await readJson(req), want = Array.isArray(b.fields) && b.fields.length ? b.fields : ['type', 'severity', 'priority', 'owner', 'duplicate'];
    const cur = (await q('SELECT type, severity, priority, status, assignee_id FROM issues WHERE id = $1', [id])).rows[0], done = [];
    if (want.includes('type') && sg.type) { await q('UPDATE issues SET type = $1 WHERE id = $2', [sg.type, id]); done.push('type: ' + cur.type + ' -> ' + sg.type); }
    if (want.includes('severity') && sg.severity) { await q('UPDATE issues SET severity = $1 WHERE id = $2', [sg.severity, id]); await q("UPDATE issues SET due_at = created_at + ($1 || ' days')::interval WHERE id = $2 AND NOT due_manual", [String((await slaDays())[sg.severity]), id]); done.push('severity: ' + cur.severity + ' -> ' + sg.severity); }
    if (want.includes('priority') && sg.priority) { await q('UPDATE issues SET priority = $1 WHERE id = $2', [sg.priority, id]); done.push('priority: ' + cur.priority + ' -> ' + sg.priority); }
    if (want.includes('owner') && sg.assignee_id) { const au = (await q('SELECT id, display_name FROM users WHERE id = $1 AND active', [sg.assignee_id])).rows[0]; if (au) { await q('UPDATE issues SET assignee_id = $1, assigned_to = $2 WHERE id = $3', [au.id, au.display_name, id]); done.push('owner: ' + au.display_name); if (au.id !== me.id) await notify(au.id, id, 'assigned', code(id) + ' was given to you by ' + me.display_name + '.'); } }
    if (want.includes('duplicate') && sg.duplicate_of) {
      let into = (await q('SELECT id, status, merged_into FROM issues WHERE id = $1', [sg.duplicate_of])).rows[0];
      if (into && into.status === 'duplicate' && into.merged_into) into = (await q('SELECT id, status FROM issues WHERE id = $1', [into.merged_into])).rows[0]; // follow to the issue that was kept
      if (into && into.status !== 'duplicate' && into.id !== id) {
        await q("UPDATE issues SET status = 'duplicate', merged_into = $1 WHERE id = $2", [into.id, id]); await q('UPDATE issues SET merged_into = $1 WHERE merged_into = $2', [into.id, id]);
        await q('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,$3,$4,$5)', [id, me.id, cur.status, 'duplicate', 'Merged into ' + code(into.id) + ' (suggested)']); done.push('merged into ' + code(into.id));
      }
    }
    await q("UPDATE issue_suggestions SET status = 'applied' WHERE issue_id = $1", [id]);
    if (done.length && !done.some(x => x.startsWith('merged'))) await q('INSERT INTO issue_history (issue_id, user_id, from_status, to_status, note) VALUES ($1,$2,$3,$3,$4)', [id, me.id, cur.status, 'Applied suggestion: ' + done.join('; ')]);
    audit(req, me, 'suggestion_applied', code(id), (sg.source === 'ai' ? 'AI: ' : 'Duplicate check: ') + (done.join('; ') || 'nothing to apply'));
    return json(res, 200, { ok: true, applied: done });
  }
  if (ap === '/merge' && m === 'POST') {
    const b = await readJson(req), into = +b.into, ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(n => Number.isInteger(n) && n !== into);
    if (!Number.isInteger(into) || !ids.length) return json(res, 400, { error: 'Choose the issues to merge and the issue to keep.' });
    const keep = await q('SELECT id, status, merged_into FROM issues WHERE id = $1', [into]);
    if (!keep.rows[0]) return json(res, 404, { error: code(into) + ' does not exist.' });
    if (keep.rows[0].status === 'duplicate') return json(res, 400, { error: code(into) + ' is itself a duplicate. Merge into the issue it points to.' });
    const client = await poolNow().connect();
    try {
      await client.query('BEGIN');
      const r = await client.query("UPDATE issues SET status = 'duplicate', merged_into = $1 WHERE id = ANY($2) RETURNING id", [into, ids]);
      await client.query('UPDATE issues SET merged_into = $1 WHERE merged_into = ANY($2)', [into, ids]); // carry earlier duplicates along
      for (const row of r.rows) await client.query('INSERT INTO issue_history (issue_id, user_id, to_status, note) VALUES ($1,$2,$3,$4)', [row.id, me.id, 'duplicate', 'Merged into ' + code(into)]);
      await client.query('COMMIT');
      audit(req, me, 'issues_merged', code(into), 'Merged ' + r.rows.map(x => code(x.id)).join(', ') + ' into ' + code(into));
      return json(res, 200, { merged: r.rows.length });
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }
  if (ap === '/users' && m === 'GET') {
    const r = await q(`SELECT u.id, u.username, u.display_name, u.role, u.active, u.created_at, u.email, u.designation, u.department, u.organization, u.phone, u.wants_support, (u.profile_at IS NOT NULL) AS profile_done, (SELECT max(at) FROM activity_log a WHERE a.user_id = u.id) AS last_seen, (u.pw_hash = '') AS pending, CASE WHEN u.pw_hash = '' AND u.invite_expires > now() THEN u.invite_token END AS invite, (SELECT count(*)::int FROM issues i WHERE i.user_id = u.id) AS issues FROM users u ORDER BY u.id`);
    return json(res, 200, { users: r.rows });
  }
  // Everything one person did: who they are, what they opened, what they reported, their recent activity.
  let um;
  if (m === 'GET' && (um = /^\/users\/(\d+)\/overview$/.exec(ap))) {
    const id = +um[1], usr = (await q(`SELECT id, username, display_name, role, active, created_at, email, designation, department, organization, phone, wants_support, profile_at FROM users WHERE id = $1`, [id])).rows[0];
    if (!usr) return json(res, 404, { error: 'User not found.' });
    const st = Object.fromEntries((await q('SELECT status, count(*)::int AS n FROM issues WHERE user_id = $1 GROUP BY 1', [id])).rows.map(x => [x.status, x.n]));
    const sev = Object.fromEntries((await q('SELECT severity, count(*)::int AS n FROM issues WHERE user_id = $1 GROUP BY 1', [id])).rows.map(x => [x.severity, x.n]));
    const issues = (await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} WHERE i.user_id = $1 ORDER BY i.id DESC LIMIT 300`, [id])).rows.map(x => Object.assign(x, { code: code(x.id) }));
    const items = (await q(`SELECT COALESCE(st.name, NULLIF(i.page_title, ''), 'File') AS item, CASE WHEN i.site_id IS NULL AND i.file_id IS NOT NULL THEN 'file' ELSE 'site' END AS kind, count(*)::int AS issues FROM issues i LEFT JOIN sites st ON st.id = i.site_id WHERE i.user_id = $1 GROUP BY 1, 2 ORDER BY 3 DESC`, [id])).rows;
    const pages = (await q(`SELECT v.path, (SELECT name FROM sites WHERE id = v.site_id) AS site, max(v.title) AS title, count(*)::int AS visits, max(v.at) AS last_visit,
        (SELECT count(*)::int FROM issues i WHERE i.user_id = $1 AND i.page_path = v.path AND i.site_id IS NOT DISTINCT FROM v.site_id) AS issues
      FROM page_visits v WHERE v.user_id = $1 GROUP BY v.path, v.site_id ORDER BY max(v.at) DESC LIMIT 300`, [id])).rows;
    const files = (await q('SELECT id, COALESCE(title, name) AS name, kind, created_at FROM files WHERE user_id = $1 ORDER BY id DESC LIMIT 100', [id])).rows;
    const activity = (await q('SELECT at, action, target, detail FROM activity_log WHERE user_id = $1 ORDER BY id DESC LIMIT 60', [id])).rows;
    const tot = (await q(`SELECT (SELECT count(*)::int FROM page_visits WHERE user_id = $1) AS visits, (SELECT count(DISTINCT (site_id, path))::int FROM page_visits WHERE user_id = $1) AS pages,
        (SELECT min(at) FROM activity_log WHERE user_id = $1) AS first_seen, (SELECT max(at) FROM activity_log WHERE user_id = $1) AS last_seen, (SELECT count(DISTINCT date_trunc('day', at))::int FROM activity_log WHERE user_id = $1) AS days_active`, [id])).rows[0];
    return json(res, 200, { user: usr, status: st, severity: sev, totals: Object.assign(tot, { issues: issues.length, files: files.length }), issues, items, pages, files, activity });
  }
  if (ap === '/users.xlsx' && m === 'GET') {
    const r = await q(`SELECT u.username, u.display_name, u.email, u.organization, u.department, u.designation, u.phone, u.wants_support, u.role, u.active, u.created_at,
        (SELECT count(*)::int FROM issues i WHERE i.user_id = u.id) AS issues, (SELECT count(DISTINCT (v.site_id, v.path))::int FROM page_visits v WHERE v.user_id = u.id) AS pages,
        (SELECT max(at) FROM activity_log a WHERE a.user_id = u.id) AS last_seen FROM users u ORDER BY u.organization, u.department, u.display_name`);
    const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('People');
    ws.columns = [['Full Name', 26], ['User Name', 24], ['Email', 30], ['Ministry Or Organization', 30], ['Department', 24], ['Designation', 24], ['Phone', 18], ['Wants Support Call', 16], ['Role', 12], ['Active', 9], ['Issues Logged', 13], ['Pages Opened', 13], ['Joined', 20], ['Last Active', 20]].map(([header, width]) => ({ header, width }));
    const safe = v => (/^[=+\-@]/.test(String(v)) ? "'" : '') + String(v == null ? '' : v);
    r.rows.forEach(x => ws.addRow([safe(x.display_name), safe(x.username), safe(x.email), safe(x.organization), safe(x.department), safe(x.designation), safe(x.phone), x.wants_support ? 'Yes' : 'No', x.role === 'admin' ? 'Administrator' : 'Tester', x.active ? 'Yes' : 'No', x.issues, x.pages, x.created_at, x.last_seen]));
    ws.getRow(1).font = { bold: true }; ws.views = [{ state: 'frozen', ySplit: 1 }];
    audit(req, me, 'export_excel', 'People list', r.rows.length + ' people');
    return send(res, 200, Buffer.from(await wb.xlsx.writeBuffer()), { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="spotfix-people-${new Date().toISOString().slice(0, 10)}.xlsx"` });
  }
  if (ap === '/projects' && m === 'GET') {
    const r = await q(`SELECT p.id, p.name, p.description, p.open, p.active, p.is_default, (SELECT count(*)::int FROM sites st WHERE st.project_id = p.id) AS sites,
        (SELECT count(*)::int FROM issues i WHERE i.project_id = p.id) AS issues, (SELECT count(*)::int FROM issues i WHERE i.project_id = p.id AND i.status NOT IN ('rejected','duplicate','retest_passed')) AS open_issues,
        COALESCE((SELECT array_agg(pm.user_id ORDER BY pm.user_id) FROM project_members pm WHERE pm.project_id = p.id), '{}') AS members FROM projects p ORDER BY p.is_default DESC, p.name`);
    return json(res, 200, { projects: r.rows });
  }
  if (ap === '/projects' && m === 'POST') {
    const b = await readJson(req), name = str(b.name, 80).trim();
    if (!name) return json(res, 400, { error: 'Give the project a name.' });
    try { const r = await q('INSERT INTO projects (name, description, open) VALUES ($1,$2,$3) RETURNING id', [name, str(b.description, 400).trim(), b.open !== false]); audit(req, me, 'settings_changed', 'Project created', name); return json(res, 200, { id: r.rows[0].id }); }
    catch (e) { if (e.code === '23505') return json(res, 400, { error: 'A project with that name already exists.' }); throw e; }
  }
  let pm_;
  if ((pm_ = /^\/projects\/(\d+)$/.exec(ap)) && (m === 'PATCH' || m === 'DELETE')) {
    const id = +pm_[1], pr = (await q('SELECT * FROM projects WHERE id = $1', [id])).rows[0];
    if (!pr) return json(res, 404, { error: 'Project not found.' });
    if (m === 'DELETE') {
      if (pr.is_default) return json(res, 400, { error: 'The General project cannot be removed.' });
      const d = await defaultProject(); await q('UPDATE sites SET project_id = $1 WHERE project_id = $2', [d, id]); await q('UPDATE issues SET project_id = $1 WHERE project_id = $2', [d, id]); await q('DELETE FROM projects WHERE id = $1', [id]); await loadSites();
      audit(req, me, 'settings_changed', 'Project removed', pr.name + '. Its websites and issues moved to General.'); return json(res, 200, { ok: true });
    }
    const b = await readJson(req);
    if (b.name !== undefined) { const nm = str(b.name, 80).trim(); if (!nm) return json(res, 400, { error: 'Give the project a name.' }); try { await q('UPDATE projects SET name = $1 WHERE id = $2', [nm, id]); } catch (e) { if (e.code === '23505') return json(res, 400, { error: 'A project with that name already exists.' }); throw e; } }
    if (b.description !== undefined) await q('UPDATE projects SET description = $1 WHERE id = $2', [str(b.description, 400).trim(), id]);
    if (typeof b.open === 'boolean') { if (pr.is_default && !b.open) return json(res, 400, { error: 'The General project stays open to everyone.' }); await q('UPDATE projects SET open = $1 WHERE id = $2', [b.open, id]); }
    if (typeof b.active === 'boolean') { if (pr.is_default && !b.active) return json(res, 400, { error: 'The General project cannot be switched off.' }); await q('UPDATE projects SET active = $1 WHERE id = $2', [b.active, id]); }
    if (Array.isArray(b.members)) { const ids = [...new Set(b.members.map(Number).filter(Number.isInteger))]; await q('DELETE FROM project_members WHERE project_id = $1', [id]); if (ids.length) await q('INSERT INTO project_members (project_id, user_id) SELECT $1, u.id FROM users u WHERE u.id = ANY($2)', [id, ids]); }
    await loadSites();
    audit(req, me, 'settings_changed', 'Project changed', pr.name + ': ' + Object.keys(b).join(', '));
    return json(res, 200, { ok: true });
  }
  if (ap === '/join-link' && m === 'POST') {
    const b = await readJson(req);
    if (b.regenerate === true || !(await setting('join_key', ''))) { await q('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', ['join_key', tok(18)]); if (b.regenerate === true) audit(req, me, 'settings_changed', 'Join link', 'Replaced. The old link no longer works.'); }
    if (typeof b.open === 'boolean') { const old = (await setting('join_open', '0')) === '1'; await q('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', ['join_open', b.open ? '1' : '0']); if (old !== b.open) audit(req, me, 'settings_changed', 'Join link', b.open ? 'Turned on' : 'Turned off'); }
    return json(res, 200, { open: (await setting('join_open', '0')) === '1', key: await setting('join_key', '') });
  }
  if (ap === '/users' && m === 'POST') {
    const b = await readJson(req), name = str(b.username, 80).trim().toLowerCase();
    if (!/^[a-z0-9._@-]{2,80}$/.test(name)) return json(res, 400, { error: 'User names use letters, digits, dot, dash, underscore or @.' });
    const pwIn = str(b.password, 200), invite = pwIn ? null : newInvite();
    if (pwIn && pwIn.length < 8) return json(res, 400, { error: 'Use a password of at least 8 characters, or leave it empty to create an invite link.' });
    try {
      await claimName(name);
      const r = await q(`INSERT INTO users (username, display_name, pw_hash, role, invite_token, invite_expires) VALUES ($1,$2,$3,$4,$5, CASE WHEN $5::text IS NULL THEN NULL ELSE now() + interval '14 days' END) RETURNING id`,
        [name, str(b.display_name, 120).trim() || name, pwIn ? hashPw(pwIn) : '', ROLES.includes(b.role) ? b.role : 'tester', invite]);
      audit(req, me, 'user_created', name, 'Role: ' + (ROLES.includes(b.role) ? b.role : 'tester') + (invite ? ', invite link created' : ''));
      const em = str(b.email, 160).trim().toLowerCase(); let emailed = false;
      if (em) { if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) return json(res, 400, { error: 'The user was created, but that email address does not look right, so no invite was emailed.', id: r.rows[0].id, invite }); await q('UPDATE users SET email = $1 WHERE id = $2', [em, r.rows[0].id]);
        if (invite && await mailConfig()) { if (!(await setting('base_url', ''))) await q("INSERT INTO settings (key, value) VALUES ('base_url', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [selfOrigin(req)]);
          emailed = await emailTo(em, 'You are invited to Spotfix', me.display_name + ' invited you to Spotfix. Your user name is "' + name + '". Open the link to enter your details and choose your password. The link works once and for 14 days.', P + '/invite?t=' + invite, 'Accept The Invite', r.rows[0].id); } }
      return json(res, 200, { id: r.rows[0].id, invite, emailed });
    } catch (e) { if (e.code === '23505') return json(res, 400, { error: 'That user name is already taken.' }); throw e; }
  }
  if (m === 'PATCH' && (mt = /^\/users\/(\d+)$/.exec(ap))) {
    const b = await readJson(req), id = +mt[1];
    const tu = (await q('SELECT username, display_name, role, active FROM users WHERE id = $1', [id])).rows[0];
    if (!tu) return json(res, 404, { error: 'User not found.' });
    if (id === me.id && (b.active === false || (b.role !== undefined && b.role !== 'admin'))) return json(res, 400, { error: 'You cannot remove your own admin access.' });
    if (b.password !== undefined) {
      if (str(b.password, 200).length < 8) return json(res, 400, { error: 'Use a password of at least 8 characters.' });
      await q('UPDATE users SET pw_hash = $1 WHERE id = $2', [hashPw(str(b.password, 200)), id]); await q('DELETE FROM sessions WHERE user_id = $1 AND user_id <> $2', [id, me.id]);
      audit(req, me, 'password_reset', tu.username, 'Password reset by administrator');
    }
    if (b.invite === true) {
      if (id === me.id) return json(res, 400, { error: 'You cannot replace your own password with an invite link.' });
      const tk = newInvite(); await q(`UPDATE users SET pw_hash = '', invite_token = $1, invite_expires = now() + interval '14 days' WHERE id = $2`, [tk, id]); await q('DELETE FROM sessions WHERE user_id = $1', [id]);
      audit(req, me, 'password_reset', tu.username, 'New invite link created');
      return json(res, 200, { ok: true, invite: tk });
    }
    for (const f of ['email', 'designation', 'department', 'organization', 'phone']) if (b[f] !== undefined) await q(`UPDATE users SET ${f} = $1 WHERE id = $2`, [str(b[f], 160).trim(), id]);
    // Details entered by the administrator count: once every required field is there, the person is not asked again.
    if (['email', 'designation', 'department', 'organization', 'display_name'].some(f => b[f] !== undefined)) { const row = (await q('SELECT display_name, email, designation, department, organization FROM users WHERE id = $1', [id])).rows[0], reqd = await profileRequired(); const dn = b.display_name !== undefined ? str(b.display_name, 120).trim() : row.display_name; if (reqd.every(f => (f === 'display_name' ? dn : row[f]))) await q('UPDATE users SET profile_at = COALESCE(profile_at, now()) WHERE id = $1', [id]); }
    if (b.display_name !== undefined) { const dn = str(b.display_name, 120).trim() || 'User'; await q('UPDATE users SET display_name = $1 WHERE id = $2', [dn, id]); if (dn !== tu.display_name) audit(req, me, 'user_updated', tu.username, `name: "${tu.display_name}" -> "${dn}"`); }
    if (ROLES.includes(b.role) && b.role !== tu.role) { await q('UPDATE users SET role = $1 WHERE id = $2', [b.role, id]); audit(req, me, 'user_updated', tu.username, `role: ${tu.role} -> ${b.role}`); }
    if (typeof b.active === 'boolean' && b.active !== tu.active) { await q('UPDATE users SET active = $1 WHERE id = $2', [b.active, id]); if (!b.active) await q('DELETE FROM sessions WHERE user_id = $1', [id]); audit(req, me, 'user_updated', tu.username, b.active ? 'Account enabled' : 'Account disabled'); }
    return json(res, 200, { ok: true });
  }
  if (ap === '/settings' && m === 'GET') return json(res, 200, { cycle: await setting('cycle', ''), track_visits: (await setting('track_visits', '1')) === '1', testers_add_sites: (await setting('testers_add_sites', '1')) === '1', sla_days: await slaDays(), profile_required: await profileRequired(), profile_fields: PROFILE_FIELDS, join_open: (await setting('join_open', '0')) === '1', join_key: await setting('join_key', '') });
  if (ap === '/settings' && m === 'PUT') {
    const b = await readJson(req), up = async (k, v) => q('INSERT INTO settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, v]);
    if (b.cycle !== undefined) { const old = await setting('cycle', ''), nv = str(b.cycle, 80).trim(); await up('cycle', nv); if (old !== nv) audit(req, me, 'settings_changed', 'Test cycle', `"${old}" -> "${nv}"`); }
    if (b.sla_days && typeof b.sla_days === 'object') { const cur = await slaDays(), nv = {}; for (const k of SEVERITIES) { const v = +b.sla_days[k]; nv[k] = Number.isFinite(v) && v > 0 && v <= 365 ? Math.round(v * 10) / 10 : cur[k]; } await up('sla_days', JSON.stringify(nv)); if (JSON.stringify(cur) !== JSON.stringify(nv)) audit(req, me, 'settings_changed', 'Days allowed to fix', SEVERITIES.map(k => k + ' ' + nv[k]).join(', ')); }
    if (Array.isArray(b.profile_required)) { const nv = PROFILE_FIELDS.filter(f => b.profile_required.includes(f)), old = await profileRequired(); await up('profile_required', JSON.stringify(nv)); if (old.join() !== nv.join()) audit(req, me, 'settings_changed', 'Required profile fields', nv.map(f => PROFILE_LABEL[f]).join(', ') || 'none'); }
    if (typeof b.testers_add_sites === 'boolean') { const old = (await setting('testers_add_sites', '1')) === '1'; await up('testers_add_sites', b.testers_add_sites ? '1' : '0'); if (old !== b.testers_add_sites) audit(req, me, 'settings_changed', 'Testers adding websites', b.testers_add_sites ? 'Allowed' : 'Administrators only'); }
    if (typeof b.track_visits === 'boolean') { const old = (await setting('track_visits', '1')) === '1'; await up('track_visits', b.track_visits ? '1' : '0'); if (old !== b.track_visits) audit(req, me, 'settings_changed', 'Page visit tracking', b.track_visits ? 'Turned on' : 'Turned off'); }
    return json(res, 200, { ok: true });
  }
  if ((fm = /^\/files\/(\d+)$/.exec(ap)) && m === 'PATCH') {
    const b = await readJson(req), f = (await q('SELECT name, shared FROM files WHERE id = $1', [+fm[1]])).rows[0];
    if (!f) return json(res, 404, { error: 'File not found.' });
    if (typeof b.shared === 'boolean' && b.shared !== f.shared) { await q('UPDATE files SET shared = $1 WHERE id = $2', [b.shared, +fm[1]]); audit(req, me, 'file_shared', f.name, b.shared ? 'Shared with all testers' : 'Sharing turned off'); }
    return json(res, 200, { ok: true });
  }
  if ((fm = /^\/files\/(\d+)$/.exec(ap)) && m === 'DELETE') {
    const f = (await q('DELETE FROM files WHERE id = $1 RETURNING name', [+fm[1]])).rows[0];
    if (!f) return json(res, 404, { error: 'File not found.' });
    audit(req, me, 'file_deleted', f.name, 'File removed. Its issues are kept.');
    return json(res, 200, { ok: true });
  }
  // The file with every correction applied, except those the administrator rejected or merged away.
  if ((fm = /^\/files\/(\d+)\/corrected$/.exec(ap)) && m === 'GET') {
    const f = (await q('SELECT id, name, kind, ext, mime, content, data FROM files WHERE id = $1', [+fm[1]])).rows[0];
    if (!f || !['table', 'text'].includes(f.kind)) return json(res, 404, { error: 'This file has no corrected version.' });
    const fixes = await fixesFor(f.id), base = f.name.replace(/\.[^.]+$/, ''), cd = n => ({ 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(n)}` });
    audit(req, me, 'file_downloaded', f.name, 'Corrected version, ' + fixes.size + ' corrections applied');
    if (f.ext === 'xlsx') {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(f.data);
      fixes.forEach(x => { const ws = wb.worksheets[x.rect.sheet]; if (!ws) return; const c = ws.getCell(x.rect.row + 1, x.rect.col + 1);
        c.value = numLike(x.expected_text) ? Number(x.expected_text) : x.expected_text;
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2A8' } };
        c.note = `${code(x.id)}: was "${x.element_text}". Corrected by ${x.display_name}.`; });
      return send(res, 200, Buffer.from(await wb.xlsx.writeBuffer()), Object.assign({ 'content-type': f.mime }, cd(base + '-corrected.xlsx')));
    }
    const rows = f.content.sheets[0].rows.map(r => r.slice());
    fixes.forEach(x => { if (rows[x.rect.row]) { while (rows[x.rect.row].length <= x.rect.col) rows[x.rect.row].push(''); rows[x.rect.row][x.rect.col] = x.expected_text; } });
    const d = f.content.delimiter || ',', text = f.kind === 'text' ? rows.map(r => r[0]).join('\n') : rows.map(r => r.map(v => csvCell(String(v), d)).join(d)).join('\r\n');
    return send(res, 200, (f.kind === 'text' ? '' : '\uFEFF') + text, Object.assign({ 'content-type': f.mime + '; charset=utf-8' }, cd(base + '-corrected.' + f.ext)));
  }
  if ((fm = /^\/sites\/(\d+)$/.exec(ap)) && m === 'PATCH') {
    const b = await readJson(req), st = (await q('SELECT name, origin, extra FROM sites WHERE id = $1', [+fm[1]])).rows[0];
    if (!st) return json(res, 404, { error: 'Website not found.' });
    if (b.project_id !== undefined) { const pr = (await q('SELECT id, name FROM projects WHERE id = $1', [+b.project_id])).rows[0]; if (!pr) return json(res, 400, { error: 'Project not found.' }); await q('UPDATE sites SET project_id = $1 WHERE id = $2', [pr.id, +fm[1]]); await loadSites(); audit(req, me, 'settings_changed', 'Website moved', st.name + ' -> project ' + pr.name); }
    const name = b.name !== undefined ? (str(b.name, 80).trim() || st.name) : st.name;
    let extra = st.extra;
    if (b.extra !== undefined) { const list = []; for (const v of str(b.extra, 1000).split(',').map(x => x.trim()).filter(Boolean)) list.push((await checkSiteDns(v, req)).origin); extra = list.join(','); }
    await q('UPDATE sites SET name = $1, extra = $2 WHERE id = $3', [name, extra, +fm[1]]); await loadSites();
    if (name !== st.name) audit(req, me, 'settings_changed', 'Website renamed', `"${st.name}" -> "${name}"`);
    if (extra !== st.extra) audit(req, me, 'settings_changed', 'Website hosts', name + ': ' + (extra || 'none'));
    return json(res, 200, { ok: true });
  }
  if ((fm = /^\/sites\/(\d+)$/.exec(ap)) && m === 'DELETE') {
    if (ST().SITES.size <= 1) return json(res, 400, { error: 'Keep at least one website.' });
    const st = (await q('DELETE FROM sites WHERE id = $1 RETURNING name, origin', [+fm[1]])).rows[0];
    if (!st) return json(res, 404, { error: 'Website not found.' });
    await loadSites(); audit(req, me, 'settings_changed', 'Website removed', st.name + ' (' + st.origin + '). Its issues are kept.');
    return json(res, 200, { ok: true });
  }
  // Dashboard: where things stand, overall and per website or file.
  if (ap === '/dashboard' && m === 'GET') {
    const f = issueFilter(u.searchParams), W = f.sql;
    const by = async col => Object.fromEntries((await q(`SELECT i.${col} AS k, count(*)::int AS n FROM issues i ${W} GROUP BY 1`, f.vals)).rows.map(x => [x.k, x.n]));
    const status = await by('status');
    const openW = (W ? W + ' AND ' : 'WHERE ') + "i.status NOT IN ('rejected','duplicate','retest_passed')";
    const sev = Object.fromEntries((await q(`SELECT i.severity AS k, count(*)::int AS n FROM issues i ${openW} GROUP BY 1`, f.vals)).rows.map(x => [x.k, x.n]));
    const items = await q(`SELECT COALESCE(st.name, NULLIF(i.page_title, ''), 'File') AS item, CASE WHEN i.site_id IS NULL THEN 'file' ELSE 'site' END AS kind, i.site_id,
        count(*) FILTER (WHERE i.status IN ('new','needs_clarification'))::int AS to_review,
        count(*) FILTER (WHERE i.status IN ('confirmed','sent_to_dev'))::int AS to_fix,
        count(*) FILTER (WHERE i.status = 'fixed')::int AS to_retest,
        count(*) FILTER (WHERE i.status = 'retest_passed')::int AS closed,
        count(*) FILTER (WHERE i.status NOT IN ('rejected','duplicate'))::int AS total
      FROM issues i LEFT JOIN sites st ON st.id = i.site_id ${W} GROUP BY 1, 2, 3 ORDER BY (count(*) FILTER (WHERE i.status NOT IN ('rejected','duplicate','retest_passed'))) DESC, 1 LIMIT 100`, f.vals);
    const hot = await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} ${openW} AND i.severity IN ('critical','high') ORDER BY (i.severity = 'critical') DESC, i.id DESC LIMIT 8`, f.vals);
    const overdue = (await q(`SELECT count(*)::int AS n FROM issues i ${(W ? W + ' AND ' : 'WHERE ')} i.due_at IS NOT NULL AND i.due_at < now() AND i.status IN ${BEFORE_FIX}`, f.vals)).rows[0].n;
    const owners = await q(`SELECT COALESCE(au.display_name, '') AS owner, i.assignee_id, count(*)::int AS open, count(*) FILTER (WHERE i.due_at < now())::int AS overdue
      FROM issues i LEFT JOIN users au ON au.id = i.assignee_id ${(W ? W + ' AND ' : 'WHERE ')} i.status IN ${BEFORE_FIX} GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 30`, f.vals);
    const n = k => status[k] || 0;
    return json(res, 200, { status, severity: sev, items: items.rows, attention: hot.rows.map(x => Object.assign(x, { code: code(x.id) })),
      to_review: n('new') + n('needs_clarification'), to_fix: n('confirmed') + n('sent_to_dev') + n('in_progress'), in_progress: n('in_progress'), to_retest: n('fixed'), closed: n('retest_passed'), overdue, owners: owners.rows,
      open: n('new') + n('needs_clarification') + n('confirmed') + n('sent_to_dev') + n('in_progress') + n('fixed'), set_aside: n('rejected') + n('duplicate') });
  }
  // Activity log: newest first, with filters.
  if (m === 'GET' && (ap === '/activity' || ap === '/activity.xlsx')) {
    const sp = u.searchParams, where = [], vals = [];
    const add = (sql, v) => { vals.push(v); where.push(sql.replace(/\?/g, '$' + vals.length)); };
    if (sp.get('user')) add('a.username = ?', sp.get('user'));
    if (sp.get('group') === 'signin') where.push("a.action IN ('login_ok','login_failed','login_locked','logout')");
    else if (sp.get('group') === 'issues') where.push("a.action IN ('issue_created','issue_updated','issues_merged','issue_retested')");
    else if (sp.get('group') === 'users') where.push("a.action IN ('user_created','user_updated','password_reset','password_changed')");
    else if (sp.get('group') === 'exports') where.push("a.action LIKE 'export_%'");
    else if (sp.get('group') === 'settings') where.push("a.action IN ('settings_changed','site_added')");
    else if (sp.get('group') === 'files') where.push("a.action LIKE 'file_%'");
    if (/^\d{4}-\d{2}-\d{2}$/.test(sp.get('from') || '')) add('a.at >= ?::date', sp.get('from'));
    if (/^\d{4}-\d{2}-\d{2}$/.test(sp.get('to') || '')) add("a.at < (?::date + interval '1 day')", sp.get('to'));
    if (sp.get('q')) add("(a.target ILIKE ? OR a.detail ILIKE ? OR a.username ILIKE ?)", '%' + sp.get('q').replace(/[%_\\]/g, '\\$&') + '%');
    const xl = ap === '/activity.xlsx';
    const r = await q(`SELECT a.id, a.at, a.username, COALESCE(u.display_name, '') AS display_name, a.action, a.target, a.detail, a.ip
      FROM activity_log a LEFT JOIN users u ON u.id = a.user_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.id DESC LIMIT ${xl ? 20000 : 500}`, vals);
    if (!xl) { const total = await q('SELECT count(*)::int AS n FROM activity_log'); return json(res, 200, { rows: r.rows, total: total.rows[0].n }); }
    audit(req, me, 'export_activity', 'Activity log', r.rows.length + ' rows');
    return send(res, 200, await report.activityXlsx(r.rows), { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="spotfix-activity-log-${new Date().toISOString().slice(0, 10)}.xlsx"` });
  }
  // Coverage: which tester opened which pages, and where issues were logged.
  if (ap === '/coverage' && m === 'GET') {
    const testers = await q(`SELECT u.id, u.username, u.display_name, u.role, u.active,
        (SELECT count(DISTINCT path)::int FROM page_visits v WHERE v.user_id = u.id) AS pages,
        (SELECT count(*)::int FROM page_visits v WHERE v.user_id = u.id) AS visits,
        (SELECT count(*)::int FROM issues i WHERE i.user_id = u.id) AS issues,
        GREATEST((SELECT max(at) FROM page_visits v WHERE v.user_id = u.id), (SELECT max(at) FROM activity_log a WHERE a.user_id = u.id)) AS last_seen
      FROM users u ORDER BY pages DESC, issues DESC, u.username`);
    const pages = await q(`SELECT x.path, (SELECT name FROM sites WHERE id = x.site_id) AS site, max(x.title) AS title, count(DISTINCT x.user_id) FILTER (WHERE x.kind = 'v')::int AS testers, count(*) FILTER (WHERE x.kind = 'v')::int AS visits,
        count(*) FILTER (WHERE x.kind = 'i')::int AS issues, count(*) FILTER (WHERE x.kind = 'i' AND x.open)::int AS open_issues, max(x.at) FILTER (WHERE x.kind = 'v') AS last_visit
      FROM (SELECT path, title, user_id, at, 'v' AS kind, false AS open, site_id FROM page_visits
            UNION ALL SELECT page_path, '', user_id, created_at, 'i', status NOT IN ('rejected','duplicate','retest_passed'), site_id FROM issues) x
      GROUP BY x.site_id, x.path ORDER BY testers DESC, visits DESC, x.path LIMIT 1000`);
    const detail = /^\d+$/.test(u.searchParams.get('user') || '') ? (await q(`SELECT v.path, (SELECT name FROM sites WHERE id = v.site_id) AS site, max(v.title) AS title, count(*)::int AS visits, min(v.at) AS first_visit, max(v.at) AS last_visit,
        (SELECT count(*)::int FROM issues i WHERE i.user_id = v.user_id AND i.page_path = v.path AND i.site_id IS NOT DISTINCT FROM v.site_id) AS issues
      FROM page_visits v WHERE v.user_id = $1 GROUP BY v.user_id, v.site_id, v.path ORDER BY max(v.at) DESC LIMIT 500`, [+u.searchParams.get('user')])).rows : null;
    return json(res, 200, { testers: testers.rows, pages: pages.rows, detail, track: (await setting('track_visits', '1')) === '1' });
  }
  if (m === 'GET' && (ap === '/export.docx' || ap === '/export.xlsx')) {
    const f = issueFilter(u.searchParams);
    const r = await q(`SELECT ${ISSUE_COLS} ${ISSUE_FROM} ${f.sql} ORDER BY i.page_path, i.id LIMIT 2000`, f.vals);
    const rows = r.rows.map(x => Object.assign(x, { code: code(x.id), merged_code: x.merged_into ? code(x.merged_into) : '' }));
    const stamp = new Date().toISOString().slice(0, 10);
    if (ap === '/export.xlsx') {
      const buf = await report.xlsx(rows);
      audit(req, me, 'export_excel', 'Issue list', rows.length + ' issues' + (u.search ? ', filters ' + u.search.slice(0, 200) : ''));
      return send(res, 200, buf, { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="spotfix-issues-${stamp}.xlsx"` });
    }
    const shots = new Map();
    if (u.searchParams.get('shots') !== '0') {
      const ids = rows.filter(x => x.has_shot).map(x => x.id);
      if (ids.length) (await q('SELECT issue_id, mime, width, height, data FROM screenshots WHERE issue_id = ANY($1)', [ids])).rows.forEach(s => shots.set(s.issue_id, s));
    }
    const buf = await report.docx(rows, shots, { target: SITE().url.origin, by: me.display_name });
    audit(req, me, 'export_word', 'Issue report', rows.length + ' issues' + (u.search ? ', filters ' + u.search.slice(0, 200) : ''));
    return send(res, 200, buf, { 'content-type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'content-disposition': `attachment; filename="spotfix-issue-report-${stamp}.docx"` });
  }
  return json(res, 404, { error: 'Not found.' });
}

// ---------- gateway to the site under test ----------
// Built per request, because the site under test can be changed while the server runs.
const bootHtml = () => { const WS_TARGET = SITE().url.origin.replace(/^http/, 'ws'); return `<script>(function(){var T=${JSON.stringify(SITE().url.origin)},X=${JSON.stringify(SITE().extra)},W=${JSON.stringify(WS_TARGET)};window.__REVIEW_TARGET=T;
function fix(u){try{if(u&&typeof u==="object"&&u.href)u=u.href;if(typeof u!=="string")return u;if(u===T||u.indexOf(T+"/")===0||u.indexOf(T+"?")===0)return u.slice(T.length)||"/";
for(var i=0;i<X.length;i++)if(u===X[i]||u.indexOf(X[i]+"/")===0||u.indexOf(X[i]+"?")===0)return "${P}/o/"+i+(u.slice(X[i].length)||"/")}catch(e){}return u}
window.__reviewFix=fix;
var K=window.__sfTech={errors:[],failed:[],t0:Date.now()},kp=function(a,o){try{o.t=Date.now()-K.t0;a.push(o);if(a.length>20)a.shift()}catch(e){}},own=function(u){return String(u).indexOf("/__review/")>=0};
var np=function(o){try{o.t=Date.now()-K.t0;K.net.push(o);if(K.net.length>30)K.net.shift()}catch(e){}};K.net=[];
try{window.addEventListener("error",function(e){var g=e.target;if(g&&g!==window&&g.tagName&&(g.src||g.href)){if(!own(g.src||g.href))kp(K.failed,{u:String(g.src||g.href),s:0,k:String(g.tagName).toLowerCase()})}else if(e.message)kp(K.errors,{m:String(e.message),at:(e.filename||"")+(e.lineno?":"+e.lineno:"")})},true);
window.addEventListener("unhandledrejection",function(e){var r=e.reason;kp(K.errors,{m:"Unhandled promise: "+String((r&&r.message)||r),at:""})});
var ce=console.error;console.error=function(){try{kp(K.errors,{m:Array.prototype.map.call(arguments,function(a){return typeof a==="string"?a:(a&&a.message)||Object.prototype.toString.call(a)}).join(" ").slice(0,300),at:"console"})}catch(e){}return ce.apply(console,arguments)}}catch(e){}
var f=window.fetch;if(f)window.fetch=function(a,b){if(typeof a==="string"||(a&&a.href))a=fix(a);else if(a&&a.url){var n=fix(a.url);if(n!==a.url)a=new Request(n,a)}var t0=Date.now();var p=f.call(this,a,b);try{var uu=typeof a==="string"?a:(a&&a.url)||String(a),mm=(b&&b.method)||(a&&a.method)||"GET";if(!own(uu))p.then(function(r){np({m:mm,u:uu,s:r?r.status:0,ms:Date.now()-t0});if(r&&!r.ok)kp(K.failed,{u:uu,s:r.status,k:"fetch"})},function(){np({m:mm,u:uu,s:0,ms:Date.now()-t0});kp(K.failed,{u:uu,s:0,k:"fetch"})})}catch(e){}return p};
var o=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){arguments[1]=fix(u);try{var x=this,xu=String(arguments[1]),xm=String(m||"GET"),xt=Date.now();if(!own(xu))x.addEventListener("loadend",function(){np({m:xm,u:xu,s:x.status,ms:Date.now()-xt});if(x.status===0||x.status>=400)kp(K.failed,{u:xu,s:x.status,k:"xhr"})})}catch(e){}return o.apply(this,arguments)};
var WS=window.WebSocket;if(WS){var N=function(u,p){u=String(u);if(u===W||u.indexOf(W+"/")===0||u.indexOf(W+"?")===0)u=(location.protocol==="https:"?"wss://":"ws://")+location.host+(u.slice(W.length)||"/");return p===undefined?new WS(u):new WS(u,p)};N.prototype=WS.prototype;["CONNECTING","OPEN","CLOSING","ST().CLOSED"].forEach(function(k){N[k]=WS[k]});window.WebSocket=N}
if(navigator.sendBeacon){var sb=navigator.sendBeacon.bind(navigator);navigator.sendBeacon=function(u,d){return sb(fix(u),d)}}
})();</script><script src="${P}/widget.js" defer></script>`; };
const DROP_REQ = new Set(['host', 'connection', 'content-length', 'accept-encoding', 'cookie', 'origin', 'referer', 'upgrade', 'keep-alive', 'transfer-encoding', 'te', 'proxy-connection']);
const DROP_RES = new Set(['content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive', 'content-security-policy', 'content-security-policy-report-only',
  'x-frame-options', 'strict-transport-security', 'set-cookie', 'location', 'alt-svc', 'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy']);
const selfOrigin = req => ((req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim()) + '://' + req.headers.host;

// Two addresses are the same website when only "www." or http/https differs.
const bareHost = o => { try { return new URL(o).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };
const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Follows the home page's redirects to the address the website really lives at (example.com -> https://www.example.com),
// so it keeps opening inside Spotfix instead of bouncing the browser out to the real address.
async function settleOrigin(u, req) {
  let cur = u;
  for (let i = 0; i < 5; i++) {
    let r; try { r = await fetch(cur.origin + '/', { redirect: 'manual', headers: { 'user-agent': (req && req.headers['user-agent']) || 'Mozilla/5.0', accept: 'text/html' }, signal: AbortSignal.timeout(8000) }); } catch { break; }
    try { if (r.body) await r.body.cancel(); } catch {}
    const loc = r.status >= 300 && r.status < 400 && r.headers.get('location'); if (!loc) break;
    let n; try { n = new URL(loc, cur.origin + '/'); } catch { break; }
    if (n.origin === cur.origin) break;
    try { checkSite(n.origin, req); } catch { break; }
    if (!(await guard.publicHost(n.hostname))) break;
    cur = new URL(n.origin);
  }
  return cur;
}
// The website moved its address (www added, https, or a new domain for its home page): keep the same entry, point it at the new address.
async function adoptOrigin(site, newOrigin, req, why) {
  try { checkSite(newOrigin, req); } catch { return false; }
  if (!(await guard.publicHost(new URL(newOrigin).hostname))) return false;
  try { await q('UPDATE sites SET origin = $1 WHERE id = $2', [newOrigin, site.id]); } catch { return false; } // another entry already has that address
  await loadSites(); console.log(`website "${site.name}" now uses ${newOrigin} (${why}; was ${site.url.origin})`);
  return true;
}
const leavePage = (res, target, siteName_) => send(res, 200, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Leaving The Website | Spotfix</title><link rel="icon" href="${P}/logo.svg">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f7f9;color:#0b1220;font:15px/1.5 "Segoe UI",Inter,Arial,sans-serif;padding:20px}main{max-width:560px;background:#fff;border:1px solid #e3e7ef;border-radius:10px;padding:26px}
h1{margin:0 0 8px;font-size:21px;display:flex;gap:10px;align-items:center}h1 img{width:28px;height:28px}p{margin:0 0 12px;color:#3b4456}code{display:block;padding:9px 11px;background:#f3f5fa;border-radius:7px;overflow-wrap:anywhere;font-size:13px;margin-bottom:16px}
.b{display:flex;gap:8px;flex-wrap:wrap}a,button{font:inherit;font-weight:600;font-size:14px;padding:9px 14px;border-radius:7px;border:1px solid #d7dde9;background:#fff;color:#0b1220;text-decoration:none;cursor:pointer}.p{background:#1a3cff;border-color:#1a3cff;color:#fff}#m{color:#b42318;font-size:13.5px;margin-top:10px;min-height:18px}</style></head>
<body><main><h1><img src="${P}/logo.svg" alt="">This Link Leaves ${esc(siteName_)}</h1><p>The page you opened sends you to a different website. Spotfix only shows its toolbar on websites in your list.</p><code dir="ltr">${esc(target)}</code>
<div class="b"><button class="p" id="add" type="button">Add It To My Websites And Test It</button><a href="${esc(target)}" target="_blank" rel="noopener noreferrer">Open It Outside Spotfix</a><a href="${P}/home">Back To Home</a></div><div id="m" role="alert"></div></main>
<script>document.getElementById("add").onclick=function(){var b=this,u=${JSON.stringify(target).replace(/</g, '\\u003c')};b.disabled=true;var h="";try{h=new URL(u).hostname.replace(/^www\\./,"")}catch(e){}
fetch("${P}/api/sites",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({url:u,name:h})}).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||"Could not add it.");return j})}).then(function(){var p="/";try{var x=new URL(u);p=x.pathname+x.search}catch(e){}location.href=p}).catch(function(e){b.disabled=false;document.getElementById("m").textContent=e.message})};</script></body></html>`, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY' });
const mapLoc = loc => {
  if (loc === SITE().url.origin || loc.startsWith(SITE().url.origin + '/') || loc.startsWith(SITE().url.origin + '?')) return loc.slice(SITE().url.origin.length) || '/';
  for (let i = 0; i < SITE().extra.length; i++) if (loc === SITE().extra[i] || loc.startsWith(SITE().extra[i] + '/')) return P + '/o/' + i + (loc.slice(SITE().extra[i].length) || '/');
  return loc;
};
async function gateway(req, res, u, base, upPath, prefix) {
  base = base || SITE().url.origin; upPath = upPath || (u.pathname + u.search);
  const me = await currentUser(req);
  if (!me) {
    if (req.method === 'GET' && /text\/html/.test(req.headers.accept || '')) return send(res, 302, '', { location: P + '/login?next=' + encodeURIComponent(u.pathname + u.search) });
    return json(res, 401, { error: 'Sign in first.' });
  }
  if (me.profile_needed) { if (req.method === 'GET' && /text\/html/.test(req.headers.accept || '')) return send(res, 302, '', { location: P + '/profile' }); return json(res, 403, { error: 'Complete your profile first.' }); }
  const headers = {};
  for (const [k, v] of Object.entries(req.headers)) if (!DROP_REQ.has(k) && !k.startsWith('x-forwarded-') && !k.startsWith('sec-fetch-')) headers[k] = v;
  const jar = (req.headers.cookie || '').split(';').map(s => s.trim()).filter(s => s && !OWN_COOKIE.test(s));
  if (jar.length) headers.cookie = jar.join('; ');
  // The site sees requests as coming from itself, so its own origin and referer checks keep working.
  // A page of an extra host (a sign-in page, for example) posting to its own host must look same-origin to that host.
  let refPath = ''; try { refPath = new URL(req.headers.referer).pathname; } catch {}
  const fromOwnPage = prefix && refPath.startsWith(prefix + '/');
  if (req.headers.origin) headers.origin = fromOwnPage ? base : SITE().url.origin;
  if (req.headers.referer) headers.referer = fromOwnPage ? req.headers.referer.replace(selfOrigin(req) + prefix, base) : req.headers.referer.replace(selfOrigin(req), SITE().url.origin);
  const init = { method: req.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(req.method)) init.body = await readBody(req, 50e6);
  let up;
  // Checked on every request, not only when the website was added: a name can be re-pointed later.
  if (!(await guard.publicHost(new URL(base).hostname))) return send(res, 502, 'This website points at an internal network address, so it cannot be opened from this server.', { 'content-type': 'text/plain; charset=utf-8' });
  try { up = await fetch(base + upPath, init); }
  catch (e) { return send(res, 502, 'The site under test could not be reached: ' + (e.cause && e.cause.code || e.message), { 'content-type': 'text/plain; charset=utf-8' }); }
  const out = {};
  up.headers.forEach((v, k) => { if (!DROP_RES.has(k)) out[k] = v; });
  const loc = up.headers.get('location');
  if (loc) {
    out.location = mapLoc(loc);
    // A redirect that would take the browser out of Spotfix. Only for the website's own pages, not for its extra hosts.
    if (/^https?:\/\//i.test(out.location) && up.status >= 300 && up.status < 400 && !prefix && SITE() && base === SITE().url.origin) {
      let to = null; try { to = new URL(out.location); } catch {}
      const nav = req.method === 'GET' && /text\/html/.test(req.headers.accept || '');
      const sameSite = to && bareHost(to.origin) === bareHost(base);
      // Same website under another spelling, or the home page itself moved to a new domain: follow it inside Spotfix.
      if (to && (sameSite || (nav && (u.pathname === '/' || u.pathname === '')))) {
        if (await adoptOrigin(SITE(), to.origin, req, sameSite ? 'same website, canonical address' : 'home page moved')) { try { if (up.body) await up.body.cancel(); } catch {} return send(res, 302, '', { location: (to.pathname + to.search) || '/', 'cache-control': 'no-store' }); }
        // That address is already another entry in the list: move this person onto that entry.
        const other = (await q('SELECT id, project_id FROM sites WHERE origin = $1', [to.origin])).rows[0], tk = sidOf(req);
        if (other && tk && await canSeeProject(als.getStore().user, other.project_id)) { await q('UPDATE sessions SET site_id = $1 WHERE token = $2', [other.id, tk]); try { if (up.body) await up.body.cancel(); } catch {} return send(res, 302, '', { location: (to.pathname + to.search) || '/', 'cache-control': 'no-store' }); }
      }
      // Any other page that leaves the website: explain instead of silently dropping the tester out of Spotfix.
      if (to && nav) { try { if (up.body) await up.body.cancel(); } catch {} return leavePage(res, to.href, SITE().name); }
    }
  }
  const sc = up.headers.getSetCookie ? up.headers.getSetCookie() : [];
  if (sc.length) out['set-cookie'] = sc.filter(c => !OWN_COOKIE.test(c.trim())).map(c => c.replace(/;\s*domain=[^;]*/i, '').replace(/;\s*secure/i, selfOrigin(req).startsWith('https') ? '; Secure' : '').replace(/;\s*samesite=none/i, '; SameSite=Lax'));
  const type = up.headers.get('content-type') || '';
  if (/text\/html/i.test(type) && base === SITE().url.origin) {
    let html = await up.text();
    html = html.replace(/<meta[^>]+http-equiv=["']?content-security-policy[^>]*>/gi, '');
    // Links, forms and assets written with the site's full address are pointed back at the gateway.
    html = html.split('="' + SITE().url.origin + '/').join('="/').split("='" + SITE().url.origin + '/').join("='/").split('="' + SITE().url.origin + '"').join('="/"');
    SITE().extra.forEach((x, i) => { html = html.split('="' + x + '/').join('="' + P + '/o/' + i + '/'); });
    const BOOT = bootHtml();
    html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, mm => mm + BOOT) : BOOT + html;
    out['cache-control'] = 'no-store';
    return send(res, up.status, html, out);
  }
  if (/text\/html/i.test(type) && prefix) {
    // A page served by an extra host: keep its own links, forms and assets on that host's route.
    let html = await up.text();
    html = html.replace(/<meta[^>]+http-equiv=["']?content-security-policy[^>]*>/gi, '')
      .replace(/((?:href|src|action)\s*=\s*["'])\/(?!\/)/gi, '$1' + prefix + '/')
      .split('="' + base + '/').join('="' + prefix + '/').split('="' + SITE().url.origin + '/').join('="/');
    out['cache-control'] = 'no-store';
    return send(res, up.status, html, out);
  }
  res.writeHead(up.status, out);
  if (!up.body || req.method === 'HEAD') return res.end();
  Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
}

// Who is this, on a tested website's own address? Only a narrow pass made by /go counts, and only while the main session behind it is alive.
async function sitePass(req, siteId) {
  const tk = cookies(req).__review_ss; if (!tk) return null;
  const r = await q(`SELECT u.id, u.username, u.display_name, u.role, (u.role <> 'admin' AND u.profile_at IS NULL) AS profile_needed FROM site_sessions ss JOIN users u ON u.id = ss.user_id JOIN sessions s ON s.token = ss.parent AND s.expires_at > now()
    WHERE ss.token = $1 AND ss.site_id = $2 AND ss.expires_at > now() AND ss.ticket IS NULL AND u.active`, [tk, siteId]);
  return r.rows[0] ? Object.assign(r.rows[0], { scoped: true }) : null;
}
// What the testing toolbar may call from a tested website's address. Nothing else of Spotfix is reachable from there.
const SITE_API = [/^\/api\/me$/, /^\/api\/issues$/, /^\/api\/page-issues$/, /^\/api\/team$/, /^\/api\/visit$/, /^\/api\/notifications$/, /^\/api\/work\/issues\/\d{1,9}(\/comments|\/status|\/proof|\/assign)?$/, /^\/api\/retests\/\d{1,9}$/];
const SITE_STATIC = [/^\/widget\.js$/, /^\/logo\.svg$/, /^\/vendor\/[\w.-]+$/, /^\/shot\/\d{1,9}$/, /^\/fixshot\/\d{1,9}$/];
async function siteHostRequest(req, res, u, siteId, orgId) {
  const o = ORGS.get(orgId), main = protoOf(req) + '://' + APP_DOMAIN, wantsPage = (req.method === 'GET' || req.method === 'HEAD') && /text\/html/.test(req.headers.accept || '');
  if (!o || !o.active) return send(res, 404, 'Not found');
  return inOrg(orgId, async () => {
    const site = ST().SITES.get(siteId); if (!site) return wantsPage ? send(res, 302, '', { location: main + P + '/home' }) : json(res, 404, { error: 'Not found.' });
    const secure = protoOf(req) === 'https' ? '; Secure' : '';
    if (u.pathname === P + '/enter' && req.method === 'GET') {
      const r = await q('UPDATE site_sessions SET ticket = NULL WHERE ticket = $1 AND ticket_expires > now() AND site_id = $2 RETURNING token', [str(u.searchParams.get('t'), 100) || '-', siteId]);
      let to = u.searchParams.get('to') || '/'; if (!/^\/(?!\/)/.test(to) || to.startsWith(P + '/')) to = '/';
      if (!r.rows[0]) return send(res, 302, '', { location: main + P + '/go?site=' + siteId + '&to=' + encodeURIComponent(to) });
      res.setHeader('set-cookie', '__review_ss=' + r.rows[0].token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200' + secure);
      return send(res, 302, '', { location: to });
    }
    const me = await sitePass(req, siteId), st = als.getStore(); st.user = me; st.site = site;
    const inTool = u.pathname === P || u.pathname.startsWith(P + '/');
    if (!inTool) {
      if (!me) return wantsPage ? send(res, 302, '', { location: main + P + '/go?site=' + siteId + '&to=' + encodeURIComponent(u.pathname + u.search) }) : json(res, 401, { error: 'Sign in first.' });
      return gateway(req, res, u);
    }
    const xo = /^\/__review\/o\/(\d+)(\/.*)?$/.exec(u.pathname);
    if (xo) { if (!me || !site.extra[+xo[1]]) return json(res, 401, { error: 'Sign in first.' }); return gateway(req, res, u, site.extra[+xo[1]], (xo[2] || '/') + u.search, P + '/o/' + xo[1]); }
    const p = u.pathname.slice(P.length) || '/';
    if (SITE_STATIC.slice(0, 3).some(x => x.test(p)) && req.method === 'GET') return tool(req, res, u);
    if (p === '/api/logout' && req.method === 'POST') { // signing out in the toolbar ends the main session too
      const tk = cookies(req).__review_ss; if (tk) { const r = await q('DELETE FROM site_sessions WHERE token = $1 RETURNING parent', [tk]); if (r.rows[0]) { await q('DELETE FROM sessions WHERE token = $1', [r.rows[0].parent]); await q('DELETE FROM site_sessions WHERE parent = $1', [r.rows[0].parent]); } }
      res.setHeader('set-cookie', '__review_ss=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' + secure); return json(res, 200, { ok: true });
    }
    const allowed = SITE_API.some(x => x.test(p)) || SITE_STATIC.some(x => x.test(p));
    if (!allowed) return req.method === 'GET' || req.method === 'HEAD' ? send(res, 302, '', { location: main + u.pathname + u.search }) : json(res, 403, { error: 'Open Spotfix itself to do this.' });
    if (!me) return json(res, 401, { error: 'Sign in first.' });
    const og = req.headers.origin; if (og && og !== protoOf(req) + '://' + hostOf(req)) return json(res, 403, { error: 'This request did not come from this page.' });
    // Anything that names an issue or a picture must belong to this website.
    const im = /^\/(?:api\/work\/issues|api\/retests|shot)\/(\d+)/.exec(p), fm = /^\/fixshot\/(\d+)$/.exec(p);
    if (im && !(await q('SELECT 1 FROM issues WHERE id = $1 AND site_id = $2', [+im[1], siteId])).rows[0]) return json(res, 404, { error: 'Not found.' });
    if (fm && !(await q('SELECT 1 FROM fix_shots f JOIN issues i ON i.id = f.issue_id WHERE f.id = $1 AND i.site_id = $2', [+fm[1], siteId])).rows[0]) return json(res, 404, { error: 'Not found.' });
    return tool(req, res, u);
  });
}

http.createServer(async (req, res) => {
  let u;
  try { u = new URL(req.url, 'http://x'); } catch { return send(res, 400, 'Bad request'); }
  try {
    if (u.pathname === P + '/healthz') return send(res, 200, 'ok ' + protoOf(req) + ' ' + hostOf(req).slice(0, 80) + (HOSTS_ON ? ' hosts-on' : ''), { 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff' });
    if (u.pathname.startsWith(P + '/agentapi/')) return await agents.worker(req, res, u);
    if (HOSTS_ON && u.pathname !== '/__deploy') {
      const host = hostOf(req), sm = SITE_HOST_RE.exec(host);
      if (sm) return await siteHostRequest(req, res, u, +sm[1], +sm[2]);
      if (host !== APP_DOMAIN) { // any other address (the old Railway address, www) leads to the main one
        if (req.method === 'GET' || req.method === 'HEAD') return send(res, 301, '', { location: protoOf(req) + '://' + APP_DOMAIN + req.url });
        return json(res, 421, { error: 'Use ' + APP_DOMAIN + '.' });
      }
      // On the main address, a change must come from Spotfix's own pages, never from a tested website's address.
      const og = req.headers.origin;
      if (og && !['GET', 'HEAD', 'OPTIONS'].includes(req.method) && og !== protoOf(req) + '://' + APP_DOMAIN) return json(res, 403, { error: 'This request did not come from Spotfix.' });
      if (!(u.pathname === P || u.pathname.startsWith(P + '/'))) { // tested pages are not served on the main address
        if (req.method === 'GET' || req.method === 'HEAD') return send(res, 302, '', { location: P + '/go?to=' + encodeURIComponent(u.pathname + u.search) });
        return json(res, 404, { error: 'Not found.' });
      }
    }
    const ctx = await ctxFor(req);
    await als.run(ctx, async () => {
      const xo = /^\/__review\/o\/(\d+)(\/.*)?$/.exec(u.pathname);
      if (xo && SITE() && SITE().extra[+xo[1]]) await gateway(req, res, u, SITE().extra[+xo[1]], (xo[2] || '/') + u.search, P + '/o/' + xo[1]);
      else if ((u.pathname === P || u.pathname.startsWith(P + '/')) && /\/\d{10,}(?=\/|$)/.test(u.pathname)) json(res, 404, { error: 'Not found.' }); // no record has a number that long
      else if (u.pathname === P || u.pathname.startsWith(P + '/')) await tool(req, res, u);
      else await gateway(req, res, u);
    });
  } catch (e) {
    // A value the database cannot accept (not a number, out of range, bad date, bad text encoding) is the sender's mistake, not a server fault.
    if (['22P02', '22003', '22007', '22008', '22021', '22001', '22P05'].includes(e.code)) { if (!res.headersSent) json(res, 400, { error: 'One of the values sent is not valid.' }); else res.destroy(); return; }
    if (!e.code || typeof e.code !== 'number') console.error(new Date().toISOString(), req.method, u.pathname, e);
    if (!res.headersSent) json(res, typeof e.code === 'number' ? e.code : 500, { error: typeof e.code === 'number' ? e.message : 'Something went wrong on the server. The error was logged.' });
    else res.destroy();
  }
}).on('upgrade', wsUpgrade).listen(PORT, async () => {
  setInterval(() => { for (const o of ORGS.values()) if (o.active) inOrg(o.id, () => agents.tick()).catch(e => console.error('agents tick', e.message)); }, 60 * 1000).unref();
  setInterval(() => { for (const o of ORGS.values()) if (o.active) inOrg(o.id, async () => { await taskReminders(); await overdueRules(); await digestTick(); }).catch(e => console.error('background job', e.message)); }, 15 * 60 * 1000).unref();
  try { await initGlobal();
    for (const o of [...ORGS.values()]) await inOrg(o.id, async () => { if (o.id > 1) await gq('CREATE SCHEMA IF NOT EXISTS org_' + o.id); await initDb(); await agents.initDb(); await seedSites(); await loadSites(); });
    await gq('INSERT INTO spotfix_global.directory (username, org_id) SELECT username, 1 FROM public.users ON CONFLICT (username) DO NOTHING');
    await inOrg(1, seedUsers); console.log(`Spotfix on http://localhost:${PORT}  first site under test: ${ORGS.get(1).SITES.get(ORGS.get(1).DEFAULT_SITE).url.origin}  admin panel: ${P}/admin`); }
  catch (e) { console.error('Could not prepare the database. Check DATABASE_URL.', e.message); process.exit(1); }
});
// WebSocket connections from the site are passed through to the site under test.
function wsUpgrade(req, socket, head) {
  const sm = HOSTS_ON ? SITE_HOST_RE.exec(hostOf(req)) : null;
  if (HOSTS_ON && !sm) { socket.end('HTTP/1.1 404 Not Found\r\n\r\n'); return; }
  const ctxP = sm ? (ORGS.get(+sm[2]) && ORGS.get(+sm[2]).active ? inOrg(+sm[2], async () => ({ org: +sm[2], user: await sitePass(req, +sm[1]), site: ST().SITES.get(+sm[1]) })) : Promise.resolve({ org: 1, user: null, site: null })) : ctxFor(req);
  ctxP.then(ctx => als.run(ctx, () => {
    const me = ctx.user && ctx.site ? ctx.user : null;
    if (!me || req.url.startsWith(P)) { socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n'); return; }
    if (guard.privateName(SITE().url.hostname) && !process.env.ALLOW_PRIVATE) { socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); return; }
    const secure = SITE().url.protocol === 'https:', port = +SITE().url.port || (secure ? 443 : 80);
    const up = secure ? require('tls').connect({ host: SITE().url.hostname, port, servername: SITE().url.hostname }) : require('net').connect({ host: SITE().url.hostname, port });
    const lines = [`GET ${req.url} HTTP/1.1`, `Host: ${SITE().url.host}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const k = req.rawHeaders[i], kl = k.toLowerCase(); let v = req.rawHeaders[i + 1];
      if (kl === 'host') continue;
      if (kl === 'origin') v = SITE().url.origin;
      if (kl === 'cookie') { v = v.split(';').map(x => x.trim()).filter(x => x && !OWN_COOKIE.test(x)).join('; '); if (!v) continue; }
      lines.push(k + ': ' + v);
    }
    up.on(secure ? 'secureConnect' : 'connect', () => { up.write(lines.join('\r\n') + '\r\n\r\n'); if (head && head.length) up.write(head); up.pipe(socket); socket.pipe(up); });
    const end = () => { up.destroy(); socket.destroy(); };
    up.on('error', end); socket.on('error', end); up.on('close', end); socket.on('close', end);
  })).catch(() => socket.destroy());
}
process.on('unhandledRejection', e => console.error('unhandled', e));
