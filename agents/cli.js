// Runs one audit from the command line and writes findings.json, the screenshots and report.html to a folder.
// node cli.js <start-url> [maxPages] [outDir] [viewports comma separated]
const fs = require('fs'), path = require('path');
const { runAudit } = require('./engine');
(async () => {
  const [url, max, out = 'audit-out', vps] = process.argv.slice(2);
  if (!url) { console.log('Usage: node cli.js <start-url> [maxPages] [outDir] [desktop,laptop,tablet,mobile]'); process.exit(1); }
  fs.mkdirSync(out, { recursive: true });
  const r = await runAudit({ startUrl: url, maxPages: +max || 10, viewports: vps ? vps.split(',') : undefined, concurrency: +process.env.CONC || 3 },
    { onProgress: p => process.stderr.write(`\r${p.phase} ${p.done}/${p.total} pages=${p.pages} findings=${p.findings} ${Math.round(p.elapsedMs / 1000)}s ${p.current.slice(0, 60).padEnd(60)}`), log: m => process.stderr.write('\n' + m + '\n') });
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  r.findings.forEach((f, i) => { if (f.shot) { fs.writeFileSync(path.join(out, `f${i}.jpg`), f.shot); f.shotFile = `f${i}.jpg`; } delete f.shot; });
  fs.writeFileSync(path.join(out, 'findings.json'), JSON.stringify(r, null, 1));
  fs.writeFileSync(path.join(out, 'report.html'), `<meta charset=utf-8><style>body{font:14px system-ui;margin:24px;background:#f6f6f8}.f{background:#fff;border-radius:10px;padding:14px;margin:10px 0;display:flex;gap:16px}.f img{width:420px;border-radius:6px;border:1px solid #ddd}.s{font-weight:700;text-transform:uppercase;font-size:11px}</style>
  <h1>${esc(url)}</h1><pre>${esc(JSON.stringify(r.summary, null, 1))}</pre>` + r.findings.map(f => `<div class=f>${f.shotFile ? `<img src="${f.shotFile}">` : ''}<div><div class=s>${f.severity} · ${f.lens} · ${f.rule}</div><h3>${esc(f.title)}</h3><p>${esc(f.detail)}</p><p><b>Fix:</b> ${esc(f.fix)}</p><p>${f.pages.length} pages: ${esc(f.pages.slice(0, 6).join(', '))} · ${esc(f.viewports.join(', '))} · ${esc(f.langs.join(', '))}</p></div></div>`).join(''));
  console.error(`\nDone in ${Math.round(r.summary.durationMs / 1000)}s: ${r.findings.length} findings`, JSON.stringify(r.summary.counts), JSON.stringify(r.summary.scores));
})().catch(e => { console.error(e); process.exit(1); });
