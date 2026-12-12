'use strict';
// The language of an exported report. English is the text written in the export code itself; Arabic comes from
// reportLang-ar.js, then from the words the pages already use (i18n-agents.js and the dictionaries of the AI Agents
// and Test Report pages), so a label reads the same on screen and in the files.
//   const L = require('./reportLang').make(lang)   lang 'ar' for Arabic, anything else for English
//   L.t('{n} problems', { n })    an English template with its values, in the report's language
//   L.tx(text)                    any English text Spotfix wrote (a status, a check name), in the report's language
const fs = require('fs'), path = require('path'), vm = require('vm');
const XA = require('./explain-ar');
const T = require('./reportLang-ar');

const LANGS = { en: 'English', ar: 'Arabic' };
const SEV_EN = { critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low' };
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const fill = (s, v) => v ? String(s).replace(/\{(\w+)\}/g, (m, k) => v[k] == null ? '' : String(v[k])) : String(s);

// The pages' own dictionaries, read once. A page that cannot be read only means fewer shared words.
let UI = null;
function ui() {
  if (UI) return UI;
  const D = Object.create(null), PATS = [];
  const I = { add: d => { for (const k in d) D[k] = d[k]; }, pat: l => { PATS.push(...l); }, n: (n, f) => XA.N(n, f), t: s => { const a = UI ? arOf(s) : null; return a == null ? s : a; }, on() {}, set() {}, walk() {}, lang: () => 'ar', ar: () => true };
  try {
    const ctx = vm.createContext({ window: { SFI18N: I }, SFI18N: I });
    const pub = path.join(__dirname, 'public');
    vm.runInContext(fs.readFileSync(path.join(pub, 'i18n-agents.js'), 'utf8'), ctx, { timeout: 2000 });
    for (const f of ['agents.html', 'report.html']) {
      const html = fs.readFileSync(path.join(pub, f), 'utf8');
      for (const m of html.matchAll(/<script>\s*([\s\S]*?)<\/script>/g)) if (/^SFI18N\.(add|pat)\(/.test(m[1].trim())) vm.runInContext(m[1], ctx, { timeout: 2000 });
    }
  } catch (e) { console.error('reportLang: page dictionaries not loaded:', e.message); }
  return (UI = { D, PATS });
}
// A whole English text in Arabic, or null: the report's own table first, then the pages' words.
function arOf(s) {
  if (s == null) return null; s = String(s);
  if (has(T.WORDS, s)) return T.WORDS[s];
  for (const [re, fn] of T.PATTERNS) { const m = re.exec(s); if (m && m[0] === s) return typeof fn === 'function' ? fn(m) : fill(fn, m); }
  const U = ui(); if (s in U.D) return U.D[s];
  if (!/[A-Za-z]/.test(s)) return null;
  for (const [re, r] of U.PATS) { const m = re.exec(s); if (!m || m[0] !== s) continue;
    return typeof r === 'function' ? r.apply(null, m) : String(r).replace(/\{(\d)\}/g, (x, j) => { const v = m[+j]; return v == null ? '' : v in U.D ? U.D[v] : v; }); }
  return null;
}

const misses = new Set(); // English that had no Arabic, for the checks (REPORT_LANG_MISSES=1 prints them)
const miss0 = misses.add.bind(misses);
misses.add = s => { if (process.env.REPORT_LANG_MISSES && !misses.has(s)) console.error('reportLang: no Arabic for ' + JSON.stringify(String(s).slice(0, 200))); return miss0(s); };
function make(lang) {
  const ar = lang === 'ar';
  const t = (s, v) => {
    if (!ar) return fill(s, v);
    if (has(T.TEMPLATES, s)) { const a = T.TEMPLATES[s]; return typeof a === 'function' ? a(v || {}) : fill(a, v); }
    if (!v) { const a = arOf(s); if (a != null) return a; }
    misses.add(s); return fill(s, v);
  };
  // Only the patterns (numbers in fixed wording, such as "45 days left"): for details that are mostly data, like cookie names.
  const txp = s => { if (!ar || s == null || s === '') return s; for (const [re, fn] of T.PATTERNS) { const m = re.exec(s); if (m && m[0] === s) return typeof fn === 'function' ? fn(m) : fill(fn, m); }
    for (const [re, r] of ui().PATS) { const m = re.exec(s); if (m && m[0] === s) return typeof r === 'function' ? r.apply(null, m) : String(r).replace(/\{(\d)\}/g, (x, j) => m[+j] == null ? '' : m[+j]); } return s; };
  const tx = s => { if (!ar || s == null || s === '') return s; const a = arOf(s); if (a == null && /[A-Za-z]{3}/.test(s)) misses.add(String(s)); return a == null ? s : a; };
  const tz = process.env.REPORT_TIMEZONE || 'Asia/Riyadh';
  const L = {
    ar, code: ar ? 'ar' : 'en', t, tx, txp, N: XA.N,
    sep: ar ? '، ' : ', ',
    and: list => ar ? list.join(' و') : list.join(' and '),
    date: d => new Date(d || Date.now()).toLocaleString(ar ? 'ar-SA-u-nu-latn-ca-gregory' : 'en-GB', { timeZone: tz, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
    day: d => d ? new Date(d).toISOString().slice(0, 10) : '',
    dur: ms => { const s = Math.round((ms || 0) / 1000); return ar ? (s < 60 ? s + ' ث' : Math.floor(s / 60) + ' د ' + (s % 60) + ' ث') : (s < 60 ? s + ' s' : Math.floor(s / 60) + ' min ' + (s % 60) + ' s'); },
    // Names the agents use: screens, languages, severities, areas, roles, tasks, accounting checks.
    vp: v => ar ? XA.vp(v) : v,
    lang1: l => ar ? (XA.LANG_NAME[l] || l) : (LANGS[l] || l),
    langU: l => ar ? (XA.LANG_NAME[l] || String(l).toUpperCase()) : (LANGS[l] || String(l).toUpperCase()),
    sev: k => ar ? (XA.SEV_AR[k] || k) : (SEV_EN[k] || String(k || '').replace(/\b\w/g, c => c.toUpperCase())),
    sevKey: label => { const s = String(label || '').toLowerCase(); if (SEV_EN[s]) return s; for (const k in XA.SEV_AR) if (XA.SEV_AR[k] === label) return k; return null; },
    area: (k, en) => ar ? (XA.AREA[k] || en || k) : (en || k),
    persona: n => ar ? XA.persona(n) : n,
    // Task and check names: the reports' own table first, then the pages' words (the month work's names live there).
    task: n => { if (!ar) return n; const a = XA.task(n); return a !== n ? a : tx(n); },
    check: n => { if (!ar) return n; const a = XA.checkName(n); return a !== n ? a : tx(n); },
    // A business figure, its value and its healthy range (the CEO and CFO briefings).
    metric: n => ar ? (XA.METRIC[n] || tx(n)) : n,
    units: v => ar && v != null ? XA.units(v) : v,
    rule: r => ar && r ? XA.ruleText(r) : r,
    // What the AI spending was for.
    aiTask: k => { if (!ar) return k; const m = /^persona review: (.+)$/.exec(k); if (m) return 'مراجعة الدور: ' + XA.persona(m[1]); return has(T.ENUM.aiTask, k) ? T.ENUM.aiTask[k] : tx(k); },
    sheet: n => ar && has(T.SHEETS, n) ? T.SHEETS[n] : n,
    // A stored value (a state, a status, a kind): as stored in English, in words in Arabic.
    en: (ns, v) => { if (!ar || v == null || v === '') return v; const m = T.ENUM[ns]; if (m && has(m, v)) return m[v]; const a = arOf(v); if (a == null) misses.add(ns + ':' + v); return a == null ? v : a; },
    dir: ar ? 'rtl' : 'ltr',
  };
  return L;
}
module.exports = { make, arOf, misses, ui };
