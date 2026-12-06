#!/usr/bin/env node
// One-command local demo. Needs only Node.js: it starts its own small Postgres in ./demo-data,
// then starts Spotfix and opens the sign-in page. Data is kept between runs.
// For real use with a team, use Docker (see README).
const path = require('path'), fs = require('fs'), crypto = require('crypto'), { exec } = require('child_process');
(async () => {
  let EP;
  try { EP = (await import('embedded-postgres')).default; }
  catch { console.error('Run "npm install" in this folder first, then "npm run demo" again.'); process.exit(1); }
  const root = path.join(__dirname, '..'), dir = path.join(root, 'demo-data'), pwFile = path.join(root, 'demo-admin-password.txt');
  const fresh = !fs.existsSync(path.join(dir, 'PG_VERSION'));
  const dbPort = +process.env.DEMO_DB_PORT || 54329, port = +process.env.PORT || 3000;
  const pg = new EP({ databaseDir: dir, user: 'review', password: 'review', port: dbPort, persistent: true, onLog: () => {}, onError: () => {},
    createPostgresUser: typeof process.getuid === 'function' && process.getuid() === 0 });
  console.log(fresh ? 'First run: preparing the demo database (about 20 seconds)...' : 'Starting the demo database...');
  if (fresh) await pg.initialise();
  await pg.start();
  if (fresh) await pg.createDatabase('review');
  if (!fs.existsSync(pwFile)) fs.writeFileSync(pwFile, crypto.randomBytes(9).toString('base64url') + '\n');
  const adminPw = fs.readFileSync(pwFile, 'utf8').trim();
  process.env.DATABASE_URL = `postgres://review:review@localhost:${dbPort}/review`;
  process.env.TARGET_URL = process.env.TARGET_URL || 'https://example.com';
  process.env.ADMIN_USER = 'admin'; process.env.ADMIN_PASSWORD = adminPw; process.env.PORT = String(port);
  require('../server.js');
  const url = `http://localhost:${port}/__review/login`;
  setTimeout(() => {
    console.log('\n  Sign-in page:   ' + url);
    console.log('  Administrator:  user name "admin", password in the file demo-admin-password.txt');
    console.log('  Site under test: ' + process.env.TARGET_URL + '  (change with TARGET_URL=... npm run demo)');
    console.log('  Press Ctrl+C to stop. Your data stays in the demo-data folder.\n');
    if (!process.env.NO_OPEN) exec((process.platform === 'darwin' ? 'open ' : process.platform === 'win32' ? 'start "" ' : 'xdg-open ') + url, () => {});
  }, 2500);
  let stopping = false;
  const stop = async () => { if (stopping) return; stopping = true; console.log('\nStopping...'); try { await pg.stop(); } catch {} process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
})().catch(e => { console.error('The demo could not start:', e.message || e); process.exit(1); });
