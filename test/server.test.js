const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { createMasRapido } = require('../scripts/server.js');
const { plist, guarded } = require('../scripts/autostart.js');

const HOUR = 3600000;
const PLAN = 'Date,Type,Distance km,Max HR,Pace,Details\n2027-01-05,Easy run,5,150,,\n';
const MINE = { 'X-MasRapido': '1' };

async function setup(t, { key = 'good' } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'masrapido-'));
  if (key) { fs.mkdirSync(path.join(home, '.masrapido')); fs.writeFileSync(path.join(home, '.masrapido', 'garmin-key'), key); }
  const s = { home, logs: [], syncs: 0, status: 200, clock: Date.now(), runs: path.join(home, 'MasRapido', 'masrapido-runs.csv'), plan: path.join(home, 'MasRapido', 'masrapido-plan.csv') };
  const run = { activityId: 1, activityName: 'Made up', activityType: { typeKey: 'running' }, startTimeLocal: '2026-01-02 07:00:00', distance: 8000, duration: 2700 };
  const fetch = async (url, options) => {
    if (s.slow) await new Promise((done) => setTimeout(done, 100));
    if (url.endsWith('/token')) { s.syncs++; return { status: options.headers.Authorization === 'ApiKey good' ? s.status : 401, text: async () => 'pass' }; }
    return { status: 200, text: async () => JSON.stringify(url.includes('start=0&') ? [run] : []) };
  };
  s.app = createMasRapido({ home, fetch, sleep: async () => {}, log: (l) => s.logs.push(l), now: () => s.clock });
  await new Promise((done) => s.app.listen(0, done));
  t.after(() => { s.app.server.close(); s.app.server.closeAllConnections(); fs.rmSync(home, { recursive: true }); });
  const port = s.app.server.address().port;
  s.ask = (method, where, { headers = {}, body } = {}) => new Promise((done, fail) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: where, headers: { Host: 'localhost:' + port, ...headers } }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => { const bytes = Buffer.concat(parts); done({ status: res.statusCode, bytes, text: bytes.toString(), headers: res.headers }); });
    });
    req.on('error', fail);
    req.end(body);
  });
  return s;
}

test('serves the page, and only the page', async (t) => {
  const s = await setup(t);
  assert.match((await s.ask('GET', '/')).text, /<title>MasRapido/);
  assert.equal((await s.ask('GET', '/src/app.js')).status, 200);
  assert.deepEqual((await s.ask('GET', '/src/icon.png')).bytes, fs.readFileSync(path.join(__dirname, '..', 'src', 'icon.png')), 'the icon arrives unchanged');
  for (const where of ['/package.json', '/scripts/server.js', '/src/../package.json', '/src/%2e%2e/package.json', '/../../etc/passwd', '/.git/config', '/api/key']) {
    assert.equal((await s.ask('GET', where)).status, 404, where);
  }
});

test('only this computer can connect, and the page may contact nobody else', async (t) => {
  const s = await setup(t);
  assert.equal(s.app.server.address().address, '127.0.0.1');
  const policy = (await s.ask('GET', '/')).headers['content-security-policy'];
  for (const rule of ["default-src 'none'", "script-src 'self'", "connect-src 'self'"]) assert.ok(policy.split('; ').includes(rule), rule);
});

test('other websites can neither read nor change anything', async (t) => {
  const s = await setup(t);
  assert.equal((await s.ask('GET', '/api/runs', { headers: { Host: 'evil.example:7223' } })).status, 403);
  assert.equal((await s.ask('PUT', '/api/plan', { body: PLAN })).status, 403);
  assert.equal((await s.ask('POST', '/api/sync')).status, 403);
  assert.equal((await s.ask('OPTIONS', '/api/plan', { headers: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await s.ask('GET', '/api/status')).headers['access-control-allow-origin'], undefined);
  assert.equal(s.syncs, 0);
  assert.ok(!fs.existsSync(s.plan));
});

test('syncs when the runs are old, not before, and catches up after a sleep', async (t) => {
  const s = await setup(t);
  await s.app.syncIfDue();
  assert.equal(s.syncs, 1);
  s.clock += 3 * HOUR;
  assert.equal(s.app.syncIfDue(), null);
  s.clock += 9 * HOUR;                                // the Mac slept
  await s.app.syncIfDue();
  assert.equal(s.syncs, 2);
  assert.match((await s.ask('GET', '/api/runs')).text, /Made up/);
});

test('syncs asked for together become one', async (t) => {
  const s = await setup(t);
  s.slow = true;
  await Promise.all([s.ask('POST', '/api/sync', { headers: MINE }), s.ask('POST', '/api/sync', { headers: MINE }), s.app.syncNow()]);
  assert.equal(s.syncs, 1);
});

test('opening the page syncs unless that was done just now', async (t) => {
  const s = await setup(t);
  const refresh = () => s.ask('POST', '/api/refresh', { headers: MINE });
  assert.equal(JSON.parse((await refresh()).text).problem, null);
  await refresh();
  assert.equal(s.syncs, 1);
  s.clock += HOUR;
  await refresh();
  assert.equal(s.syncs, 2);
});

test('after a failure it waits, and it stops asking with a refused key', async (t) => {
  const s = await setup(t);
  s.status = 400;
  await s.app.syncNow();
  assert.match(s.app.status().problem, /would not sign in/);
  assert.equal(s.app.syncIfDue(), null);
  s.clock += HOUR;
  s.status = 401;
  await s.app.syncIfDue();
  assert.equal(s.syncs, 2);
  s.clock += 100 * HOUR;
  assert.equal(s.app.syncIfDue(), null);
  s.status = 200;
  await s.app.syncNow();                              // Sync now still tries
  assert.equal(s.app.status().problem, null);
  assert.ok(!s.logs.join('\n').includes('good'));
});

test('without a key it says what to do and asks Garmin nothing', async (t) => {
  const s = await setup(t, { key: null });
  await s.app.syncNow();
  assert.match(s.app.status().problem, /npm run sync/);
  assert.equal(s.syncs, 0);
});

test('keeps the plan in a file, and a removed one can be brought back', async (t) => {
  const s = await setup(t);
  assert.equal((await s.ask('GET', '/api/plan')).status, 404);
  assert.equal((await s.ask('PUT', '/api/plan', { headers: MINE, body: PLAN })).status, 200);
  assert.equal((await s.ask('GET', '/api/plan')).text, PLAN);
  for (const body of ['hello', PLAN + 'soon,Easy run,5,,,\n', PLAN + 'x'.repeat(1e6)]) {
    assert.equal((await s.ask('PUT', '/api/plan', { headers: MINE, body })).status, 400);
  }
  assert.equal(fs.readFileSync(s.plan, 'utf8'), PLAN);
  if (process.platform !== 'win32') assert.equal(fs.statSync(s.plan).mode & 0o777, 0o600);
  await s.ask('DELETE', '/api/plan', { headers: MINE });
  assert.ok(!fs.existsSync(s.plan));
  assert.equal(fs.readFileSync(path.join(s.home, 'MasRapido', 'masrapido-plan-removed.csv'), 'utf8'), PLAN);
});

test('a plan file with rows it cannot read is kept before it is replaced', async (t) => {
  const s = await setup(t), before = path.join(s.home, 'MasRapido', 'masrapido-plan-before.csv');
  const save = () => s.ask('PUT', '/api/plan', { headers: MINE, body: PLAN });
  await save(); await save();
  assert.ok(!fs.existsSync(before));
  const byHand = PLAN + '2027-01-06,Hills,5,,,my notes\n';
  fs.writeFileSync(s.plan, byHand);
  await save();
  assert.equal(fs.readFileSync(before, 'utf8'), byHand);
  await save();
  assert.equal(fs.readFileSync(before, 'utf8'), byHand);
  assert.equal(fs.readFileSync(s.plan, 'utf8'), PLAN);
});

test('knows the folders macOS may keep a background program out of', () => {
  const home = path.join(path.sep, 'Users', 'a');
  assert.ok(guarded(path.join(home, 'Downloads', 'masrapido-main', 'scripts'), home));
  assert.ok(!guarded(path.join(home, 'masrapido-main', 'scripts'), home));
  assert.ok(!guarded(path.join(home, 'Downloads2'), home));
});

test('the Mac start-up file copes with unusual folder names', () => {
  assert.match(plist({ node: '/a/node', script: '/Users/a & <b>/server.js', log: '/l' }), /<string>\/Users\/a &amp; &lt;b&gt;\/server\.js<\/string>/);
});
