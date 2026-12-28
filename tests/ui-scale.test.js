import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { uiScale } from '../src/view-controls.js';

test('controls keep their full HD share of larger windows and never shrink', () => {
  assert.equal(uiScale(1920, 1080), 1);
  assert.equal(uiScale(3840, 2160), 2);
  assert.equal(uiScale(3440, 1440), 1440 / 1080);
  assert.equal(uiScale(390, 844), 1);
});

test('both games start with the picture filling the window', () => {
  for (const path of ['index.html', 'basketball/index.html']) {
    const html = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    assert.match(html.match(/<div[^>]*id="viewport"[^>]*>/)[0], /\bexpanded\b/);
  }
});
