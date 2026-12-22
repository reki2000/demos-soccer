// Match officials for both sports: they keep up with play and show their
// decisions as a queue of steps, each with an arm signal and a place to be.
import { clamp, damp, smoothstep, angleDelta } from './math.js';
import { strideFrequency } from './gait.js';
import { poseArm, placeHand } from './pose-kit.js';
import { posePlayer } from './player.js';

// Hand shapes for zero to five raised fingers.
export const COUNT = ['fist', 'point', 'two', 'three', 'four', 'open'];
const NATURAL = null, PALM_OUT = Math.PI;

// An arm in body space: [outward, up, forward], elbow bend and hand shape.
export const arm = (out, up, forward, { elbow = -.08, shape = 'open', turn = NATURAL } = {}) => {
  const length = Math.hypot(out, up, forward) || 1;
  let pitch = -Math.atan2(forward / length, -up / length);
  if (pitch > 1.2) pitch -= Math.PI * 2; // always raise an arm through the front
  return { pitch, out: Math.asin(clamp(out / length, -1, 1)), elbow, shape, turn };
};
export const WHISTLE = { mouth: true, shape: 'fist', turn: NATURAL };
export const RAISED = {
  fist: arm(.10, 1, .08, { shape: 'fist', turn: PALM_OUT }), palm: arm(.10, 1, .08, { turn: PALM_OUT }),
  three: arm(.14, 1, .08, { shape: 'three', turn: PALM_OUT }), one: arm(.12, 1, .1, { shape: 'point', turn: PALM_OUT }),
};
// Fingers held up in front of the shoulder, palm to the reader.
export const fingers = n => arm(.34, .55, .62, { elbow: -.75, shape: COUNT[n], turn: PALM_OUT });

// Points an arm at a spot on the ground plane, using the nearer arm.
export function pointAt(official, target, { up = .02, shape = 'open' } = {}) {
  const p = official.state, bearing = angleDelta(Math.atan2(target.x - p.x, target.z - p.z), p.angle);
  const x = Math.sin(bearing), z = Math.max(-.15, Math.cos(bearing)), left = x >= 0;
  return { [left ? 'left' : 'right']: arm(Math.abs(x), up, z, { shape }) };
}
// A direction of play is a spot far down the field.
export const pointAlong = (official, dir, options) => pointAt(official, { x: official.state.x + dir * 30, z: official.state.z }, options);

export class Official {
  constructor({ state, model }) {
    this.state = Object.assign(state, { vx: 0, vz: 0, speed: 0, accel: 0, turnRate: 0 });
    this.model = model;
    this.queue = [];
    this.time = 0;
    this.arms = { right: { weight: 0 }, left: { weight: 0 } };
  }

  get step() { return this.queue[0] ?? null; }

  // Steps: {seconds, signal(official, t) => {left, right}, at, face, until, tag}.
  // `at` sends the official somewhere, `until()` ends the step early.
  signal(steps) {
    this.queue = steps.map(step => ({ seconds: 1, ...step }));
    this.time = 0;
  }

  advance(dt) {
    const step = this.step;
    if (!step) return;
    this.time += dt;
    if (this.time >= step.seconds || step.until?.(this)) { this.queue.shift(); this.time = 0; }
  }

  // Accelerates towards the target; backpedals or side-steps while watching
  // `face`, and turns to run when there is ground to cover.
  move(target, face, dt, top = 6) {
    const p = this.state;
    if (dt <= 0) return;
    const dx = target.x - p.x, dz = target.z - p.z, gap = Math.hypot(dx, dz);
    const pace = gap < .35 ? 0 : Math.min(top, gap * 1.5), k = damp(dt, 4.5), before = p.speed;
    p.vx += ((gap > 0 ? dx / gap * pace : 0) - p.vx) * k;
    p.vz += ((gap > 0 ? dz / gap * pace : 0) - p.vz) * k;
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.speed = Math.hypot(p.vx, p.vz);
    p.running = clamp(p.speed / 5.2, 0, 1);
    p.accel += (clamp((p.speed - before) / dt, -6, 6) - p.accel) * damp(dt, 6);
    const look = Math.atan2(face.x - p.x, face.z - p.z), travel = Math.atan2(p.vx, p.vz);
    const wanted = p.speed > 3 ? travel : look;
    const turn = clamp(angleDelta(wanted, p.angle) * damp(dt, 7), -5 * dt, 5 * dt);
    p.angle += turn;
    p.turnRate += (turn / dt - p.turnRate) * damp(dt, 6);
    p.sidestep = p.speed > .3 ? Math.abs(Math.sin(angleDelta(travel, p.angle))) : 0;
    p.phase += dt * Math.PI * 2 * strideFrequency(p.speed) * (1 + .45 * p.sidestep);
  }

  pose(ball, dt) {
    const { model, state: p } = this, wanted = this.step?.signal?.(this, this.time) ?? {};
    posePlayer(model, p, ball);
    p.hands = {};
    for (const [name, index] of [['right', 0], ['left', 1]]) {
      const now = this.arms[name], goal = wanted[name], limb = model.arms[index];
      if (goal) {
        const k = now.weight < .02 || dt === undefined ? 1 : damp(dt, goal.quick ? 26 : 13);
        // The whistle hand is placed on the lips; other arms are angles.
        for (const key of ['pitch', 'out', 'elbow']) now[key] = (now[key] ?? goal[key] ?? 0) + ((goal[key] ?? now[key] ?? 0) - (now[key] ?? goal[key] ?? 0)) * k;
        now.shape = goal.shape;
        now.turn = goal.turn;
      }
      now.weight += ((goal && !goal.mouth ? 1 : 0) - now.weight) * (dt === undefined ? 1 : damp(dt, 9));
      now.mouth = (now.mouth ?? 0) + ((goal?.mouth ? 1 : 0) - (now.mouth ?? 0)) * (dt === undefined ? 1 : damp(dt, 11));
      const weight = smoothstep(now.weight);
      if (weight > .001 && now.pitch !== undefined) poseArm(limb, now.pitch, now.out, now.elbow, weight);
      if (now.mouth > .001) placeHand(model, limb, limb.side * .035, .655, .155, smoothstep(now.mouth));
      if (goal) p.hands[limb.side] = { shape: now.shape, weight: 1, turn: now.turn ?? -limb.side * Math.PI / 2 };
    }
  }
}

// Whistle to the lips while the other arm goes up or out.
export const whistle = (seconds, other = {}, options = {}) => ({ seconds, ...options,
  signal: (o, t) => {
    const second = typeof other === 'function' ? other(o, t) : other;
    return second.left ? { right: WHISTLE, ...second } : { left: WHISTLE, ...second };
  } });

// Nearest official to a point.
export const nearest = (officials, point) => officials.reduce((best, o) =>
  Math.hypot(o.state.x - point.x, o.state.z - point.z) < Math.hypot(best.state.x - point.x, best.state.z - point.z) ? o : best);

// Steps a target away from players so officials keep out of the play.
export function keepClear(target, players, room) {
  let { x, z } = target;
  for (const q of players) {
    const dx = x - q.x, dz = z - q.z, gap = Math.hypot(dx, dz);
    if (gap < room && gap > .01) { x += dx / gap * (room - gap); z += dz / gap * (room - gap); }
  }
  return { x, z };
}
