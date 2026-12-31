/* Rules from AGENTS.md that a small edit could break without anyone noticing. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const scripts = fs.readdirSync(path.join(ROOT, 'src')).filter((f) => f.endsWith('.js')).map((f) => 'src/' + f);

test('text from files never becomes HTML, and nothing uses pop-up questions', () => {
  const html = /\b(innerHTML|outerHTML|insertAdjacentHTML|setHTMLUnsafe|createContextualFragment|DOMParser|srcdoc)\b|document\.write/;
  const popUp = /(?<![\w.])(window\.|self\.)?(alert|confirm|prompt)\(/;
  for (const f of scripts) { assert.doesNotMatch(read(f), html, f); assert.doesNotMatch(read(f), popUp, f); }
});

test('the page has no code of its own, which the service would block', () => {
  assert.doesNotMatch(read('index.html'), /\son\w+=|\sstyle=|<style|<script>/);
});

test('runs and plans already saved in browsers are still found', () => {
  assert.match(read('src/app.js'), /STORE = 'running-performance-v1'/);
  assert.match(read('src/plan-view.js'), /STORE = 'masrapido-plan-v1'/);
});
