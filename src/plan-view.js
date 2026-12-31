/* The Plan screen: this week, the month, and changing a planned run. Text from files goes in with textContent. */
(function (root) {
  'use strict';
  const P = Plan, DAY = Analysis.DAY, WEEK = 7 * DAY;
  const STORE = 'masrapido-plan-v1';
  const NAMES = { ...P.TYPES, extra: 'Not planned' };
  const $ = (id) => document.getElementById(id);

  let own = null;              // the runner's plan; null while the example shows
  let example = [];
  let runs = [], unit = 'km', demo = true;
  let week = null, month = null;   // the Monday, and the first of the month, on screen
  let editing = null;          // a planned run, or 'new'
  let ready = () => {};        // tells the page something changed
  let changes = 0;             // counts changes to the plan made here
  let kept = null;             // the plan as the service last had it

  const today = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
  const plan = () => own || (demo ? example : []);

  let told = '';               // the last thing said about rows the service's plan file could not give

  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE));
      own = saved && Array.isArray(saved.items) ? saved.items : null;
    } catch (e) { /* storage is blocked */ }
  }
  restore();
  let read = false;       // whether the service's plan has been read. Until then, saving could replace a plan nobody has seen
  function save() {
    changes++;
    // With MasRapido's own service, the plan lives in a file on the computer instead of in this browser.
    if (Home.on()) {
      const turn = changes, sent = own;
      (read ? Home.savePlan(sent && P.toCsv(sent)) : Promise.reject()).then(() => { kept = sent; }, () => {
        if (turn !== changes) return;          // a later change holds this one too, and answers for both
        // Shows what is really saved, so a lost change does not look kept.
        own = kept; editing = null;
        ready('Your plan could not be saved. Check that MasRapido is running on this computer, then make the change again.', true);
        $('add').focus({ preventScroll: true });
      });
      return true;
    }
    try { own ? localStorage.setItem(STORE, JSON.stringify({ items: own })) : localStorage.removeItem(STORE); return true; } catch (e) { return false; }
  }

  /* ---------- Small helpers ---------- */
  function el(tag, className, text, parent) {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  const perUnit = () => (unit === 'mi' ? Analysis.MILE / 1000 : 1);
  const inUnit = (km) => Math.round(km / perUnit() * 10) / 10;
  const dist = (km) => inUnit(km) + ' ' + unit;
  const show = (t, options) => new Date(t).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });
  const dayMonth = (t) => show(t, { day: 'numeric', month: 'short' });
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const clock = (s) => { s = Math.round(s); const two = (n) => String(n).padStart(2, '0'); return (s >= 3600 ? Math.floor(s / 3600) + ':' + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + two(s % 60); };
  const monthOf = (t) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };
  const addMonths = (t, n) => { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1); };
  // A plan file may say "relaxed" where a time belongs. That is shown as it is.
  const paceOf = (p) => P.paceText(p.pace, perUnit());
  const target = (p) => [p.note, p.maxHr && 'under ' + p.maxHr + ' bpm', paceOf(p) ? 'at ' + paceOf(p) + '/' + unit : p.pace].filter(Boolean).join(', ');

  /* ---------- Drawing ---------- */
  /* `gently` leaves an open form alone, for runs that arrive while someone is typing. */
  function update(next, gently) {
    ({ runs, unit, demo } = next);
    if (demo) { example = Demo.demoPlan(runs, today()); if (own) runs = []; }   // never judge a real plan on made-up runs
    if (!(gently && editing)) draw();
  }

  function draw() {
    const items = plan(), now = today();
    if (week === null) {
      const first = items.length ? P.weekOf(items[0].t) : P.weekOf(now);
      week = Math.max(first, P.weekOf(now));
      if (items.length && week > P.weekOf(items[items.length - 1].t)) week = P.weekOf(items[items.length - 1].t);
      month = monthOf(week + 3 * DAY);
    }
    const matched = P.match(items, runs);
    drawTop(items, now);
    drawWeeks(items, matched, now);
    drawNext(items, matched, now);
    drawWeek(items, matched, now);
    drawMonth(items, matched, now);
  }

  function drawTop(items, now) {
    const race = items.find((p) => p.type === 'race' && p.t >= now);
    const days = race && Math.round((race.t - now) / DAY);
    $('race').replaceChildren();
    if (race) {
      el('span', '', (race.note || 'Race') + (days === 0 ? ' today' : ' on ' + dayMonth(race.t)), $('race'));
      if (days) el('strong', '', (days < 14 ? days + (days === 1 ? ' day' : ' days') : Math.floor(days / 7) + ' weeks') + ' to go', $('race'));
    }
    $('plan-hint-text').textContent = !items.length ? 'You have no plan yet. Load one from a file, or add runs one by one below.'
      : own && demo ? 'Load your runs to see how they compare with this plan.' : '';
    $('plan-hint').hidden = !$('plan-hint-text').textContent;
    $('plan-save').hidden = $('plan-clear').hidden = !own;
  }

  // The question people open this with: what do I run next?
  function drawNext(items, matched, now) {
    const box = $('next'), p = items.find((x) => x.t >= now && !matched.pairs.has(x));
    box.replaceChildren();
    box.hidden = !p;
    if (!p) return;
    const days = Math.round((p.t - now) / DAY);
    box.className = 'next ' + p.type;
    const km = String(inUnit(p.km));
    const far = el('p', 'next-km' + (km.length > 2 ? ' many' : ''), km, box);
    el('small', '', ' ' + unit, far);
    const about = el('div', 'next-about', undefined, box);
    el('p', 'next-day', days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : show(p.t, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', ''), about);
    el('p', 'next-type', P.TYPES[p.type], about);
    if (target(p)) el('p', 'next-aim', target(p), about);
  }

  /* The whole plan by week: what was planned, and what was run. */
  function drawWeeks(items, matched, now) {
    const first = items.length && P.weekOf(items[0].t), last = items.length && P.weekOf(items[items.length - 1].t);
    $('weeks').hidden = last <= first;
    if (last <= first) return;
    $('weeks-title').textContent = unit + ' per week';
    const bars = [];
    for (let w = first; w <= last; w += WEEK) {
      const sum = P.totals(items, matched, w, w + WEEK);
      bars.push({ t: w, planned: inUnit(sum.planned), ran: inUnit(sum.ran), now: w === P.weekOf(now), chosen: w === week, race: items.some((p) => p.type === 'race' && P.weekOf(p.t) === w) });
    }
    Charts.planChart($('weeks-chart'), { bars, height: window.innerWidth > 760 ? 210 : 132,
      label: 'Distance planned and run in each week of the plan. Choose a week to open it',
      tip: (b, i) => ['Week ' + (i + 1) + ', from ' + dayMonth(b.t), b.t > now ? b.planned + ' ' + unit + ' planned' : b.ran + ' of ' + b.planned + ' ' + unit],
      choose: (b) => { week = b.t; editing = null; view('week'); draw(); $('week-title').scrollIntoView({ block: 'nearest' }); } });
  }

  function drawWeek(items, matched, now) {
    const end = week + WEEK, sum = P.totals(items, matched, week, end);
    const first = items.length && P.weekOf(items[0].t), last = items.length && P.weekOf(items[items.length - 1].t);
    const inPlan = items.length && week >= first && week <= last;
    $('week-title').textContent = dayMonth(week) + ' to ' + dayMonth(end - DAY);
    $('week-number').textContent = inPlan ? 'Week ' + ((week - first) / WEEK + 1) + ' of ' + ((last - first) / WEEK + 1) : week === P.weekOf(now) ? 'This week' : '';
    total($('week-total'), sum);
    const box = $('days');
    box.replaceChildren();
    const far = (km, how) => { const s = el('strong', '', String(inUnit(km)), how); el('small', '', ' ' + unit, s); };
    for (let t = week; t < end; t += DAY) {
      const planned = items.filter((p) => p.t === t), extra = matched.extra.filter((r) => P.dayOf(r.t) === t);
      const label = t === now ? 'Today' : show(t, { weekday: 'short' });
      let named = false;
      const name = () => { const text = named ? '' : label; named = true; return text; };
      for (const p of planned) {
        const run = matched.pairs.get(p), verdict = P.judge(p, run, now);
        // A run that was done opens its own screen, and one still to do opens for changes, unless it is only the example.
        const row = el(run ? 'a' : own ? 'button' : 'div', 'day' + (t === now ? ' now' : ''), undefined, box);
        if (run) row.href = RunView.link(run);
        else if (own) {
          row.type = 'button';
          row.setAttribute('aria-expanded', String(editing === p));
          row.addEventListener('click', () => { if (editing === p) { cancel(p); return; } editing = p; draw(); showForm(); });
        }
        row.classList.add('run', p.type, verdict.state);
        el('span', 'when', name(), row);
        const what = el('span', 'what', undefined, row);
        el('span', 'kind', P.TYPES[p.type], what);
        el('span', 'aim', [run && dist(p.km), target(p)].filter(Boolean).join(', '), what);
        const how = el('span', 'how', undefined, row);
        far(run ? run.metres / 1000 : p.km, how);
        if (run) {
          el('span', 'quiet', (p.type === 'race' ? clock(run.seconds) : clock(run.seconds / run.metres * 1000 * perUnit()) + '/' + unit) +
            (P.dayOf(run.t) !== p.t ? ', ran ' + show(run.t, { weekday: 'short' }) : ''), how);
        }
        if (verdict.text) el('span', 'mark ' + verdict.tone, verdict.text, how);
        row.dataset.key = items.indexOf(p);
        if (editing === p) box.appendChild(form(p));
      }
      for (const r of extra) {
        const row = el('a', 'day run extra done', undefined, box);
        row.href = RunView.link(r);
        el('span', 'when', name(), row);
        const what = el('span', 'what', undefined, row);
        el('span', 'kind', NAMES.extra, what);
        el('span', 'aim', r.title, what);
        const how = el('span', 'how', undefined, row);
        far(r.metres / 1000, how);
        el('span', 'quiet', clock(r.seconds / r.metres * 1000 * perUnit()) + '/' + unit, how);
      }
      if (inPlan && !planned.length && !extra.length) {
        const row = el('div', 'day rest', undefined, box);
        el('span', 'when', name(), row);
        el('span', 'what', 'Rest', row);
      }
    }
    if (editing === 'new') box.appendChild(form(null));
    $('add').hidden = editing === 'new';
    const paced = items.some((p) => p.t >= week && p.t < end && (p.type === 'interval' || p.type === 'threshold') && matched.pairs.has(p));
    $('lap-note').textContent = paced ? 'Interval and threshold runs are not checked on pace, because one average per run cannot show each repeat.' : '';
  }

  function total(box, sum, apart) {
    box.replaceChildren();
    el('strong', '', inUnit(sum.ran) + (sum.planned && !apart ? '' : ' ' + unit), box);
    el('span', '', sum.planned && apart ? 'run, ' + dist(sum.planned) + ' planned' : sum.planned ? 'of ' + dist(sum.planned) : sum.ran ? 'run, nothing planned' : 'nothing planned', box);
  }

  function drawTypes(box, sum) {
    box.replaceChildren();
    for (const k of Object.keys(NAMES)) {
      const s = sum.types[k];
      if (!s) continue;
      const row = el('div', 'type', undefined, box);
      el('span', '', NAMES[k][0] + '\u2002' + NAMES[k], row);
      el('span', 'num', s.planned ? inUnit(s.ran) + ' of ' + dist(s.planned) : dist(s.ran), row);
    }
  }

  function drawMonth(items, matched, now) {
    const end = addMonths(month, 1), sum = P.totals(items, matched, month, end);
    $('month-title').textContent = show(month, { month: 'long', year: 'numeric' });
    // Runs from before or after the plan are not held against it.
    const planned = (t) => t >= P.weekOf(items[0].t) && t < P.weekOf(items[items.length - 1].t) + WEEK;
    total($('month-total'), sum, matched.extra.some((r) => r.t >= month && r.t < end && items.length && !planned(r.t)));
    const box = $('calendar');
    box.replaceChildren();
    const head = el('div', 'weekrow head', undefined, box);
    head.setAttribute('aria-hidden', 'true');
    for (const d of ['M', 'T', 'W', 'T', 'F', 'S', 'S', unit]) el('span', '', d, head);
    for (let w = P.weekOf(month); w < end; w += WEEK) {
      const weekSum = P.totals(items, matched, w, w + WEEK);
      const row = el('button', 'weekrow' + (w === week ? ' chosen' : ''), undefined, box);
      row.type = 'button';
      row.setAttribute('aria-label', 'Week of ' + dayMonth(w) + ', ' + (weekSum.planned ? inUnit(weekSum.ran) + ' of ' + dist(weekSum.planned) : dist(weekSum.ran)) + '. Show this week');
      for (let t = w; t < w + WEEK; t += DAY) {
        const p = items.find((x) => x.t === t), extra = matched.extra.find((r) => P.dayOf(r.t) === t);
        const outside = t < month || t >= end ? ' outside' : '';
        const cell = el('span', 'cell' + outside + (t === now ? ' now' : ''), undefined, row);
        el('span', 'date', String(new Date(t).getUTCDate()), cell);
        if (!p && !extra) continue;
        const run = p ? matched.pairs.get(p) : extra, kind = p ? p.type : 'extra';
        const state = p ? P.judge(p, run, now).state : 'done';
        cell.className += ' ' + kind + ' ' + state;
        const km = run ? run.metres / 1000 : p.km;
        el('i', 'type-mark', NAMES[kind][0], cell);
        el('b', '', String(Math.round(km / perUnit())), cell);
      }
      const t = el('span', 'sum', undefined, row);
      el('b', '', String(inUnit(weekSum.ran)), t);
      el('span', '', weekSum.planned ? 'of ' + inUnit(weekSum.planned) : '', t);
      row.addEventListener('click', () => { week = w; editing = null; view('week'); draw(); land($('week-title')); });
    }
    drawTypes($('month-types'), sum);
  }

  /* ---------- Changing the plan ---------- */
  let fields = 0;
  function field(box, label, input, wide) {
    const l = el('label', wide ? 'full' : '', label, box);
    l.appendChild(input);
    input.id = input.id || 'edit-' + (++fields);
    return input;
  }
  const input = (type, value, more) => Object.assign(document.createElement('input'), { type, value: value === null || value === undefined ? '' : value, autocomplete: 'off' }, more);

  // Focus goes to the form, not a field, so a phone does not open its keyboard or date picker.
  function land(on) { on.focus({ preventScroll: true }); on.scrollIntoView({ block: 'nearest' }); }
  const showForm = () => land(document.querySelector('.edit'));
  const back = (key) => land(document.querySelector('.day[data-key="' + key + '"]') || $('add'));
  function cancel(p) { const key = p ? plan().indexOf(p) : -1; editing = null; draw(); back(key); }

  // The plan may have been read again while the form was open, so the run is also known by what it says.
  function without(p) {
    const items = own || [], same = JSON.stringify(p), at = items.includes(p) ? items.indexOf(p) : items.findIndex((x) => JSON.stringify(x) === same);
    return items.filter((x, i) => i !== at);
  }

  function form(p) {
    const f = el('form', 'edit');
    f.noValidate = true;
    f.tabIndex = -1;
    f.setAttribute('aria-label', p ? 'Change this run' : 'Add a run');
    f.addEventListener('keydown', (e) => { if (e.key === 'Escape') cancel(p); });
    const firstFree = () => { for (let t = week; t < week + WEEK; t += DAY) if (t >= today() && !(own || []).some((x) => x.t === t)) return t; return week; };
    const date = field(f, 'Day', input('date', iso(p ? p.t : firstFree()), { id: 'edit-date' }));
    const type = document.createElement('select');
    for (const k in P.TYPES) type.add(new Option(P.TYPES[k], k, false, k === (p ? p.type : 'easy')));
    field(f, 'Type', type);
    const km = field(f, 'Distance (' + unit + ')', input('text', p ? inUnit(p.km) : '', { inputMode: 'decimal' }));
    const hr = field(f, 'Heart rate under (bpm)', input('text', p && p.maxHr, { inputMode: 'numeric' }));
    const oldPace = p ? paceOf(p) || p.pace : '';
    const pace = field(f, 'Pace per ' + (unit === 'mi' ? 'mile' : 'km'), input('text', oldPace, { placeholder: unit === 'mi' ? '7:30' : '4:40' }));
    const note = field(f, 'Details', input('text', p && p.note, { placeholder: '5 \u00d7 800 m' }), true);
    const error = el('p', 'problem', '', f);
    error.setAttribute('role', 'alert');
    const actions = el('div', 'actions', undefined, f);
    const button = (text, className, act) => { const b = el('button', 'button ' + className, text, actions); b.type = 'button'; if (act) b.addEventListener('click', act); return b; };
    button(p ? 'Save' : 'Add run', 'primary').type = 'submit';
    button('Cancel', '', () => cancel(p));
    if (p) button('Delete', '', (e) => {
      if (!e.target.dataset.sure) { e.target.dataset.sure = 'yes'; e.target.textContent = 'Delete this run?'; return; }
      change(without(p));
    });
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const t = Analysis.parseDate(date.value, null), far = Analysis.parseNumber(km.value), beats = Analysis.parseNumber(hr.value);
      const wrong = t === null ? 'Choose a day.' : !(far > 0 && far < 500) ? 'Enter a distance, such as 8.'
        : hr.value.trim() && !(beats >= 80 && beats <= 220) ? 'Enter a heart rate between 80 and 220, or leave it empty.'
        : pace.value.trim() && pace.value !== oldPace && !P.paceSeconds(pace.value) ? 'Enter a pace, such as ' + pace.placeholder + ', or leave it empty.' : '';
      error.textContent = wrong;
      for (const [box, name] of [[date, 'day'], [km, 'distance'], [hr, 'heart rate'], [pace, 'pace']]) box.setAttribute('aria-invalid', String(wrong.includes(name)));
      if (wrong) return;
      // An untouched distance or pace is kept exactly, so miles do not drift with each save.
      const next = { t: P.dayOf(t), type: type.value, km: p && far === inUnit(p.km) ? p.km : far * perUnit(), maxHr: beats,
        pace: p && pace.value === oldPace ? p.pace : P.paceText(pace.value, 1 / perUnit(), 1), note: note.value.trim() };
      week = P.weekOf(next.t);
      change(without(p).concat(next), next);
    });
    return f;
  }

  /* The first run added starts the runner's own plan. The example never becomes part of it. */
  function change(items, chosen) {
    editing = null;
    own = P.sort(items);
    const saved = save();
    ready(saved ? '' : 'This browser would not save your plan, so changes will be lost when you close the page.', !saved);
    back(own.indexOf(chosen));
  }

  function load(text) {
    const { items, unreadable } = P.parsePlan(text);
    const bad = unreadable.length ? ' ' + P.explain(unreadable) : '';
    if (!items.length) throw new Error('There are no planned runs in this file.' + bad);
    own = items; week = null; editing = null;
    const saved = save();
    return 'Loaded a plan with ' + items.length + (items.length === 1 ? ' run.' : ' runs.') + bad + (saved ? '' : ' This browser would not save it, so you will need to load it again next time.');
  }

  /* Takes the plan kept by MasRapido's own service. After the first time, a change made meanwhile, or still being typed, wins.
     Returns what the runner should know about the file, once. */
  async function fromHome() {
    const before = changes, csv = await Home.plan();
    if (read && (editing || changes !== before)) return '';
    const first = !own, { items, unreadable } = csv === null ? { items: null, unreadable: [] } : P.parsePlan(csv);
    own = kept = items;
    read = true;
    if (first) week = null;
    const bad = unreadable.length ? 'Your plan file: ' + P.explain(unreadable) + ' If you change the plan here, the file as it is now is kept as masrapido-plan-before.csv.' : '';
    const news = bad !== told && bad;
    told = bad;
    return news;
  }

  // Another tab changed the plan. Without this, the next save here would undo it.
  window.addEventListener('storage', (e) => {
    if (Home.on() || (e.key !== STORE && e.key !== null)) return;
    restore();
    if (!editing) draw();
  });

  /* ---------- Controls ---------- */
  function view(which) {
    $('view-plan').dataset.show = which;
    for (const k of ['week', 'month']) $('show-' + k).setAttribute('aria-pressed', String(k === which));
  }
  const go = (id, act) => $(id).addEventListener('click', () => { editing = null; act(); draw(); });
  go('week-back', () => { week -= WEEK; });
  go('week-next', () => { week += WEEK; });
  go('month-back', () => { month = addMonths(month, -1); });
  go('month-next', () => { month = addMonths(month, 1); });
  $('show-week').addEventListener('click', () => view('week'));
  $('show-month').addEventListener('click', () => { month = monthOf(week + 3 * DAY); view('month'); draw(); });
  $('add').addEventListener('click', () => { editing = 'new'; draw(); showForm(); });
  $('plan-save').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([P.toCsv(own)], { type: 'text/csv' }));
    a.download = 'masrapido-plan.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  const disarm = () => { delete $('plan-clear').dataset.sure; $('plan-clear').textContent = 'Remove plan'; };
  $('plan-clear').addEventListener('blur', disarm);
  document.addEventListener('pointerdown', (e) => { if (e.target !== $('plan-clear')) disarm(); });   // for Safari, as in app.js
  window.addEventListener('hashchange', disarm);
  $('plan-clear').addEventListener('click', () => {
    if (!$('plan-clear').dataset.sure) { $('plan-clear').dataset.sure = 'yes'; $('plan-clear').textContent = 'Remove the whole plan?'; return; }
    disarm(); own = null; save(); week = null; editing = null;
    ready('Your plan was removed.', false, true);
  });

  /* ---------- For the screen of one run ---------- */
  // Which planned run each run was, by the run's key.
  const matched = () => new Map([...P.match(plan(), runs).pairs].map(([p, run]) => [run.key, p]));
  function describe(p, run) {
    const verdict = P.judge(p, run, today()).text;
    return 'Planned: ' + [P.TYPES[p.type] + ' of ' + dist(p.km), target(p)].filter(Boolean).join(', ') + '.' + (verdict ? ' ' + verdict + '.' : '');
  }
  function edit(p) {
    // Opens after the page has switched screens, which reads the plan again, so the run is looked up afresh.
    window.addEventListener('hashchange', () => {
      editing = plan().find((x) => x.t === p.t && x.type === p.type && x.km === p.km) || null;
      week = P.weekOf(p.t); month = monthOf(p.t);
      view('week'); draw();
      if (editing) showForm();
    }, { once: true });
    location.hash = 'plan';
  }

  root.PlanView = { hasPlan: () => !!own, matched, describe, edit, update, load, fromHome, onChange: (f) => { ready = f; } };
})(self);
