/* Reading Garmin's CSV and computing trends. No page code here, so it can be tested with Node. */
(function (root) {
  'use strict';

  const DAY = 86400000;
  const KM = 1000;
  const MILE = 1609.344;
  const TREND_DAYS = 42;      // each trend point averages the 42 days up to it
  const TREND_MIN_RUNS = 3;
  const CLEAR_RUNS = 6;       // each side of a comparison needs this many runs to be called clear
  const BREAK_DAYS = 28;      // this long without a run can cost fitness
  const SLOPE_WINDOW = 45;    // days either side when measuring how pace affects a value
  const PREDICT_DAYS = 120;   // predictions use the last 120 days
  const SHORTEST = 2000;      // metres; shorter runs are mostly warm-up
  const RIEGEL = 1.06;
  const STRETCH = 2.5;        // a run says little about a race more than this many times its length
  const ALONE = 1.1;          // a best run this far ahead of the next may be a mistake, such as a bike ride
  const SLOWEST = 1.2;        // m/s, about 13:50 per km; slower is mostly walking
  const FASTEST = 7;
  const DRIFT_PAIRS = 4;      // neighbouring blocks needed to measure a runner's own drift
  const SEASON_DAYS = 60;     // further apart in the year than this, heat could explain a change
  const YEAR_LONG = 365.25 * DAY;
  const CLEAR = 2.3;          // a change must be this many standard errors to be called clear

  /* ---------- CSV ---------- */

  function parseCsv(text, keepBlank) {
    text = text.replace(/^\uFEFF/, '');
    const firstLine = text.split(/\r?\n/, 1)[0];
    const count = (c) => firstLine.split(c).length;
    const sep = count(';') > count(',') ? ';' : ',';
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"') quoted = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => keepBlank || r.some((x) => x.trim() !== ''));
  }

  function parseNumber(s) {
    s = (s || '').trim();
    if (!s || s === '--') return null;
    if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');   // decimal comma
    const n = Number(s.replace(/,/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  function parseDuration(s) {
    s = (s || '').trim().replace(',', '.');
    if (!/^\d+(:\d+){1,2}(\.\d+)?$/.test(s)) return null;
    return s.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  }

  // Dates are the runner's local clock time, kept as if UTC so no time zone can shift them.
  // `order` says how to read dates like 03/04/2026: 'dmy', 'mdy', or null when unknown.
  function parseDate(s, order) {
    s = (s || '').trim();
    if (s.length > 40) return null;                    // no date is this long, and the pattern below is slow on many spaces
    let y, mo, d, rest;
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(.*)$/.exec(s);
    if (m) [, y, mo, d, rest] = m;
    else {
      m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(.*)$/.exec(s);
      if (!m || !order) return null;
      [, d, mo, y, rest] = m;
      if (order === 'mdy') [d, mo] = [mo, d];
    }
    const c = /^(?:[T,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([ap])?\.?m?\.?)?\s*$/i.exec(rest);
    if (!c || y < 1990 || y > 2099) return null;       // a mistyped year would stretch every chart
    let h = +(c[1] || 0);
    if (c[4]) h = (h % 12) + (c[4].toLowerCase() === 'p' ? 12 : 0);
    const t = Date.UTC(+y, mo - 1, +d, h, +(c[2] || 0), +(c[3] || 0));
    const check = new Date(t);
    return check.getUTCMonth() === mo - 1 && check.getUTCDate() === +d ? t : null;
  }

  // A number above 12 in any date shows which part is the day.
  function dateOrder(dates) {
    let dmy = false, mdy = false, seen = false;
    for (const s of dates) {
      const m = /^\s*(\d{1,2})[-/.](\d{1,2})[-/.]\d{4}/.exec(s || '');
      if (!m) continue;
      seen = true;
      if (+m[1] > 12) dmy = true;
      if (+m[2] > 12) mdy = true;
    }
    if (!seen) return null;
    return dmy === mdy ? 'unclear' : dmy ? 'dmy' : 'mdy';
  }

  const REQUIRED = ['Date', 'Distance', 'Time'];

  function parseGarmin(text) {
    const rows = parseCsv(text);
    const header = (rows.shift() || []).map((h) => h.trim());
    const col = {};
    header.forEach((h, i) => { col[h.toLowerCase()] = i; });
    const missing = REQUIRED.filter((name) => !(name.toLowerCase() in col));
    if (missing.length) {
      throw new Error('This does not look like a Garmin runs file or a plan. It is missing: ' + missing.join(', ') +
        '. In Garmin Connect, set to English, export the CSV from the Activities page. Save a spreadsheet as CSV first.');
    }
    const get = (r, name) => (name in col ? r[col[name]] : '');
    const runs = [], unreadable = [];
    let otherSports = 0;
    const order = dateOrder(rows.map((r) => get(r, 'date')));
    for (const r of rows) {
      const type = get(r, 'activity type') || 'Running';
      if (!/run/i.test(type)) { otherSports++; continue; }
      const t = parseDate(get(r, 'date'), order === 'unclear' ? null : order);
      const dist = parseNumber(get(r, 'distance'));
      const seconds = parseDuration(get(r, 'time'));
      const bad = t === null ? 'date' : !(dist > 0) ? 'distance' : !seconds ? 'time' : null;
      if (bad) { unreadable.push({ column: bad, value: get(r, bad) || '', unclear: bad === 'date' && order === 'unclear' && dateOrder([get(r, 'date')]) === 'unclear' && !/^\s*(1[3-9]|[2-9]\d)/.test(get(r, 'date')) }); continue; }
      runs.push({
        t, type, title: get(r, 'title') || type, dist, seconds,
        hr: parseNumber(get(r, 'avg hr')),
        cadence: parseNumber(get(r, 'avg run cadence')),
        stride: parseNumber(get(r, 'avg stride length')),
        race: /^race$/i.test(get(r, 'event type')),
      });
    }
    // Only MasRapido's own sync writes the unit. Garmin's file leaves it out.
    const written = rows.length ? get(rows[0], 'distance unit') : '';
    const unit = written === 'km' || written === 'mi' ? written : detectUnit(runs);
    return { runs, otherSports, unreadable, unit };
  }

  // Nobody starts two runs in the same second, and Garmin rounds times differently in different files.
  const keyOf = (run) => new Date(run.t).toISOString().slice(0, 19);

  /* The later copy of a run wins, but keeps its first start time, which race ticks are stored under.
     Spreadsheets drop the seconds from times, so a run at 7:10 is the one at 7:10:23 if as long. */
  function mergeRuns(a, b) {
    const MINUTE = 60000, seen = new Map(), minutes = new Map();
    for (const run of a.concat(b)) {
      const minute = Math.floor(run.t / MINUTE), near = minutes.get(minute) || [];
      const old = seen.get(keyOf(run)) || near.map((key) => seen.get(key)).find((r) =>
        (r.t % MINUTE === 0 || run.t % MINUTE === 0) && Math.abs(r.dist / run.dist - 1) < 0.01);
      const merged = old ? { ...run, t: old.t, race: !!(run.race || old.race) } : run;
      if (!old) minutes.set(minute, near.concat(keyOf(run)));
      seen.set(keyOf(merged), merged);
    }
    return [...seen.values()].sort((x, y) => x.t - y.t);
  }

  // Garmin lists track runs in metres, whatever the unit; read as km they would be impossibly fast.
  const inMetres = (r, factor) => r.dist * factor / r.seconds > 8 && r.dist / r.seconds < 8;

  /* The same runs with their distances in the other unit. */
  function convert(runs, from, to) {
    if (from === to) return runs;
    const factor = from === 'mi' ? MILE : KM;
    return runs.map((r) => (inMetres(r, factor) ? r : { ...r, dist: r.dist * factor / (to === 'mi' ? MILE : KM) }));
  }

  /* The CSV never says whether distances are km or miles. Steps x stride length does:
     stride in metres gives 1000 or 1609 per unit, stride in feet gives 5280 per mile. */
  function detectUnit(runs) {
    const ratios = runs
      .filter((r) => r.stride && r.cadence && r.dist < 200)
      .map((r) => (r.stride * r.cadence * r.seconds) / 60 / r.dist);
    if (ratios.length < 3) return null;
    const ratio = median(ratios);
    const options = [['km', 1000], ['mi', MILE], ['mi', 5280]];
    options.sort((x, y) => Math.abs(Math.log(ratio / x[1])) - Math.abs(Math.log(ratio / y[1])));
    return Math.abs(Math.log(ratio / options[0][1])) < 0.2 ? options[0][0] : null;
  }

  /* Adds metres and speed (m/s), and says which runs suit same-pace comparison. */
  function prepare(runs, unit) {
    const factor = unit === 'mi' ? MILE : KM;
    return runs.map((r) => {
      const metres = inMetres(r, factor) ? r.dist : r.dist * factor;
      const speed = metres / r.seconds;
      // Some exports count one foot only.
      const steps = r.cadence && r.cadence < 110 ? r.cadence * 2 : r.cadence;
      const cadence = steps >= 80 && steps <= 300 ? steps : null;    // an impossible number would freeze the chart
      const steady = !/treadmill|trail|virtual|indoor/i.test(r.type) &&
        metres >= SHORTEST && speed > SLOWEST && speed < FASTEST;
      return Object.assign({}, r, {
        key: keyOf(r), metres, speed, cadence, steady,
        hr: r.hr && r.hr >= 80 && r.hr <= 220 ? r.hr : null,
      });
    }).sort((a, b) => a.t - b.t);
  }

  /* ---------- Trends ---------- */

  function median(values) {
    const s = values.slice().sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null;
  }
  const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length;

  function usualSpeed(runs) {
    const steady = runs.filter((r) => r.steady);
    if (!steady.length) return null;
    const last = steady[steady.length - 1].t;
    return median(steady.filter((r) => r.t > last - 365 * DAY).map((r) => r.speed));
  }

  /* How much a value changes per m/s, comparing each run only with runs from
     the same three months, so getting fitter is not mistaken for running faster. */
  function paceSlope(runs, field) {
    let sxy = 0, sxx = 0, n = 0;
    let lo = 0, hi = 0, sx = 0, sy = 0;
    for (const r of runs) {
      while (hi < runs.length && runs[hi].t <= r.t + SLOPE_WINDOW * DAY) { sx += runs[hi].speed; sy += runs[hi][field]; hi++; }
      while (runs[lo].t < r.t - SLOPE_WINDOW * DAY) { sx -= runs[lo].speed; sy -= runs[lo][field]; lo++; }
      const k = hi - lo;
      if (k < 4) continue;
      const dx = r.speed - sx / k;
      sxy += dx * (r[field] - sy / k);
      sxx += dx * dx;
      n++;
    }
    if (n < 10 || sxx / n < 0.0004) return null;   // too few runs, or all at one pace
    return Math.max(0, sxy / sxx);
  }

  /* Each run's heart rate or cadence as it would be at refSpeed. */
  function samePace(runs, field, refSpeed) {
    const usable = runs.filter((r) => r.steady && r[field] && Math.abs(r.speed / refSpeed - 1) <= 0.25);
    const slope = usable.length ? paceSlope(usable, field) : null;
    const points = usable.map((r) => ({ t: r.t, value: r[field] - (slope || 0) * (r.speed - refSpeed), run: r }));
    return { points, slope, trend: rolling(points) };
  }

  function rolling(points) {
    let lo = 0, sum = 0;
    return points.map((p, i) => {
      sum += p.value;
      while (points[lo].t <= p.t - TREND_DAYS * DAY) { sum -= points[lo].value; lo++; }
      const n = i - lo + 1;
      return { t: p.t, value: n >= TREND_MIN_RUNS ? sum / n : null };
    });
  }

  /* How much the 42-day averages drift by themselves, as a variance: what neighbouring blocks of 42 days
     differ by, beyond what their run-to-run scatter explains. Stress, weather or a new watch can move
     heart rate for weeks. Null when there is too little history to tell. */
  function drift(points, end) {
    const blocks = [];
    for (const p of points) {
      const k = Math.floor((end - p.t) / (TREND_DAYS * DAY));
      if (k >= 0) (blocks[k] = blocks[k] || []).push(p.value);
    }
    const known = Array.from(blocks, (v) => {
      if (!v || v.length < 4) return null;
      const m = mean(v);
      return { m, chance: v.reduce((sum, x) => sum + (x - m) * (x - m), 0) / (v.length - 1) / v.length };
    });
    const extra = [];
    known.forEach((b, i) => { const a = known[i - 1]; if (a && b) extra.push((a.m - b.m) ** 2 - a.chance - b.chance); });
    return extra.length < DRIFT_PAIRS ? null : Math.max(0, mean(extra) / 2);
  }

  /* The earliest time of the same season as `end`, so that summer is not compared with winter.
     With less than a year of runs there is none, and this is simply the first. */
  function firstSameSeason(first, end) {
    const years = Math.floor((end - first + 45 * DAY) / YEAR_LONG);
    return years < 1 ? first : end - years * YEAR_LONG;
  }

  /* Trend now against the trend at `from`, or the longest fair comparison when `from` is null; null when either end has too few runs.
     The start is the nearest date with enough runs behind it, or else simply the nearest.
     `thin` is true when either end still has too few runs to trust. `clear` is true only
     when neither is thin, both are from the same season, the change is at least `least`, and it is
     bigger than run-to-run scatter and the runner's own drift would often produce by chance. */
  function change(series, from, least) {
    const { points, trend } = series;
    const ok = trend.filter((p) => p.value !== null);
    if (ok.length < 2) return null;
    const end = ok[ok.length - 1];
    if (from === null) from = firstSameSeason(ok[0].t, end.t);
    const window = (p) => points.filter((q) => q.t > p.t - TREND_DAYS * DAY && q.t <= p.t).map((q) => q.value);
    const near = ok.filter((p) => Math.abs(p.t - from) <= 45 * DAY && end.t - p.t >= 60 * DAY)
      .sort((p, q) => Math.abs(p.t - from) - Math.abs(q.t - from));
    if (!near.length) return null;
    const start = near.find((p) => window(p).length >= CLEAR_RUNS) || near[0];
    const a = window(start), b = window(end);
    const squares = (v) => { const m = mean(v); return v.reduce((sum, x) => sum + (x - m) * (x - m), 0); };
    const variance = (squares(a) + squares(b)) / (a.length + b.length - 2);
    const wander = drift(points, end.t);
    const doubt = CLEAR * Math.sqrt(variance * (1 / a.length + 1 / b.length) + 2 * (wander || 0));
    const delta = end.value - start.value;
    const thin = Math.min(a.length, b.length) < CLEAR_RUNS;
    const apart = ((end.t - start.t) % YEAR_LONG) / DAY, sameSeason = Math.min(apart, YEAR_LONG / DAY - apart) <= SEASON_DAYS;
    return { start, end, delta, doubt, thin, sameSeason, clear: !thin && sameSeason && wander !== null && Math.abs(delta) >= Math.max(least || 0, doubt) };
  }

  /* Days of the longest break that ended within the 42 days averaged at `t`, or null.
     Pass every run, so that treadmill or trail running does not look like a break. */
  function breakBefore(runs, t) {
    let longest = 0;
    for (let i = 1; i < runs.length; i++) {
      if (runs[i].t > t - TREND_DAYS * DAY && runs[i].t <= t) longest = Math.max(longest, runs[i].t - runs[i - 1].t);
    }
    return longest >= BREAK_DAYS * DAY ? Math.floor(longest / DAY) : null;
  }

  /* ---------- One run against the runner's own history ---------- */

  const HALF_YEAR = 182, YEAR = 365;
  const SIMILAR_MIN = 10;     // fewer similar runs than this say too little about what is usual
  const SIMILAR_PACE = 0.10;  // heart rate and cadence are compared with runs within 10% of this pace
  const ONE_PACE = 0.05;      // closer still when the effect of pace could not be measured
  const SIMILAR_DISTANCE = 0.75;
  const USUAL = 1.5;          // spreads from the middle that still count as usual
  const LEAST = { hr: 3, cadence: 2, pace: 0.02 };   // never call less than this unusual; pace is a share

  const surface = (r) => (/treadmill|virtual|indoor/i.test(r.type) ? 'treadmill' : /trail/i.test(r.type) ? 'trail' : 'road');
  const believable = (r) => r.metres >= SHORTEST && r.speed > SLOWEST && r.speed < FASTEST;
  const READ = { pace: (r) => 1 / r.speed, hr: (r) => r.hr, cadence: (r) => r.cadence };

  // One average per run says little about a session of fast and slow parts. Judged by name when there is no plan.
  const looksMixed = (run) => /\bintervals?\b|\brepeats?\b|\bfartlek\b|\b\d+\s*[x\u00d7]\s*\d/.test(plain(run.title));

  /* The middle of `values`, and how far from it is still usual. Medians, so that a few
     bad sensor readings do not widen what counts as usual. */
  function usualRange(values, least) {
    const middle = median(values);
    const spread = 1.4826 * median(values.map((v) => Math.abs(v - middle)));
    const room = Math.max(least, USUAL * (1 + 2 / values.length) * spread);
    return { usual: middle, low: middle - room, high: middle + room };
  }

  /* Compares one run with earlier days only. Two different answers for each measure:
     `averages` are plain 6- and 12-month averages of every run on the same surface;
     `label` compares it with similar runs of the 12 months before: heart rate and cadence at
     this run's pace, pace at about this distance. Pace is in seconds per metre, so 'above' is slower. */
  function rateRun(runs, run, { races = new Set(), mixed = looksMixed } = {}) {
    const day = Math.floor(run.t / DAY) * DAY, ground = surface(run);
    const earlier = runs.filter((r) => r.t < day && surface(r) === ground && believable(r));
    const year = earlier.filter((r) => r.t >= day - YEAR * DAY), half = year.filter((r) => r.t >= day - HALF_YEAR * DAY);
    const plainRuns = year.filter((r) => !races.has(r.key) && !mixed(r));
    const age = earlier.length ? (day - earlier[0].t) / DAY : 0;
    const windows = [];
    if (age >= 150) windows.push({ months: 6, runs: half });
    if (age >= 330) windows.push({ months: 12, runs: year });
    if (!windows.length && earlier.length) windows.push({ months: null, runs: earlier });

    const metrics = {};
    for (const field of ['pace', 'hr', 'cadence']) {
      const read = READ[field], value = read(run);
      if (!value) { metrics[field] = { value: null, averages: [], label: 'missing' }; continue; }
      const m = metrics[field] = { value, averages: windows.map((w) => {
        const has = w.runs.filter(read), sum = (f) => has.reduce((a, r) => a + f(r), 0);
        // Average pace is all the time over all the distance.
        return { months: w.months, n: has.length, value: has.length < 3 ? null : field === 'pace' ? sum((r) => r.seconds) / sum((r) => r.metres) : mean(has.map(read)) };
      }) };
      m.why = ground === 'trail' ? 'trail' : !believable(run) ? 'short' : races.has(run.key) ? (field === 'pace' ? 'race' : null) : mixed(run) ? 'mixed' : null;
      if (m.why) { m.label = 'unrated'; continue; }
      let points;
      if (field === 'pace') {
        points = plainRuns.filter((r) => r.metres >= run.metres * SIMILAR_DISTANCE && r.metres <= run.metres / SIMILAR_DISTANCE)
          .map((r) => ({ t: r.t, value: read(r), run: r }));
      } else {
        const off = (r) => Math.abs(r.speed / run.speed - 1);
        const near = plainRuns.filter((r) => r[field] && off(r) <= 0.25);
        const slope = near.length ? paceSlope(near, field) : null;
        points = near.filter((r) => off(r) <= (slope === null ? ONE_PACE : SIMILAR_PACE))
          .map((r) => ({ t: r.t, value: r[field] - (slope || 0) * (r.speed - run.speed), run: r }));
      }
      m.points = points;
      if (points.length < SIMILAR_MIN) { m.label = 'few'; continue; }
      Object.assign(m, usualRange(points.map((p) => p.value), field === 'pace' ? LEAST.pace * value : LEAST[field]));
      m.label = value > m.high ? 'above' : value < m.low ? 'below' : 'usual';
    }
    return {
      metrics, since: earlier.length ? earlier[0].t : null, runs: earlier.length,
      afterBreak: breakBefore(runs, run.t),
      // Some watches count steps as heartbeats.
      sensor: metrics.hr.label === 'above' && !!run.cadence && Math.abs(run.hr - run.cadence) <= 3,
      similar: earlier.filter((r) => r.metres >= run.metres * SIMILAR_DISTANCE && r.metres <= run.metres / SIMILAR_DISTANCE &&
        Math.abs(r.speed / run.speed - 1) <= SIMILAR_PACE).slice(-5).reverse(),
    };
  }

  function monthly(runs, from, to) {
    const out = [];
    const d = new Date(from);
    let y = d.getUTCFullYear(), m = d.getUTCMonth();
    while (Date.UTC(y, m, 1) <= to) {
      out.push({ t: Date.UTC(y, m, 1), end: Date.UTC(y, m + 1, 1), metres: 0, runs: 0 });
      if (++m > 11) { m = 0; y++; }
    }
    let i = 0;
    for (const r of runs) {
      if (!out.length || r.t < out[0].t) continue;
      while (i < out.length && r.t >= out[i].end) i++;
      if (i === out.length) break;
      out[i].metres += r.metres;
      out[i].runs++;
    }
    return out;
  }

  /* ---------- Races ---------- */

  // Riegel's formula: a time at one distance, carried to another.
  const riegel = (seconds, from, to) => seconds * Math.pow(to / from, RIEGEL);

  /* The best recent run long enough to say something about `metres`, judged by the time it implies there.
     `alone` marks one far ahead of all the others: a real race, or a mistake in the recording. */
  function predict(runs, metres, before) {
    let best = null, next = Infinity;
    for (const r of runs) {
      if (!r.steady || r.metres < 3000 || r.metres * STRETCH < metres || r.t >= before || r.t < before - PREDICT_DAYS * DAY) continue;
      const seconds = riegel(r.seconds, r.metres, metres);
      if (!best || seconds < best.seconds) { next = best ? best.seconds : next; best = { seconds, from: r }; }
      else next = Math.min(next, seconds);
    }
    return best && { ...best, alone: next < Infinity && next / best.seconds > ALONE };
  }

  /* Predicts each marked race using only runs from earlier days. */
  function scoreRaces(runs, raceKeys) {
    return runs.filter((r) => raceKeys.has(r.key)).map((race) => {
      const day = Math.floor(race.t / DAY) * DAY;
      const p = predict(runs, race.metres, day);
      return { race, predicted: p && p.seconds, from: p && p.from, error: p ? race.seconds / p.seconds - 1 : null };
    });
  }

  /* From the most optimistic to the most pessimistic past miss, in races of similar length to `metres`;
     needs three of them. Misses at 5 km say nothing about a marathon. */
  function errorRange(scores, metres) {
    const similar = (s) => Math.max(s.race.metres / metres, metres / s.race.metres) <= STRETCH;
    const errors = scores.filter((s) => s.error !== null && similar(s)).map((s) => s.error);
    if (errors.length < 3) return null;
    return { low: Math.min(0, ...errors), high: Math.max(0, ...errors), races: errors.length };
  }

  /* ---------- Finding runs ---------- */

  const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  // A guess from the name, only ever used to suggest. "Race pace" and "marathon training" are not races.
  const NOT_RACE = '(?!\\s*(?:pace|training|prep|plan|block|week))';
  const RACE_NAME = new RegExp('\\brace\\b' + NOT_RACE + '|\\bparkrun\\b|marat(?:h)?on\\b' + NOT_RACE);
  const looksLikeRace = (run) => RACE_NAME.test(plain(run.title));

  /* True when every word typed is in the text, in any order, ignoring case and accents. */
  function matches(text, query) {
    text = plain(text);
    return plain(query).split(/\s+/).every((word) => text.includes(word));
  }

  const api = {
    DAY, KM, MILE, PREDICT_DAYS, SIMILAR_MIN, parseCsv, parseNumber, parseDate, dateOrder, parseGarmin,
    mergeRuns, convert, keyOf, detectUnit, prepare, usualSpeed, samePace, change, breakBefore, monthly,
    riegel, predict, scoreRaces, errorRange, looksLikeRace, looksMixed, matches, rateRun,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Analysis = api;
})(typeof self !== 'undefined' ? self : this);
