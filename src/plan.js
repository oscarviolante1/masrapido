/* Reading a training plan and checking runs against it. No page code here, so it can be tested with Node. */
(function (root) {
  'use strict';
  const A = typeof module !== 'undefined' && module.exports ? require('./analysis.js') : root.Analysis;
  const DAY = A.DAY;
  const TYPES = { easy: 'Easy run', long: 'Long run', interval: 'Interval', threshold: 'Threshold', race: 'Race' };
  const COLUMNS = ['Date', 'Type', 'Distance km', 'Max HR', 'Pace', 'Details'];

  const SHORT = 0.85;         // under this share of the planned distance is short
  const FAR = 1.25;           // over this share is more than planned
  const MOVED_DAYS = 2;       // a run this many days off can still count, within the same week
  const GOAL_SLACK = 1.005;   // a goal pace is rounded to the second, so allow half a percent

  const dayOf = (t) => Math.floor(t / DAY) * DAY;
  const weekOf = (t) => dayOf(t) - ((new Date(t).getUTCDay() + 6) % 7) * DAY;   // weeks start on Monday

  /* ---------- The plan file ---------- */

  function headerOf(rows) {
    const col = {};
    (rows[0] || []).forEach((h, i) => { col[h.trim().toLowerCase()] = i; });
    return col;
  }

  const isPlan = (text) => {
    const col = headerOf(A.parseCsv(text.slice(0, 2000)));
    return 'date' in col && 'type' in col && ('distance km' in col || !('time' in col));
  };

  function readType(s) {
    s = s.toLowerCase();
    return Object.keys(TYPES).find((k) => s.includes(k)) || (/tempo/.test(s) ? 'threshold' : /recovery/.test(s) ? 'easy' : null);
  }

  // A heart rate such as "145 bpm", "<145" or "140-150": the highest it may be. Null when it is something else.
  function readMaxHr(s) {
    const m = /^(?:<|\u2264|under|below|max\.?)?\s*(\d{2,3})(?:\s*(?:-|\u2013|to)\s*(\d{2,3}))?\s*(?:bpm)?$/i.exec(s);
    return m ? Math.max(+m[1], +(m[2] || 0)) : null;
  }

  /* `unreadable` says for each such row its number in the file, the column, and why. */
  function parsePlan(text) {
    const rows = A.parseCsv(text, true), col = headerOf(rows);
    if (!('distance km' in col)) throw new Error('This plan has no \u201cDistance km\u201d column. Give the column with the distances that name, in kilometres, and load the file again.');
    const get = (r, name) => (name in col ? (r[col[name]] || '').trim() : '');
    const order = A.dateOrder(rows.slice(1).map((r) => get(r, 'date')));
    const items = [], unreadable = [];
    rows.forEach((r, i) => {
      if (!i || r.every((x) => !x.trim())) return;
      const t = A.parseDate(get(r, 'date'), order === 'unclear' ? null : order);
      const type = readType(get(r, 'type'));
      const km = A.parseNumber(get(r, 'distance km'));
      if (!(km > 0) && /\b(?:rest|off)\b/i.test(get(r, 'type'))) return;      // a day off is not a run
      const bad = t === null ? 'date' : !type ? 'type' : !(km > 0 && km < 500) ? 'distance km' : null;
      if (bad) { unreadable.push({ row: i + 1, column: bad, value: get(r, bad), unclear: bad === 'date' && order === 'unclear' && A.parseDate(get(r, 'date'), 'dmy') !== null }); return; }
      // A limit that is not a heart rate, such as "zone 2", is shown with the details instead of lost.
      const limit = get(r, 'max hr'), maxHr = readMaxHr(limit) || A.parseNumber(limit);
      const note = [get(r, 'details'), limit && limit !== '--' && !maxHr && 'heart rate: ' + limit].filter(Boolean).join(', ');
      items.push({ t: dayOf(t), type, km, maxHr, pace: get(r, 'pace'), note });
    });
    return { items: sort(items), unreadable };
  }

  /* What was wrong with the rows that could not be read, with the first as the example. */
  function explain(unreadable) {
    if (!unreadable.length) return '';
    const u = unreadable[0], many = unreadable.length > 1, is = u.value ? ' \u201c' + u.value + '\u201d ' : ' is empty';
    return (many ? unreadable.length + ' rows' : 'Row ' + u.row) + ' could not be read. ' + (many ? 'In row ' + u.row + ', the ' : 'The ') + (u.column === 'date'
      ? 'date' + is + (u.unclear ? 'could be day first or month first' : u.value ? 'is not in a form this page knows' : '') + '. Write dates like 2027-05-04.'
      : u.column === 'type' ? 'type' + is + (u.value ? 'is not one this page knows' : '') + '. Use easy, long, interval, threshold or race.'
        : 'distance' + is + (u.value ? 'is not a number of kilometres' : '') + '.');
  }

  function toCsv(items) {
    const cell = (v) => {
      v = v === null || v === undefined ? '' : String(v);
      return /[",;\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    };
    return [COLUMNS.join(','), ...sort(items).map((p) =>
      [new Date(p.t).toISOString().slice(0, 10), TYPES[p.type], p.km, p.maxHr, p.pace, p.note].map(cell).join(','))].join('\n') + '\n';
  }

  const sort = (items) => items.slice().sort((a, b) => a.t - b.t);

  /* ---------- Plan against runs ---------- */

  /* Pairs each planned run with one real run: first on its own day, then up to two days
     away in the same week when the distance is similar. Whatever is left over is extra. */
  function match(items, runs) {
    const left = new Set(runs), pairs = new Map(), days = new Map();
    for (const r of runs) { const day = dayOf(r.t); days.set(day, (days.get(day) || []).concat(r)); }
    const on = (day) => days.get(day) || [];
    const closest = (p, options, score) => options.sort((a, b) => score(a) - score(b))[0];
    const miss = (p, r) => Math.abs(r.metres / 1000 - p.km);
    // With two planned on one day, the best fit goes first, whatever their order in the file.
    const sameDay = items.flatMap((p) => on(p.t).map((run) => ({ p, run }))).sort((a, b) => miss(a.p, a.run) - miss(b.p, b.run));
    for (const { p, run } of sameDay) if (!pairs.has(p) && left.has(run)) { pairs.set(p, run); left.delete(run); }
    for (const p of items) {
      if (pairs.has(p)) continue;
      const near = [];
      for (let n = -MOVED_DAYS; n <= MOVED_DAYS; n++) near.push(...on(p.t + n * DAY));
      const run = closest(p, near.filter((r) => left.has(r) && weekOf(r.t) === weekOf(p.t) && r.metres / 1000 >= p.km * 0.6 && r.metres / 1000 <= p.km * 1.5),
      (r) => Math.abs(dayOf(r.t) - p.t) / DAY * 100 + miss(p, r));
      if (run) { pairs.set(p, run); left.delete(run); }
    }
    return { pairs, extra: [...left] };
  }

  /* The times in "4:20", "4:35-4:40" or "4:20/km", in seconds. Spreadsheets may write 4:20 as 00:04:20 or 4:20:00. */
  const paces = (text) => [...String(text || '').matchAll(/(\d{1,2}):([0-5]\d(?:\.\d+)?)(?::([0-5]\d))?(?!\d)/g)]
    .map((m) => (m[3] && +m[1] === 0 ? +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2]));

  /* Seconds per km, the slower end of a range; null when there is none. */
  const paceSeconds = (text) => { const all = paces(text); return all.length ? all.reduce((a, b) => Math.max(a, b)) : null; };

  /* A pace or range, tidied and multiplied by `times`, such as the kilometres in a mile; empty when there is none.
     The plan file is per km, so a pace typed per mile is kept to a tenth of a second and comes back as typed. */
  function paceText(text, times = 1, digits = 0) {
    return paces(text).map((s) => {
      s = +(s * times).toFixed(digits);
      const rest = +(s % 60).toFixed(digits);
      return Math.floor(s / 60) + ':' + (rest < 10 ? '0' : '') + rest;
    }).join('-');
  }

  /* `tone` is ok, off or plain. Only says what one average per run can show: whether each
     repeat or threshold block hit its pace needs lap data, which MasRapido does not have yet. */
  function judge(p, run, today) {
    if (!run) return p.t > today ? { state: 'next', tone: 'plain', text: '' }
      : p.t === today ? { state: 'today', tone: 'plain', text: 'To do' } : { state: 'missed', tone: 'off', text: 'Missed' };
    const done = (tone, text) => ({ state: 'done', tone, text });
    const share = run.metres / 1000 / p.km;
    if (p.type === 'race') {
      const goal = paceSeconds(p.pace);
      if (!goal || share < 0.95) return done('plain', 'Finished');
      return run.seconds <= goal * p.km * GOAL_SLACK ? done('ok', 'Goal reached') : done('off', 'Slower than goal');
    }
    if (p.maxHr && run.hr && run.hr > p.maxHr) return done('off', 'Too hard, ' + run.hr + ' bpm');
    if (share < SHORT) return done('off', 'Shorter than planned');
    if (share > FAR) return done('off', 'Longer than planned');
    if (p.type === 'interval' || p.type === 'threshold' || (p.maxHr && !run.hr)) return done('plain', 'Distance done');
    return done('ok', 'On plan');
  }

  /* Planned and run kilometres between two days, in total and for each type. */
  function totals(items, matched, from, to) {
    const inside = (t) => t >= from && t < to;
    const out = { planned: 0, ran: 0, types: {} };
    const type = (k) => out.types[k] || (out.types[k] = { planned: 0, ran: 0 });
    for (const p of items) {
      if (inside(p.t)) { out.planned += p.km; type(p.type).planned += p.km; }
      const run = matched.pairs.get(p);
      if (run && inside(run.t)) { out.ran += run.metres / 1000; type(p.type).ran += run.metres / 1000; }
    }
    for (const r of matched.extra) if (inside(r.t)) { out.ran += r.metres / 1000; type('extra').ran += r.metres / 1000; }
    return out;
  }

  const api = { TYPES, dayOf, weekOf, isPlan, parsePlan, explain, toCsv, sort, match, paceSeconds, paceText, judge, totals };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Plan = api;
})(typeof self !== 'undefined' ? self : this);
