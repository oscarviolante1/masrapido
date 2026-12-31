const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/analysis.js');
const P = require('../src/plan.js');
const { demoCsv, demoPlan } = require('../src/demo.js');

const MON = Date.UTC(2026, 0, 5);                      // a Monday
const plan = (day, type, km, more) => ({ t: MON + day * A.DAY, type, km, maxHr: null, pace: '', note: '', ...more });
const run = (day, km, more) => ({ t: MON + day * A.DAY + 8 * 3600000, metres: km * 1000, seconds: km * 360, hr: 140, ...more });
const HEAD = 'Date,Type,Distance km,Max HR,Pace,Details\n';

test('reads a plan, and writes one it can read back', () => {
  const text = HEAD + '2026-01-06,Interval,8,,4:20,"5 x 800 m, jog between"\n2026-01-05,Easy run,"5,5",150,,\n';
  assert.ok(P.isPlan(text));
  const { items, unreadable } = P.parsePlan(text);
  assert.equal(unreadable.length, 0);
  assert.deepEqual(items[0], { t: MON, type: 'easy', km: 5.5, maxHr: 150, pace: '', note: '' });
  assert.equal(items[1].note, '5 x 800 m, jog between');
  assert.deepEqual(P.parsePlan(P.toCsv(items)).items, items);
});

test('does not mistake a Garmin file for a plan', () => {
  assert.ok(!P.isPlan(demoCsv(MON)));
  assert.ok(!P.isPlan('Activity Type,Date,Title,Distance,Distance Unit,Time\nrunning,2026-01-01,x,5,km,00:30:00'));
});

test('says which planned runs could not be read', () => {
  const { items, unreadable } = P.parsePlan(HEAD + '2026-01-05,Swim,5\n2026-01-06,Easy,lots\n13.13.2026,Easy,5\n2026-01-07,Tempo,6\n');
  assert.deepEqual(unreadable.map((u) => u.column), ['type', 'distance km', 'date']);
  assert.deepEqual(unreadable.map((u) => u.row), [2, 3, 4]);
  assert.equal(items[0].type, 'threshold');
});

test('explains the first row it could not read, by its number in the file', () => {
  const said = (rows) => P.explain(P.parsePlan(HEAD + rows).unreadable);
  assert.equal(said('2026-01-05,Easy,5\n\n2026-01-06,Hills,5\n'), 'Row 4 could not be read. The type \u201cHills\u201d is not one this page knows. Use easy, long, interval, threshold or race.');
  assert.match(said('03/04/2027,Easy,5\n05/04/2027,Easy,5\n'), /^2 rows could not be read. In row 2, the date \u201c03\/04\/2027\u201d could be day first or month first\. Write dates like/);
  assert.match(said('2026-01-05,Easy,\n'), /The distance is empty\.$/);
  assert.equal(said('2026-01-05,Easy,5\n'), '');
});

test('leaves out rest days without complaint', () => {
  const { items, unreadable } = P.parsePlan(HEAD + '2026-01-05,Rest,\n2026-01-06,Rest day,0\n2026-01-07,Easy,5\n');
  assert.deepEqual([items.length, unreadable.length], [1, 0]);
});

test('a plan whose distance column has another name says which one is needed', () => {
  const text = 'Date,Type,Distance\n2026-01-05,Easy,5\n';
  assert.ok(P.isPlan(text));
  assert.throws(() => P.parsePlan(text), /\u201cDistance km\u201d/);
});

test('reads heart rate limits as people write them, and loses none', () => {
  const read = (hr) => { const [p] = P.parsePlan(HEAD + '2026-01-05,Easy,5,' + hr + ',,flat\n').items; return [p.maxHr, p.note]; };
  for (const hr of ['145', '145 bpm', '<145', '< 145', 'under 145', '135-145', '135\u2013145 bpm']) assert.deepEqual(read(hr), [145, 'flat'], hr);
  assert.deepEqual(read(''), [null, 'flat']);
  assert.deepEqual(read('zone 2'), [null, 'flat, heart rate: zone 2']);
});

test('weeks start on Monday', () => {
  assert.equal(P.weekOf(MON + 6 * A.DAY + 5), MON);
  assert.equal(P.weekOf(MON + 7 * A.DAY), MON + 7 * A.DAY);
});

test('matches on the day first, then a similar run moved within the week', () => {
  const tue = plan(1, 'interval', 8), thu = plan(3, 'easy', 6), sun = plan(6, 'long', 16);
  const a = run(1, 8.1), b = run(4, 6.2), c = run(2, 3), nextWeek = run(7, 16);
  const { pairs, extra } = P.match([tue, thu, sun], [a, b, c, nextWeek]);
  assert.equal(pairs.get(tue), a);
  assert.equal(pairs.get(thu), b);
  assert.equal(pairs.has(sun), false);
  assert.deepEqual(extra, [c, nextWeek]);
});

test('a moved run never takes the run planned for its own day', () => {
  const thu = plan(3, 'easy', 6), sat = plan(5, 'easy', 6), only = run(5, 6);
  const { pairs } = P.match([thu, sat], [only]);
  assert.equal(pairs.get(sat), only);
  assert.equal(pairs.has(thu), false);
});

test('two runs in a day: the closer distance counts', () => {
  const p = plan(1, 'long', 16), short = run(1, 3), long = run(1, 15.8);
  const { pairs, extra } = P.match([p], [short, long]);
  assert.equal(pairs.get(p), long);
  assert.deepEqual(extra, [short]);
});

test('two planned on one day: a run goes to the one it fits', () => {
  const easy = plan(1, 'easy', 5), hard = plan(1, 'interval', 10), only = run(1, 10);
  const { pairs } = P.match([easy, hard], [only]);
  assert.equal(pairs.get(hard), only);
  assert.equal(pairs.has(easy), false);
});

test('a very long plan is matched quickly', () => {
  const items = Array.from({ length: 40000 }, (_, i) => plan(i % 3000, 'easy', 8)), runs = Array.from({ length: 3000 }, (_, i) => run(i, 8));
  const start = performance.now();
  assert.equal(P.match(items, runs).pairs.size, 3000);
  assert.ok(performance.now() - start < 2000);
});

test('judges each type on what matters for it', () => {
  const today = MON + 20 * A.DAY, text = (p, r) => P.judge(p, r, today).text;
  const easy = plan(1, 'easy', 7, { maxHr: 145 });
  assert.equal(text(easy, run(1, 7)), 'On plan');
  assert.equal(text(easy, run(1, 7, { hr: 152 })), 'Too hard, 152 bpm');
  assert.equal(text(easy, run(1, 7, { hr: null })), 'Distance done');
  assert.equal(text(easy, run(1, 5)), 'Shorter than planned');
  assert.equal(text(easy, run(1, 10)), 'Longer than planned');
  // One average cannot show whether each repeat hit its pace, so it never says "On plan".
  assert.equal(text(plan(1, 'interval', 8, { pace: '4:20' }), run(1, 8)), 'Distance done');
  const race = plan(1, 'race', 21.1, { pace: '5:00' });
  assert.equal(text(race, run(1, 21.3, { seconds: 6330 })), 'Goal reached');
  assert.equal(text(race, run(1, 21.3, { seconds: 6500 })), 'Slower than goal');
  assert.equal(text(race, run(1, 12, { seconds: 3400 })), 'Finished');
});

test('today is to do, earlier is missed, later is neither', () => {
  const state = (day) => P.judge(plan(day, 'easy', 5), undefined, MON + 2 * A.DAY).state;
  assert.deepEqual([1, 2, 3].map(state), ['missed', 'today', 'next']);
});

test('totals count extra runs, and put a moved run in the week it was run', () => {
  const items = [plan(1, 'easy', 6), plan(6, 'long', 16)];
  const t = P.totals(items, P.match(items, [run(1, 6), run(3, 4)]), MON, MON + 7 * A.DAY);
  assert.equal(t.planned, 22);
  assert.equal(t.ran, 10);
  assert.deepEqual(t.types, { easy: { planned: 6, ran: 6 }, long: { planned: 16, ran: 0 }, extra: { planned: 0, ran: 4 } });
});

test('reads the slower end of a pace range', () => {
  assert.equal(P.paceSeconds('4:35-4:40'), 280);
  assert.equal(P.paceSeconds('easy'), null);
  for (const pace of ['5:40', '00:05:40', '0:05:40', '5:40:00', '05:40:00']) assert.equal(P.paceSeconds(pace), 340, pace);
  assert.equal(P.paceSeconds('4:20 '.repeat(200000)), 260);
});

test('a pace with no time in it is kept from the file, but is not a pace', () => {
  const { items, unreadable } = P.parsePlan(HEAD + '2026-01-06,Easy run,8,,banana,\n2026-01-07,Race,10,,4:99,\n');
  assert.deepEqual([items.length, unreadable.length, items[0].pace], [2, 0, 'banana']);
  assert.deepEqual(items.map((p) => P.paceSeconds(p.pace)), [null, null]);
  assert.equal(P.paceText('banana'), '');
});

test('shows a pace per mile, and gives back the one that was typed', () => {
  const mile = A.MILE / A.KM;
  assert.equal(P.paceText('4:35-4:40/km'), '4:35-4:40');
  assert.equal(P.paceText('5:00', mile), '8:03');
  for (let s = 300; s < 800; s++) {
    const typed = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    assert.equal(P.paceText(P.paceText(typed, 1 / mile, 1), mile), typed);
  }
});

test('the example plan has done, missed and coming runs on any day of the week', () => {
  for (let d = 0; d < 7; d++) {
    const today = Date.UTC(2026, 11, 21) + d * A.DAY;
    const runs = A.prepare(A.parseGarmin(demoCsv(today)).runs, 'km');
    const items = demoPlan(runs, today), { pairs } = P.match(items, runs);
    const states = new Set(items.map((p) => P.judge(p, pairs.get(p), today).state));
    for (const s of ['done', 'missed', 'next']) assert.ok(states.has(s), s + ' on day ' + d);
    assert.equal(items.filter((p) => p.type === 'race').length, 1);
  }
});

test('a mistyped year is reported, not planned', () => {
  const { items, unreadable } = P.parsePlan('Date,Type,Distance km\n2027-05-04,Easy,8\n9999-01-01,Race,10\n');
  assert.equal(items.length, 1);
  assert.equal(unreadable[0].value, '9999-01-01');
});
