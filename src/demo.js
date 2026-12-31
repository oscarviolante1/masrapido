/* Three years of made-up runs, in the same CSV layout Garmin exports. Nobody's real data. */
(function (root) {
  'use strict';

  // mulberry32 by Tommy Ettinger, public domain.
  function random(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const two = (n) => String(n).padStart(2, '0');
  function clock(s) {
    s = Math.round(s);
    return two(Math.floor(s / 3600)) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60);
  }

  function demoCsv(today) {
    const rnd = random(11);
    const noise = (sd) => (rnd() + rnd() + rnd() + rnd() - 2) * sd * 1.73;
    const weeks = 156;
    const start = today - weeks * 7 * 86400000;
    const lines = ['Activity Type,Date,Favorite,Title,Distance,Calories,Time,Avg HR,Max HR,Avg Run Cadence,Max Run Cadence,Avg Pace,Best Pace,Total Ascent,Total Descent,Avg Stride Length'];
    const raceWeeks = { 30: 10, 52: 21.1, 78: 10, 104: 21.1, 122: 5, 135: 10, 150: 21.1 };
    for (let w = 0; w < weeks; w++) {
      if (w >= 86 && w < 91) continue;                       // five weeks off injured
      const progress = w / weeks - (w >= 91 ? 0.12 * Math.exp(-(w - 91) / 10) : 0);
      const days = [1, 3, 5, 6].filter(() => rnd() > 0.12);
      for (const d of days) {
        const race = d === 6 && raceWeeks[w];
        const kind = race ? 'race' : d === 6 ? 'long' : d === 3 ? 'tempo' : 'easy';
        const km = race || { long: 13 + rnd() * 8, tempo: 7 + rnd() * 3, easy: 5 + rnd() * 4 }[kind];
        const easySpeed = 2.62 + 0.24 * progress;
        const speed = race ? 1000 * km / ((1560 - 170 * progress) * Math.pow(km / 5, 1.06) * (1 + noise(0.012)))
          : easySpeed + { long: -0.06, tempo: 0.42, easy: 0 }[kind] + noise(0.09);
        const seconds = km * 1000 / speed;
        const hr = 151 - 11 * progress + 24 * (speed - 2.75) + (race ? 6 : 0) + noise(2.6);
        const cad = 161 + 7 * progress + 13 * (speed - 2.75) + noise(1.5);
        const t = new Date(start + (w * 7 + d) * 86400000 + (kind === 'long' || race ? 9 : 18) * 3600000);
        const pace = 1000 / speed;
        const name = { race: { 5: '5K', 10: '10K', 21.1: 'Half marathon' }[race] + ' race', long: 'Long run', tempo: 'Tempo run', easy: 'Easy run' }[kind];
        lines.push(['Running', t.toISOString().slice(0, 10) + ' ' + t.toISOString().slice(11, 19), 'false', '"' + name + '"',
          km.toFixed(2), Math.round(km * 68), clock(seconds), Math.round(hr), Math.round(hr + 14), Math.round(cad), Math.round(cad + 12),
          Math.floor(pace / 60) + ':' + two(Math.floor(pace % 60)), '--', Math.round(km * 7), Math.round(km * 7),
          (speed * 60 / cad).toFixed(2)].join(','));
      }
    }
    return lines.join('\n');
  }

  /* A made-up half marathon plan around the made-up runs: five weeks done, seven to go. */
  function demoPlan(runs, today) {
    const DAY = 86400000, monday = today - ((new Date(today).getUTCDay() + 6) % 7) * DAY;
    const first = monday - 35 * DAY, items = [];
    const add = (t, type, km, more) => items.push({ t, type, km, maxHr: null, pace: '', note: '', ...more });
    const session = (week) => (week % 2 ? { type: 'interval', pace: '4:35', note: '5 \u00d7 800 m' } : { type: 'threshold', pace: '4:50', note: '2 \u00d7 15 min' });
    const used = new Set();
    for (const r of runs) {
      const t = Math.floor(r.t / DAY) * DAY, week = Math.floor((t - first) / (7 * DAY));
      if (t < first || t >= today) continue;
      used.add(t);
      const km = Math.round(r.metres / 1000);
      if (/^Tempo/.test(r.title)) { const s = session(week); add(t, s.type, km, s); }
      else add(t, /^Long/.test(r.title) ? 'long' : 'easy', km, { maxHr: 143 });
    }
    // One run that never happened, well clear of the current week.
    for (let t = first + 8 * DAY; t < first + 21 * DAY; t += DAY) if (!used.has(t)) { add(t, 'easy', 6, { maxHr: 143 }); break; }
    for (let week = 5; week < 12; week++) {
      const at = (d) => first + (week * 7 + d) * DAY, last = week === 11;
      const s = session(week), had = (type) => items.some((p) => p.type === type && p.t >= at(0) && p.t < today);
      if (at(1) >= today && !had(s.type)) add(at(1), s.type, last ? 5 : 8 + week % 3, s);
      if (at(3) >= today) add(at(3), 'easy', last ? 5 : 7, { maxHr: 143 });
      if (at(5) >= today) add(at(5), 'easy', last ? 3 : 5, { maxHr: 143 });
      if (last) add(at(6), 'race', 21.1, { pace: '5:00', note: 'Half marathon' });
      else if (at(6) >= today && !had('long')) add(at(6), 'long', [16, 18, 13, 19, 20, 13][week - 5], { maxHr: 143 });
    }
    return items.sort((a, b) => a.t - b.t);
  }

  const api = { demoCsv, demoPlan };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Demo = api;
})(typeof self !== 'undefined' ? self : this);
