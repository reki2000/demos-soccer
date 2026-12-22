import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Box3 } from 'three';
import { Match, countries } from '../src/simulation.js';
import { assignProfiles } from '../src/roster.js';
import { createPlayer, posePlayer } from '../src/player.js';
import { CLIPS, sampleClip, clipLength } from '../src/motion-clips.js';
import { startLeap, updateLeap, startFall, updateFall, startDive, updateDive, leapLead } from '../src/player-actions.js';
import { gloveReach } from '../src/keeper.js';
import { lcg } from '../src/seeded.js';

const DT = 1 / 60;
function setup(random = () => .99) {
  const m = new Match(() => {}, random);
  assignProfiles(m, countries);
  return m;
}
const world = o => o.getWorldPosition(new Vector3());

test('clips are finite, ordered and mirror left and right', () => {
  for (const name of Object.keys(CLIPS)) {
    const keys = CLIPS[name];
    assert.ok(keys.every((k, i) => !i || k.at > keys[i - 1].at), name);
    for (let t = 0; t <= clipLength(name); t += .05) {
      const pose = structuredClone(sampleClip(name, t)), flipped = sampleClip(name, t, true);
      assert.ok(Object.values(pose).flat().every(Number.isFinite), name);
      assert.deepEqual(flipped.lL, pose.rL);
      assert.ok(Math.abs(flipped.body[2] + pose.body[2]) < 1e-9);
    }
  }
});

test('a jump loads, follows a ballistic arc and lands', () => {
  const p = { action: 'idle' };
  startLeap(p, .4);
  let peak = 0, peakAt = 0, t = 0;
  while (p.leap && t < 3) {
    updateLeap(p, DT); t += DT;
    if (p.jump > peak) { peak = p.jump; peakAt = t; }
  }
  assert.ok(Math.abs(peak - .4) < .02);
  assert.ok(Math.abs(peakAt - leapLead(.4)) < .03);
  assert.equal(p.jump, 0);
});

test('a fallen player lies on the turf without sinking and rises to full height', () => {
  for (const style of [0, 1]) for (const side of [-1, 1]) {
    const m = setup(), p = m.players[9];
    Object.assign(p, { x: 0, z: 0, angle: 0, vx: 0, vz: 2 });
    const model = createPlayer(p, countries[0]);
    startFall(p, style, side);
    const headAt = {};
    for (let i = 1; i <= 200; i++) {
      updateFall(p, DT);
      posePlayer(model, p, m.ball, null, DT);
      model.g.updateMatrixWorld(true);
      const low = new Box3().setFromObject(model.g).min.y;
      assert.ok(low > -.08, `style ${style} sinks to ${low} at ${i}`);
      headAt[i] = world(model.head).y;
    }
    assert.ok(headAt[90] < .6, 'down');
    assert.ok(headAt[200] > 1.4, 'up again');
  }
});

test('a full dive carries the gloves out to a shot a standing keeper cannot reach', () => {
  for (const side of [-1, 1]) {
    const m = setup(), p = m.players[11];
    Object.assign(p, { x: 0, z: 0, angle: 0 });
    const ball = { x: side * 2, y: .6, z: .1 };
    assert.ok(gloveReach(p, ball).closest > 1.5);
    startDive(p, side * 2, .6, .38);
    let best = Infinity;
    const model = createPlayer(p, countries[1]);
    for (let i = 0; i < 26; i++) {
      updateDive(p, DT);
      const reach = gloveReach(p, ball);
      if (reach.closest < best) {
        best = reach.closest;
        posePlayer(model, p, ball);
      }
    }
    assert.ok(best < .68, `closest ${best}`);
    const live = setup(), k = live.players[11];
    Object.assign(k, { x: 0, z: 0, angle: 0 });
    startDive(k, side * 2, .6, .38);
    let touched = false;
    for (let i = 0; i < 26 && !touched; i++) {
      updateDive(k, DT);
      live.ball = { ...ball, z: -.1 };
      touched = live.tryGloveContact({ from: 0, passer: 9 }, { ...ball, z: 1 });
    }
    assert.ok(touched);
    if (k.action === 'parry') assert.equal(Math.sign(live.loose.vx), side, 'pushed wide, not back across goal');
    for (let i = 0; i < 150; i++) updateDive(p, DT);
    assert.equal(p.dive, null);
    assert.equal(p.keeperStretch, 0);
  }
});

test('a keeper dives in a live shot sequence', () => {
  const m = setup(() => .5), k = m.players[11];
  Object.assign(k, { x: 49, z: 0, angle: -Math.PI / 2, personality: 0 });
  for (const p of m.players) if (p !== k) Object.assign(p, { x: -40, z: -25 });
  m.owner = null;
  m.flight = { from: 0, passer: 9, target: null, x: 30, z: 0, tx: 54, tz: 2.2, progress: 0, duration: .85, startY: .15, peak: 1, shot: true };
  m.ball = { x: 30, y: .15, z: 0 };
  let dived = false;
  for (let i = 0; i < 60; i++) { m.update(DT); dived ||= !!k.dive; }
  assert.ok(dived);
  assert.ok(k.z > .5, 'towards the ball');
});

test('touches are longer in space than under pressure, and always come back to the boot', () => {
  const gaps = {};
  for (const [mode, speed] of [['close', 3], ['carry', 4.4], ['sprint', 5.7]]) {
    const m = setup(), p = m.owner;
    Object.assign(p, { x: 0, z: 0, angle: 0, vx: 0, vz: speed, speed, dribbleMode: mode });
    m.ball = { x: 0, y: .15, z: .4 };
    let far = 0, touches = 0, last = Infinity;
    for (let i = 0; i < 300; i++) {
      p.z += speed * DT;
      p.phase += DT * Math.PI * 2 * 1.5;
      m.updateDribble(p, DT);
      const gap = m.ball.z - p.z;
      far = Math.max(far, gap);
      if (p.touchIn > last) { touches++; assert.ok(gap < .75, `${mode} touch at ${gap}`); }
      last = p.touchIn;
      assert.ok(gap > .1);
    }
    gaps[mode] = far;
    assert.ok(touches >= 3);
  }
  assert.ok(gaps.close < gaps.carry && gaps.carry < gaps.sprint);
  assert.ok(gaps.sprint > 1);
});

test('a successful feint unbalances the defender and releases the dribbler', () => {
  for (const roll of [.1, .5, .75, .9]) {
    const m = setup(() => .5), p = m.owner, q = m.players[12];
    Object.assign(p, { x: 0, z: 0, angle: 0, vx: 0, vz: 3, speed: 3 });
    Object.assign(q, { x: .3, z: 2.4 });
    m.ball = { x: 0, y: .15, z: .5 };
    const rolls = [roll, .5, .1];
    m.random = () => rolls.length ? rolls.shift() : .99;
    m.startFeint(q);
    assert.equal(p.action, 'feint');
    let bitten = false;
    for (let i = 0; i < 70; i++) { m.update(DT); bitten ||= q.action === 'wrongfoot'; if (!m.feint) break; }
    assert.ok(bitten);
    assert.equal(m.owner, p);
    assert.ok(p.burst > 0);
    assert.equal(p.spin, 0);
  }
});

test('traps and feints keep most of the running speed', () => {
  const run = start => {
    const m = setup(() => .99), p = m.owner;
    m.players.forEach(q => { if (q !== p) q.x = q.team ? 45 : -45; });
    Object.assign(p, { x: 0, z: 0, angle: Math.PI / 2, vx: 5, vz: 0, speed: 5 });
    m.ball = { x: .5, y: .15, z: 0 };
    m.cooldown = 9;
    start(m, p);
    let slowest = Infinity, time = 0;
    while ((m.control || m.feint) && time < 2) { m.update(DT); time += DT; slowest = Math.min(slowest, p.speed); }
    return { slowest, time };
  };
  const trap = run((m, p) => m.startControl(p, 'foot'));
  assert.ok(trap.slowest > 3.2 && trap.time < .5, JSON.stringify(trap));
  const feint = run((m, p) => { m.random = () => .1; m.startFeint(m.players[12]); m.random = () => .99; });
  assert.ok(feint.slowest > 3.8 && feint.time < .6, JSON.stringify(feint));
});

test('poses stay finite and above ground through live play and every celebration', () => {
  for (let seed = 1; seed <= 3; seed++) {
    const m = setup(lcg(seed));
    const models = m.players.map(p => createPlayer(p, countries[p.team]));
    const run = steps => {
      for (let i = 0; i < steps; i++) {
        m.update(DT);
        m.players.forEach((p, n) => {
          posePlayer(models[n], p, m.ball, m.flight, DT);
          if (i % 7) return;
          for (const o of [models[n].head, models[n].pelvis, ...models[n].legs.map(l => l.ankle)]) {
            const at = world(o);
            assert.ok(Number.isFinite(at.x + at.y + at.z));
            assert.ok(at.y > -.05, `${p.action} ${p.emote} at ${at.y}`);
          }
        });
      }
    };
    run(900);
    for (const roll of seed === 1 ? [.1, .3] : seed === 2 ? [.5, .7] : [.9]) {
      const live = m.random;
      m.kickoff(0);
      Object.assign(m.players[9], { x: 40, z: 5 });
      m.random = () => roll;
      m.startCelebration(0, 1);
      m.random = live;
      run(400);
    }
  }
});
