'use strict';
// Spotfix Agents worker. Asks Spotfix for the next sweep, runs it in a real browser, and sends back findings.
// Environment: SPOTFIX_URL (e.g. https://spot-fix.com), AGENT_TOKEN (same value as on the Spotfix service),
// optional WORKER_NAME, POLL_SECONDS (default 5), CHROME_PATH.
const os = require('os');
const { runAudit } = require('./engine');
const superbot = require('./superbot');
const { Meter } = require('./llm');

const BASE = (process.env.SPOTFIX_URL || 'http://localhost:3000').replace(/\/+$/, '') + '/__review/agentapi';
const TOKEN = process.env.AGENT_TOKEN || '';
// The agents themselves are spotfix_agent_1 to spotfix_agent_7 (see the roster). This is the machine that runs them:
// spotfix_runner_1, and spotfix_runner_2 for a second one (set WORKER_NAME).
const NAME = (process.env.WORKER_NAME || 'spotfix_runner_1').slice(0, 60);
const POLL = Math.max(2, +process.env.POLL_SECONDS || 5) * 1000;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);

async function api(path, body, tries = 4) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TOKEN }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(120000) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error((j && j.error) || ('HTTP ' + r.status)), { status: r.status });
      return j;
    } catch (e) { if (i >= tries || e.status === 401 || e.status === 404) throw e; await sleep(1500 * i); }
  }
}

let activeBase = null; // set while a run is in progress, so we can hand it back on shutdown

async function runJob(job) {
  log('run', job.org + '/' + job.id, job.startUrl);
  const base = '/runs/' + job.org + '/' + job.id; activeBase = base;
  let cancel = false, pause = false, sending = Promise.resolve();
  const hooks = {
    shouldStop: () => cancel,
    shouldPause: () => pause,
    onProgress: p => { sending = sending.then(() => api(base + '/progress', { progress: p }, 2).then(r => { if (r && r.cancel) cancel = true; if (r && r.pause) pause = true; if (r && typeof r.watch === 'boolean') watching = r.watch; }).catch(e => log('progress', e.message))); },
    log: m => log(job.id, m),
    // Live view: frames from each browser and findings as they appear. Frames are sent only while someone watches;
    // while nobody does, one frame every few seconds asks again, so a viewer who arrives sees the screen within seconds.
    wantFrames: () => { if (watching) return true; const now = Date.now(); if (now - probeAt > 8000) { probeAt = now; return true; } return false; },
    onFrame: (buf, meta) => { if (busy[meta.slot]) return; busy[meta.slot] = true;
      api(base + '/frame', { frame: buf.toString('base64'), meta }, 1).then(r => { watching = !!(r && r.watch); }).catch(() => {}).then(() => { busy[meta.slot] = false; }); },
    onFinding: g => { api(base + '/event', { finding: { fp: g.fp, title: g.title, severity: g.severity, lens: g.lens, rule: g.rule, viewport: g.viewport, lang: g.lang, path: g.path, source: g.source, shot: g.shot ? g.shot.toString('base64') : null } }, 1)
      .then(r => { watching = !!(r && r.watch); }).catch(() => {}); },
  };
  let watching = true, probeAt = 0; const busy = {};
  // Findings of one stage are sent together; the first batch replaces anything an earlier attempt of the same stage sent.
  const sendFindings = async (stage, findings) => {
    const list = findings.map(f => Object.assign({}, f, { stage, shot: f.shot ? (Buffer.isBuffer(f.shot) ? f.shot.toString('base64') : f.shot) : null }));
    if (!list.length) return api(base + '/findings', { findings: [], stage, reset: true });
    for (let i = 0; i < list.length; i += 15) await api(base + '/findings', { findings: list.slice(i, i + 15), stage, reset: i === 0 });
  };
  const beat = setInterval(() => hooks.onProgress({ phase: 'Working', heartbeat: true }), 60000);
  try {
    const cp = (job.config && job.config.checkpoint) || { stages: {}, data: {} };
    // One spending meter for the whole run (page reviews during the audit and every Super Bot stage), carried over a pause.
    const sbc = job.config && job.config.superbot;
    if (sbc && sbc.enabled && job.config.ai) { job.config.ai.meter = new Meter(sbc.spendCap || 0); if (cp.data && cp.data.spent) job.config.ai.meter.spent = +cp.data.spent || 0; }
    let audit = null, summary = cp.data && cp.data.auditSummary;
    if (!(cp.stages && cp.stages.audit && cp.stages.audit.done)) {
      audit = await runAudit(Object.assign({}, job.config, { startUrl: job.startUrl }), hooks);
      await sending; summary = audit.summary;
      await sendFindings('audit', audit.findings);
      await api(base + '/checkpoint', { stage: 'audit', data: { auditSummary: summary } });
    } else log('resuming run', job.id, 'after the website audit');
    const sb = job.config && job.config.superbot;
    if (sb && sb.enabled && !cancel) {
      if (pause) { await api(base + '/finish', { summary, paused: true }); log('paused', job.id); return; }
      const result = await superbot.run(job, audit || { summary }, Object.assign({}, hooks, {
        onStage: async (stage, findings, state, extra) => {
          await sendFindings(stage, findings);
          if (extra && extra.proposals) for (let i = 0; i < extra.proposals.length || i === 0; i += 40) await api(base + '/proposals', { proposals: extra.proposals.slice(i, i + 40), reset: i === 0 });
          await api(base + '/checkpoint', { stage, data: { out: state.out, notes: state.notes, spent: state.spent } });
        },
        allFindings: async () => (await api(base + '/state', {})).findings || [],
        onVerify: async map => api(base + '/verify', { verify: map }),
      }));
      summary = Object.assign({}, summary, { superbot: result.superbot });
      if (result.paused && !cancel) { await api(base + '/finish', { summary, paused: true }); log('paused', job.id); return; }
    }
    await api(base + '/finish', { summary });
    log('done', job.id, audit ? audit.findings.length + ' audit findings' : 'resumed', 'in', Math.round(((summary && summary.durationMs) || 0) / 1000), 's');
  } catch (e) {
    log('failed', job.id, e.stack || e.message);
    await api(base + '/finish', { error: String(e.message || e).slice(0, 900) }).catch(() => {});
  } finally { clearInterval(beat); activeBase = null; }
}

// Railway sends SIGTERM before replacing or stopping the service. Hand the current run back so it is
// re-queued and another worker runs it again, instead of it stalling for minutes and failing.
let stopping = false;
async function shutdown(sig) {
  if (stopping) return; stopping = true;
  log('shutting down on', sig, activeBase ? '(handing back active run)' : '');
  if (activeBase) {
    try { await fetch(BASE + activeBase + '/relinquish', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + TOKEN }, body: '{}', signal: AbortSignal.timeout(4000) }); log('run handed back'); }
    catch (e) { log('relinquish failed (the server will re-queue it on its own)', e.message); }
  }
  process.exit(0);
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// A tiny health page, so the hosting platform can see the worker is alive.
const state = { started: new Date().toISOString(), busy: false, lastJob: null, lastPoll: null };
if (process.env.PORT) require('http').createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(Object.assign({ ok: true, worker: NAME }, state))); }).listen(+process.env.PORT);

(async () => {
  if (TOKEN.length < 24) { console.error('Set AGENT_TOKEN (at least 24 characters, the same value as on the Spotfix service).'); process.exit(1); }
  log('Spotfix Agents worker', NAME, 'polling', BASE);
  let quiet = 0;
  for (;;) {
    if (stopping) { await sleep(POLL); continue; }
    try {
      const r = await api('/claim', { worker: NAME }, 2); state.lastPoll = new Date().toISOString();
      if (r.job) { quiet = 0; state.busy = true; state.lastJob = r.job.org + '/' + r.job.id; try { await runJob(r.job); } finally { state.busy = false; } continue; }
    } catch (e) { if (quiet++ % 60 === 0) log('claim', e.message); }
    await sleep(POLL);
  }
})();
process.on('unhandledRejection', e => log('unhandled', e && e.message));
