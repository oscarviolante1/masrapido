/* Uses the page as someone on a phone would. Run: npm run test:phone [-- folder-for-screenshots]
   With `-- picture` it only remakes docs/screenshot.png. BROWSER=webkit uses Safari's engine instead of Chrome's. */
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const playwright = require('playwright');
const { devices } = playwright;
const { demoCsv } = require('../src/demo.js');
const os = require('node:os');
const { createMasRapido } = require('./server.js');

const page = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const shots = process.argv[2];
const engine = playwright[process.env.BROWSER || 'chromium'];
const HEAD = 'Activity Type,Date,Distance,Time\n';
let failures = 0;

function check(name, passed, detail = '') {
  if (!passed) failures++;
  console.log((passed ? 'ok    ' : 'FAIL  ') + name + (detail === '' ? '' : ': ' + detail));
}

async function planScreen(p, ok, shot, load, small) {
  const days = p.locator('#days'), fits = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  ok('opens on the plan', await p.isVisible('#view-plan') && !(await p.isVisible('#view-progress')));
  const next = await p.locator('#next').boundingBox();
  ok('the next run shows without scrolling', next && next.y + next.height < (await p.evaluate(() => innerHeight)) - 54, next && Math.round(next.y + next.height));
  ok('the race is counted down', /Half marathon on [^]* to go/.test(await p.innerText('#race')), await p.innerText('#race'));
  const plot = await p.locator('#weeks-chart svg').boundingBox(), title = await p.innerText('#week-title');
  await p.touchscreen.tap(plot.x + 38 + (plot.width - 48) * 0.04, plot.y + plot.height / 2);
  ok('tapping a week in the chart opens it', /^Week 1 of/.test(await p.innerText('#week-number')), await p.innerText('#week-number'));
  while (await p.innerText('#week-title') !== title) await p.locator('#week-next').tap();
  await p.locator('#week-back').tap();
  ok('an earlier week shows what was run', /\/km/.test(await days.innerText()) && /of \d+ km/.test(await p.innerText('#week-total')));
  await shot('last-week');
  await p.locator('#show-month').tap();
  ok('month replaces week', await p.isVisible('#calendar') && !(await p.isVisible('#days')));
  ok('month fits the screen', await fits());
  await shot('month');
  await p.locator('button.weekrow').nth(1).tap();
  ok('choosing a week opens it', await p.isVisible('#days'));

  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const message = await load('Date,Type,Distance km,Max HR,Pace,Details\n' + day(30) + ',Interval,8,,4:20,<b>5 x 800 m</b>\n' + day(37) + ',Race,21.1,,5:00,City half\n');
  ok('a plan file is recognised', /Loaded a plan with 2 runs/.test(message), message);
  // The widest thing the top of the page has to hold.
  const cut = await p.evaluate(() => {
    const type = document.querySelector('.next-type'), far = document.querySelector('.next-km'), was = [type.textContent, far.firstChild.data, far.className];
    const wide = [];
    for (const [km, size] of [['8', ''], ['12', ''], ['10.5', ' many']]) {
      type.textContent = 'Threshold'; far.firstChild.data = km; far.className = 'next-km' + size;
      if (type.scrollWidth > type.clientWidth || type.getBoundingClientRect().right > innerWidth - 8) wide.push(km);
    }
    [type.textContent, far.firstChild.data, far.className] = was;
    return wide.join(' ');
  });
  ok('a long type fits beside any distance', !cut, cut);
  ok('it opens on its first week', /<b>5 x 800 m<\/b>, at 4:20\/km/.test(await days.innerText()));
  await p.locator('button.day').first().tap();
  ok('no field grabs the keyboard', await p.evaluate(() => document.activeElement.className === 'edit'));
  await p.keyboard.press('Escape');
  ok('Escape closes it, back on the run', !(await p.locator('.edit').count()) && await p.evaluate(() => document.activeElement.classList.contains('day')));
  await p.locator('button.day').first().tap();
  ok('a planned run opens for changes, and fits', await p.isVisible('.edit') && await fits());
  const tiny = await small();
  ok('edit controls are at least 44 px', !tiny, tiny);
  await shot('edit');
  const distance = p.getByLabel('Distance (km)');
  await distance.fill('none');
  await p.getByRole('button', { name: 'Save', exact: true }).tap();
  ok('a wrong distance is explained', /Enter a distance/.test(await p.innerText('.problem')));
  await distance.fill('9.5');
  await p.getByRole('button', { name: 'Save', exact: true }).tap();
  ok('a change is saved', /of 9\.5 km/.test(await p.innerText('#week-total')), await p.innerText('#week-total'));
  await p.reload();
  ok('the plan survives a reload', /of 9\.5 km/.test(await p.innerText('#week-total')));
  await p.locator('#add').tap();
  await distance.fill('5');
  await p.getByRole('button', { name: 'Add run' }).tap();
  ok('a run can be added', /of 14\.5 km/.test(await p.innerText('#week-total')));
  await p.locator('.tabs a', { hasText: 'Runs' }).tap();
  await p.locator('#plan-clear').tap();
  await p.locator('#plan-clear').tap();
  await p.locator('.tabs a', { hasText: 'Plan' }).tap();
  ok('removing the plan brings the example back', /Half marathon on/.test(await p.innerText('#race')));
}

/* One run beside the runner's averages, opened from each place it can be. */
async function runScreen(p, ok, shot, small) {
  const fits = () => p.evaluate(() => [document.documentElement, ...document.querySelectorAll('.scroll')].every((e) => e.scrollWidth <= e.clientWidth));
  await p.locator('#latest').tap();
  await p.waitForSelector('#run .measure');
  const text = await p.innerText('#run');
  ok('the latest run opens, with 6- and 12-month averages', (text.match(/6-month average/g) || []).length === 3 && (text.match(/12-month average/g) || []).length === 3);
  ok('it says whether each measure was usual', (text.match(/(About|(Higher|Lower|Faster|Slower) than) usual (at this pace|for this distance)/g) || []).length === 3);
  ok('one run fits the screen', await fits());
  await shot('run');
  const chart = p.locator('#run .chart svg').nth(1);
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  await p.touchscreen.tap(box.x + box.width * 0.5, box.y + 60);
  ok('tapping a similar run shows its details', /recorded at/.test(await p.locator('#run .tip:visible').innerText()));
  const tiny = await small();
  ok('controls on one run are at least 44 px', !tiny, tiny);
  ok('the example plan offers no changes', !(await p.getByRole('button', { name: 'Change the plan' }).count()));
  await p.locator('.back').tap();
  await p.locator('#days .day.done').first().tap();
  await p.waitForSelector('#run .measure');
  ok('a completed run on the plan opens its comparison', await p.isVisible('#view-run'));
  await p.locator('.tabs a', { hasText: 'Runs' }).tap();
  await p.locator('#runs a.open').nth(3).tap();
  await p.waitForSelector('#run .measure');
  await p.reload();
  ok('a run stays open after a reload', await p.isVisible('#run .measure'));
  await p.locator('.tabs a', { hasText: 'Plan' }).tap();
  await p.waitForSelector('#view-plan:not([hidden])');
}

async function phone(browser, name, options) {
  const context = await browser.newContext(options);
  context.setDefaultTimeout(8000);          // so a failure shows quickly
  const p = await context.newPage();
  const ok = (what, passed, detail) => check(name + ', ' + what, passed, detail);
  p.on('pageerror', (e) => ok('page error', false, e.message));
  p.on('console', (m) => { if (m.type() === 'error') ok('console error', false, m.text()); });
  p.on('request', (r) => { if (/^https?:/.test(r.url())) ok('no network requests', false, r.url()); });
  const shot = (what) => shots && p.screenshot({ path: path.join(shots, name + '-' + what + '.png') });
  const load = async (text) => {
    await p.evaluate(() => { document.getElementById('notice').textContent = ''; });
    await p.setInputFiles('#file', { name: 'runs.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
    await p.waitForFunction(() => document.getElementById('notice').textContent !== '');
    return p.innerText('#notice');
  };
  const noticeVisible = () => p.evaluate(() => {
    const r = document.getElementById('notice').getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight;
  });

  await p.goto(page);
  await shot('first');
  const overflow = await p.evaluate(() => [document.documentElement, ...document.querySelectorAll('.scroll')]
    .map((e) => e.scrollWidth - e.clientWidth));
  ok('nothing cut off sideways', overflow.every((x) => x <= 0), overflow.join(' '));
  const small = () => p.evaluate(() => [...document.querySelectorAll('.button, .back, a.open, .latest, select, input[type=search], td.tick label, .tabs a, .switch button, .stepper button, button.day, a.day, button.weekrow, .edit input, .example a')]
    .filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 44); })
    .map((e) => e.id || e.textContent).join(' '));
  const first = await small();
  ok('controls are at least 44 px', !first, first);

  await runScreen(p, ok, shot, small);
  await planScreen(p, ok, shot, load, small);
  const go = (name) => p.locator('.tabs a', { hasText: name }).tap();
  await go('Progress');
  await p.waitForSelector('#hr svg');
  await shot('progress');
  const wide = await p.evaluate(() => [document.documentElement, ...document.querySelectorAll('.scroll')].map((e) => e.scrollWidth - e.clientWidth));
  ok('nothing cut off sideways on Progress', wide.every((x) => x <= 0), wide.join(' '));

  for (const id of ['hr', 'cadence', 'month']) {
    const chart = p.locator('#' + id + ' svg'), tip = p.locator('#' + id + ' .tip');
    await chart.scrollIntoViewIfNeeded();
    const box = await chart.boundingBox();
    await p.touchscreen.tap(box.x + box.width * 0.6, box.y + 90);
    ok('tapping ' + id + ' shows details', await tip.isVisible());
    const t = await tip.boundingBox();
    ok(id + ' details fit the screen', !!t && t.x >= 0 && t.x + t.width <= options.viewport.width);
    if (id === 'hr') await shot('tap');
  }
  ok('only one chart shows details', await p.locator('.tip:visible').count() === 1);
  await p.locator('#predict-note').tap();
  ok('tapping elsewhere closes them', await p.locator('.tip:visible').count() === 0);

  await go('Runs');
  ok('nothing cut off sideways on Runs', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot('runs');
  let message = await load(demoCsv(Date.UTC(2026, 11, 20)));
  ok('loads a file and says so on screen', /^Added \d+ new runs/.test(message) && await noticeVisible(), message);
  await p.locator('#more').scrollIntoViewIfNeeded();
  message = await load(HEAD + 'Running,13.13.2026,8,00:46:00');
  ok('an unreadable date is quoted on screen', message.includes('13.13.2026') && await noticeVisible(), message);
  message = await load(HEAD + 'Running,03/04/2026 08:00,8,00:46:00');
  ok('an ambiguous date is not guessed', /day first or month first/.test(message));
  message = await load(HEAD + 'Cycling,2026-01-01 08:00:00,8,00:46:00');
  ok('a file without runs is explained', /no runs in this file/.test(message));

  const synced = 'Activity Type,Date,Title,Distance,Distance Unit,Time,Event Type\n';
  message = await load(synced + 'running,2024-01-01 06:00:00,Fun run,10.000,km,00:50:00,race');
  ok('a race marked in Garmin is ticked', /1 run marked as a race/.test(message) && await p.locator('#scores tbody tr').count() === 1, message);
  await load(synced + 'running,2024-01-01 12:00:00,In miles,1.000,mi,00:08:00,');
  const rows = p.locator('#runs tbody tr');
  await p.fill('#find', 'in miles');
  ok('a file in miles is converted', /1\.6 km/.test(await rows.first().innerText()));
  await p.fill('#find', 'half nov 2026');
  ok('search finds a race by name and month', await rows.count() === 1 && /1 run found/.test(await p.innerText('#found')), await p.innerText('#found'));
  await p.fill('#find', 'zzz');
  ok('no match is explained', /No runs match/.test(await p.innerText('#runs')));
  await p.fill('#find', '');
  ok('clearing the search brings the list back', await rows.count() === 20);
  ok('possible races are offered', /^7 runs have a name/.test(await p.innerText('#likely-text')), await p.innerText('#likely-text'));
  await p.locator('#likely-show').tap();
  await p.locator('#likely').scrollIntoViewIfNeeded();
  await shot('possible-races');
  ok('possible races are listed', await rows.count() === 7);
  const later = await small();
  ok('controls are at least 44 px with your own runs loaded', !later, later);
  ok('still nothing cut off sideways', await p.evaluate(() => [document.documentElement, ...document.querySelectorAll('.scroll')].every((e) => e.scrollWidth <= e.clientWidth)));

  await p.locator('#likely-show').tap();
  await p.fill('#find', 'fun run');
  await p.locator('#runs td.tick label').tap();
  await p.fill('#find', '');
  await p.locator('#likely-show').tap();
  const races = p.locator('#runs tr:has-text("race") td.tick label');
  for (let i = 0; i < 3; i++) await races.nth(i).tap();
  const scored = () => p.locator('#scores tbody tr').count();
  ok('three races ticked by tap', await scored() === 3);
  ok('ticked runs stay listed, and the count drops', await rows.count() === 7 && /^4 runs/.test(await p.innerText('#likely-text')));
  ok('ranges appear', / to /.test(await p.innerText('#predictions')));
  await go('Progress');
  await p.locator('#predictions').scrollIntoViewIfNeeded();
  await shot('predictions');
  await go('Runs');
  await p.reload();
  ok('runs and races survive a reload', await scored() === 3);
  await p.locator('#clear').tap();
  ok('removing asks first', (await p.innerText('#clear')).includes('?') && await scored() === 3);
  await p.locator('#clear').tap();
  ok('removing works', /removed/.test(await p.innerText('#notice')) && await p.isVisible('#example'));

  // A year ago this runner was just back from five weeks off.
  const end = Date.UTC(2026, 11, 20), lines = [];
  for (let d = 0; d < 460; d += 2) {
    if (d > 370 && d < 406) continue;
    const bpm = (d > 300 ? 165 : 150) + (d % 4 ? 1 : -1);
    lines.push('Running,' + new Date(end - d * 86400000).toISOString().slice(0, 10) + ' 08:00:00,8,00:46:00,' + bpm);
  }
  await load('Activity Type,Date,Distance,Time,Avg HR\n' + lines.join('\n'));
  await go('Progress');
  await p.waitForSelector('#hr svg');
  const note = await p.innerText('#hr-note');
  ok('a comeback after a break is pointed out', /soon after 36 days without running/.test(note), note);
  await shot('after-break');
  // From winter to summer, with less than a year of runs.
  await go('Runs');
  await p.locator('#clear').tap();
  await p.locator('#clear').tap();
  await load('Activity Type,Date,Distance,Time,Avg HR,Avg Run Cadence\n' + Array.from({ length: 95 }, (_, i) =>
    'Running,' + new Date(Date.UTC(2026, 0, 13) + i * 2 * 86400000).toISOString().slice(0, 10) + ' 08:00:00,8,00:46:00,' + Math.round(148 + i / 10 + i % 4) + ',165').join('\n'));
  await go('Progress');
  await p.selectOption('#period', 'all');
  ok('winter against summer is not called a change', /different time of year, so heat may explain it/.test(await p.innerText('#hr-reading')) && /no clear change/.test(await p.innerText('#cadence-reading')), await p.innerText('#hr-reading'));
  await context.close();
}

/* Smaller things that once went wrong, each on a fresh page of the smallest phone. */
async function details(browser) {
  const tab = async (p, name) => { await p.locator('.tabs a', { hasText: name }).tap(); await p.waitForSelector('#view-' + name.toLowerCase() + ':not([hidden])'); };
  const focus = (p) => p.evaluate(() => document.activeElement.id || document.activeElement.className || document.activeElement.textContent);
  const load = async (p, text) => { await p.setInputFiles('#file', { name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from(text) }); await p.waitForFunction(() => document.getElementById('notice').textContent); };
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  const save = (p) => p.locator('.edit button[type=submit]').tap();
  const runs = (list) => 'Activity Type,Date,Title,Distance,Time,Avg HR\n' + list.join('\n');

  const cases = {
    'the first run added starts your own plan, and stays': async (p) => {
      await p.locator('#add').tap();
      await p.getByLabel('Distance (km)').fill('9');
      await save(p);
      const alone = async () => /of 9 km/.test(await p.innerText('#week-total')) && await p.locator('#days .kind').count() === 1 && !(await p.isVisible('#latest'));
      const now = await alone(), row = await focus(p);
      await tab(p, 'Progress'); await tab(p, 'Plan');
      const later = await alone();
      await p.reload();
      return now && later && await alone() && /^day/.test(row);
    },
    'the example\u2019s runs cannot be changed': async (p) => await p.locator('#days .day.easy, #days .day.long').count() > 0 && await p.locator('#days button.day').count() === 0,
    'deleting a run leaves the focus on Add a run': async (p) => {
      await load(p, 'Date,Type,Distance km\n' + day(0) + ',Easy,8\n');
      await p.locator('button.day').tap();
      const button = p.locator('.edit .actions button').last();
      await button.tap(); await button.tap();
      return await p.locator('button.day').count() === 0 && await focus(p) === 'add';
    },
    'text is not accepted as a pace': async (p) => {
      await p.locator('#add').tap();
      await p.getByLabel('Distance (km)').fill('9');
      await p.getByLabel('Pace per').fill('banana');
      await save(p);
      return /Enter a pace, such as/.test(await p.innerText('.problem'));
    },
    'miles are used for the planned pace, and nothing drifts': async (p) => {
      await load(p, 'Date,Type,Distance km,Max HR,Pace,Details\n' + day(0) + ',Race,10,,4:50,\n');
      const kept = () => p.evaluate(() => JSON.parse(localStorage.getItem('masrapido-plan-v1')).items[0].pace);
      await tab(p, 'Runs');
      await p.selectOption('#unit', 'mi');
      await tab(p, 'Plan');
      const shown = await p.innerText('#next');
      await p.locator('button.day').tap();
      await save(p);
      const same = await kept();
      await p.locator('button.day').tap();
      await p.getByLabel('Pace per mile').fill('7:30');
      await save(p);
      return /at 7:47\/mi/.test(shown) && same === '4:50' && await kept() === '4:39.6' && /at 7:30\/mi/.test(await p.innerText('#next'));
    },
    'a run takes the focus, and leaving it returns to the same place in the list': async (p) => {
      await tab(p, 'Runs');
      await p.locator('#more').tap();
      const link = p.locator('#runs a.open').nth(40), place = () => p.evaluate(() => Math.round(scrollY));
      for (const leave of [() => p.locator('.back').tap(), () => p.goBack()]) {
        await link.scrollIntoViewIfNeeded();
        const before = await place();
        await link.tap();
        await p.waitForSelector('#run .measure');
        if (await focus(p) !== 'run-title' || await place() !== 0) return false;
        await leave();
        await p.waitForSelector('#view-runs:not([hidden])');
        if (await place() !== before || before < 500 || await focus(p) !== 'open') return false;
      }
      return true;
    },
    'a run opened from the plan goes back to the plan': async (p) => {
      await p.locator('#latest').tap();
      await p.waitForSelector('#run .measure');
      if (!/Plan/.test(await p.innerText('.back'))) return false;
      await p.locator('.back').tap();
      await p.waitForSelector('#view-plan:not([hidden])');
      return await focus(p) === 'latest';
    },
    'choosing a week in the month moves to it': async (p) => {
      await p.locator('#show-month').tap();
      await p.locator('button.weekrow').nth(1).tap();
      return await focus(p) === 'week-title';
    },
    'tapping a week in the chart brings it into view': async (p) => {
      await p.locator('#weeks-chart svg').tap();
      const row = await p.locator('#days .day').first().boundingBox();
      return row.y > 0 && row.y + row.height < 568 - 54;
    },
    'the month compares runs with the plan only where there was one': async (p) => {
      const both = async (plan) => {
        await p.setInputFiles('#file', [runs(['Running,2026-03-02 08:00:00,Made up,5,00:30:00,150', 'Running,2026-03-20 08:00:00,Made up,5,00:30:00,150']), 'Date,Type,Distance km\n' + plan]
          .map((text, i) => ({ name: i + '.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })));
        await p.waitForFunction((n) => document.getElementById('notice').textContent.includes('plan with ' + n), plan.split('\n').length);
        await tab(p, 'Plan');
        await p.locator('#show-month').tap();
        return (await p.locator('#month-total > *').allInnerTexts()).join(' ') + '; ' + await p.locator('button.weekrow').nth(1).getAttribute('aria-label');
      };
      const later = await both('2026-03-20,Easy,8'), whole = await both('2026-03-02,Easy,8\n2026-03-20,Easy,8');
      if (later !== '10 km run, 8 km planned; Week of 2 Mar, 5 km. Show this week') throw new Error(later);
      if (whole !== '10 of 16 km; Week of 2 Mar, 5 of 8 km. Show this week') throw new Error(whole);
      return true;
    },
    'large text does not overlap in the month': async (p) => {
      await p.evaluate(() => { document.documentElement.style.fontSize = '200%'; document.getElementById('show-month').click(); });
      return p.evaluate(() => {
        const parts = [...document.querySelectorAll('#calendar .date, #calendar b, #calendar .type-mark')].map((e) => e.getBoundingClientRect());
        return parts.length > 40 && !parts.some((a, i) => parts.some((b, j) => i < j && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4));
      });
    },
    'the menus on Progress are wide enough': async (p) => {
      await tab(p, 'Progress');
      const wide = await Promise.all(['#period', '#pace'].map(async (id) => (await p.locator(id).boundingBox()).width));
      return wide.every((w) => w > 160);
    },
    'without a plan no day is called rest, and the button opens the files': async (p) => {
      await load(p, runs(['Running,' + day(-40) + ' 08:00:00,Made up,5,00:30:00,150']));
      await tab(p, 'Plan');
      const files = p.waitForEvent('filechooser', { timeout: 2000 });
      await p.locator('#plan-load').tap();
      return !!(await files) && !/Rest/.test(await p.innerText('#days'));
    },
    'too few runs for a trend get one sentence': async (p) => {
      await load(p, runs(['Running,' + day(-40) + ' 08:00:00,Made up,2.5,00:15:00,150']));
      await tab(p, 'Progress');
      const text = await p.innerText('#view-progress');
      return /needs at least three outdoor runs/.test(text) && !/another pace|\u2013/.test(text) && !(await p.isVisible('#pace'));
    },
    'the unit is asked beside Load only when the file is unclear': async (p) => {
      await tab(p, 'Runs');
      const top = async (id) => (await p.locator(id).boundingBox()).y;
      const below = await top('#unit') > await top('#more');
      await load(p, runs(['Running,' + day(-40) + ' 08:00:00,Made up,5,00:30:00,150']));
      const beside = await top('#unit') < await top('#runs');
      await p.reload();
      return below && beside && await top('#unit') < await top('#runs');
    },
    'choosing miles shows the same runs in miles, also after loading more': async (p) => {
      const list = (from) => runs([0, 1, 2, 3].map((i) => 'Running,' + day(-from - i) + ' 08:00:00,Made up,8,00:46:00,150,170,1.02')).replace('Avg HR', 'Avg HR,Avg Run Cadence,Avg Stride Length');
      const shown = async () => (await p.locator('#runs tbody tr').allInnerTexts()).map((t) => /[\d.]+ (km|mi)/.exec(t)[0]).join();
      const all = (text, n) => Array(n).fill(text).join();
      await load(p, list(40));
      await tab(p, 'Runs');
      await p.selectOption('#unit', 'mi');
      const once = await shown();
      await load(p, list(38));
      const more = await shown();
      await p.reload();
      const later = await shown();
      await p.selectOption('#unit', 'km');
      return once === all('5.0 mi', 4) && more === all('5.0 mi', 6) && later === more && await shown() === all('8.0 km', 6);
    },
    'a file that does not say its unit is read again in the chosen one': async (p) => {
      await load(p, runs(['Running,' + day(-40) + ' 08:00:00,Made up,5,00:46:00,150']));
      await tab(p, 'Runs');
      await p.selectOption('#unit', 'mi');
      return /5\.0 mi/.test(await p.innerText('#runs'));
    },
    'a race marked in Garmin is ticked even if the run was here, but only once': async (p) => {
      const file = (type) => 'Activity Type,Date,Title,Distance,Distance Unit,Time,Event Type\nrunning,' + day(-40) + ' 08:00:00,Made up,10,km,00:46:00,' + type;
      const box = p.locator('#runs input[type=checkbox]'), ticked = () => box.isChecked();
      await load(p, file(''));
      await tab(p, 'Runs');
      const before = await ticked();
      await load(p, file('race'));
      const after = await ticked();
      await box.uncheck();
      await load(p, file('')); await load(p, file('race'));
      return !before && after && !(await ticked());
    },
    'a second tab does not undo the first': async (p) => {
      const other = await p.context().newPage();
      await other.goto(page);
      await load(p, runs(['Running,' + day(-40) + ' 08:00:00,Made up,5,00:46:00,150']));
      await other.waitForFunction(() => document.getElementById('example').hidden);
      await load(other, runs(['Running,' + day(-41) + ' 08:00:00,Made up,5,00:46:00,150']));
      await p.waitForFunction(() => document.querySelectorAll('#runs tbody tr').length === 2);
      return true;
    },
    'plans changed in two tabs are both kept, even with a form open': async (p) => {
      const other = await p.context().newPage(), count = () => p.evaluate(() => JSON.parse(localStorage.getItem('masrapido-plan-v1')).items.length);
      const add = async (tab, km) => { await tab.locator('#add').tap(); await tab.getByLabel('Distance (km)').fill(km); await save(tab); };
      await other.goto(page);
      await other.locator('#add').tap();
      await add(p, '9');
      await other.waitForTimeout(200);
      await other.getByLabel('Distance (km)').fill('5');
      await save(other);
      await p.waitForFunction(() => document.querySelectorAll('#days button.day').length === 2);
      // The run being changed is the same one after the other tab has saved.
      await other.locator('button.day').first().tap();
      await add(p, '7');
      await other.waitForTimeout(200);
      await other.getByLabel('Distance (km)').fill('6');
      await save(other);
      return await count() === 3;
    },
    'a half-finished Remove is taken back by a tap elsewhere, and removing is confirmed in view': async (p) => {
      await load(p, runs(Array.from({ length: 25 }, (_, i) => 'Running,' + day(-40 - i) + ' 08:00:00,Made up,5,00:30:00,150')));
      await tab(p, 'Runs');
      await p.locator('#clear').tap();
      const asked = await p.innerText('#clear');
      await p.locator('#view-runs h2').tap();
      const back = await p.innerText('#clear');
      await p.locator('#clear').tap(); await p.locator('#clear').tap();
      const box = await p.locator('#notice').boundingBox();
      return /\?/.test(asked) && back === 'Remove my runs' && /removed/.test(await p.innerText('#notice')) && box.y >= 0 && box.y < 500 && await focus(p) === 'notice';
    },
    'the focus stays clear of the bottom bar': async (p) => {
      await tab(p, 'Runs');
      await p.locator('#find').focus();
      for (let i = 0; i < 14; i++) {
        await p.keyboard.press('Tab');
        const hidden = await p.evaluate(() => { const r = document.activeElement.getBoundingClientRect(); return document.activeElement !== document.body && !document.activeElement.closest('.tabs') && r.bottom > document.querySelector('.tabs').getBoundingClientRect().top; });
        if (hidden) return false;
      }
      return true;
    },
    'the header does not offer to load on the screen for loading': async (p) => { await tab(p, 'Runs'); return !(await p.getByText('Load your own').isVisible()); },
    '\u201cno clear change\u201d is not put as no improvement': async (p) => {
      const note = p.getByText('not that you have not improved');
      await tab(p, 'Progress');
      const quiet = !(await note.isVisible());
      await load(p, runs(Array.from({ length: 200 }, (_, i) => 'Running,' + day(-2 * i) + ' 08:00:00,Made up,8,00:46:00,' + (150 + i % 4))));
      return quiet && /no clear change/.test(await p.innerText('#hr-reading')) && await note.isVisible();
    },
  };
  const one = async (name) => {
    const context = await browser.newContext({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
    context.setDefaultTimeout(4000);
    const p = await context.newPage();
    let error = '';
    p.on('pageerror', (e) => { error = e.message; });
    await p.goto(page);
    const passed = await cases[name](p).catch((e) => { error = e.message.split('\n')[0]; return false; });
    check(name, passed && !error, error);
    await context.close();
  };
  // Four at a time: each has its own page, so they cannot disturb each other.
  const waiting = Object.keys(cases);
  await Promise.all([1, 2, 3, 4].map(async () => { while (waiting.length) await one(waiting.shift()); }));
}

/* The page as served by MasRapido's own service, with a stand-in for Garmin. */
async function atHome(browser) {
  const ok = (what, passed, detail) => check('own service, ' + what, passed, detail);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'masrapido-'));
  fs.mkdirSync(path.join(home, '.masrapido'));
  fs.writeFileSync(path.join(home, '.masrapido', 'garmin-key'), 'good');
  const run = (daysAgo, more) => ({ activityId: daysAgo, activityName: 'Made up ' + daysAgo, activityType: { typeKey: 'running' }, distance: 8000, duration: 2700, averageHR: 145,
    startTimeLocal: new Date(Date.now() - daysAgo * 86400000).toISOString().slice(0, 10) + ' 07:00:00', ...more });
  const list = Array.from({ length: 30 }, (_, i) => run(i + 3));   // too old to count as today's planned run
  let down = false;
  const fetch = async (url) => ({ status: down ? 401 : 200, text: async () => url.endsWith('/token') ? 'pass' : JSON.stringify(url.includes('start=0&') ? list : []) });
  const app = createMasRapido({ home, fetch, sleep: async () => {} });
  await new Promise((done) => app.listen(0, done));
  const address = 'http://localhost:' + app.server.address().port + '/';
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
  context.setDefaultTimeout(8000);
  const p = await context.newPage();
  p.on('pageerror', (e) => ok('page error', false, e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) ok('console error', false, m.text()); });
  p.on('request', (r) => { if (!r.url().startsWith(address)) ok('asks nobody else', false, r.url()); });
  const synced = () => p.waitForFunction(() => !document.getElementById('sync-now').disabled);
  const visible = () => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const total = () => p.innerText('#week-total');

  await p.goto(address);
  await synced();
  ok('runs arrive without loading a file', !(await p.isVisible('#example')) && /^Synced today at/.test(await p.innerText('#sync-text')), await p.innerText('#sync-text'));
  await p.locator('.tabs a', { hasText: 'Runs' }).tap();
  await p.waitForSelector('#view-runs:not([hidden])');
  ok('runs that would come back cannot be removed', !(await p.isVisible('#clear')) && await p.locator('#runs tbody tr').count() === 20);
  const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  await p.setInputFiles('#file', { name: 'plan.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Type,Distance km,Max HR,Pace,Details\n' + day(0) + ',Easy run,8,150,,\n' + day(30) + ',Race,21.1,,5:00,City half\n') });
  await p.waitForSelector('#next:not([hidden])');
  const next = await p.locator('#next').boundingBox();
  ok('the next run shows without scrolling', next && next.y + next.height < 568 - 54, next && Math.round(next.y + next.height));
  ok('fits the screen', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const button = await p.locator('#sync-now').boundingBox();
  ok('Sync now is at least 44 px', button.height >= 44 && button.width >= 44);
  if (shots) await p.screenshot({ path: path.join(shots, 'own-service.png') });

  list.unshift(run(0, { activityName: 'This morning' }));
  await p.locator('button.day.today').tap();
  await p.getByLabel('Details').fill('half typed');
  await p.locator('#sync-now').tap();
  await synced();
  ok('a sync says what is new', /1 new run from Garmin/.test(await p.innerText('#notice')), await p.innerText('#notice'));
  ok('a sync leaves a form being filled in alone', await p.getByLabel('Details').inputValue() === 'half typed');
  await p.getByRole('button', { name: 'Save', exact: true }).tap();
  ok('the new run is checked against the plan', /On plan/.test(await p.innerText('#days')) && /half typed/.test(await p.innerText('#days')));
  await p.locator('#days a.day', { hasText: 'half typed' }).tap();
  await p.getByRole('button', { name: 'Change the plan' }).tap();
  await p.waitForSelector('.edit');
  ok('a planned run opens for changes from its own screen', await p.evaluate(() => document.activeElement.className === 'edit'));
  await p.getByRole('button', { name: 'Cancel' }).tap();
  const planFile = path.join(home, 'MasRapido', 'masrapido-plan.csv');
  await p.waitForTimeout(300);
  ok('a plan change reaches the file', /half typed/.test(fs.readFileSync(planFile, 'utf8')));

  const other = await (await browser.newContext()).newPage();
  await other.goto(address);
  await other.waitForFunction(() => document.getElementById('sync-text').textContent && !document.getElementById('sync-now').disabled);
  ok('another browser shows the same plan', /half typed/.test(await other.innerText('#days')));
  await other.close();
  fs.writeFileSync(planFile, fs.readFileSync(planFile, 'utf8').replace('half typed', 'changed elsewhere'));
  await visible();
  await synced();
  ok('coming back to the page shows a plan changed elsewhere', /changed elsewhere/.test(await p.innerText('#days')));

  fs.appendFileSync(planFile, day(2) + ',Hills,5,,,by hand\n');
  await visible();
  await synced();
  ok('a row it cannot read in the plan file is pointed out', /type \u201cHills\u201d is not one this page knows/.test(await p.innerText('#notice')), await p.innerText('#notice'));
  fs.writeFileSync(planFile, fs.readFileSync(planFile, 'utf8').replace(/.*Hills.*\n/, ''));

  // A plan that could not be read must never be replaced by the first run added.
  const careful = await (await browser.newContext()).newPage();
  let unread = true;
  await careful.route('**/api/plan', (r) => (unread && r.request().method() === 'GET' ? r.fulfill({ status: 500 }) : r.continue()));
  await careful.goto(address);
  const settled = () => careful.waitForFunction(() => document.getElementById('sync-text').textContent && !document.getElementById('sync-now').disabled);
  const add = async (km) => {
    await careful.click('#add');
    await careful.getByLabel('Distance (km)').fill(km);
    await careful.getByRole('button', { name: 'Add run' }).click();
    await careful.waitForTimeout(300);
  };
  await settled();
  const kept = fs.readFileSync(planFile, 'utf8');
  await add('3');
  ok('a plan that could not be read is not replaced', fs.readFileSync(planFile, 'utf8') === kept && /could not be saved/.test(await careful.innerText('#notice')), await careful.innerText('#notice'));
  unread = false;
  await careful.click('#sync-now');
  await settled();
  await add('4');
  ok('once it is read, a run is added to it', fs.readFileSync(planFile, 'utf8').trim().split('\n').length === kept.trim().split('\n').length + 1);
  fs.writeFileSync(planFile, kept);
  await careful.close();

  down = true;
  await p.locator('#sync-now').tap();
  await synced();
  ok('a refused key is explained, and the runs stay', /did not accept your key/.test(await p.innerText('#sync-text')) && /On plan/.test(await p.innerText('#days')));
  ok('the explanation fits', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (shots) await p.screenshot({ path: path.join(shots, 'own-service-error.png') });
  await new Promise((done) => { app.server.close(done); app.server.closeAllConnections(); });
  p.removeAllListeners('console');
  await p.locator('#sync-now').tap();
  await synced();
  ok('a stopped service is explained', /not running/.test(await p.innerText('#sync-text')) && /8 /.test(await total()));
  const before = await p.innerText('#days');
  await p.locator('#add').tap();
  await p.getByLabel('Distance (km)').fill('77');
  await p.getByRole('button', { name: 'Add run' }).tap();
  await p.waitForFunction(() => /could not be saved/.test(document.getElementById('notice').textContent));
  const seen = () => p.evaluate(() => { const r = document.getElementById('notice').getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight; });
  ok('a run that could not be saved is not shown as planned', await p.innerText('#days') === before);
  await p.locator('#add').scrollIntoViewIfNeeded();
  ok('and the reason is in view', await seen());
  if (shots) await p.screenshot({ path: path.join(shots, 'own-service-not-saved.png') });
  await p.locator('.tabs a', { hasText: 'Runs' }).tap();
  await p.locator('#plan-clear').tap();
  await p.locator('#plan-clear').tap();
  await p.waitForFunction(() => /could not be saved/.test(document.getElementById('notice').textContent));
  ok('a plan that could not be removed is still there', await p.isVisible('#plan-clear') && await seen());
  await context.close();
  fs.rmSync(home, { recursive: true });
}

async function desktop(browser) {
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await p.goto(page);
  check('desktop, week and month show together', await p.isVisible('#days') && await p.isVisible('#calendar'));
  if (shots) await p.screenshot({ path: path.join(shots, 'desktop-plan.png') });
  for (const width of [768, 800, 840]) {
    await p.setViewportSize({ width, height: 1024 });
    check('tablet, ' + width + ' px, the month shows its totals', await p.evaluate(() => { const c = document.getElementById('calendar'); return c.scrollWidth <= c.clientWidth && [...c.querySelectorAll('.sum span')].every((e) => e.getClientRects().length < 2 && e.offsetHeight < 20); }));
  }
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.click('.tabs a[href="#progress"]');
  await p.hover('#hr svg');
  check('desktop, hover shows details', await p.isVisible('#hr .tip'));
  await p.mouse.move(5, 5);
  check('desktop, leaving hides them', !(await p.isVisible('#hr .tip')));
}

/* The README picture: Plan, one run and Progress side by side, with the made-up runs. */
async function picture(browser) {
  const p = await browser.newPage({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1.5, isMobile: true, hasTouch: true });
  const phones = [], keep = async () => phones.push((await p.screenshot()).toString('base64'));
  await p.goto(page);
  await p.addStyleTag({ content: '#example { display: none !important }' });   // the README says it under the picture
  await keep();
  await p.locator('#latest').tap();
  await p.waitForSelector('#run .measure');
  await keep();
  await p.locator('.tabs a', { hasText: 'Progress' }).tap();
  await p.waitForSelector('#hr svg');
  await keep();
  const sheet = await browser.newPage({ viewport: { width: 1144, height: 772 }, deviceScaleFactor: 1.5 });
  await sheet.setContent('<body style="margin:0;padding:16px;box-sizing:border-box;display:flex;gap:16px;background:#e2e5ea">' +
    phones.map((x) => '<img width="360" height="740" style="border-radius:10px" src="data:image/png;base64,' + x + '">').join(''));
  await sheet.screenshot({ path: path.join(__dirname, '..', 'docs', 'screenshot.png') });
}

(async () => {
  if (shots === 'picture') {
    const browser = await engine.launch();
    await picture(browser);
    await browser.close();
    return;
  }
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await engine.launch();
  await Promise.all([
    phone(browser, 'iPhone 13', devices['iPhone 13']),
    phone(browser, 'Pixel 7', devices['Pixel 7']),
    phone(browser, 'small phone', { viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true }),
    details(browser),
    atHome(browser),
    desktop(browser),
  ]);
  await browser.close();
  console.log(failures ? failures + ' failed' : 'all passed');
  process.exitCode = failures ? 1 : 0;
})().catch((e) => { console.error(e); process.exit(1); });
