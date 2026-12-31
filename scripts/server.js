#!/usr/bin/env node
/* MasRapido on your own computer: shows the page, and gets new runs from Garmin by itself.
   Only this computer can reach it. Run: npm start */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const garmin = require('./garmin-sync.js');
const { places } = require('./places.js');
const Plan = require('../src/plan.js');

const PORT = 7223;
const MINUTE = 60000;
const EVERY = 4 * 60 * MINUTE;          // how old the runs may get before new ones are fetched
const RETRY = 30 * MINUTE;              // the wait after a sync that failed
const LOOK = 5 * MINUTE;                // how often to check, so a Mac that slept catches up soon after waking
const BIGGEST_PLAN = 1e6;
// The page may load and contact only this service. The data: picture is the arrow on the menus.
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'";

const ROOT = path.join(__dirname, '..');
const KINDS = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
// Only the page's own files can be read, whatever address is asked for.
const FILES = new Map([['/', 'index.html'], ['/index.html', 'index.html'],
  ...fs.readdirSync(path.join(ROOT, 'src')).filter((f) => KINDS[path.extname(f)]).map((f) => ['/src/' + f, 'src/' + f])]);

function createMasRapido({ home, fetch, sleep, log = () => {}, now = Date.now }) {
  const { runs: runsFile, plan: planFile, planBefore, removedPlan } = places(home);
  let running = null, problem = null, lastTry = 0, badKey = false;

  /* ---------- Getting runs ---------- */
  // Every sync writes the file again, so its date is when the last good sync was.
  const lastSync = () => { try { return fs.statSync(runsFile).mtimeMs; } catch (e) { return null; } };

  function syncNow() {
    if (running) return running;
    lastTry = now();
    running = garmin.sync({ home, env: {}, fetch, sleep, log: () => {},
      ask: () => { throw new garmin.Problem('There is no Garmin key on this computer yet. Run "npm run sync" in a terminal to add it.'); } })
      .then(({ count }) => { problem = null; badKey = false; log('Synced, ' + count + ' runs'); },
        (e) => {
          badKey = !!e.badKey;
          problem = badKey ? 'Garmin did not accept your key. Run "npm run sync" in a terminal to see how to replace it.'
            : e instanceof garmin.Problem ? e.message : 'The sync stopped unexpectedly. Try again later.';
          log('Sync failed: ' + (e instanceof garmin.Problem ? problem : e.name));
        })
      .finally(() => { running = null; });
    return running;
  }

  // A refused key will not start working by itself, so it waits for Sync now.
  function syncIfDue(age = EVERY) {
    const last = lastSync(), t = now();
    if (badKey || (problem && t - lastTry < RETRY) || (last !== null && t - last < age)) return null;
    return syncNow();
  }

  /* ---------- Answering the page ---------- */
  const status = () => ({ masrapido: true, lastSync: lastSync(), syncing: !!running, problem });

  function write(file, text) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.new', text, { mode: 0o600 });
    fs.renameSync(file + '.new', file);
  }

  // Whether every row of a plan can be read.
  function readable(text) {
    try { return Plan.isPlan(text) && !Plan.parsePlan(text).unreadable.length; } catch (e) { return false; }
  }

  function readBody(req) {
    return new Promise((done, fail) => {
      const parts = [];
      let size = 0;
      req.on('data', (d) => { size += d.length; if (size <= BIGGEST_PLAN) parts.push(d); });
      req.on('end', () => done(size > BIGGEST_PLAN ? null : Buffer.concat(parts).toString('utf8')));
      req.on('error', fail);
    });
  }

  async function answer(req, res) {
    const send = (code, body = '', type = 'text/plain') => {
      res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin',
        'Content-Security-Policy': POLICY });
      res.end(req.method === 'HEAD' ? '' : body);
    };
    const json = (body) => send(200, JSON.stringify(body), 'application/json');
    const file = (name, type) => {
      try { send(200, fs.readFileSync(name), type); } catch (e) { if (e.code !== 'ENOENT') throw e; send(404, 'Not found'); }
    };

    // Other websites open in the same browser must not read or change anything here.
    const port = req.socket.localPort;
    if (!['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host)) return send(403, 'Not allowed');
    const reading = req.method === 'GET' || req.method === 'HEAD';
    if (!reading && req.headers['x-masrapido'] !== '1') return send(403, 'Not allowed');

    const where = req.url.split('?')[0];
    if (reading && FILES.has(where)) return file(path.join(ROOT, FILES.get(where)), KINDS[path.extname(FILES.get(where))]);
    if (reading && where === '/api/status') return json(status());
    if (reading && where === '/api/runs') return file(runsFile, 'text/csv');
    if (reading && where === '/api/plan') return file(planFile, 'text/csv');
    if (req.method === 'POST' && where === '/api/sync') { await syncNow(); return json(status()); }
    // Opening the page asks for runs newer than half an hour, without repeating a sync that just failed.
    if (req.method === 'POST' && where === '/api/refresh') { await (running || syncIfDue(RETRY)); return json(status()); }
    if (req.method === 'PUT' && where === '/api/plan') {
      const text = await readBody(req);
      if (text === null || !readable(text)) return send(400, 'This is not a plan');
      // The page saves only the rows it could read, so a file edited by hand is kept first.
      if (fs.existsSync(planFile) && !readable(fs.readFileSync(planFile, 'utf8'))) fs.copyFileSync(planFile, planBefore);
      write(planFile, text);
      return json(status());
    }
    if (req.method === 'DELETE' && where === '/api/plan') {
      if (fs.existsSync(planFile)) fs.renameSync(planFile, removedPlan);   // a way back
      return json(status());
    }
    send(404, 'Not found');
  }

  const server = http.createServer((req, res) => {
    answer(req, res).catch((e) => { log('Could not answer: ' + (e.code || e.name)); if (!res.headersSent) res.writeHead(500); res.end(); });
  });
  // On 127.0.0.1 only, so no other device can connect.
  const listen = (port, ready) => server.listen(port, '127.0.0.1', ready);
  return { server, listen, syncNow, syncIfDue, status };
}

module.exports = { createMasRapido, PORT };

if (require.main === module) {
  const log = (text) => console.log(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC  ' + text);
  const app = createMasRapido({ home: os.homedir(), fetch, sleep: (ms) => new Promise((done) => setTimeout(done, ms)), log });
  app.server.on('error', (e) => {
    log(e.code === 'EADDRINUSE' ? 'MasRapido is already running, or something else uses its address, http://localhost:' + PORT : 'Could not start: ' + e.code);
    process.exit(1);
  });
  app.listen(PORT, () => {
    log('MasRapido is at http://localhost:' + PORT);
    app.syncIfDue();
    setInterval(() => app.syncIfDue(), LOOK);
  });
}
