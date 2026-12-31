/* Page logic: keeps the runs, recalculates, and draws. */
(function () {
  'use strict';
  const A = Analysis, C = Charts, DAY = A.DAY;
  const $ = (id) => document.getElementById(id);
  const STORE = 'running-performance-v1';

  let state = { runs: [], unit: 'km', races: [], demo: true };
  let shown = 20;
  let current = [];            // prepared runs, as last drawn
  let onlyLikely = false;      // the list shows only runs whose name suggests a race
  let paceChoice = null;       // seconds per km or mile; null means the runner's usual pace

  /* ---------- Storage: this browser only ---------- */
  function save() {
    if (state.demo) return true;
    try { localStorage.setItem(STORE, JSON.stringify(state)); return true; } catch (e) { return false; }
  }
  function restore() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE));
      if (s && Array.isArray(s.runs) && s.runs.length) {
        // Version 0.1.0 also put the run's length after a bar in each race key.
        s.races = s.races.map((k) => k.split('|')[0]);
        // It also kept one mark for all runs when a file did not say its unit.
        if (s.unsure) s.runs = s.runs.map((r) => ({ ...r, unsure: true }));
        delete s.unsure;
        state = s;
        return;
      }
    } catch (e) { /* no saved runs, or storage is blocked */ }
    loadDemo();
  }
  function loadDemo() {
    const { runs } = A.parseGarmin(Demo.demoCsv(Math.floor(Date.now() / DAY) * DAY));
    state = { runs, unit: 'km', demo: true, races: runs.filter((r) => / race$/.test(r.title)).map(A.keyOf) };
  }

  /* ---------- Formatting ---------- */
  const unitMetres = () => (state.unit === 'mi' ? A.MILE : A.KM);
  const mmss = (s) => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const time = (s) => { s = Math.round(s); return s < 3600 ? mmss(s) : Math.floor(s / 3600) + ':' + mmss(s % 3600).padStart(5, '0'); };
  const pace = (speed) => mmss(unitMetres() / speed) + '/' + state.unit;
  const distance = (m, digits = 1) => (m / unitMetres()).toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' ' + state.unit;
  const date = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

  function table(box, head, rows) {
    const t = document.createElement('table'), h = t.createTHead().insertRow(), body = t.createTBody();
    head = head.map((c) => (typeof c === 'string' ? { name: c } : c));
    for (const c of head) {
      const th = document.createElement('th');
      th.scope = 'col'; th.textContent = c.name; th.className = c.className || '';
      h.appendChild(th);
    }
    for (const row of rows) {
      const tr = body.insertRow();
      row.forEach((cell, i) => {
        const td = tr.insertCell();
        td.className = head[i].className || '';
        if (cell instanceof Node) { td.appendChild(cell); return; }
        // Lines after the first are details; one marked `phone` stands in for a column hidden there.
        const [main, ...details] = Array.isArray(cell) ? cell : [cell];
        td.append(main);
        for (const d of details) {
          if (!d) continue;
          const s = document.createElement('small');
          s.textContent = d.phone || d;
          if (d.phone) s.className = 'phone';
          td.appendChild(s);
        }
      });
    }
    box.replaceChildren(t);
  }

  // A run's name that opens its own screen, with the details under it.
  function runLink(r, details) {
    const a = document.createElement('a');
    a.href = RunView.link(r); a.className = 'open';
    const name = document.createElement('span');
    name.textContent = r.title;
    a.appendChild(name);
    for (const d of details) {
      const s = document.createElement('small');
      s.textContent = d.phone || d;
      if (d.phone) s.className = 'phone';
      a.appendChild(s);
    }
    return a;
  }
  const format = { unitMetres, unit: () => state.unit, mmss, time, pace, distance, date, table, runLink };

  /* `change` is set in large type too, so pass it only when it is clear. */
  function reading(id, main, rest, change) {
    const strong = document.createElement('strong'), unit = document.createElement('small');
    const [number, ...words] = main.split(' ');
    unit.textContent = ' ' + words.join(' ');
    strong.append(number, unit);
    const big = document.createElement('b');
    big.textContent = change || '';
    $(id).replaceChildren(strong, ...(change ? [big, ' '] : []), rest || '');
  }

  /* ---------- Drawing ---------- */
  function render(gently) {
    if (!state.runs.length) return;            // still starting
    const runs = A.prepare(state.runs, state.unit);
    current = runs;
    const races = new Set(state.races);
    const last = runs[runs.length - 1].t, first = runs[0].t;
    PlanView.update({ runs, unit: state.unit, demo: state.demo }, gently === true);
    $('clear').hidden = state.demo || Home.on();     // they would come straight back from the computer
    $('unit').value = state.unit;
    // The unit sits with the rarely used buttons, unless the file left it open.
    const unsure = state.runs.some((r) => r.unsure), place = $(unsure ? 'files' : 'manage');
    $('unit-text').textContent = unsure ? 'Distances in my file' : 'Show distances in';
    if ($('unit-label').parentNode !== place) place.append($('unit-label'));
    $('example').hidden = !state.demo;
    $('example-load').hidden = !$('view-runs').hidden;
    $('example-text').textContent = PlanView.hasPlan() ? 'The runs here are made up.' : 'This is a made-up example.';
    reading('runs-reading', runs.length.toLocaleString('en-GB') + ' ' + (runs.length === 1 ? 'run' : 'runs'), distance(runs.reduce((a, r) => a + r.metres, 0), 0) + ' since ' + C.monthName(first, true));
    drawRuns(runs, races);
    drawRaces(runs, races, last);
    const all = { runs, races, demo: state.demo, format };
    RunView.drawLatest(all);
    const open = RunView.keyIn(location.hash);
    if (open) RunView.draw(open, all);
    if ($('view-progress').hidden) return;     // charts need their real width, so they are drawn when shown
    const days = $('period').value;
    const from = days === 'all' ? first : Math.max(first, last - days * DAY);
    const span = (c) => days === 'all' ? 'since ' + C.monthName(c.start.t, true) : days === '730' ? 'vs two years ago' : 'vs a year ago';

    const usual = A.usualSpeed(runs), ref = drawPaces(usual);
    const compareFrom = days === 'all' ? null : last - days * DAY;
    const detail = (p) => [p.run.title, date(p.t) + ', ' + distance(p.run.metres) + ' at ' + pace(p.run.speed)];
    const signed = (v) => (v > 0 ? '+' : v < 0 ? '\u2212' : '') + Math.abs(v).toFixed(1);
    const by = (c) => signed(+c.delta.toFixed(1));

    /* One same-pace trend: the reading, the chart and what was taken out. Returns the change, or null. */
    function drawTrend(field, name, unit, least, height) {
      const series = A.samePace(runs, field, ref), c = A.change(series, compareFrom, least);
      const now = series.trend.filter((p) => p.value !== null).pop();
      const heat = c && !c.clear && !c.sameSeason && field === 'hr' && Math.abs(c.delta) >= least;
      if (now) {
        reading(field + '-reading', now.value.toFixed(0) + ' ' + unit, ...(!c ? ['no earlier runs to compare with'] : c.clear ? [unit + ' ' + span(c), by(c)]
          : [by(c) + ' ' + unit + ' ' + span(c) + (heat ? ', but at a different time of year, so heat may explain it' : ', no clear change')]));
      } else $(field + '-reading').textContent = '';
      C.trendChart($(field), { ...series, from, to: last, format: (v) => v.toFixed(1), color: 'var(--mark)', height, tick: String, label: name + ' at the same pace over time' + (now ? ': ' + $(field + '-reading').textContent : ''),
        tip: (p, l) => [Math.round(p.value) + ' ' + unit + ' at the same pace', p.run[field] + ' ' + unit + ' recorded', ...(l.value ? ['Average ' + l.value.toFixed(1)] : []), ...detail(p)],
        empty: 'Not enough runs with ' + name.toLowerCase() + (paceChoice ? ' at this pace. Try your usual pace.' : now && days !== 'all' ? ' in this period. Try a longer one.' : ' to show a trend.') });
      // Difference between the chosen pace and one 10 seconds quicker, in the runner's own unit.
      const quicker = unitMetres() / (unitMetres() / ref - 10) - ref;
      $(field + '-note').textContent = !now ? '' : series.slope === null ? 'Your runs are too few or too alike in pace to adjust, so these are the recorded values.'
        : 'Running 10 seconds per ' + (state.unit === 'mi' ? 'mile' : 'km') + ' faster adds about ' + (series.slope * quicker).toFixed(1) + ' ' + unit + ' for you' + (field === 'hr' ? ', which is taken out here.' : '.');
      return c;
    }
    const trends = !!usual && ['hr', 'cadence'].some((field) => A.samePace(runs, field, usual).trend.some((p) => p.value !== null));
    $('too-few').hidden = trends;
    $('lead').hidden = $('on-cadence').hidden = !trends;
    if (trends) {
      const c = drawTrend('hr', 'Heart rate', 'bpm', 2, window.innerWidth > 760 ? 320 : 220);
      if ($('hr-note').textContent) $('hr-note').textContent += ' Dots are runs, the line is their 42-day average.' + breakNote(runs, c);
      // The rule is cautious on purpose, so its silence must not read as a verdict.
      $('hr-unclear').hidden = !$('hr-reading').textContent.includes('no clear change');
      drawTrend('cadence', 'Cadence', 'steps/min', 1);
    }

    const months = A.monthly(runs, from, last);
    const inPeriod = runs.filter((r) => r.t >= from);
    reading('month-reading', distance(inPeriod.reduce((a, r) => a + r.metres, 0), 0), 'in ' + plural(inPeriod.length, 'run'));
    C.barChart($('month'), { color: 'var(--mark)', label: 'Distance per month', tick: String, empty: 'No runs in this period.',
      bars: months.map((m) => ({ ...m, value: m.metres / unitMetres() })),
      tip: (b) => [distance(b.metres, 0), C.monthName(b.t, true) + ', ' + plural(b.runs, 'run')] });

  }

  function drawPaces(usual) {
    const select = $('pace');
    select.replaceChildren();
    if (!usual) return null;
    const usualSec = Math.round(unitMetres() / usual / 5) * 5;
    const chosen = paceChoice || usualSec;
    const options = new Set([chosen]);
    for (let k = -6; k <= 6; k++) options.add(usualSec + k * 10);
    for (const s of [...options].sort((a, b) => a - b)) {
      const o = document.createElement('option');
      o.value = s;
      o.textContent = mmss(s) + '/' + state.unit + (s === usualSec ? ' (usual)' : '');
      o.selected = s === chosen;
      select.appendChild(o);
    }
    return unitMetres() / chosen;
  }

  // A comparison with, or during, a comeback says less about fitness than it seems to.
  function breakNote(runs, h) {
    const before = h && A.breakBefore(runs, h.start.t), lately = h && A.breakBefore(runs, h.end.t);
    return lately ? ' Your latest runs came soon after ' + lately + ' days without running, so this may not be your usual level.'
      : before ? ' The earlier runs came soon after ' + before + ' days without running, so ' +
        (h.delta < 0 ? 'part of the change may be getting back into shape.' : 'they may not show your usual level then.') : '';
  }

  const RACES = [['5 km', 5000], ['10 km', 10000], ['Half marathon', 21097.5], ['Marathon', 42195]];

  function drawRaces(runs, races, last) {
    const scores = A.scoreRaces(runs, races);
    let ranges = false;
    const rows = RACES.map(([name, metres]) => {
      const p = A.predict(runs, metres, last + 1);
      if (!p) return [[name, 'needs a longer recent run'], '\u2013', '\u2013'];
      const range = A.errorRange(scores, metres);
      if (range) ranges = true;
      return [[name, 'from ' + p.from.title + ', ' + date(p.from.t), p.alone && !races.has(p.from.key) ? 'much faster than your other runs, so check that it is right' : ''], time(p.seconds),
        range ? time(p.seconds * (1 + range.low)) + ' to ' + time(p.seconds * (1 + range.high)) : 'needs 3 similar races'];
    });
    const none = !A.predict(runs, 5000, last + 1);
    if (none) $('predictions').replaceChildren();
    else table($('predictions'), [{ name: 'Distance', className: 'title' }, 'Time', 'Range'], rows);
    $('predict-note').textContent = none ? 'Predictions need an outdoor run of at least 3 km in the last ' + A.PREDICT_DAYS + ' days.' : 'From your best run of the last ' + A.PREDICT_DAYS + ' days, as of ' + date(last) + '. If you have not run hard lately, expect to beat these.';
    const list = scores.slice().reverse();
    $('score-note').textContent = !list.length ? 'Tick your races on the Runs screen. Each one is then predicted using only the runs before it.'
      : 'Each race predicted using only the runs before it. ' + (ranges ? 'These misses set the ranges, which are not a promise.'
        : 'A range needs three ticked races of similar length.');
    if (list.length) {
      table($('scores'), [{ name: 'Race', className: 'title' }, 'Predicted', 'Result'], list.map((s) => [
        [s.race.title, date(s.race.t) + ', ' + distance(s.race.metres)],
        s.predicted ? time(s.predicted) : 'no long enough run before it',
        [time(s.race.seconds), s.predicted ? (Math.abs(s.error) * 100).toFixed(1) + '% ' + (s.error > 0 ? 'slower' : 'faster') : '']]));
    } else $('scores').replaceChildren();
  }

  function drawRuns(runs, races) {
    const query = $('find').value.trim();
    const list = runs.filter((r) => (!onlyLikely || A.looksLikeRace(r)) && (!query || A.matches(searchText(r), query))).reverse();
    drawLikely(runs, races);
    $('found').textContent = query || onlyLikely ? plural(list.length, 'run') + ' found' : '';
    $('more').hidden = shown >= list.length;
    if (!list.length) {
      const p = document.createElement('p');
      p.className = 'empty';
      p.textContent = 'No runs match. Try part of the name, a month such as \u201cMay 2025\u201d, or a distance.';
      $('runs').replaceChildren(p);
      return;
    }
    table($('runs'), [{ name: 'Run', className: 'title' }, { name: 'Race', className: 'tick' }, 'Distance', { name: 'Time', className: 'wide' }, 'Pace', { name: 'Heart rate', className: 'wide' }, { name: 'Cadence', className: 'wide' }], list.slice(0, shown).map((r) => {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = races.has(r.key);
      const label = document.createElement('label');
      label.appendChild(box);
      box.setAttribute('aria-label', r.title + ' on ' + date(r.t) + ' was a race');
      box.addEventListener('change', () => {
        state.races = box.checked ? state.races.concat(r.key) : state.races.filter((k) => k !== r.key);
        if (!save()) say('This browser would not save your races, so they will be lost when you close the page.', true);
        const now = new Set(state.races);
        drawRaces(runs, now, runs[runs.length - 1].t);
        drawLikely(runs, now);
      });
      return [runLink(r, [date(r.t), { phone: (r.hr ? r.hr + ' bpm' : 'no heart rate') + (r.cadence ? ', ' + r.cadence + ' steps/min' : '') }]),
        label, [distance(r.metres), { phone: time(r.seconds) }], time(r.seconds), pace(r.speed), r.hr || '\u2013', r.cadence || '\u2013'];
    }));
  }

  const searchText = (r) => [r.title, date(r.t), distance(r.metres),
    new Date(r.t).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })].join(' ');

  // Suggests, never ticks: a name is only a hint.
  function drawLikely(runs, races) {
    const likely = runs.filter(A.looksLikeRace);
    const left = likely.filter((r) => !races.has(r.key)).length;
    $('likely').hidden = !onlyLikely && !left;
    $('likely-text').textContent = left ? plural(left, 'run') + (left === 1 ? ' has' : ' have') + ' a name that sounds like a race but ' + (left === 1 ? 'is' : 'are') + ' not ticked.'
      : 'Every run with a name that sounds like a race is ticked.';
    $('likely-show').textContent = onlyLikely ? 'Show all runs' : 'Show possible races';
  }

  function resetList() { shown = 20; onlyLikely = false; $('find').value = ''; }

  function say(text, error) {
    $('notice').textContent = text;
    $('notice').classList.toggle('error', !!error);
  }
  function showNotice() {
    const r = $('notice').getBoundingClientRect();
    if (r.top < 0 || r.bottom > window.innerHeight) window.scrollTo(0, 0);
  }

  // Says what could not be read, with the first example from the file.
  function problem(unreadable) {
    const u = unreadable[0];
    return plural(unreadable.length, 'run') + ' could not be read. ' + (u.unclear
      ? 'The date \u201c' + u.value + '\u201d could be day first or month first. Export more runs in one file, so that one date settles it.'
      : 'The ' + u.column + (u.value ? ' \u201c' + u.value + '\u201d is not in a form this page knows.' : ' is empty.'));
  }

  /* ---------- Controls ---------- */
  /* Reads run files and adds what is new to the runs already here. */
  function addRuns(texts) {
    let added = [], unreadable = [], otherSports = 0, unit = state.demo ? null : state.unit, unsure = false;
    for (const text of texts) {
      const parsed = A.parseGarmin(text);
      // All runs are kept in one unit, so a file in the other one is converted.
      if (!unit) unit = parsed.unit;
      if (!parsed.unit && parsed.runs.length) unsure = true;
      added = added.concat(parsed.unit ? A.convert(parsed.runs, parsed.unit, unit) : parsed.runs.map((r) => ({ ...r, unsure: true })));
      unreadable = unreadable.concat(parsed.unreadable);
      otherSports += parsed.otherSports;
    }
    if (!added.length && unreadable.length) throw new Error('Nothing was added: ' + problem(unreadable));
    if (!added.length) throw new Error('There are no runs in this file' + (otherSports ? ', only other activities' : '') + '. In Garmin Connect, open Activities, choose Running, then export the CSV.');
    const before = state.demo ? [] : state.runs;
    const runs = A.mergeRuns(before, added);
    // A race is ticked once, when Garmin first says so, so one unticked here stays that way.
    const already = new Set(before.filter((r) => r.race).map(A.keyOf));
    const marked = runs.filter((r) => r.race && !already.has(A.keyOf(r))).map(A.keyOf);
    state = { runs, unit: unit || 'km', races: [...new Set((state.demo ? [] : state.races).concat(marked))], demo: false };
    return { fresh: runs.length - before.length, marked, unreadable, otherSports, unsure, saved: save() };
  }

  async function load(files) {
    try {
      const texts = await Promise.all(files.map((file) => file.text()));
      const plans = texts.filter(Plan.isPlan), runFiles = texts.filter((text) => !Plan.isPlan(text));
      const planned = plans.length ? PlanView.load(plans[plans.length - 1]) + ' ' : '';
      if (!runFiles.length) { say(planned.trim()); if (location.hash && location.hash !== '#plan') { keep = true; location.hash = 'plan'; } render(); showNotice(); return; }
      const { fresh, marked, unreadable, otherSports, unsure, saved } = addRuns(runFiles);
      paceChoice = null; resetList();
      say(planned + 'Added ' + plural(fresh, 'new run') + ', ' + state.runs.length + ' in total.' +
        (otherSports ? ' Left out ' + otherSports + ' other ' + (otherSports === 1 ? 'activity.' : 'activities.') : '') +
        (unreadable.length ? ' ' + problem(unreadable) : '') +
        (marked.length ? ' ' + plural(marked.length, 'run') + ' marked as a race in Garmin ' + (marked.length === 1 ? 'is' : 'are') + ' ticked on the Runs screen.' : '') +
        (!unsure ? '' : ' Check \u201cDistances in my file\u201d on the Runs screen, since the file does not say.') +
        (saved ? '' : ' This browser would not save them, so you will need to load the file again next time.'));
      render();
    } catch (e) { say(e.message, true); }
    showNotice();
  }

  $('plan-load').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) load(files); });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) load([...e.dataTransfer.files]); });
  // Asks on the button itself: pop-up questions are blocked in some phone and embedded browsers.
  const disarm = () => { delete $('clear').dataset.sure; $('clear').textContent = 'Remove my runs'; };
  $('clear').addEventListener('blur', disarm);
  // Safari does not focus a button that is clicked, so there it never loses the focus either.
  document.addEventListener('pointerdown', (e) => { if (e.target !== $('clear')) disarm(); });
  window.addEventListener('hashchange', disarm);
  $('clear').addEventListener('click', () => {
    if (!$('clear').dataset.sure) {
      $('clear').dataset.sure = 'yes';
      $('clear').textContent = 'Remove all runs and race ticks?';
      return;
    }
    disarm();
    try { localStorage.removeItem(STORE); } catch (e) { /* nothing was stored */ }
    paceChoice = null; resetList();
    loadDemo(); say('Your runs were removed.'); render(); showNotice(); $('notice').focus({ preventScroll: true });
  });
  $('period').addEventListener('change', render);
  $('pace').addEventListener('change', (e) => { paceChoice = Number(e.target.value); render(); });
  $('unit').addEventListener('change', (e) => {
    // Runs from a file that did not say its unit are read again in the chosen one. All others are converted.
    state.runs = state.runs.map((r) => (r.unsure ? r : A.convert([r], state.unit, e.target.value)[0]));
    state.unit = e.target.value; paceChoice = null;
    if (!save()) say('This browser would not save your choice, so it will be lost when you close the page.', true);
    render();
  });
  // Another tab changed the runs. Without this, the next save here would undo it.
  window.addEventListener('storage', (e) => { if (e.key === STORE || e.key === null) { restore(); render(true); } });
  const redrawRuns = () => drawRuns(current, new Set(state.races));
  $('more').addEventListener('click', () => { shown += 50; redrawRuns(); });
  $('find').addEventListener('input', () => { shown = 20; redrawRuns(); });
  $('likely-show').addEventListener('click', () => { onlyLikely = !onlyLikely; shown = 20; $('find').value = ''; redrawRuns(); });
  let width = window.innerWidth;
  window.addEventListener('resize', () => { if (window.innerWidth !== width) { width = window.innerWidth; render(); } });

  let keep = false;            // a message about a file just loaded should survive the move to the plan
  function showView() {
    const view = RunView.keyIn(location.hash) ? 'run' : ['progress', 'runs'].find((v) => location.hash === '#' + v) || 'plan';
    for (const v of ['plan', 'progress', 'runs', 'run']) $('view-' + v).hidden = v !== view;
    $('back').href = from.hash;
    $('back').textContent = '\u2039 ' + (from.hash === '#runs' ? 'All runs' : 'Plan');
    for (const a of document.querySelectorAll('.tabs a')) {
      if (a.hash === (view === 'run' ? from.hash : '#' + view)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    document.title = { plan: 'Plan', progress: 'Progress', runs: 'Runs', run: 'One run' }[view] + ' - MasRapido';
    render();
  }
  // A run goes back to the screen it was opened from, at the same place and with the same link in focus.
  let from = { hash: '#runs', y: 0 };
  window.addEventListener('hashchange', (e) => {
    const old = new URL(e.oldURL).hash, wasRun = RunView.keyIn(old), isRun = RunView.keyIn(location.hash);
    if (!wasRun) from = { hash: old || '#plan', y: window.scrollY };
    if (keep) keep = false; else say('');
    showView();
    const returned = wasRun && (location.hash || '#plan') === from.hash;
    window.scrollTo(0, returned ? from.y : 0);
    const land = isRun ? document.querySelector('.run-title') : returned && [...document.links].find((a) => a.hash === old && a.offsetParent);
    if (land) land.focus({ preventScroll: true });
  });
  PlanView.onChange((text, error, land) => { say(text, error); render(); if (land) { showNotice(); $('notice').focus({ preventScroll: true }); } });

  /* ---------- With MasRapido's own service on this computer ---------- */
  let seen = null, busy = false;      // the sync whose runs are on screen, and whether one is under way
  function drawSync(s, working) {
    const at = s && s.lastSync && new Date(s.lastSync), today = new Date(), yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    const day = at && (at.toDateString() === today.toDateString() ? 'today' : at.toDateString() === yesterday.toDateString() ? 'yesterday'
      : at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }));
    const last = at ? 'Synced ' + day + ' at ' + at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : 'Not synced yet';
    $('sync').hidden = false;
    $('sync-now').disabled = !!working;
    $('sync').classList.toggle('error', !working && !!(!s || s.problem));
    $('sync-text').textContent = working ? 'Getting your runs from Garmin\u2026' : !s ? 'MasRapido is not running on this computer.' : s.problem ? s.problem + '\n' + last + '.' : last;
  }
  // Shows the runs and plan as the computer has them now.
  async function take(s) {
    const news = await PlanView.fromHome();
    if (news) say(news, true);
    if (s.lastSync && s.lastSync !== seen) {
      const csv = await Home.runs(), first = state.demo;
      if (csv) {
        const { fresh } = addRuns([csv]);
        if (!first && fresh && !news) say(plural(fresh, 'new run') + ' from Garmin.');
        seen = s.lastSync;
      }
    }
  }
  async function sync(act) {
    if (busy) return;
    busy = true;
    $('sync-now').disabled = true;
    let s = null;
    try {
      s = await Home.status();
      await take(s);
      render(true);
      drawSync(s, true);
      s = await act();
      await take(s);
      render(true);
    } catch (e) { if (s) say(e.message, true); }
    drawSync(s);
    busy = false;
  }
  $('sync-now').addEventListener('click', () => sync(Home.sync));

  (async () => {
    const home = await Home.find();
    restore();
    if (home) {
      $('files-note').hidden = false;
      $('files-note').textContent = 'New runs arrive from Garmin by themselves. Load a file here for a training plan, or for runs that are not in Garmin.';
      $('sync-now').disabled = true;
      try { const s = await Home.status(); await take(s); drawSync(s, true); } catch (e) { say(e.message, true); }
      document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(Home.refresh); });
    }
    showView();
    if (home) sync(Home.refresh);
  })();
})();
