import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sharpContext, uiScale } from '../src/view-controls.js';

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

test('the map gets one pixel per display pixel and keeps its drawing units', () => {
  globalThis.window = { devicePixelRatio: 2 };
  let transform;
  const canvas = { width: 232, height: 132, clientWidth: 218, offsetWidth: 220,
    getBoundingClientRect: () => ({ width: 440 }), getContext: () => ({ setTransform: (...t) => { transform = t; } }) };
  try {
    sharpContext(canvas, 232, 132);
    assert.deepEqual([canvas.width, canvas.height], [872, 496]);
    assert.ok(Math.abs(transform[0] - 872 / 232) < 1e-9);
    canvas.getBoundingClientRect = () => ({ width: 0 }); // hidden: keep the last size
    sharpContext(canvas, 232, 132);
    assert.equal(canvas.width, 872);
  } finally { delete globalThis.window; }
});
