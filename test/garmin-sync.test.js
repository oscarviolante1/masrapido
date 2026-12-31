const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sync, toCsv, cleanKey } = require('../scripts/garmin-sync.js');
const A = require('../src/analysis.js');

const activity = (i, more) => ({ activityId: i, activityName: 'Run ' + i, activityType: { typeKey: 'running' },
  startTimeLocal: new Date(Date.UTC(2025, 0, 1, 7) + i * A.DAY).toISOString().slice(0, 19).replace('T', ' '),
  distance: 8000 + i, duration: 2700.4, averageHR: 148, averageRunningCadenceInStepsPerMinute: 167.6, avgStrideLength: 106.3, ...more });

// A stand-in for Garmin. `pageCap` checks that a smaller page than asked for does not end the list early.
function garmin(activities, { pageCap = 100, before = [] } = {}) {
  const calls = [];
  const reply = (status, body) => ({ status, text: async () => body });
  return { calls, fetch: async (url, options) => {
    calls.push({ url, auth: options.headers.Authorization });
    if (before.length) { const next = before.shift(); if (next instanceof Error) throw next; return reply(...next); }
    if (url.endsWith('/token')) return options.headers.Authorization === 'ApiKey good' ? reply(200, 'pass') : reply(401, '');
    if (options.headers.Authorization !== 'Bearer pass') return reply(403, '{}');
    const start = Number(new URL(url).searchParams.get('start'));
    return reply(200, JSON.stringify(activities.slice(start, start + pageCap)));
  } };
}
function setup(server, { key = 'good', env = {} } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'masrapido-'));
  const logs = [], waits = [];
  let asked = 0;
  const run = () => sync({ home, env, ask: async () => { asked++; return key; }, fetch: server.fetch,
    sleep: async (ms) => { waits.push(ms); }, log: (s) => logs.push(s) });
  return { home, logs, waits, run, asked: () => asked, keyFile: path.join(home, '.masrapido', 'garmin-key') };
}

test('downloads every page and writes a file MasRapido reads', async () => {
  const list = Array.from({ length: 123 }, (_, i) => activity(i));
  list[5].activityName = 'Lunch, "easy"\nwith Sam';
  list[6].eventType = { typeKey: 'race' };
  list[7].activityType.typeKey = 'cycling';
  list[8].averageHR = null;
  const server = garmin(list, { pageCap: 50 });
  const s = setup(server);
  const { out, count } = await s.run();
  assert.equal(count, 122);
  const { runs, unreadable, unit } = A.parseGarmin(fs.readFileSync(out, 'utf8'));
  assert.equal(runs.length, 122);
  assert.equal(unreadable.length, 0);
  assert.equal(unit, 'km');
  assert.equal(A.detectUnit(runs), 'km');
  const byTitle = (t) => runs.find((r) => r.title === t);
  assert.ok(byTitle('Lunch, "easy" with Sam'));
  assert.equal(byTitle('Run 6').race, true);
  assert.equal(byTitle('Run 8').hr, null);
  assert.deepEqual([byTitle('Run 9').dist, byTitle('Run 9').seconds, byTitle('Run 9').cadence, byTitle('Run 9').stride], [8.009, 2700, 168, 1.06]);
});

test('asks for the key once, keeps it private and never prints it', async () => {
  const s = setup(garmin([activity(1)]));
  await s.run();
  await s.run();
  assert.equal(s.asked(), 1);
  if (process.platform !== 'win32') assert.equal(fs.statSync(s.keyFile).mode & 0o777, 0o600);
  assert.ok(!s.logs.join('\n').includes('good'));
});

test('sends the key to the sign-in address only', async () => {
  const server = garmin([activity(1)]);
  await setup(server).run();
  assert.ok(server.calls.every((c) => c.url.startsWith('https://personal.connectapi.garmin.com/')));
  assert.deepEqual(server.calls.filter((c) => c.auth.includes('good')).map((c) => c.url.endsWith('/token')), [true]);
});

test('a refused key is explained and not saved', async () => {
  const s = setup(garmin([]), { key: 'wrong' });
  await assert.rejects(s.run(), (e) => /did not accept this key/.test(e.message) && !e.message.includes('wrong'));
  assert.ok(!fs.existsSync(s.keyFile));
});

test('waits as long as Garmin asks, and retries a dropped connection', async () => {
  const s = setup(garmin([activity(1)], { before: [[429, '{"retryInSeconds":7}'], new Error('dropped')] }));
  assert.equal((await s.run()).count, 1);
  assert.equal(s.waits[0], 8000);
});

test('a failed or empty sync keeps the previous file', async () => {
  const list = [activity(1), activity(2)];
  const server = garmin(list);
  const s = setup(server);
  const { out } = await s.run();
  const first = fs.readFileSync(out, 'utf8');
  list.length = 0;
  await assert.rejects(s.run(), /none of them are runs/);
  assert.equal(fs.readFileSync(out, 'utf8'), first);
});

test('cleans up a pasted key', () => {
  assert.equal(cleanKey('  ApiKey abc123\n'), 'abc123');
  assert.throws(() => cleanKey('abc 123'), /space/);
  assert.throws(() => cleanKey('  '), /No key/);
});

test('a run in both Garmin files is stored once, even if its time was rounded differently', () => {
  const synced = A.parseGarmin(toCsv([activity(1)]).csv).runs;
  const exported = A.parseGarmin('Activity Type,Date,Title,Distance,Time\nRunning,2025-01-02 07:00:00,x,8.00,00:45:01').runs;
  assert.equal(A.mergeRuns(exported, synced).length, 1);
});

test('odd entries in Garmin\u2019s list are skipped, and a list that never ends is stopped', async (t) => {
  const odd = setup(garmin([null, 'x', 7, activity(1)]));
  t.after(() => fs.rmSync(odd.home, { recursive: true }));
  assert.equal((await odd.run()).count, 1);
  let id = 0;
  const endless = setup({ fetch: async (url) => ({ status: 200, text: async () => (url.endsWith('/token') ? 'pass' : JSON.stringify([activity(id++)])) }) });
  t.after(() => fs.rmSync(endless.home, { recursive: true }));
  await assert.rejects(endless.run(), /did not end/);
  assert.ok(!fs.existsSync(path.join(endless.home, 'MasRapido')));
});
