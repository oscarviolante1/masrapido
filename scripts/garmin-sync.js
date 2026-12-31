#!/usr/bin/env node
/* Downloads your runs from Garmin's official Personal API into a CSV that MasRapido can load.
   Run it on your own computer: node scripts/garmin-sync.js
   Your key is sent to Garmin only. Nothing here needs installing beyond Node itself. */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { places } = require('./places.js');

const BASE = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const LIST_PATH = '/activitylist-service/activities/search/activities';
const KEY_PAGE = 'https://connect.garmin.com/app/settings/personalApiToken';
const PAGE = 100;
const TRIES = 5;
const MOST_PAGES = 1000;     // far more activities than anyone has, so a list that never ends still stops

/* An error whose message is written for the person running this. */
class Problem extends Error {
  constructor(message, badKey) { super(message); this.badKey = !!badKey; }
}

const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/* Never puts the key or token in a message. */
async function request(url, options, { fetch, sleep }) {
  for (let attempt = 1; ; attempt++) {
    let status, body;
    try {
      const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(60000) });
      status = response.status;
      body = await response.text();
    } catch (e) {
      if (attempt === TRIES) throw new Problem('Could not reach Garmin. Check your internet connection and try again.');
      await sleep(2000 * attempt);
      continue;
    }
    if (status !== 429 && status < 500) return { status, body };
    if (attempt === TRIES) {
      throw new Problem(status === 429 ? 'Garmin says there have been too many requests. Wait an hour and try again.'
        : 'Garmin is having trouble right now (error ' + status + '). Try again later.');
    }
    let wait = 5 * attempt;
    try { wait = Number(JSON.parse(body).retryInSeconds) || wait; } catch (e) { /* no wait given */ }
    await sleep(Math.min(wait + 1, 300) * 1000);
  }
}

async function signIn(key, io) {
  const { status, body } = await request(BASE + TOKEN_PATH,
    { method: 'POST', headers: { Authorization: 'ApiKey ' + key, Accept: '*/*' } }, io);
  if (status === 401 || status === 403) throw new Problem('Garmin did not accept this key. It may be mistyped or expired. Create a new one at ' + KEY_PAGE, true);
  if (status !== 200) throw new Problem('Garmin would not sign in (error ' + status + ').');
  let token = body.trim();
  if (token.startsWith('{')) { try { token = JSON.parse(token).access_token; } catch (e) { token = ''; } }
  if (!token) throw new Problem('Garmin\u2019s sign-in answer was not in the expected form.');
  return token;
}

async function listActivities(token, io, progress) {
  const all = new Map();
  for (let start = 0, pages = 0; ; pages++) {
    if (pages === MOST_PAGES) throw new Problem('Garmin\u2019s activity list did not end. Nothing was saved. Try again later.');
    const query = new URLSearchParams({ start, limit: PAGE, startDate: '2000-01-01' });
    const { status, body } = await request(BASE + LIST_PATH + '?' + query,
      { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } }, io);
    if (status !== 200 && status !== 204) throw new Problem('Garmin refused to list your activities (error ' + status + ').');
    let page;
    try { page = JSON.parse(body || '[]'); } catch (e) { page = null; }
    if (!Array.isArray(page)) throw new Problem('Garmin\u2019s activity list was not in the expected form.');
    const before = all.size;
    for (const a of page) if (a && typeof a === 'object') all.set(a.activityId, a);
    // Stop on an empty page, or one that repeats what we have, whatever page size Garmin chose.
    if (!page.length || all.size === before) return [...all.values()];
    start += page.length;
    progress(all.size);
    await io.sleep(500);
  }
}

const HEADER = ['Activity Type', 'Date', 'Title', 'Distance', 'Distance Unit', 'Time', 'Avg HR', 'Avg Run Cadence', 'Avg Stride Length', 'Event Type'];

function clock(seconds) {
  const s = Math.round(seconds), two = (n) => String(n).padStart(2, '0');
  return two(Math.floor(s / 3600)) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60);
}

function toCsv(activities) {
  const quote = (v) => '"' + String(v).replace(/"/g, '""').replace(/[\r\n]+/g, ' ') + '"';
  const value = (v, digits) => (typeof v === 'number' && v > 0 ? v.toFixed(digits) : '--');
  const runs = activities.filter((a) => a && /run/i.test((a.activityType && a.activityType.typeKey) || '') &&
    /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d/.test(a.startTimeLocal) && a.distance > 0 && a.duration > 0)
    .sort((a, b) => (a.startTimeLocal < b.startTimeLocal ? 1 : -1));
  const lines = runs.map((a) => [
    quote(a.activityType.typeKey.replace(/_/g, ' ')),
    a.startTimeLocal.replace('T', ' ').slice(0, 19),
    quote(a.activityName || 'Run'),
    (a.distance / 1000).toFixed(3), 'km', clock(a.duration),
    value(a.averageHR, 0),
    value(a.averageRunningCadenceInStepsPerMinute, 0),
    value(a.avgStrideLength / 100, 2),                       // Garmin gives centimetres
    quote((a.eventType && a.eventType.typeKey) || ''),
  ].join(','));
  return { csv: [HEADER.join(','), ...lines].join('\n') + '\n', count: runs.length };
}

/* Asks for the key without showing it. */
function askKey() {
  if (!process.stdin.isTTY) throw new Problem('Run this in a terminal window so it can ask for your Garmin key.');
  return new Promise((done, fail) => {
    process.stdout.write('Paste your Garmin Personal API key and press Enter (it stays hidden): ');
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = () => {};
    rl.on('SIGINT', () => { rl.close(); fail(new Problem('\nStopped.')); });
    rl.question('', (answer) => { rl.close(); process.stdout.write('\n'); done(answer); });
  });
}

function cleanKey(key) {
  key = key.trim().replace(/^ApiKey\s+/, '');
  if (!key) throw new Problem('No key was entered.');
  if (/[^\x21-\x7e]/.test(key)) throw new Problem('The key has a space or unusual character in it. Paste the key alone.', true);
  return key;
}

async function sync({ home, env, ask, fetch, sleep, log }) {
  const { key: keyFile, runs: out } = places(home);
  const io = { fetch, sleep };
  const saved = !env.GARMIN_PERSONAL_API_KEY && fs.existsSync(keyFile);
  if (!env.GARMIN_PERSONAL_API_KEY && !saved) log('You need a Garmin Personal API key. Create one at ' + KEY_PAGE);
  try {
    const key = cleanKey(env.GARMIN_PERSONAL_API_KEY || (saved ? fs.readFileSync(keyFile, 'utf8') : await ask()));
    const token = await signIn(key, io);
    if (!env.GARMIN_PERSONAL_API_KEY && !saved) {
      fs.mkdirSync(path.dirname(keyFile), { recursive: true, mode: 0o700 });
      fs.writeFileSync(keyFile, key + '\n', { mode: 0o600 });
      log('Signed in. Your key is saved on this computer only, in ' + keyFile);
    }
    const activities = await listActivities(token, io, (n) => log('Read ' + n + ' activities so far...'));
    const { csv, count } = toCsv(activities);
    if (!count) throw new Problem('Garmin returned ' + activities.length + ' activities, but none of them are runs. Nothing was saved.');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out + '.new', csv, { mode: 0o600 });
    fs.renameSync(out + '.new', out);                         // never leaves a half-written file
    log('Saved ' + count + (count === 1 ? ' run' : ' runs') + ' to ' + out);
    log('Now open the Runs screen in MasRapido, press "Load runs or plan" and choose that file.');
    return { out, count };
  } catch (e) {
    if (e.badKey && saved) e.message += '\nThen delete ' + keyFile + ' and run this again.';
    throw e;
  }
}

module.exports = { sync, toCsv, cleanKey, Problem };

if (require.main === module) {
  if (typeof fetch !== 'function') { console.error('This needs a newer Node. Install the current version from https://nodejs.org'); process.exit(1); }
  sync({ home: os.homedir(), env: process.env, ask: askKey, fetch, sleep: pause, log: console.log })
    .catch((e) => { console.error(e instanceof Problem ? e.message : 'Something unexpected went wrong: ' + e.message); process.exitCode = 1; });
}
