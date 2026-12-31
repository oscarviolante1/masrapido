#!/usr/bin/env node
/* Keeps MasRapido running in the background on a Mac, from login. Run: npm run auto:on or npm run auto:off */
'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PORT } = require('./server.js');
const { places } = require('./places.js');

const NAME = 'local.masrapido';

function plist({ node, script, log }) {
  const x = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${NAME}</string>
  <key>ProgramArguments</key><array><string>${x(node)}</string><string>${x(script)}</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>${x(log)}</string>
  <key>StandardErrorPath</key><string>${x(log)}</string>
</dict>
</plist>
`;
}

// macOS can stop background programs from reading these folders, and downloads land in one of them.
function guarded(folder, home) {
  return ['Downloads', 'Desktop', 'Documents'].some((name) => (folder + path.sep).startsWith(path.join(home, name) + path.sep));
}

module.exports = { plist, guarded };

async function main(what) {
  if (process.platform !== 'darwin') throw new Error('This works on a Mac only. Elsewhere, use: npm start');
  if (what !== 'on' && what !== 'off') throw new Error('Use: npm run auto:on or npm run auto:off');
  const home = os.homedir(), user = 'gui/' + process.getuid();
  const file = path.join(home, 'Library', 'LaunchAgents', NAME + '.plist'), log = places(home).log;
  const launchctl = (...args) => spawnSync('/bin/launchctl', args, { encoding: 'utf8' });
  const loaded = () => launchctl('print', user + '/' + NAME).status === 0;
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));

  if (loaded()) launchctl('bootout', user + '/' + NAME);
  for (let i = 0; i < 40 && loaded(); i++) await pause(250);      // stopping takes a moment
  if (loaded()) throw new Error('MasRapido would not stop. Restart your Mac and try again.');
  if (what === 'off') {
    fs.rmSync(file, { force: true });
    console.log('Automatic sync is off, and MasRapido no longer starts with your Mac. Your runs and plan are still in ' + places(home).folder);
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.dirname(log), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, plist({ node: process.execPath, script: path.join(__dirname, 'server.js'), log }));
  const started = launchctl('bootstrap', user, file);
  if (started.status !== 0) { fs.rmSync(file, { force: true }); throw new Error('macOS would not start it: ' + (started.stderr || '').trim()); }
  for (let i = 0; i < 40; i++) {
    const answer = await fetch('http://localhost:' + PORT + '/api/status').then((r) => r.json(), () => null);
    if (answer && answer.masrapido) {
      console.log('MasRapido is on, and starts with your Mac. Open http://localhost:' + PORT + '\nTo turn it off: npm run auto:off');
      return;
    }
    await pause(250);
  }
  throw new Error('MasRapido did not start. ' + (guarded(__dirname, home)
    ? 'macOS may be keeping it out of your Downloads, Desktop or Documents folder. Move the project\u2019s folder straight into your home folder and run this again. ' : '') + 'The reason should be in ' + log);
}

if (require.main === module) main(process.argv[2]).catch((e) => { console.error(e.message); process.exitCode = 1; });
