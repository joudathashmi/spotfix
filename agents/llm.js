'use strict';
// Super Bot model router: one way to talk to any AI provider the user brings a key for.
// Providers: anthropic (Claude), openai, gemini, and "compatible" (any OpenAI-compatible endpoint, such as a model hosted in the Kingdom).
// Every call is metered against the run's spending cap; when the cap is reached, calls stop and the run says so.
// Keys are only ever sent to the provider's own address and are never logged.

// Approximate list prices in US dollars per million tokens (input, output). Unknown models use the cautious default.
const PRICES = [
  [/claude.*opus/i, 15, 75], [/claude.*sonnet/i, 3, 15], [/claude.*haiku/i, 1, 5], [/claude/i, 3, 15],
  [/gpt-4o-mini|gpt-4\.1-mini|gpt-5-mini|o4-mini/i, 0.4, 1.6], [/gpt-4\.1-nano|gpt-5-nano/i, 0.1, 0.4], [/gpt-4o|gpt-4\.1|gpt-5/i, 2.5, 10], [/^o[13]/i, 10, 40],
  [/gemini.*flash-lite/i, 0.1, 0.4], [/gemini.*flash/i, 0.3, 2.5], [/gemini.*pro/i, 1.25, 10], [/gemini/i, 1.25, 10],
];
const DEFAULT_PRICE = [5, 20];
const DEFAULT_MODEL = { anthropic: 'claude-sonnet-5-5', openai: 'gpt-4.1', gemini: 'gemini-2.5-flash', compatible: '' };
const DEFAULT_BASE = { anthropic: 'https://api.anthropic.com', openai: 'https://api.openai.com/v1', gemini: 'https://generativelanguage.googleapis.com/v1beta', compatible: '' };
const PROVIDERS = Object.keys(DEFAULT_BASE);

function priceOf(model) { for (const [re, i, o] of PRICES) if (re.test(model || '')) return [i, o]; return DEFAULT_PRICE; }

class Meter {
  constructor(capUsd) { this.cap = Math.max(0, +capUsd || 0); this.spent = 0; this.calls = 0; this.inTok = 0; this.outTok = 0; this.searches = 0; this.stopped = false; this.byTask = {}; }
  add(model, inTok, outTok, task, searches) {
    const [pi, po] = priceOf(model); const usd = (inTok * pi + outTok * po) / 1e6 + (searches || 0) * 0.01;
    this.spent += usd; this.calls++; this.inTok += inTok; this.outTok += outTok; this.searches += searches || 0;
    const t = this.byTask[task || 'other'] = this.byTask[task || 'other'] || { calls: 0, usd: 0 }; t.calls++; t.usd += usd;
    if (this.cap && this.spent >= this.cap) this.stopped = true;
  }
  left() { return this.cap ? Math.max(0, this.cap - this.spent) : Infinity; }
  ok() { return !this.stopped; }
  report() { return { capUsd: this.cap, spentUsd: Math.round(this.spent * 10000) / 10000, calls: this.calls, inputTokens: this.inTok, outputTokens: this.outTok, webSearches: this.searches, stoppedAtCap: this.stopped, byTask: Object.fromEntries(Object.entries(this.byTask).map(([k, v]) => [k, { calls: v.calls, usd: Math.round(v.usd * 10000) / 10000 }])) }; }
}
class CapReached extends Error { constructor() { super('The spending limit for this run was reached, so the remaining AI checks were skipped.'); this.cap = true; } }

const norm = cfg => {
  const provider = PROVIDERS.includes(cfg.provider) ? cfg.provider : (cfg.base ? 'compatible' : 'openai');
  return Object.assign({}, cfg, { provider, model: cfg.model || DEFAULT_MODEL[provider], base: String(cfg.base || DEFAULT_BASE[provider] || '').replace(/\/+$/, '') });
};
const errText = (r, j) => 'AI service answered ' + r.status + (j && j.error ? ': ' + String(j.error.message || j.error.type || JSON.stringify(j.error)).slice(0, 180) : '');
async function post(url, headers, body, timeout) {
  const r = await fetch(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers), body: JSON.stringify(body), signal: AbortSignal.timeout(timeout || 90000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(errText(r, j)); e.status = r.status; throw e; }
  return j;
}

// One message, optionally with an image. Returns the text.
// A key saved with a model the provider has since retired would stop every run: retry once with the current default model,
// and keep using it for the rest of the run (the run's AI panel shows the model actually used).
const retiredModel = e => e && (e.status === 404 || (e.status === 400 && /model/i.test(e.message))) && /model|not[_ ]found|does not exist/i.test(e.message || '');
async function chat(cfg0, args) {
  try { return await chat1(cfg0, args); }
  catch (e) {
    const c = norm(cfg0), alt = DEFAULT_MODEL[c.provider];
    if (!retiredModel(e) || !alt || c.model === alt) throw e;
    cfg0.modelFallback = { from: c.model, to: alt }; cfg0.model = alt;
    return chat1(cfg0, args);
  }
}
async function chat1(cfg0, { system, text, image, maxTokens, task }) {
  const cfg = norm(cfg0), meter = cfg0.meter;
  if (meter && !meter.ok()) throw new CapReached();
  const mt = maxTokens || 1500, img64 = image ? image.toString('base64') : null;
  let out = '', inT = 0, outT = 0;
  if (cfg.provider === 'anthropic') {
    const content = [{ type: 'text', text }]; if (img64) content.unshift({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img64 } });
    const j = await post(cfg.base + '/v1/messages', { 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01' }, { model: cfg.model, max_tokens: mt, system, messages: [{ role: 'user', content }] }, cfg.timeout);
    out = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join(''); inT = (j.usage || {}).input_tokens || 0; outT = (j.usage || {}).output_tokens || 0;
  } else if (cfg.provider === 'gemini') {
    const parts = [{ text }]; if (img64) parts.unshift({ inline_data: { mime_type: 'image/jpeg', data: img64 } });
    const j = await post(cfg.base + '/models/' + encodeURIComponent(cfg.model) + ':generateContent', { 'x-goog-api-key': cfg.key }, { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts }], generationConfig: { maxOutputTokens: mt, temperature: 0 } }, cfg.timeout);
    out = (((j.candidates || [])[0] || {}).content || {}).parts ? j.candidates[0].content.parts.map(p => p.text || '').join('') : ''; inT = (j.usageMetadata || {}).promptTokenCount || 0; outT = (j.usageMetadata || {}).candidatesTokenCount || 0;
  } else {
    const content = img64 ? [{ type: 'text', text }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + img64 } }] : text;
    const body = { model: cfg.model, messages: [{ role: 'system', content: system }, { role: 'user', content }] };
    if (cfg.provider === 'openai' && /^(o\d|gpt-5)/i.test(cfg.model)) body.max_completion_tokens = mt; else { body.max_tokens = mt; body.temperature = 0; }
    const j = await post(cfg.base + '/chat/completions', cfg.key ? { authorization: 'Bearer ' + cfg.key } : {}, body, cfg.timeout);
    out = (((j.choices || [])[0] || {}).message || {}).content || ''; inT = (j.usage || {}).prompt_tokens || 0; outT = (j.usage || {}).completion_tokens || 0;
  }
  if (meter) meter.add(cfg.model, inT || Math.ceil(((system || '').length + (text || '').length) / 4) + (img64 ? 1500 : 0), outT || Math.ceil(out.length / 4), task);
  return out;
}

// ----- web search -----
// Uses the provider's own search tool when the model has one (Claude, OpenAI, Gemini), otherwise a separate search key (Brave or Tavily).
// Returns { text, sources: [{url, title, snippet}] }. The text is the model's answer when it searched itself, or '' for a plain search.
async function nativeSearch(cfg0, { system, text, maxTokens, task }) {
  const cfg = norm(cfg0), meter = cfg0.meter; if (meter && !meter.ok()) throw new CapReached();
  let out = '', sources = [], inT = 0, outT = 0, n = 1;
  if (cfg.provider === 'anthropic') {
    const j = await post(cfg.base + '/v1/messages', { 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01' },
      { model: cfg.model, max_tokens: maxTokens || 1800, system, tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 4 }], messages: [{ role: 'user', content: text }] }, cfg.timeout || 150000);
    for (const c of j.content || []) {
      if (c.type === 'text') { out += c.text; for (const ci of c.citations || []) if (ci.url) sources.push({ url: ci.url, title: ci.title || '', snippet: (ci.cited_text || '').slice(0, 300) }); }
      if (c.type === 'web_search_tool_result' && Array.isArray(c.content)) for (const r of c.content) if (r.url) sources.push({ url: r.url, title: r.title || '', snippet: '' });
    }
    inT = (j.usage || {}).input_tokens || 0; outT = (j.usage || {}).output_tokens || 0; n = ((j.usage || {}).server_tool_use || {}).web_search_requests || 1;
  } else if (cfg.provider === 'openai') {
    let j; const body = t => ({ model: cfg.model, instructions: system, input: text, tools: [{ type: t }], max_output_tokens: maxTokens || 1800 });
    try { j = await post(cfg.base + '/responses', { authorization: 'Bearer ' + cfg.key }, body('web_search'), cfg.timeout || 150000); }
    catch (e) { if (e.status !== 400) throw e; j = await post(cfg.base + '/responses', { authorization: 'Bearer ' + cfg.key }, body('web_search_preview'), cfg.timeout || 150000); }
    for (const item of j.output || []) if (item.type === 'message') for (const c of item.content || []) if (c.type === 'output_text') { out += c.text; for (const a of c.annotations || []) if (a.type === 'url_citation' && a.url) sources.push({ url: a.url, title: a.title || '', snippet: '' }); }
    inT = (j.usage || {}).input_tokens || 0; outT = (j.usage || {}).output_tokens || 0;
  } else if (cfg.provider === 'gemini') {
    const j = await post(cfg.base + '/models/' + encodeURIComponent(cfg.model) + ':generateContent', { 'x-goog-api-key': cfg.key },
      { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text }] }], tools: [{ google_search: {} }], generationConfig: { maxOutputTokens: maxTokens || 1800, temperature: 0 } }, cfg.timeout || 150000);
    const cand = (j.candidates || [])[0] || {}; out = ((cand.content || {}).parts || []).map(p => p.text || '').join('');
    for (const ch of ((cand.groundingMetadata || {}).groundingChunks || [])) if (ch.web && ch.web.uri) sources.push({ url: ch.web.uri, title: ch.web.title || '', snippet: '' });
    inT = (j.usageMetadata || {}).promptTokenCount || 0; outT = (j.usageMetadata || {}).candidatesTokenCount || 0;
  } else throw new Error('This model has no built-in web search.');
  if (meter) meter.add(cfg.model, inT, outT, task, n);
  const seen = new Set(); sources = sources.filter(s => { const k = s.url.split('#')[0]; if (seen.has(k)) return false; seen.add(k); return true; });
  return { text: out, sources };
}
async function plainSearch(search, query) {
  if (!search || !search.key) throw new Error('No search key.');
  if (search.provider === 'tavily') {
    const j = await post('https://api.tavily.com/search', {}, { api_key: search.key, query, max_results: 8, search_depth: 'advanced' }, 40000);
    return (j.results || []).map(r => ({ url: r.url, title: r.title || '', snippet: String(r.content || '').slice(0, 600) }));
  }
  const r = await fetch('https://api.search.brave.com/res/v1/web/search?count=8&q=' + encodeURIComponent(query), { headers: { accept: 'application/json', 'x-subscription-token': search.key }, signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error('Search service answered ' + r.status);
  return (((j.web || {}).results) || []).map(x => ({ url: x.url, title: x.title || '', snippet: String(x.description || '').replace(/<[^>]+>/g, '').slice(0, 600) }));
}
const hasNativeSearch = cfg => ['anthropic', 'openai', 'gemini'].includes(norm(cfg).provider) && cfg.webSearch !== false;

// What a key can do. Checked once per run (or when the user presses "Test key"). Costs a few tokens.
const TINY_JPEG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k=', 'base64');
async function capabilities(cfg, opts = {}) {
  const c = norm(cfg), out = { provider: c.provider, model: c.model, ok: false, vision: false, webSearch: false, searchVia: '', error: '' };
  try { const t = await chat(cfg, { system: 'Reply with the single word OK.', text: 'Say OK.', maxTokens: 10, task: 'key check' }); out.ok = /ok/i.test(t) || t.length > 0; }
  catch (e) { out.error = e.message; return out; }
  const visionKnown = c.provider === 'anthropic' || c.provider === 'gemini' || (c.provider === 'openai' && /gpt-4o|gpt-4\.1|gpt-5|o3|o4/i.test(c.model));
  if (visionKnown && !opts.probeVision) out.vision = true;
  else { try { await chat(cfg, { system: 'Describe the image in one word.', text: 'What colour is this?', image: TINY_JPEG, maxTokens: 10, task: 'key check' }); out.vision = true; } catch { out.vision = false; } }
  if (hasNativeSearch(cfg)) {
    if (opts.probeSearch) { try { const r = await nativeSearch(cfg, { system: 'Answer in one short sentence.', text: 'What is the official website of the General Authority for Statistics of Saudi Arabia?', maxTokens: 200, task: 'key check' }); out.webSearch = r.sources.length > 0 || /stats\.gov\.sa/i.test(r.text); out.searchVia = 'model'; } catch (e) { out.webSearch = false; out.searchError = e.message; } }
    else { out.webSearch = true; out.searchVia = 'model'; }
  }
  if (!out.webSearch && cfg.search && cfg.search.key) { try { const r = await plainSearch(cfg.search, 'General Authority for Statistics Saudi Arabia'); out.webSearch = r.length > 0; out.searchVia = cfg.search.provider || 'brave'; } catch (e) { out.searchError = e.message; } }
  return out;
}

const parseJson = raw => { const s = String(raw || ''); const m = /\{[\s\S]*\}|\[[\s\S]*\]/.exec(s); if (!m) return null; try { return JSON.parse(m[0]); } catch { const m2 = /\{[\s\S]*\}/.exec(s); if (m2) try { return JSON.parse(m2[0]); } catch {} return null; } };
const clean = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, n) : '';

module.exports = { Meter, CapReached, chat, nativeSearch, plainSearch, hasNativeSearch, capabilities, priceOf, parseJson, clean, PROVIDERS, DEFAULT_MODEL, DEFAULT_BASE, norm };
