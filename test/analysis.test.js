const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/analysis.js');
const { demoCsv } = require('../src/demo.js');

const HEAD = 'Activity Type,Date,Title,Distance,Time,Avg HR,Avg Run Cadence,Avg Stride Length\n';
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

// Runs built from known rules, so the right answers are known too.
function synthetic({ hr = () => 150, cadence = () => 165, speed = () => 2.8, days = 730 } = {}) {
  const runs = [];
  for (let d = 0; d < days; d += 2) {
    const s = speed(d);
    const metres = 8000;
    runs.push({ t: Date.UTC(2024, 0, 1) + d * A.DAY, type: 'Running', title: 'x', dist: metres / 1000,
      seconds: metres / s, hr: hr(d, s), cadence: cadence(d, s), stride: null });
  }
  return A.prepare(runs, 'km');
}
const wobble = (d) => 2.8 + 0.3 * Math.sin(d * 1.7);

test('reads quoted titles, thousands separators, blanks and skips other sports', () => {
  const { runs, otherSports } = A.parseGarmin('\uFEFF' + HEAD +
    'Running,2026-05-01 07:10:00,"Lunch, with ""Sam""",10.02,00:55:30,151,168,1.08\r\n' +
    'Cycling,2026-05-02 07:10:00,Ride,40.1,01:30:00,130,--,--\r\n' +
    'Running,2026-05-03 07:10:00,Easy,5.00,29:10.5,--,--,--\r\n');
  assert.equal(runs.length, 2);
  assert.equal(otherSports, 1);
  assert.equal(runs[0].title, 'Lunch, with "Sam"');
  assert.equal(runs[0].seconds, 3330);
  assert.equal(runs[1].seconds, 1750.5);
  assert.equal(runs[1].hr, null);
  assert.equal(A.parseNumber('5,000'), 5000);
  assert.equal(A.parseNumber('10,02'), 10.02);
});

test('explains a file that is not a Garmin activity list', () => {
  assert.throws(() => A.parseGarmin('a,b\n1,2'), /missing: Date, Distance, Time\./);
});

test('tells km from miles by stride length, in metres or feet', () => {
  const make = (metresPerUnit, strideScale) => Array.from({ length: 5 }, (_, i) => {
    const metres = 8000 + i * 500, seconds = metres / 2.8;
    return { dist: metres / metresPerUnit, seconds, cadence: 168, stride: (2.8 * 60 / 168) * strideScale };
  });
  assert.equal(A.detectUnit(make(1000, 1)), 'km');
  assert.equal(A.detectUnit(make(A.MILE, 1)), 'mi');
  assert.equal(A.detectUnit(make(A.MILE, 3.28084)), 'mi');
  assert.equal(A.detectUnit([]), null);
});

test('leaves out an impossible cadence', () => {
  const cadence = (value) => A.prepare([{ t: 0, type: 'Running', dist: 8, seconds: 2700, cadence: value }], 'km')[0].cadence;
  assert.deepEqual([82, 165, null, 1e17, 1e300, 12].map(cadence), [164, 165, null, null, null, null]);
});

test('treats track distances as metres', () => {
  const [r] = A.prepare([{ t: 0, type: 'Track Running', dist: 5000, seconds: 1500 }], 'km');
  assert.equal(r.metres, 5000);
});

test('loading the same file twice adds nothing', () => {
  const { runs } = A.parseGarmin(demoCsv(Date.UTC(2026, 0, 1)));
  assert.equal(A.mergeRuns(runs, runs).length, runs.length);
});

test('a faster runner with the same heart-rate rule shows no change at the same pace', () => {
  // Pace improves over two years; heart rate depends on pace alone.
  const speed = (d) => wobble(d) + 0.2 * d / 730;
  const runs = synthetic({ speed, hr: (d, s) => 100 + 20 * s });
  const s = A.samePace(runs, 'hr', 2.8);
  near(s.slope, 20, 0.5);
  near(A.change(s, s.trend.at(-1).t - 365 * A.DAY).delta, 0, 0.3);
});

test('finds a real heart-rate drop and cadence rise hidden by pace', () => {
  const speed = (d) => wobble(d) + 0.2 * d / 730;
  const runs = synthetic({ speed, hr: (d, s) => 100 + 20 * s - 10 * d / 730, cadence: (d, s) => 130 + 12 * s + 6 * d / 730 });
  const from = runs.at(-1).t - 365 * A.DAY;
  near(A.change(A.samePace(runs, 'hr', 2.8), from).delta, -5, 0.5);
  near(A.change(A.samePace(runs, 'cadence', 2.8), from).delta, 3, 0.4);
});

test('does not adjust when every run is at one pace', () => {
  assert.equal(A.samePace(synthetic(), 'hr', 2.8).slope, null);
});

test('leaves treadmill and trail runs out of same-pace trends', () => {
  const runs = A.prepare(['Running', 'Treadmill Running', 'Trail Running'].map((type, i) =>
    ({ t: i, type, dist: 8, seconds: 2800, hr: 150 })), 'km');
  assert.deepEqual(runs.map((r) => r.steady), [true, false, false]);
});

test('no comparison when there is no history that far back', () => {
  const s = A.samePace(synthetic({ days: 200, speed: wobble }), 'hr', 2.8);
  assert.equal(A.change(s, s.trend.at(-1).t - 365 * A.DAY), null);
});

test('monthly totals add up and include empty months', () => {
  const runs = synthetic({ days: 100 }).filter((r) => new Date(r.t).getUTCMonth() !== 1);
  const months = A.monthly(runs, runs[0].t, runs.at(-1).t);
  assert.equal(months.length, 4);
  assert.equal(months[1].runs, 0);
  near(months.reduce((a, m) => a + m.metres, 0), runs.length * 8000, 1e-6);
});

test('Riegel: 50:00 for 10 km is about 1:50:19 for a half marathon', () => {
  near(A.riegel(3000, 10000, 21097.5), 6619, 2);
});

test('a race is never predicted from itself, that day or later', () => {
  const runs = synthetic({ days: 60 });
  const race = runs[20];
  race.seconds *= 0.8;
  runs[21].seconds *= 0.5;
  const [score] = A.scoreRaces(runs, new Set([race.key]));
  near(score.predicted, 8000 / 2.8, 0.01);
  near(score.error, -0.2, 1e-9);
});

test('no range until three races have been scored', () => {
  const scored = (...errors) => errors.map((error) => ({ error, race: { metres: 10000 } }));
  assert.equal(A.errorRange(scored(0.1, 0, null), 10000), null);
  assert.deepEqual(A.errorRange(scored(0.02, 0.05, 0.01), 10000), { low: 0, high: 0.05, races: 3 });
});

test('a range uses only races of similar length', () => {
  const scores = [0.01, 0.02, 0.03].map((error) => ({ error, race: { metres: 5000 } }));
  assert.ok(A.errorRange(scores, 10000));
  assert.equal(A.errorRange(scores, 42195), null);
});

test('no race is predicted from a run much shorter than it, but a longer run still counts', () => {
  const run = (ago, km, seconds) => ({ t: Date.UTC(2026, 5, 1) - ago * A.DAY, type: 'Running', dist: km, seconds });
  const now = Date.UTC(2026, 5, 2), short = run(1, 3.1, 744), long = run(3, 20, 7200);
  assert.equal(A.predict(A.prepare([short], 'km'), 42195, now), null);
  assert.equal(A.predict(A.prepare([short, long], 'km'), 42195, now).from.dist, 20);
  assert.equal(A.predict(A.prepare([short, long], 'km'), 5000, now).from.dist, 3.1);
});

test('points out a prediction that rests on one run far ahead of the others', () => {
  const run = (ago, km, seconds) => ({ t: Date.UTC(2026, 5, 1) - ago * A.DAY, type: 'Running', dist: km, seconds });
  const now = Date.UTC(2026, 5, 2), easy = [run(2, 8, 2760), run(4, 8, 2740)];
  assert.equal(A.predict(A.prepare(easy, 'km'), 10000, now).alone, false);
  assert.equal(A.predict(A.prepare([run(1, 10, 1500), ...easy], 'km'), 10000, now).alone, true);
  assert.equal(A.predict(A.prepare([...easy, run(1, 10, 1500)], 'km'), 10000, now).alone, true);
  assert.equal(A.predict(A.prepare([easy[0]], 'km'), 10000, now).alone, false);
});

test('a file saved again by a spreadsheet, without seconds, adds nothing', () => {
  const at = (text, dist, more) => ({ t: Date.parse(text + 'Z'), dist, ...more });
  const first = [at('2026-12-21T07:10:23', 8, { race: true }), at('2026-12-21T18:00:05', 5)];
  const again = [at('2026-12-21T07:10:00', 8), at('2026-12-21T18:00:00', 5)];
  for (const [a, b] of [[first, again], [again, first]]) {
    const merged = A.mergeRuns(a, b);
    assert.deepEqual(merged.map((r) => r.t), a.map((r) => r.t));     // race ticks are stored under the first time
    assert.equal(merged[0].race, true);
  }
  assert.equal(A.mergeRuns(first, [at('2026-12-21T07:10:00', 3)]).length, 3);
  assert.equal(A.mergeRuns(first, [at('2026-12-21T07:10:40', 8)]).length, 3);
});

test('changing the unit keeps every run as long as it was', () => {
  const runs = [{ t: 0, type: 'Running', dist: 8, seconds: 2700 }, { t: 1, type: 'Track Running', dist: 5000, seconds: 1500 }];
  const miles = A.convert(runs, 'km', 'mi');
  near(miles[0].dist, 4.971, 0.001);
  A.prepare(miles, 'mi').forEach((r, i) => near(r.metres, [8000, 5000][i], 1e-6));
  A.convert(miles, 'mi', 'km').forEach((r, i) => near(r.dist, runs[i].dist, 1e-9));
});

test('the demo runs load, are in km, and show the improvement built into them', () => {
  const { runs, unreadable } = A.parseGarmin(demoCsv(Date.UTC(2026, 11, 26)));
  assert.equal(unreadable.length, 0);
  assert.ok(runs.length > 450);
  assert.equal(A.detectUnit(runs), 'km');
  const p = A.prepare(runs, 'km');
  const from = p.at(-1).t - 365 * A.DAY;
  assert.ok(A.change(A.samePace(p, 'hr', A.usualSpeed(p)), from).delta < -2);
  assert.ok(A.change(A.samePace(p, 'cadence', A.usualSpeed(p)), from).delta > 1);
});

test('reads day-first, month-first and 12-hour dates', () => {
  const file = (...dates) => HEAD + dates.map((d) => `Running,${d},x,8.00,00:46:00,150,165,1.05`).join('\n');
  const iso = (text) => A.parseGarmin(text).runs.map((r) => new Date(r.t).toISOString().slice(0, 16));
  assert.deepEqual(iso(file('12/24/2026 08:05', '03/04/2026 6:30 PM')), ['2026-12-24T08:05', '2026-03-04T18:30']);
  assert.deepEqual(iso(file('24/12/2026 08:05', '03/04/2026 12:10 AM')), ['2026-12-24T08:05', '2026-04-03T00:10']);
});

test('refuses to guess dates that could be read two ways, and says which value failed', () => {
  const { runs, unreadable } = A.parseGarmin(HEAD + 'Running,03/04/2026 08:00,x,8.00,00:46:00,150,165,1.05\n');
  assert.equal(runs.length, 0);
  assert.deepEqual(unreadable, [{ column: 'date', value: '03/04/2026 08:00', unclear: true }]);
  assert.equal(A.parseDate('2026-02-31 08:00:00'), null);
  assert.equal(A.parseGarmin(HEAD + 'Running,2026-01-01 08:00:00,x,8.00,46 min,150,165,1.05').unreadable[0].column, 'time');
});

test('a date cell full of spaces is refused at once', () => {
  const before = performance.now();
  assert.equal(A.parseDate('2026-01-01 08:00' + ' '.repeat(100000) + 'x', null), null);
  assert.ok(performance.now() - before < 1000);
  assert.ok(A.parseDate('  2026-01-01 08:00:00' + ' '.repeat(100), null), 'spaces around a date are fine');
});

test('rarely calls noise a change, and still finds a real one', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const share = (drop, perWeek, noise, wander = 0) => {
    let clear = 0;
    for (let k = 0; k < 400; k++) {
      const runs = [];
      let w = gauss();
      for (let d = 0; d < 730; d++) {
        w = 0.953 * w + 0.303 * gauss();                  // drifts over about three weeks
        if (rnd() > perWeek / 7) continue;
        const speed = 2.75 + (rnd() < 0.25 ? 0.35 : 0) + 0.12 * gauss();
        runs.push({ t: Date.UTC(2025, 0, 1) + d * A.DAY, type: 'Running', dist: 8, seconds: 8000 / speed,
          hr: Math.round(145 + 22 * (speed - 2.75) - drop * d / 365 + wander * w + noise * gauss()) });
      }
      const p = A.prepare(runs, 'km');
      const c = A.change(A.samePace(p, 'hr', A.usualSpeed(p)), p.at(-1).t - 365 * A.DAY, 2);
      if (c && c.clear) clear++;
    }
    return clear / 400;
  };
  for (const perWeek of [2, 3, 4.5]) assert.ok(share(0, perWeek, 5) < 0.07, `too many false alarms at ${perWeek} runs a week`);
  assert.ok(share(6, 3, 4) > 0.85);
  // Heart rate that is high or low for weeks at a time is not a change in fitness either.
  for (const wander of [2, 3]) assert.ok(share(0, 3.5, 4, wander) < 0.1, `too many false alarms with a drift of ${wander} bpm`);
  assert.ok(share(8, 3.5, 4, 2) > 0.7);
});

test('all time compares the same season, and says when it cannot', () => {
  // Warm summers and no change in fitness. The runs start in January and end in July.
  const warm = (d) => 150 + 8 * Math.max(0, -Math.cos(2 * Math.PI * (d - 15) / 365)) + (d % 6);
  const years = synthetic({ hr: warm, days: 920 }), months = synthetic({ hr: warm, days: 190 });
  const long = A.change(A.samePace(years, 'hr', 2.8), null, 2), short = A.change(A.samePace(months, 'hr', 2.8), null, 2);
  near((long.end.t - long.start.t) / A.DAY, 730, 5);
  assert.ok(long.sameSeason && !long.clear);
  near(long.delta, 0, 1);
  assert.ok(short.delta > 5 && !short.sameSeason && !short.clear);
});

test('needs six runs on each side before calling a change clear', () => {
  const DROP = (d) => (d < 400 ? 165 : 150) + (d % 4 ? 1 : -1);
  const from = Date.UTC(2024, 0, 1) + 360 * A.DAY;
  const compare = (keep) => A.change(A.samePace(synthetic({ hr: DROP }).filter((r) => keep((r.t - Date.UTC(2024, 0, 1)) / A.DAY)), 'hr', 2.8), from, 2);
  const enough = compare(() => true);
  assert.ok(enough.clear && !enough.thin);
  // Three runs a year ago and nothing else near: a big drop, but not one to announce.
  const few = compare((d) => d > 450 || (d >= 356 && d <= 360));
  assert.ok(few.delta < -10);
  assert.ok(few.thin && !few.clear);
});

test('moves the comparison to a nearby date with enough runs', () => {
  const day = (r) => (r.t - Date.UTC(2024, 0, 1)) / A.DAY;
  const runs = synthetic({ hr: (d) => (d < 400 ? 165 : 150) + (d % 4 ? 1 : -1) }).filter((r) => day(r) < 280 || day(r) >= 350);
  const c = A.change(A.samePace(runs, 'hr', 2.8), Date.UTC(2024, 0, 1) + 354 * A.DAY, 2);
  assert.equal(day(c.start), 360);
  assert.ok(c.clear && !c.thin);
});

test('notices a long break just before a comparison, counting every kind of run', () => {
  const start = Date.UTC(2024, 0, 1), day = (r) => (r.t - start) / A.DAY;
  const all = synthetic({ days: 300 });
  const rested = all.filter((r) => day(r) <= 100 || day(r) >= 136);
  assert.equal(A.breakBefore(rested, start + 150 * A.DAY), 36);
  assert.equal(A.breakBefore(rested, start + 120 * A.DAY), null);   // not back yet
  assert.equal(A.breakBefore(rested, start + 200 * A.DAY), null);   // long over
  assert.equal(A.breakBefore(all, start + 150 * A.DAY), null);
  const treadmill = all.map((r) => (day(r) > 100 && day(r) < 136 ? { ...r, steady: false } : r));
  assert.equal(A.breakBefore(treadmill, start + 150 * A.DAY), null);
});

test('suggests races by name, but not training for one', () => {
  const like = (title) => A.looksLikeRace({ title });
  for (const t of ['10K race', 'Amsterdam Marathon', 'Half-marathon', 'Marat\u00f3n de Villanueva', 'parkrun #12']) assert.ok(like(t), t);
  for (const t of ['Easy run', 'Race pace 3 x 2k', 'Marathon training', 'Tracey and me', 'Embrace the hills']) assert.ok(!like(t), t);
});

test('search ignores case, accents and word order', () => {
  assert.ok(A.matches('Marat\u00f3n de Villanueva 4 May 2025', 'villanueva MARATON 2025'));
  assert.ok(!A.matches('Easy run 27 Apr 2025', 'easy 2024'));
});

/* ---------- One run against its history ---------- */

const label = (runs, run, field, options) => A.rateRun(runs, run, options).metrics[field].label;
const lastOf = (runs) => runs[runs.length - 1];

test('a rating uses only earlier days, never the run itself or later ones', () => {
  const runs = synthetic({ speed: wobble, hr: (d, s) => 150 + 20 * (s - 2.8) + (d % 6) });
  const run = runs[250], before = A.rateRun(runs.slice(0, 251), run);
  const sameDay = { ...run, t: run.t + 3600000, key: 'other', hr: 200 };
  assert.deepEqual(A.rateRun([...runs.slice(0, 251), sameDay, ...runs.slice(251).map((r) => ({ ...r, hr: 200 }))], run), before);
});

test('a fast run has a high heart rate for its average, but a usual one for its pace', () => {
  const runs = synthetic({ speed: (d) => (d % 10 ? 2.7 : 3.1) + 0.05 * Math.sin(d), hr: (d, s) => 150 + 24 * (s - 2.8) + Math.sin(d * 2.3) * 3 });
  const fast = runs.filter((r) => r.speed > 3).pop(), { hr } = A.rateRun(runs, fast).metrics;
  assert.ok(hr.value - hr.averages[1].value > 5);
  assert.equal(hr.label, 'usual');
});

test('unusual heart rate, cadence and pace are labelled in the right direction', () => {
  const runs = synthetic({ speed: wobble, hr: (d, s) => 150 + 20 * (s - 2.8) + (d % 6), cadence: (d, s) => 165 + 8 * (s - 2.8) + (d % 3) });
  const run = lastOf(runs);
  assert.equal(label(runs, { ...run, hr: run.hr + 18 }, 'hr'), 'above');
  assert.equal(label(runs, { ...run, hr: run.hr - 18 }, 'hr'), 'below');
  assert.equal(label(runs, { ...run, cadence: run.cadence + 10 }, 'cadence'), 'above');
  assert.equal(label(runs, { ...run, speed: 4 }, 'pace'), 'below');       // fewer seconds per metre
});

test('6- and 12-month averages cover their own months, and wait for enough history', () => {
  const runs = synthetic({ hr: (d) => (d < 548 ? 160 : 150) });
  const { hr, pace } = A.rateRun(runs, lastOf(runs)).metrics;
  assert.deepEqual(hr.averages.map((w) => w.months), [6, 12]);
  near(hr.averages[0].value, 150, 0.2);
  near(hr.averages[1].value, 155, 0.2);
  near(pace.averages[0].value, 1 / 2.8, 1e-9);
  const months = (days) => { const r = synthetic({ days }); return A.rateRun(r, lastOf(r)).metrics.hr.averages.map((w) => w.months); };
  assert.deepEqual([60, 200, 340].map(months), [[null], [6], [6, 12]]);
});

test('average pace is all the time over all the distance', () => {
  const make = (t, dist, seconds) => ({ t: t * A.DAY, type: 'Running', title: 'x', dist, seconds });
  const runs = A.prepare([make(1, 5, 1500), make(2, 5, 1500), make(3, 20, 8000), make(4, 8, 2800)], 'km');
  near(A.rateRun(runs, runs[3]).metrics.pace.averages[0].value, 11000 / 30000, 1e-9);
});

test('a rating needs ten similar runs', () => {
  const runs = synthetic({ days: 22 });
  assert.equal(label(runs.slice(0, 10), runs[9], 'hr'), 'few');
  assert.equal(label(runs, runs[10], 'hr'), 'usual');
});

test('a few wild sensor readings do not change what is usual', () => {
  const runs = synthetic({ hr: (d) => 150 + (d % 6) }), run = { ...lastOf(runs), hr: 170 };
  const wild = runs.map((r, i) => (i > 300 && i % 20 === 0 ? { ...r, hr: 205 } : r));
  assert.equal(label(runs, run, 'hr'), 'above');
  assert.equal(label(wild, run, 'hr'), 'above');
});

test('races, intervals, trail and very short runs are not rated for pace', () => {
  const runs = synthetic(), run = lastOf(runs), why = (r, options) => A.rateRun(runs, r, options).metrics.pace.why;
  assert.equal(why(run, { races: new Set([run.key]) }), 'race');
  assert.equal(why({ ...run, title: '6 x 800' }), 'mixed');
  assert.equal(why({ ...run, type: 'Trail Running' }), 'trail');
  assert.equal(why({ ...run, metres: 1500 }), 'short');
  assert.equal(label(runs, { ...run, hr: null }, 'hr'), 'missing');
  assert.ok(A.looksMixed({ title: 'Race pace 3 x 2k' }) && !A.looksMixed({ title: 'City 10K' }));
});

test('treadmill runs are compared only with treadmill runs', () => {
  const runs = synthetic().map((r, i) => (i % 2 ? { ...r, type: 'Treadmill Running', hr: 130 } : r));
  const { hr } = A.rateRun(runs, runs[351]).metrics;
  assert.equal(hr.averages[0].value, 130);
});

test('points out a break before the run, and heart rate that looks like step counting', () => {
  const runs = synthetic({ hr: (d) => 140 + (d % 3) }).filter((r, i) => i < 320 || i > 350), run = lastOf(runs);
  assert.ok(A.rateRun(runs, run).afterBreak > 28);
  assert.equal(A.rateRun(runs, { ...run, hr: 164 }).sensor, true);
  assert.equal(A.rateRun(runs, run).sensor, false);
});

test('ordinary runs are mostly about usual', () => {
  let seed = 5;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const noise = (sd) => (random() + random() + random() + random() - 2) * sd * 1.73;
  const count = { hr: 0, cadence: 0, pace: 0 };
  let rated = 0;
  for (let k = 0; k < 6; k++) {
    const runs = synthetic({ speed: () => 2.8 + noise(0.12), hr: (d, s) => 150 + 22 * (s - 2.8) + noise(4), cadence: (d, s) => 165 + 8 * (s - 2.8) + noise(2) });
    for (const run of runs.slice(200)) {
      const { metrics } = A.rateRun(runs, run);
      rated++;
      for (const f in count) if (metrics[f].label !== 'usual') count[f]++;
    }
  }
  for (const f in count) assert.ok(count[f] / rated > 0.05 && count[f] / rated < 0.2, f + ' ' + count[f] / rated);
});

test('a slow runner still gets trends and ratings', () => {
  const runs = synthetic({ speed: () => 1.6 });
  assert.ok(runs.every((r) => r.steady));
  assert.equal(label(runs, lastOf(runs), 'pace'), 'usual');
});

test('impossible distances and years are reported, not loaded', () => {
  const { runs, unreadable } = A.parseGarmin(HEAD + 'Running,2026-05-01 07:00:00,a,-10,00:50:00,,,\nRunning,1000-05-01 07:00:00,b,10,00:50:00,,,\n');
  assert.equal(runs.length, 0);
  assert.deepEqual(unreadable.map((u) => u.column), ['distance', 'date']);
});
