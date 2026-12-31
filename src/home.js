/* Talks to MasRapido's own service on this computer (scripts/server.js), when the page was opened from it.
   Opened as a file or from anywhere else, it does nothing and makes no requests. */
(function (root) {
  'use strict';
  const local = location.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(location.hostname);
  let on = false;

  async function ask(method, what, body) {
    const r = await fetch('api/' + what, { method, body, headers: method === 'GET' ? {} : { 'X-MasRapido': '1' } });
    if (r.status === 404 && method === 'GET') return null;
    if (!r.ok) throw new Error('MasRapido answered with error ' + r.status);
    return r;
  }
  const text = async (what) => { const r = await ask('GET', what); return r && r.text(); };
  const status = async (method, what) => { const r = await ask(method, what); return r && r.json(); };

  /* Whether the service is there. Any other local page server simply does not know the address. */
  async function find() {
    if (!local) return false;
    try { const s = await status('GET', 'status'); on = !!(s && s.masrapido); } catch (e) { on = false; }
    return on;
  }

  root.Home = {
    find, on: () => on,
    status: () => status('GET', 'status'),
    refresh: () => status('POST', 'refresh'),     // new runs, unless there was a sync just now
    sync: () => status('POST', 'sync'),
    runs: () => text('runs'),
    plan: () => text('plan'),
    // One at a time and in order, so a quick second change cannot be overtaken by the first.
    savePlan: (() => { let last = Promise.resolve(); return (csv) => (last = last.catch(() => {}).then(() => (csv === null ? ask('DELETE', 'plan') : ask('PUT', 'plan', csv)))); })(),
  };
})(self);
