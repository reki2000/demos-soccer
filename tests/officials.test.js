import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { createReferees, numberSigns } from '../basketball/referees.js';
import { BasketballMatch } from '../basketball/simulation.js';
import { Match, countries } from '../src/simulation.js';
import { createSidelines, updateSidelines, disposeSidelines } from '../src/sidelines.js';
import { fitShot } from '../src/scene-kit.js';
import { iconNames } from '../src/icons.js';

const DT = 1 / 30;
const height = part => part.getWorldPosition(new THREE.Vector3()).y;
const wrist = (model, i) => height(model.arms[i].palm);
const raised = (model, i) => wrist(model, i) - height(model.head) > .15;

function basketball() {
  let crew;
  const match = new BasketballMatch((type, info) => crew?.call(type, info, match), () => .5);
  crew = createReferees(new THREE.Group());
  const run = seconds => { for (let t = 0; t < seconds; t += DT) crew.update(match, DT); };
  return { match, crew, run };
}

test('shirt numbers are reported in fingers', () => {
  const count = signs => signs.map(s => [s.right, s.left].filter(Boolean).map(a => a.shape));
  assert.deepEqual(count(numberSigns(7)), [['open', 'two']]);
  assert.deepEqual(count(numberSigns(23)), [['two'], ['three']]);
  assert.deepEqual(count(numberSigns(55)), [['open'], ['open']]);
});

test('a foul brings a raised fist, then a report that ends', () => {
  const { match, crew, run } = basketball();
  crew.call('foul', { player: 6, victim: 1, shooting: true, bonus: false }, match);
  run(.6);
  for (const { model } of crew.officials) {
    model.g.updateMatrixWorld(true);
    assert.ok(raised(model, 0) || raised(model, 1));
  }
  run(12);
  assert.ok(crew.officials.every(o => !o.step));
});

test('a made three raises both arms of one referee', () => {
  const { match, crew, run } = basketball();
  crew.call('score', { team: 0, player: 0, points: 3 }, match);
  run(.7);
  const up = crew.officials.filter(({ model }) => { model.g.updateMatrixWorld(true); return raised(model, 0) && raised(model, 1); });
  assert.equal(up.length, 1);
});

test('basketball referees keep up with play at a human pace and stay out of the way', () => {
  const { match, crew } = basketball();
  let close = 0, samples = 0;
  for (let t = 0; t < 90; t += DT) {
    match.update(DT); crew.update(match, DT);
    for (const { state: p } of crew.officials) {
      assert.ok(p.speed < 6.6 && Number.isFinite(p.x + p.z + p.angle));
      assert.ok(Math.abs(p.x) < 16 && Math.abs(p.z) < 9);
      samples++;
      if (match.players.some(q => Math.hypot(q.x - p.x, q.z - p.z) < .5)) close++;
    }
  }
  assert.ok(close / samples < .01);
});

test('football officials signal throw-ins with a flag and goals by pointing', () => {
  const sidelines = createSidelines(countries.slice(0, 2)), match = new Match();
  const run = seconds => { for (let t = 0; t < seconds; t += DT) updateSidelines(sidelines, match, DT, true); sidelines.group.updateMatrixWorld(true); };
  run(.2);
  match.ball = { x: 5, z: 34.5, y: .1 };
  match.stopForRestart('throwIn', 0, 1.2, { x: 5, z: 34.3 });
  run(.8);
  assert.ok(sidelines.refs[2].step && wrist(sidelines.refs[2].model, 1) > 1.6);
  assert.equal(sidelines.refs[1].step, null);
  match.ball = { x: 52.7, z: 0, y: .5 };
  match.lastTouchPlayer = 9;
  match.startCelebration(0, 1);
  run(1.6);
  const [referee] = sidelines.refs;
  assert.ok(Math.max(wrist(referee.model, 0), wrist(referee.model, 1)) > 1.25);
  disposeSidelines(sidelines);
});

test('close framings back away on tall screens only', () => {
  const shot = [[2.7, 2.2, 2.9], [0, 1.3, 0], 45];
  const reach = ([p, t]) => Math.hypot(...p.map((v, i) => v - t[i]));
  assert.ok(Math.abs(reach(fitShot(shot, 1.78)) - reach(shot)) < 1e-9);
  for (const aspect of [.79, .46]) {
    const fitted = fitShot(shot, aspect);
    assert.ok(2 * reach(fitted) * Math.tan(Math.PI / 8) * aspect > 3.5, 'visible width in metres');
  }
});

test('both sports share the same control panel and every icon exists', () => {
  const [soccer, basketball] = ['index.html', 'basketball/index.html'].map(path => {
    const html = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    for (const [, name] of html.matchAll(/data-icon="([^"]+)"/g)) assert.ok(iconNames.includes(name), name);
    return html.match(/<div class="view-tools">[\s\S]*?<\/details>/)[0]
      .replace(/(id="camera-label">)[^<]*/, '$1').replace(/(id="camera-help" hidden>)[^<]*/, '$1');
  });
  assert.equal(soccer, basketball);
});
