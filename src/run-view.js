/* The screen for one run: how it compares with the runner's own averages, and with their similar runs.
   Text from files goes in with textContent. */
(function (root) {
  'use strict';
  const A = Analysis, DAY = A.DAY;
  const $ = (id) => document.getElementById(id);
  const link = (run) => '#run/' + run.key;
  const keyIn = (hash) => (/^#run\/(.+)$/.exec(hash) || [])[1] || null;

  const MEASURES = {
    pace: { name: 'Pace', among: 'for this distance', above: 'Slower than usual', below: 'Faster than usual' },
    hr: { name: 'Heart rate', unit: 'bpm', among: 'at this pace', above: 'Higher than usual', below: 'Lower than usual', none: 'No heart rate was recorded for this run.' },
    cadence: { name: 'Cadence', unit: 'steps/min', among: 'at this pace', above: 'Higher than usual', below: 'Lower than usual', none: 'No cadence was recorded for this run.' },
  };
  const WHY = {
    race: 'Races are not rated for pace. Progress shows this one against its prediction, once it is ticked.',
    mixed: 'This run mixed fast and slow parts, so its averages are shown but not rated.',
    trail: 'Hills change pace and heart rate, so trail runs are shown but not rated.',
    short: 'Very short or very slow runs are shown but not rated.',
  };

  function el(tag, className, text, parent) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }

  // Interval sessions come from the plan when there is one, and otherwise from the run's name.
  function rate(run, { runs, races }) {
    const planned = PlanView.matched();
    return A.rateRun(runs, run, { races, mixed: (r) => (planned.get(r.key) || {}).type === 'interval' || A.looksMixed(r) });
  }

  const list = (words) => (words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1]);
  const capital = (s) => s[0].toUpperCase() + s.slice(1);

  /* One or two plain sentences, with whatever was unusual first. */
  function summary(result) {
    const { metrics } = result, said = [], usual = [], few = [];
    for (const k in MEASURES) {
      const name = MEASURES[k].name.toLowerCase(), label = metrics[k].label;
      if (label === 'usual') usual.push(name);
      else if (label === 'few') few.push(name);
      else if (MEASURES[k][label]) said.push(MEASURES[k].name + ' was ' + MEASURES[k][label].toLowerCase() + ' ' + MEASURES[k].among + '.');
    }
    if (usual.length) said.push(capital(list(usual)) + (usual.length === 1 ? ' was' : ' were') + (usual.length === 3 ? ' all' : '') + ' about usual.');
    if (said.length && few.length) said.push('There are too few similar runs to judge ' + list(few) + '.');
    if (said.length) return said.join(' ');
    if (!result.runs) return 'There are no earlier runs of this kind to compare it with.';
    if (few.length) return 'There are not enough similar runs yet to say what is usual.';
    return WHY[metrics.pace.why] || '';
  }

  function drawMeasure(box, key, result, run, f) {
    const about = MEASURES[key], m = result.metrics[key], pace = key === 'pace';
    // Whole beats, steps and seconds, so that the numbers on screen add up.
    const units = pace ? f.unitMetres() : 1, number = (v) => (pace ? f.mmss(v) : String(Math.round(v)));
    const unit = pace ? '/' + f.unit() : ' ' + about.unit;
    const panel = el('section', 'measure', undefined, box);
    el('h2', '', about.name, panel);
    if (m.label === 'missing') { el('p', 'quiet', about.none, panel); return; }
    const value = Math.round(m.value * units);
    const reading = el('p', 'reading', undefined, panel), strong = el('strong', '', number(value), reading);
    el('small', '', unit, strong);
    if (m.usual) {
      el('b', '', m.label === 'usual' ? 'About usual' : about[m.label], reading);
      reading.append(' ' + about.among + ', where ' + number(pace ? m.low * units : Math.ceil(m.low)) + ' to ' + number(pace ? m.high * units : Math.floor(m.high)) + ' is usual');
    } else {
      reading.append(m.label === 'few' ? (m.points.length ? 'Only ' + m.points.length + ' similar ' + (m.points.length === 1 ? 'run' : 'runs') : 'No similar runs') + ' in the 12 months before. A rating needs ' + A.SIMILAR_MIN + '.' : WHY[m.why]);
    }
    const averages = el('dl', 'averages', undefined, panel);
    for (const w of m.averages) {
      const row = el('div', '', undefined, averages);
      el('dt', '', w.months ? w.months + '-month average, all runs' : 'Average so far, all runs', row);
      if (w.value === null) { el('dd', 'quiet', 'too few runs', row); continue; }
      const average = Math.round(w.value * units), gap = value - average;
      const dd = el('dd', '', number(average) + unit, row);
      el('span', '', !gap ? 'the same' : pace ? f.mmss(Math.abs(gap)) + (gap < 0 ? ' faster' : ' slower') : Math.abs(gap) + (gap > 0 ? ' above' : ' below'), dd);
    }
    if (!m.usual) return;
    // Faster is drawn higher, so pace is turned upside down.
    const at = (v) => (pace ? -v * units : v), sorted = [at(m.low), at(m.high)].sort((a, b) => a - b);
    Charts.usualChart(el('div', 'chart', undefined, panel), {
      points: m.points.map((p) => ({ ...p, value: at(p.value) })), now: { t: run.t, value: at(m.value) }, low: sorted[0], high: sorted[1],
      label: about.name + ' of this run beside ' + m.points.length + ' similar runs from the 12 months before',
      tick: (v) => (pace ? f.mmss(-v) : String(v)),
      tip: (p) => [pace ? f.pace(p.run.speed) : Math.round(p.value) + ' ' + about.unit + ' at this pace',
        ...(pace ? [] : [p.run[key] + ' ' + about.unit + ' recorded at ' + f.pace(p.run.speed)]), p.run.title, f.date(p.t) + ', ' + f.distance(p.run.metres)],
    });
  }

  function draw(key, state) {
    const { runs, format: f } = state, run = runs.find((r) => r.key === key), box = $('run');
    box.replaceChildren();
    if (!run) { el('p', 'empty', 'This run is not here any more.', box); return; }
    const result = rate(run, state), planned = PlanView.matched().get(run.key);
    const head = el('section', 'run-head', undefined, box);
    el('p', 'quiet', f.date(run.t), head);
    const title = el('h2', 'run-title', run.title, head);
    title.tabIndex = -1;
    el('p', 'quiet', f.distance(run.metres) + ' in ' + f.time(run.seconds), head);
    el('p', 'run-summary', summary(result), head);
    if (planned) {
      const row = el('div', 'run-plan', undefined, head);
      el('p', 'quiet', PlanView.describe(planned, run), row);
      if (PlanView.hasPlan()) {
        const b = el('button', 'button', 'Change the plan', row);
        b.type = 'button';
        b.addEventListener('click', () => PlanView.edit(planned));
      }
    }
    if (result.sensor) el('p', 'quiet', 'Heart rate and cadence are almost the same number. Some watches count steps as heartbeats, so check this reading.', head);
    if (result.afterBreak) el('p', 'quiet', 'This run came soon after ' + result.afterBreak + ' days without running, so it may not match your usual level.', head);

    const measures = el('div', 'measures', undefined, box);
    for (const k in MEASURES) drawMeasure(measures, k, result, run, f);

    const months = result.metrics.pace.averages.map((w) => w.months), notes = el('section', 'run-notes', undefined, box);
    if (result.similar.length) {
      el('h2', '', 'Similar runs before this one', notes);
      const wrap = el('div', 'scroll', undefined, notes);
      f.table(wrap, [{ name: 'Run', className: 'title' }, 'Pace', 'Heart rate', 'Cadence'], [run, ...result.similar].map((r) =>
        [r === run ? ['This run', f.date(r.t) + ', ' + f.distance(r.metres)] : f.runLink(r, [f.date(r.t) + ', ' + f.distance(r.metres)]), f.pace(r.speed), r.hr || '\u2013', r.cadence || '\u2013']));
    }
    if (result.runs) {
      if (!months.includes(12)) el('p', 'quiet', 'Your earlier runs of this kind start on ' + f.date(result.since) + ', so there is no ' + (months.includes(6) ? '12-month average' : '6- or 12-month average') + ' yet.', notes);
      el('p', 'quiet', '\u201cUsual\u201d compares only similar runs, and heat, hills or tiredness can move any one of them, so a single run says little by itself.', notes);
    }
  }

  /* The latest run, in one line on the first screen. */
  function drawLatest(state) {
    const run = state.runs[state.runs.length - 1], box = $('latest'), f = state.format;
    box.hidden = state.demo && PlanView.hasPlan();        // never made-up runs beside a real plan
    if (box.hidden) return;
    box.href = link(run);
    box.replaceChildren();
    el('span', 'quiet', 'Latest run, ' + f.date(run.t), box);
    el('strong', '', run.title + ', ' + f.distance(run.metres), box);
    el('span', '', summary(rate(run, state)), box);
  }

  root.RunView = { draw, drawLatest, link, keyIn };
})(self);
