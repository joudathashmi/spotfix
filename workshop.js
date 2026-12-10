'use strict';
// Workshop Mode: a one-day, table-based testing workshop run inside Spotfix.
// A facilitator walks the room through a list of pages. For each page, people pin issues on the live page (the normal toolbar),
// check every listed figure (correct, wrong, no source), each table leader builds one response card and a co-designed fix,
// everyone votes on the other tables' fixes, and data owners sign off the figures. A room screen shows it all live.
// Everything lives in the organization's own schema, like the rest of Spotfix.
const ExcelJS = require('exceljs');

const PHASES = ['brief', 'review', 'design', 'vote', 'signoff', 'summary'];
const VERDICTS = ['ok', 'wrong', 'nosource'];
const SIGNOFF = ['pending', 'confirmed', 'corrected', 'followup'];
const SEV = ['low', 'medium', 'high', 'critical'];
const ROLES = ['participant', 'leader', 'owner'];

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS ws_workshops (id SERIAL PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), created_by INT REFERENCES users(id) ON DELETE SET NULL,
    name TEXT NOT NULL, site_id INT REFERENCES sites(id) ON DELETE SET NULL, status TEXT NOT NULL DEFAULT 'draft', phase TEXT NOT NULL DEFAULT 'brief',
    current_page_id INT, phase_at TIMESTAMPTZ NOT NULL DEFAULT now(), votes INT NOT NULL DEFAULT 3);
  CREATE TABLE IF NOT EXISTS ws_pages (id SERIAL PRIMARY KEY, workshop_id INT NOT NULL REFERENCES ws_workshops(id) ON DELETE CASCADE, position INT NOT NULL DEFAULT 0,
    title TEXT NOT NULL, path TEXT NOT NULL DEFAULT '/', purpose TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS ws_tables (id SERIAL PRIMARY KEY, workshop_id INT NOT NULL REFERENCES ws_workshops(id) ON DELETE CASCADE, position INT NOT NULL DEFAULT 0,
    name TEXT NOT NULL, persona TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS ws_members (workshop_id INT NOT NULL REFERENCES ws_workshops(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    table_id INT REFERENCES ws_tables(id) ON DELETE SET NULL, role TEXT NOT NULL DEFAULT 'participant', joined_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (workshop_id, user_id));
  CREATE TABLE IF NOT EXISTS ws_figures (id SERIAL PRIMARY KEY, page_id INT NOT NULL REFERENCES ws_pages(id) ON DELETE CASCADE, position INT NOT NULL DEFAULT 0,
    label TEXT NOT NULL, value TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', new_value TEXT NOT NULL DEFAULT '',
    new_source TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', signed_by INT REFERENCES users(id) ON DELETE SET NULL, signed_at TIMESTAMPTZ);
  CREATE TABLE IF NOT EXISTS ws_checks (figure_id INT NOT NULL REFERENCES ws_figures(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    table_id INT, verdict TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (figure_id, user_id));
  CREATE TABLE IF NOT EXISTS ws_cards (id SERIAL PRIMARY KEY, page_id INT NOT NULL REFERENCES ws_pages(id) ON DELETE CASCADE, table_id INT NOT NULL REFERENCES ws_tables(id) ON DELETE CASCADE,
    first_impression TEXT NOT NULL DEFAULT '', missing TEXT NOT NULL DEFAULT '', top JSONB NOT NULL DEFAULT '[]', fix_before TEXT NOT NULL DEFAULT '', fix_after TEXT NOT NULL DEFAULT '',
    fix_mime TEXT, fix_image BYTEA, score INT, submitted_at TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INT REFERENCES users(id) ON DELETE SET NULL, UNIQUE (page_id, table_id));
  CREATE TABLE IF NOT EXISTS ws_votes (page_id INT NOT NULL REFERENCES ws_pages(id) ON DELETE CASCADE, user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    card_id INT NOT NULL REFERENCES ws_cards(id) ON DELETE CASCADE, at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (page_id, user_id, card_id));
  ALTER TABLE issues ADD COLUMN IF NOT EXISTS ws_page_id INT REFERENCES ws_pages(id) ON DELETE SET NULL;
  ALTER TABLE issues ADD COLUMN IF NOT EXISTS ws_table_id INT REFERENCES ws_tables(id) ON DELETE SET NULL;
  CREATE INDEX IF NOT EXISTS issues_ws_page_idx ON issues(ws_page_id);
  CREATE INDEX IF NOT EXISTS ws_checks_fig_idx ON ws_checks(figure_id);`;

module.exports = function workshops(d) {
  const { q, json, send, readJson, str, audit, code, SITE } = d;
  const normPath = s => { let x = String(s || '/').split('?')[0].split('#')[0].trim(); if (!x.startsWith('/')) x = '/' + x; if (x.length > 1) x = x.replace(/\/+$/, ''); return x || '/'; };
  const err = (res, n, msg) => json(res, n, { error: msg });

  async function init() { await q(SCHEMA); }

  // Who the person is in this workshop: facilitator (any administrator), leader, owner, participant, or nobody.
  async function roleIn(me, wid) {
    const m = (await q('SELECT table_id, role FROM ws_members WHERE workshop_id = $1 AND user_id = $2', [wid, me.id])).rows[0];
    return { admin: me.role === 'admin', member: !!m, role: m ? m.role : null, table_id: m ? m.table_id : null };
  }
  const getWs = async id => (await q('SELECT * FROM ws_workshops WHERE id = $1', [id])).rows[0];
  const pageOf = async (wid, pid) => (await q('SELECT * FROM ws_pages WHERE id = $1 AND workshop_id = $2', [pid, wid])).rows[0];
  const figureOf = async (wid, fid) => (await q('SELECT f.* FROM ws_figures f JOIN ws_pages p ON p.id = f.page_id WHERE f.id = $1 AND p.workshop_id = $2', [fid, wid])).rows[0];

  // An issue logged through the toolbar by someone at a live workshop on the same website is tagged with the page and table.
  // run: the caller's own database connection, so this never waits for a second one from the pool.
  async function tagIssue(issueId, me, pagePath, run) {
    run = run || q;
    const site = SITE(); if (!site) return;
    const w = (await run(`SELECT w.id, w.current_page_id, m.table_id FROM ws_workshops w JOIN ws_members m ON m.workshop_id = w.id AND m.user_id = $1
      WHERE w.status = 'live' AND w.site_id = $2 ORDER BY w.id DESC LIMIT 1`, [me.id, site.id])).rows[0];
    if (!w) return;
    const pp = normPath(pagePath);
    const pages = (await run('SELECT id, path FROM ws_pages WHERE workshop_id = $1', [w.id])).rows;
    const match = pages.find(x => normPath(x.path) === pp);
    const pid = match ? match.id : w.current_page_id;
    if (!pid) return;
    await run('UPDATE issues SET ws_page_id = $1, ws_table_id = $2 WHERE id = $3', [pid, w.table_id, issueId]);
  }

  // Pins for one page, grouped by the element they point at, so a leader sees "4 people flagged this" rather than a long list.
  function groupPins(rows) {
    const g = new Map();
    for (const r of rows) {
      const label = (r.element_text || '').replace(/\s+/g, ' ').trim().slice(0, 140);
      const key = (r.selector || '') + '|' + label.toLowerCase();
      if (!g.has(key)) g.set(key, { key, label: label || r.element_tag || '', selector: r.selector || '', ids: [], people: new Set(), tables: new Set(), comments: [], types: {}, shot: null });
      const x = g.get(key); x.ids.push(r.id); x.people.add(r.user_id); if (r.ws_table_id) x.tables.add(r.ws_table_id);
      if (x.comments.length < 4) x.comments.push({ text: r.comment, by: r.tester, code: code(r.id) });
      x.types[r.type] = (x.types[r.type] || 0) + 1; if (!x.shot && r.has_shot) x.shot = r.id;
    }
    return [...g.values()].map(x => ({ key: x.key, label: x.label, selector: x.selector, ids: x.ids, count: x.ids.length, people: x.people.size, tables: x.tables.size, comments: x.comments, types: x.types, shot: x.shot }))
      .sort((a, b) => b.tables - a.tables || b.count - a.count);
  }
  const PIN_SQL = `SELECT i.id, i.user_id, i.selector, i.element_tag, i.element_text, i.comment, i.type, i.severity, i.ws_table_id, u.display_name AS tester,
    EXISTS (SELECT 1 FROM screenshots s WHERE s.issue_id = i.id) AS has_shot FROM issues i JOIN users u ON u.id = i.user_id`;

  async function figureRows(pageId, meId) {
    return (await q(`SELECT f.id, f.label, f.value, f.source, f.status, f.new_value, f.new_source, f.note, f.signed_at, su.display_name AS signed_by_name,
      (SELECT count(*)::int FROM ws_checks c WHERE c.figure_id = f.id AND c.verdict = 'ok') AS n_ok,
      (SELECT count(*)::int FROM ws_checks c WHERE c.figure_id = f.id AND c.verdict = 'wrong') AS n_wrong,
      (SELECT count(*)::int FROM ws_checks c WHERE c.figure_id = f.id AND c.verdict = 'nosource') AS n_nosource,
      (SELECT verdict FROM ws_checks c WHERE c.figure_id = f.id AND c.user_id = $2) AS mine,
      (SELECT note FROM ws_checks c WHERE c.figure_id = f.id AND c.user_id = $2) AS mine_note,
      (SELECT COALESCE(json_agg(json_build_object('verdict', c.verdict, 'note', c.note) ORDER BY c.at), '[]') FROM ws_checks c WHERE c.figure_id = f.id AND c.note <> '') AS notes
      FROM ws_figures f LEFT JOIN users su ON su.id = f.signed_by WHERE f.page_id = $1 ORDER BY f.position, f.id`, [pageId, meId])).rows;
  }
  const cardOut = c => ({ id: c.id, table_id: c.table_id, first_impression: c.first_impression, missing: c.missing, top: c.top || [], fix_before: c.fix_before, fix_after: c.fix_after,
    has_image: !!c.fix_mime, score: c.score, submitted: !!c.submitted_at, submitted_at: c.submitted_at, updated_at: c.updated_at });

  async function cardsFor(pageId, meId) {
    const rows = (await q(`SELECT c.*, t.name AS table_name, t.persona, (SELECT count(*)::int FROM ws_votes v WHERE v.card_id = c.id) AS votes,
      EXISTS (SELECT 1 FROM ws_votes v WHERE v.card_id = c.id AND v.user_id = $2) AS my_vote
      FROM ws_cards c JOIN ws_tables t ON t.id = c.table_id WHERE c.page_id = $1 ORDER BY t.position, t.id`, [pageId, meId])).rows;
    return rows.map(c => Object.assign(cardOut(c), { table_name: c.table_name, persona: c.persona, votes: c.votes, my_vote: c.my_vote }));
  }

  // Everything one person needs to see right now. Polled every few seconds by the phone and laptop view.
  async function state(me, w) {
    const r = await roleIn(me, w.id);
    const pages = (await q(`SELECT p.id, p.position, p.title, p.path, p.purpose, (SELECT count(*)::int FROM ws_figures f WHERE f.page_id = p.id) AS figures FROM ws_pages p WHERE p.workshop_id = $1 ORDER BY p.position, p.id`, [w.id])).rows;
    const tables = (await q(`SELECT t.id, t.position, t.name, t.persona, (SELECT count(*)::int FROM ws_members m WHERE m.table_id = t.id) AS people,
      (SELECT string_agg(u.display_name, ', ' ORDER BY u.display_name) FROM ws_members m JOIN users u ON u.id = m.user_id WHERE m.table_id = t.id AND m.role = 'leader') AS leaders
      FROM ws_tables t WHERE t.workshop_id = $1 ORDER BY t.position, t.id`, [w.id])).rows;
    const site = w.site_id ? (await q('SELECT id, name, origin FROM sites WHERE id = $1', [w.site_id])).rows[0] || null : null;
    const out = { workshop: { id: w.id, name: w.name, status: w.status, phase: w.phase, phase_at: w.phase_at, votes: w.votes, current_page_id: w.current_page_id, site },
      now: new Date().toISOString(), me: { id: me.id, name: me.display_name, admin: r.admin, member: r.member, role: r.role, table_id: r.table_id }, pages, tables };
    const page = pages.find(p => p.id === w.current_page_id) || null;
    out.page = page;
    if (!page || (!r.member && !r.admin)) return out;
    out.figures = await figureRows(page.id, me.id);
    out.my_pins = (await q(`SELECT i.id, i.comment, i.element_text, i.type, i.created_at FROM issues i WHERE i.ws_page_id = $1 AND i.user_id = $2 ORDER BY i.id DESC LIMIT 50`, [page.id, me.id])).rows.map(x => Object.assign(x, { code: code(x.id) }));
    out.cards = await cardsFor(page.id, me.id);
    out.my_votes = (await q('SELECT count(*)::int AS n FROM ws_votes WHERE page_id = $1 AND user_id = $2', [page.id, me.id])).rows[0].n;
    if (r.table_id && (r.role === 'leader' || r.admin)) {
      out.table_pins = groupPins((await q(PIN_SQL + ' WHERE i.ws_page_id = $1 AND i.ws_table_id = $2 AND i.status <> \'duplicate\' ORDER BY i.id', [page.id, r.table_id])).rows);
      const t = (await q(`SELECT c.verdict, f.label FROM ws_checks c JOIN ws_figures f ON f.id = c.figure_id WHERE f.page_id = $1 AND c.table_id = $2`, [page.id, r.table_id])).rows;
      const bad = {}; for (const x of t) if (x.verdict !== 'ok') bad[x.label] = (bad[x.label] || 0) + 1;
      out.table_flags = Object.entries(bad).map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n);
    }
    if (r.admin && !r.table_id) out.all_pins = groupPins((await q(PIN_SQL + ' WHERE i.ws_page_id = $1 AND i.status <> \'duplicate\' ORDER BY i.id', [page.id])).rows).slice(0, 40);
    return out;
  }

  // The room screen: totals and live progress for the current page, and a summary of every page.
  async function room(w) {
    const pages = (await q('SELECT id, position, title, path, purpose FROM ws_pages WHERE workshop_id = $1 ORDER BY position, id', [w.id])).rows;
    const tables = (await q('SELECT id, name, persona FROM ws_tables WHERE workshop_id = $1 ORDER BY position, id', [w.id])).rows;
    const people = (await q('SELECT count(*)::int AS n FROM ws_members WHERE workshop_id = $1', [w.id])).rows[0].n;
    const page = pages.find(p => p.id === w.current_page_id) || null;
    const out = { workshop: { id: w.id, name: w.name, status: w.status, phase: w.phase, phase_at: w.phase_at, current_page_id: w.current_page_id }, now: new Date().toISOString(), pages, tables, people };
    if (page) {
      const figs = await figureRows(page.id, 0);
      out.page = page;
      out.figures = figs.map(f => ({ id: f.id, label: f.label, value: f.value, status: f.status, new_value: f.new_value, n_ok: f.n_ok, n_wrong: f.n_wrong, n_nosource: f.n_nosource }));
      const pins = (await q(PIN_SQL + ' WHERE i.ws_page_id = $1 AND i.status <> \'duplicate\' ORDER BY i.id', [page.id])).rows;
      out.hotspots = groupPins(pins).slice(0, 8).map(x => ({ label: x.label, count: x.count, people: x.people, tables: x.tables, comment: (x.comments[0] || {}).text || '' }));
      out.pins_total = pins.length;
      const perTable = (await q(`SELECT t.id,
          (SELECT count(*)::int FROM issues i WHERE i.ws_page_id = $1 AND i.ws_table_id = t.id) AS pins,
          (SELECT count(*)::int FROM ws_checks c JOIN ws_figures f ON f.id = c.figure_id WHERE f.page_id = $1 AND c.table_id = t.id) AS checks,
          (SELECT count(*)::int FROM ws_members m WHERE m.table_id = t.id) AS people,
          (SELECT submitted_at IS NOT NULL FROM ws_cards c WHERE c.page_id = $1 AND c.table_id = t.id) AS card
        FROM ws_tables t WHERE t.workshop_id = $2 ORDER BY t.position, t.id`, [page.id, w.id])).rows;
      out.progress = perTable.map(x => Object.assign(x, { card: !!x.card, possible: x.people * figs.length }));
      out.cards = (await cardsFor(page.id, 0)).filter(c => c.submitted);
    }
    out.summary = [];
    for (const p of pages) {
      const s = (await q(`SELECT
          (SELECT count(*)::int FROM issues i WHERE i.ws_page_id = $1 AND i.status <> 'duplicate') AS pins,
          (SELECT count(*)::int FROM ws_figures f WHERE f.page_id = $1) AS figures,
          (SELECT count(*)::int FROM ws_figures f WHERE f.page_id = $1 AND f.status = 'confirmed') AS confirmed,
          (SELECT count(*)::int FROM ws_figures f WHERE f.page_id = $1 AND f.status = 'corrected') AS corrected,
          (SELECT count(*)::int FROM ws_figures f WHERE f.page_id = $1 AND f.status = 'followup') AS followup,
          (SELECT count(*)::int FROM ws_cards c WHERE c.page_id = $1 AND c.submitted_at IS NOT NULL) AS cards,
          (SELECT round(avg(score)::numeric, 1)::float FROM ws_cards c WHERE c.page_id = $1 AND c.submitted_at IS NOT NULL AND score IS NOT NULL) AS score`, [p.id])).rows[0];
      const top = (await q(`SELECT c.fix_after, c.fix_before, t.name AS table_name, (SELECT count(*)::int FROM ws_votes v WHERE v.card_id = c.id) AS votes
        FROM ws_cards c JOIN ws_tables t ON t.id = c.table_id WHERE c.page_id = $1 AND c.submitted_at IS NOT NULL ORDER BY votes DESC, c.id LIMIT 1`, [p.id])).rows[0] || null;
      const crit = (await q(`SELECT count(*)::int AS n FROM ws_cards c, jsonb_array_elements(c.top) e WHERE c.page_id = $1 AND c.submitted_at IS NOT NULL AND e->>'severity' = 'critical'`, [p.id])).rows[0].n;
      out.summary.push(Object.assign({ id: p.id, title: p.title, critical: crit, top_fix: top && top.votes > 0 ? top : null }, s));
    }
    return out;
  }

  async function exportXlsx(res, w) {
    const wb = new ExcelJS.Workbook(); wb.creator = 'Spotfix';
    const head = (ws, cols) => { ws.columns = cols; ws.getRow(1).font = { bold: true }; ws.views = [{ state: 'frozen', ySplit: 1 }]; };
    const pages = (await q('SELECT * FROM ws_pages WHERE workshop_id = $1 ORDER BY position, id', [w.id])).rows, pName = Object.fromEntries(pages.map(p => [p.id, p.title]));
    const tables = (await q('SELECT * FROM ws_tables WHERE workshop_id = $1 ORDER BY position, id', [w.id])).rows, tName = Object.fromEntries(tables.map(t => [t.id, t.name]));
    const pids = pages.map(p => p.id);
    const s1 = wb.addWorksheet('Summary'); head(s1, [{ header: 'Page', key: 'title', width: 30 }, { header: 'Issues Pinned', key: 'pins', width: 14 }, { header: 'Figures', key: 'figures', width: 10 },
      { header: 'Confirmed', key: 'confirmed', width: 11 }, { header: 'Corrected', key: 'corrected', width: 11 }, { header: 'Follow Up', key: 'followup', width: 11 },
      { header: 'Cards', key: 'cards', width: 8 }, { header: 'Average Score', key: 'score', width: 14 }, { header: 'Critical Issues', key: 'critical', width: 14 }, { header: 'Top Voted Fix', key: 'fix', width: 60 }]);
    for (const s of (await room(w)).summary) s1.addRow(Object.assign({}, s, { fix: s.top_fix ? s.top_fix.table_name + ': ' + (s.top_fix.fix_after || s.top_fix.fix_before) + ' (' + s.top_fix.votes + ' votes)' : '' }));
    const s2 = wb.addWorksheet('Figures'); head(s2, [{ header: 'Page', key: 'page', width: 26 }, { header: 'Figure', key: 'label', width: 34 }, { header: 'Value On Page', key: 'value', width: 18 },
      { header: 'Source', key: 'source', width: 26 }, { header: 'Correct', key: 'n_ok', width: 9 }, { header: 'Wrong', key: 'n_wrong', width: 9 }, { header: 'No Source', key: 'n_nosource', width: 10 },
      { header: 'Sign Off', key: 'status', width: 12 }, { header: 'Corrected Value', key: 'new_value', width: 18 }, { header: 'Corrected Source', key: 'new_source', width: 26 }, { header: 'Note', key: 'note', width: 30 }, { header: 'Signed By', key: 'signed_by_name', width: 20 }]);
    for (const p of pages) for (const f of await figureRows(p.id, 0)) s2.addRow(Object.assign({ page: p.title }, f));
    const s3 = wb.addWorksheet('Response Cards'); head(s3, [{ header: 'Page', key: 'page', width: 26 }, { header: 'Table', key: 'table', width: 16 }, { header: 'Persona', key: 'persona', width: 22 },
      { header: 'First Impression', key: 'first_impression', width: 34 }, { header: 'Top Issues', key: 'top', width: 60 }, { header: 'Missing', key: 'missing', width: 30 },
      { header: 'Before', key: 'fix_before', width: 34 }, { header: 'After', key: 'fix_after', width: 34 }, { header: 'Score', key: 'score', width: 8 }, { header: 'Votes', key: 'votes', width: 8 }, { header: 'Published', key: 'submitted_at', width: 20 }]);
    if (pids.length) for (const c of (await q(`SELECT c.*, t.name AS table_name, t.persona, (SELECT count(*)::int FROM ws_votes v WHERE v.card_id = c.id) AS votes FROM ws_cards c JOIN ws_tables t ON t.id = c.table_id WHERE c.page_id = ANY($1) ORDER BY c.page_id, t.position`, [pids])).rows)
      s3.addRow({ page: pName[c.page_id], table: c.table_name, persona: c.persona, first_impression: c.first_impression, top: (c.top || []).map((x, i) => (i + 1) + '. [' + (x.severity || '') + '] ' + x.label + ' (' + (x.ids || []).map(code).join(', ') + ')').join('\n'),
        missing: c.missing, fix_before: c.fix_before, fix_after: c.fix_after, score: c.score, votes: c.votes, submitted_at: c.submitted_at });
    const s4 = wb.addWorksheet('Issues'); head(s4, [{ header: 'Code', key: 'code', width: 11 }, { header: 'Page', key: 'page', width: 26 }, { header: 'Table', key: 'table', width: 14 }, { header: 'Logged By', key: 'tester', width: 20 },
      { header: 'Element', key: 'element_text', width: 34 }, { header: 'Comment', key: 'comment', width: 50 }, { header: 'Type', key: 'type', width: 12 }, { header: 'Severity', key: 'severity', width: 10 }, { header: 'Status', key: 'status', width: 14 }]);
    if (pids.length) for (const i of (await q(`SELECT i.*, u.display_name AS tester FROM issues i JOIN users u ON u.id = i.user_id WHERE i.ws_page_id = ANY($1) ORDER BY i.ws_page_id, i.id`, [pids])).rows)
      s4.addRow(Object.assign({}, i, { code: code(i.id), page: pName[i.ws_page_id], table: tName[i.ws_table_id] || '' }));
    const buf = await wb.xlsx.writeBuffer();
    return send(res, 200, Buffer.from(buf), { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': 'attachment; filename="Workshop ' + w.id + ' Results.xlsx"' });
  }

  function parseImage(v) {
    if (typeof v !== 'string') return null;
    const mm = /^data:(image\/(?:jpeg|png));base64,([A-Za-z0-9+/=]+)$/.exec(v); if (!mm) return null;
    const data = Buffer.from(mm[2], 'base64'); return data.length > 0 && data.length <= 4e6 ? { mime: mm[1], data } : null;
  }
  // Figures typed or pasted one per line: "Label | Value | Source" (tabs from a spreadsheet work too).
  function parseFigures(text) {
    return String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 300).map(l => {
      const parts = (l.includes('\t') ? l.split('\t') : l.split('|')).map(s => s.trim());
      return { label: str(parts[0], 300), value: str(parts[1] || '', 200), source: str(parts.slice(2).join(' | '), 400) };
    }).filter(f => f.label);
  }

  // ---------- API: everything under /api/ws ----------
  async function handle(req, res, u, p, m, me) {
    const sp = p.slice('/api/ws'.length) || '/';
    let mt;
    if (sp === '/' && m === 'GET') {
      const rows = (await q(`SELECT w.id, w.name, w.status, w.phase, w.created_at, st.name AS site_name,
          (SELECT count(*)::int FROM ws_pages p WHERE p.workshop_id = w.id) AS pages, (SELECT count(*)::int FROM ws_tables t WHERE t.workshop_id = w.id) AS tables,
          (SELECT count(*)::int FROM ws_members x WHERE x.workshop_id = w.id) AS people, m.role AS my_role
        FROM ws_workshops w LEFT JOIN sites st ON st.id = w.site_id LEFT JOIN ws_members m ON m.workshop_id = w.id AND m.user_id = $1
        WHERE $2 OR m.user_id IS NOT NULL OR w.status = 'live' ORDER BY (w.status = 'live') DESC, w.id DESC`, [me.id, me.role === 'admin'])).rows;
      return json(res, 200, { workshops: rows, admin: me.role === 'admin' });
    }
    if (sp === '/' && m === 'POST') {
      if (me.role !== 'admin') return err(res, 403, 'Only an administrator can create a workshop.');
      const b = await readJson(req), name = str(b.name, 120).trim();
      if (name.length < 2) return err(res, 400, 'Give the workshop a name.');
      const site = parseInt(b.site_id, 10) || SITE().id;
      const w = (await q('INSERT INTO ws_workshops (name, site_id, created_by, votes) VALUES ($1,$2,$3,$4) RETURNING id', [name, site, me.id, Math.min(Math.max(parseInt(b.votes, 10) || 3, 1), 10)])).rows[0];
      const pages = Array.isArray(b.pages) ? b.pages.slice(0, 30) : [], tables = Array.isArray(b.tables) ? b.tables.slice(0, 30) : [];
      for (let i = 0; i < pages.length; i++) { const t = str(pages[i].title, 120).trim(); if (t) await q('INSERT INTO ws_pages (workshop_id, position, title, path) VALUES ($1,$2,$3,$4)', [w.id, i, t, normPath(pages[i].path)]); }
      for (let i = 0; i < tables.length; i++) { const t = str(tables[i].name, 80).trim(); if (t) await q('INSERT INTO ws_tables (workshop_id, position, name, persona) VALUES ($1,$2,$3,$4)', [w.id, i, t, str(tables[i].persona, 160).trim()]); }
      const first = (await q('SELECT id FROM ws_pages WHERE workshop_id = $1 ORDER BY position, id LIMIT 1', [w.id])).rows[0];
      if (first) await q('UPDATE ws_workshops SET current_page_id = $1 WHERE id = $2', [first.id, w.id]);
      audit(req, me, 'workshop_created', name, pages.length + ' pages, ' + tables.length + ' tables');
      return json(res, 200, { id: w.id });
    }
    if (!(mt = /^\/(\d+)(\/.*)?$/.exec(sp))) return err(res, 404, 'Not found.');
    const wid = +mt[1], rest = mt[2] || '/', w = await getWs(wid);
    if (!w) return err(res, 404, 'Workshop not found.');
    const r = await roleIn(me, wid), canRun = r.admin;
    let x;

    if (rest === '/' && m === 'GET') return json(res, 200, await state(me, w));
    if (rest === '/room' && m === 'GET') { if (!r.admin && !r.member) return err(res, 403, 'Join the workshop first.'); return json(res, 200, await room(w)); }
    if (rest === '/export.xlsx' && m === 'GET') { if (!r.admin) return err(res, 403, 'Only an administrator can download the results.'); return exportXlsx(res, w); }

    // Setup, for the facilitator: the workshop itself, people, pages, tables and figures.
    if (rest === '/setup' && m === 'GET') {
      if (!canRun) return err(res, 403, 'Only an administrator can set up a workshop.');
      const members = (await q(`SELECT m.user_id, m.table_id, m.role, u.display_name, u.username, u.organization, u.department FROM ws_members m JOIN users u ON u.id = m.user_id WHERE m.workshop_id = $1 ORDER BY u.display_name`, [wid])).rows;
      const users = (await q(`SELECT id, display_name, username, organization, department FROM users WHERE active AND pw_hash <> '' ORDER BY display_name LIMIT 2000`)).rows;
      const sites = (await q('SELECT id, name, origin FROM sites ORDER BY id')).rows;
      const pages = (await q('SELECT * FROM ws_pages WHERE workshop_id = $1 ORDER BY position, id', [wid])).rows;
      const figures = pages.length ? (await q('SELECT id, page_id, label, value, source, status FROM ws_figures WHERE page_id = ANY($1) ORDER BY position, id', [pages.map(x => x.id)])).rows : [];
      const tables = (await q('SELECT * FROM ws_tables WHERE workshop_id = $1 ORDER BY position, id', [wid])).rows;
      return json(res, 200, { workshop: w, members, users, sites, pages, figures, tables });
    }
    if (rest === '/' && m === 'PATCH') {
      if (!canRun) return err(res, 403, 'Only the facilitator can change the workshop.');
      const b = await readJson(req), sets = [], vals = [], set = (c, v) => { vals.push(v); sets.push(c + ' = $' + vals.length); };
      if (b.name !== undefined) { const n = str(b.name, 120).trim(); if (n.length < 2) return err(res, 400, 'Give the workshop a name.'); set('name', n); }
      if (b.site_id !== undefined) set('site_id', parseInt(b.site_id, 10) || null);
      if (b.votes !== undefined) set('votes', Math.min(Math.max(parseInt(b.votes, 10) || 3, 1), 10));
      if (b.status !== undefined) { if (!['draft', 'live', 'closed'].includes(b.status)) return err(res, 400, 'Unknown status.'); set('status', b.status); }
      if (b.current_page_id !== undefined) { const pg = await pageOf(wid, +b.current_page_id); if (!pg) return err(res, 400, 'That page is not in this workshop.'); set('current_page_id', pg.id); if (b.phase === undefined) { set('phase', 'brief'); set('phase_at', new Date()); } }
      if (b.phase !== undefined) { if (!PHASES.includes(b.phase)) return err(res, 400, 'Unknown phase.'); set('phase', b.phase); set('phase_at', new Date()); }
      if (!sets.length) return json(res, 200, { ok: true });
      vals.push(wid); await q('UPDATE ws_workshops SET ' + sets.join(', ') + ' WHERE id = $' + vals.length, vals);
      if (b.status) audit(req, me, 'workshop_changed', w.name, 'Status: ' + b.status);
      return json(res, 200, { ok: true });
    }
    if (rest === '/' && m === 'DELETE') {
      if (!canRun) return err(res, 403, 'Only an administrator can delete a workshop.');
      await q('DELETE FROM ws_workshops WHERE id = $1', [wid]); audit(req, me, 'workshop_deleted', w.name, 'Issues logged during it are kept');
      return json(res, 200, { ok: true });
    }
    if (rest === '/pages' && m === 'POST') {
      if (!canRun) return err(res, 403, 'Only the facilitator can add pages.');
      const b = await readJson(req), t = str(b.title, 120).trim(); if (!t) return err(res, 400, 'Give the page a title.');
      const pos = (await q('SELECT COALESCE(max(position), -1) + 1 AS n FROM ws_pages WHERE workshop_id = $1', [wid])).rows[0].n;
      const pg = (await q('INSERT INTO ws_pages (workshop_id, position, title, path, purpose) VALUES ($1,$2,$3,$4,$5) RETURNING id', [wid, pos, t, normPath(b.path), str(b.purpose, 300).trim()])).rows[0];
      if (!w.current_page_id) await q('UPDATE ws_workshops SET current_page_id = $1 WHERE id = $2', [pg.id, wid]);
      return json(res, 200, { id: pg.id });
    }
    if ((x = /^\/pages\/(\d+)$/.exec(rest)) && (m === 'PATCH' || m === 'DELETE')) {
      if (!canRun) return err(res, 403, 'Only the facilitator can change pages.');
      const pg = await pageOf(wid, +x[1]); if (!pg) return err(res, 404, 'Page not found.');
      if (m === 'DELETE') { await q('DELETE FROM ws_pages WHERE id = $1', [pg.id]); if (w.current_page_id === pg.id) await q('UPDATE ws_workshops SET current_page_id = (SELECT id FROM ws_pages WHERE workshop_id = $1 ORDER BY position, id LIMIT 1) WHERE id = $1', [wid]); return json(res, 200, { ok: true }); }
      const b = await readJson(req);
      if (b.move === 'up' || b.move === 'down') {
        const all = (await q('SELECT id FROM ws_pages WHERE workshop_id = $1 ORDER BY position, id', [wid])).rows.map(y => y.id), i = all.indexOf(pg.id), j = b.move === 'up' ? i - 1 : i + 1;
        if (j >= 0 && j < all.length) { [all[i], all[j]] = [all[j], all[i]]; for (let k = 0; k < all.length; k++) await q('UPDATE ws_pages SET position = $1 WHERE id = $2', [k, all[k]]); }
        return json(res, 200, { ok: true });
      }
      await q('UPDATE ws_pages SET title = $1, path = $2, purpose = $3 WHERE id = $4', [str(b.title ?? pg.title, 120).trim() || pg.title, b.path !== undefined ? normPath(b.path) : pg.path, str(b.purpose ?? pg.purpose, 300).trim(), pg.id]);
      return json(res, 200, { ok: true });
    }
    if (rest === '/tables' && m === 'POST') {
      if (!canRun) return err(res, 403, 'Only the facilitator can add tables.');
      const b = await readJson(req), t = str(b.name, 80).trim(); if (!t) return err(res, 400, 'Give the table a name.');
      const pos = (await q('SELECT COALESCE(max(position), -1) + 1 AS n FROM ws_tables WHERE workshop_id = $1', [wid])).rows[0].n;
      return json(res, 200, { id: (await q('INSERT INTO ws_tables (workshop_id, position, name, persona) VALUES ($1,$2,$3,$4) RETURNING id', [wid, pos, t, str(b.persona, 160).trim()])).rows[0].id });
    }
    if ((x = /^\/tables\/(\d+)$/.exec(rest)) && (m === 'PATCH' || m === 'DELETE')) {
      if (!canRun) return err(res, 403, 'Only the facilitator can change tables.');
      const t = (await q('SELECT * FROM ws_tables WHERE id = $1 AND workshop_id = $2', [+x[1], wid])).rows[0]; if (!t) return err(res, 404, 'Table not found.');
      if (m === 'DELETE') { await q('DELETE FROM ws_tables WHERE id = $1', [t.id]); return json(res, 200, { ok: true }); }
      const b = await readJson(req);
      await q('UPDATE ws_tables SET name = $1, persona = $2 WHERE id = $3', [str(b.name ?? t.name, 80).trim() || t.name, str(b.persona ?? t.persona, 160).trim(), t.id]);
      return json(res, 200, { ok: true });
    }
    // People: the facilitator seats anyone; a person can also seat themselves at a table while the workshop is open.
    if (rest === '/members' && m === 'POST') {
      if (!canRun) return err(res, 403, 'Only the facilitator can seat people.');
      const b = await readJson(req), ids = (Array.isArray(b.user_ids) ? b.user_ids : [b.user_id]).map(v => parseInt(v, 10)).filter(v => v > 0).slice(0, 500);
      const role = ROLES.includes(b.role) ? b.role : 'participant';
      let tid = b.table_id === null || b.table_id === '' || b.table_id === undefined ? null : parseInt(b.table_id, 10);
      if (tid && !(await q('SELECT 1 FROM ws_tables WHERE id = $1 AND workshop_id = $2', [tid, wid])).rows[0]) return err(res, 400, 'That table is not in this workshop.');
      for (const id of ids) await q(`INSERT INTO ws_members (workshop_id, user_id, table_id, role) SELECT $1, id, $3, $4 FROM users WHERE id = $2 AND active
        ON CONFLICT (workshop_id, user_id) DO UPDATE SET table_id = EXCLUDED.table_id, role = EXCLUDED.role`, [wid, id, tid, role]);
      return json(res, 200, { ok: true });
    }
    if ((x = /^\/members\/(\d+)$/.exec(rest)) && m === 'DELETE') {
      if (!canRun) return err(res, 403, 'Only the facilitator can remove people.');
      await q('DELETE FROM ws_members WHERE workshop_id = $1 AND user_id = $2', [wid, +x[1]]); return json(res, 200, { ok: true });
    }
    if (rest === '/join' && m === 'POST') {
      if (w.status === 'closed') return err(res, 400, 'This workshop has ended.');
      const b = await readJson(req), tid = parseInt(b.table_id, 10);
      if (!(await q('SELECT 1 FROM ws_tables WHERE id = $1 AND workshop_id = $2', [tid, wid])).rows[0]) return err(res, 400, 'Pick a table.');
      if (r.member && r.role !== 'participant' && r.table_id) return err(res, 400, 'The facilitator seated you. Ask them to move you.');
      await q(`INSERT INTO ws_members (workshop_id, user_id, table_id, role) VALUES ($1,$2,$3,'participant') ON CONFLICT (workshop_id, user_id) DO UPDATE SET table_id = EXCLUDED.table_id`, [wid, me.id, tid]);
      audit(req, me, 'workshop_joined', w.name, 'Table ' + tid);
      return json(res, 200, { ok: true });
    }
    if ((x = /^\/pages\/(\d+)\/figures$/.exec(rest)) && m === 'POST') {
      if (!canRun && r.role !== 'owner') return err(res, 403, 'Only the facilitator or a data owner can list figures.');
      const pg = await pageOf(wid, +x[1]); if (!pg) return err(res, 404, 'Page not found.');
      const b = await readJson(req), list = parseFigures(b.lines);
      if (!list.length) return err(res, 400, 'Add at least one figure, one per line: Label | Value | Source.');
      let pos = (await q('SELECT COALESCE(max(position), -1) + 1 AS n FROM ws_figures WHERE page_id = $1', [pg.id])).rows[0].n;
      for (const f of list) await q('INSERT INTO ws_figures (page_id, position, label, value, source) VALUES ($1,$2,$3,$4,$5)', [pg.id, pos++, f.label, f.value, f.source]);
      return json(res, 200, { added: list.length });
    }
    if ((x = /^\/figures\/(\d+)$/.exec(rest)) && m === 'DELETE') {
      if (!canRun && r.role !== 'owner') return err(res, 403, 'Only the facilitator or a data owner can remove figures.');
      const f = await figureOf(wid, +x[1]); if (!f) return err(res, 404, 'Figure not found.');
      await q('DELETE FROM ws_figures WHERE id = $1', [f.id]); return json(res, 200, { ok: true });
    }

    // Taking part. Everything below needs a seat (or the facilitator).
    if (!r.member && !r.admin) return err(res, 403, 'Join a table first.');
    if (w.status === 'closed' && m !== 'GET') return err(res, 400, 'This workshop has ended. Results can still be viewed.');

    if ((x = /^\/figures\/(\d+)\/check$/.exec(rest)) && m === 'POST') {
      const f = await figureOf(wid, +x[1]); if (!f) return err(res, 404, 'Figure not found.');
      const b = await readJson(req);
      if (b.verdict === null || b.verdict === '') { await q('DELETE FROM ws_checks WHERE figure_id = $1 AND user_id = $2', [f.id, me.id]); return json(res, 200, { ok: true }); }
      if (!VERDICTS.includes(b.verdict)) return err(res, 400, 'Choose correct, wrong or no source.');
      await q(`INSERT INTO ws_checks (figure_id, user_id, table_id, verdict, note) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (figure_id, user_id) DO UPDATE SET verdict = EXCLUDED.verdict, note = CASE WHEN $6 THEN EXCLUDED.note ELSE ws_checks.note END, table_id = EXCLUDED.table_id, at = now()`,
        [f.id, me.id, r.table_id, b.verdict, str(b.note, 400).trim(), b.note !== undefined]);
      return json(res, 200, { ok: true });
    }
    if ((x = /^\/figures\/(\d+)\/signoff$/.exec(rest)) && m === 'POST') {
      if (!canRun && r.role !== 'owner') return err(res, 403, 'Only a data owner can sign off figures.');
      const f = await figureOf(wid, +x[1]); if (!f) return err(res, 404, 'Figure not found.');
      const b = await readJson(req); if (!SIGNOFF.includes(b.status)) return err(res, 400, 'Choose confirm, correct or follow up.');
      const nv = str(b.new_value, 200).trim(), ns = str(b.new_source, 400).trim();
      if (b.status === 'corrected' && !nv) return err(res, 400, 'Enter the correct value.');
      await q(`UPDATE ws_figures SET status = $1, new_value = $2, new_source = $3, note = $4, signed_by = $5, signed_at = CASE WHEN $1 = 'pending' THEN NULL ELSE now() END WHERE id = $6`,
        [b.status, b.status === 'corrected' ? nv : '', b.status === 'corrected' ? ns : '', str(b.note, 600).trim(), b.status === 'pending' ? null : me.id, f.id]);
      audit(req, me, 'figure_signed', f.label, b.status + (nv ? ': ' + f.value + ' -> ' + nv : ''));
      return json(res, 200, { ok: true });
    }
    // The table's response card. One per table per page. The leader (or the facilitator for any table) writes it.
    if ((x = /^\/pages\/(\d+)\/card$/.exec(rest)) && m === 'PUT') {
      const pg = await pageOf(wid, +x[1]); if (!pg) return err(res, 404, 'Page not found.');
      const b = await readJson(req, 6e6), tid = r.admin && b.table_id ? parseInt(b.table_id, 10) : r.table_id;
      if (!r.admin && r.role !== 'leader') return err(res, 403, 'Only the table leader can write the card.');
      if (!tid || !(await q('SELECT 1 FROM ws_tables WHERE id = $1 AND workshop_id = $2', [tid, wid])).rows[0]) return err(res, 400, 'You are not seated at a table.');
      const top = (Array.isArray(b.top) ? b.top : []).slice(0, 3).map(t => ({ label: str(t.label, 200), ids: (Array.isArray(t.ids) ? t.ids : []).map(v => parseInt(v, 10)).filter(v => v > 0).slice(0, 50), severity: SEV.includes(t.severity) ? t.severity : 'medium' }));
      const score = b.score === null || b.score === undefined || b.score === '' ? null : Math.min(Math.max(parseInt(b.score, 10) || 0, 1), 10);
      const img = b.fix_image === null ? 'clear' : parseImage(b.fix_image);
      await q(`INSERT INTO ws_cards (page_id, table_id, first_impression, missing, top, fix_before, fix_after, score, updated_by, updated_at, submitted_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now(), CASE WHEN $10 THEN now() ELSE NULL END)
        ON CONFLICT (page_id, table_id) DO UPDATE SET first_impression = EXCLUDED.first_impression, missing = EXCLUDED.missing, top = EXCLUDED.top, fix_before = EXCLUDED.fix_before,
          fix_after = EXCLUDED.fix_after, score = EXCLUDED.score, updated_by = EXCLUDED.updated_by, updated_at = now(),
          submitted_at = CASE WHEN $10 THEN COALESCE(ws_cards.submitted_at, now()) WHEN $11 THEN NULL ELSE ws_cards.submitted_at END`,
        [pg.id, tid, str(b.first_impression, 400).trim(), str(b.missing, 400).trim(), JSON.stringify(top), str(b.fix_before, 800).trim(), str(b.fix_after, 800).trim(), score, me.id, b.submit === true, b.submit === false]);
      if (img === 'clear') await q('UPDATE ws_cards SET fix_mime = NULL, fix_image = NULL WHERE page_id = $1 AND table_id = $2', [pg.id, tid]);
      else if (img) await q('UPDATE ws_cards SET fix_mime = $1, fix_image = $2 WHERE page_id = $3 AND table_id = $4', [img.mime, img.data, pg.id, tid]);
      // Severity chosen on the card is carried onto the issues behind it, so the admin queue matches what the room agreed.
      if (b.submit === true) for (const t of top) if (t.ids.length) await q('UPDATE issues SET severity = $1 WHERE id = ANY($2) AND ws_page_id = $3', [t.severity, t.ids, pg.id]);
      if (b.submit === true) audit(req, me, 'workshop_card', w.name, pg.title + ', table ' + tid);
      const c = (await q('SELECT * FROM ws_cards WHERE page_id = $1 AND table_id = $2', [pg.id, tid])).rows[0];
      return json(res, 200, { card: cardOut(c) });
    }
    if ((x = /^\/cards\/(\d+)\/image$/.exec(rest)) && m === 'GET') {
      const c = (await q('SELECT c.fix_mime, c.fix_image FROM ws_cards c JOIN ws_pages p ON p.id = c.page_id WHERE c.id = $1 AND p.workshop_id = $2', [+x[1], wid])).rows[0];
      if (!c || !c.fix_mime) return err(res, 404, 'No picture.');
      return send(res, 200, c.fix_image, { 'content-type': c.fix_mime, 'cache-control': 'private, max-age=60', 'x-content-type-options': 'nosniff' });
    }
    if ((x = /^\/shot\/(\d+)$/.exec(rest)) && m === 'GET') {
      const i = (await q('SELECT i.ws_table_id, s.mime, s.data FROM issues i JOIN ws_pages p ON p.id = i.ws_page_id JOIN screenshots s ON s.issue_id = i.id WHERE i.id = $1 AND p.workshop_id = $2', [+x[1], wid])).rows[0];
      if (!i) return err(res, 404, 'No screenshot.');
      if (!r.admin && !(r.role === 'leader' && r.table_id === i.ws_table_id)) return err(res, 403, 'Only the table leader can see this screenshot.');
      return send(res, 200, i.data, { 'content-type': i.mime, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' });
    }
    if ((x = /^\/pages\/(\d+)\/vote$/.exec(rest)) && m === 'POST') {
      const pg = await pageOf(wid, +x[1]); if (!pg) return err(res, 404, 'Page not found.');
      if (w.phase !== 'vote' || w.current_page_id !== pg.id) return err(res, 400, 'Voting opens when the facilitator starts the vote for this page.');
      const b = await readJson(req), c = (await q('SELECT id, table_id, submitted_at FROM ws_cards WHERE id = $1 AND page_id = $2', [parseInt(b.card_id, 10), pg.id])).rows[0];
      if (!c || !c.submitted_at) return err(res, 400, 'That card is not published.');
      if (r.table_id && c.table_id === r.table_id) return err(res, 400, 'Vote for another table’s fix, not your own.');
      if (b.on === false) { await q('DELETE FROM ws_votes WHERE page_id = $1 AND user_id = $2 AND card_id = $3', [pg.id, me.id, c.id]); return json(res, 200, { ok: true }); }
      // One statement, so quick double taps cannot go over the limit.
      const ins = await q(`INSERT INTO ws_votes (page_id, user_id, card_id) SELECT $1,$2,$3 WHERE (SELECT count(*) FROM ws_votes WHERE page_id = $1 AND user_id = $2) < $4 ON CONFLICT DO NOTHING RETURNING card_id`, [pg.id, me.id, c.id, w.votes]);
      if (!ins.rows[0] && !(await q('SELECT 1 FROM ws_votes WHERE page_id = $1 AND user_id = $2 AND card_id = $3', [pg.id, me.id, c.id])).rows[0]) return err(res, 400, 'You have used all ' + w.votes + ' votes for this page. Take one back to move it.');
      return json(res, 200, { ok: true });
    }
    return err(res, 404, 'Not found.');
  }

  return { init, handle, tagIssue };
};
