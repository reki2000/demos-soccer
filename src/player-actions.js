import { clamp, damp, smoothstep, arcPoint } from './math.js';
import { HIP_HEIGHT } from './limb-ik.js';

// Self-contained physical actions of one player: jumps, keeper dives and the
// fall timeline. The match decides when they start; posePlayer reads the
// plain numbers they leave on the player (also stored in replay frames).
const GRAVITY = 9.8;
const LOAD = .17, ABSORB = .30;

export const isDown = p => !!p.fall || !!p.dive || p.action === 'slideup' || p.slideTime > 0;

// Ball position `ahead` seconds from now on its current flight.
export function flightPoint(f, ball, ahead) {
  if (f.header) {
    return { x: ball.x + f.vx * ahead, z: ball.z + f.vz * ahead,
      y: Math.max(.15, ball.y + (f.vy - GRAVITY * f.elapsed) * ahead - GRAVITY / 2 * ahead * ahead) };
  }
  const t = f.progress + ahead / Math.max(.1, f.duration);
  return arcPoint({ x: f.x, y: f.startY ?? .15, z: f.z }, { x: f.tx, y: .15, z: f.tz }, t, f.peak ?? (f.shot ? 1.3 : 1.5));
}

// Where a descending ball comes down through `height`.
export function descentPoint(f, height) {
  const from = { x: f.x, y: f.startY ?? .15, z: f.z }, to = { x: f.tx, y: .15, z: f.tz };
  let t = 1;
  while (t > .5 && arcPoint(from, to, t, f.peak).y < height) t -= .01;
  return arcPoint(from, to, t, f.peak);
}

export const leapLead = height => LOAD + Math.sqrt(2 * height / GRAVITY);

export function startLeap(p, height, drift = null) {
  if (p.leap || isDown(p)) return;
  p.leap = { elapsed: 0, launch: Math.sqrt(2 * GRAVITY * height), drift };
}

export function updateLeap(p, dt) {
  if (!p.leap) { p.jumpPhase = p.jump = 0; return; }
  const leap = p.leap, flight = 2 * leap.launch / GRAVITY;
  leap.elapsed += dt;
  const t = leap.elapsed - LOAD;
  if (t < 0) p.jumpPhase = leap.elapsed / LOAD;
  else if (t < flight) p.jumpPhase = 1 + t / flight;
  else p.jumpPhase = 2 + (t - flight) / ABSORB;
  p.jump = t > 0 && t < flight ? leap.launch * t - GRAVITY / 2 * t * t : 0;
  if (p.jumpPhase >= 3) { p.leap = null; p.jumpPhase = p.jump = 0; }
}

// `across` is the signed distance to the ball's path in the keeper's own
// frame, `height` its height there and `time` the seconds left to reach it.
export function startDive(p, across, height, time) {
  const side = Math.sign(across) || 1;
  // High balls keep the body steeper so the hands climb; low ones lie flat.
  const roll = 1.45 - .55 * smoothstep((height - .9) / 1.3);
  const reach = 1.05 * Math.sin(roll) + .1;
  const flight = Math.max(.16, time - .06);
  const start = .72;
  const wanted = clamp(height - 1.05 * Math.cos(roll) - .1, .16, 1.5);
  const launch = clamp((wanted - start) / flight + GRAVITY / 2 * flight, -.6, 3.3);
  p.dive = { side, roll, start, launch, elapsed: 0, landed: 0, fromLow: p.keeperLow || 0,
    speed: clamp((Math.abs(across) - reach) / flight, .4, 4.9) };
  p.diveSide = side;
  p.leap = null;
  p.jump = p.jumpPhase = 0;
}

const GET_UP = 1.35;
export function updateDive(p, dt) {
  const d = p.dive;
  if (!d) return;
  d.elapsed += dt;
  p.keeperStretch = smoothstep(d.elapsed / .20);
  if (!d.landed) {
    p.diveHip = d.start + d.launch * d.elapsed - GRAVITY / 2 * d.elapsed * d.elapsed;
    p.diveRoll = d.roll * smoothstep(d.elapsed / .24);
    const fall = (d.launch + Math.sqrt(d.launch * d.launch + 2 * GRAVITY * (d.start - .17))) / GRAVITY;
    p.diveStage = clamp(d.elapsed / fall, .01, 1);
    if (d.elapsed >= fall) { d.landed = .0001; p.diveHip = .17; }
  } else {
    d.landed += dt;
    d.speed *= Math.exp(-dt * 6.5);
    p.diveStage = 1 + clamp(d.landed / GET_UP, .0001, 1);
  }
  const travel = d.side * d.speed * smoothstep(d.elapsed / .12) * dt;
  p.x = clamp(p.x + Math.cos(p.angle) * travel, -52.4, 52.4);
  p.z = clamp(p.z - Math.sin(p.angle) * travel, -33.5, 33.5);
  p.vx = p.vz = p.speed = p.running = 0;
  p.accel = 0;
  if (d.landed >= GET_UP) endDive(p);
}

export function endDive(p) {
  p.dive = null;
  Object.assign(p, { diveStage: 0, keeperStretch: 0, diveHip: HIP_HEIGHT, diveRoll: 0, keeperDive: 0, keeperLow: 0 });
}
// Seconds until a diving keeper is back on their feet.
export const diveLeft = p => !p.dive ? 0 : p.dive.landed ? GET_UP - p.dive.landed : GET_UP + .35;

export function startFall(p, style, side) {
  p.fall = { elapsed: 0, vx: p.vx || 0, vz: p.vz || 0 };
  p.fallAmount = p.fallTime = 0;
  p.fallStyle = style;
  p.fallSide = side;
  p.action = 'fall';
}

export function updateFall(p, dt) {
  const fall = p.fall;
  if (!fall) return;
  fall.elapsed += dt;
  const t = p.fallTime = fall.elapsed;
  p.fallAmount = t < .55 ? smoothstep(t / .55) : t < 1.8 ? 1 : 1 - smoothstep((t - 1.8) / 1.4);
  p.fallRecover = clamp((t - 1.8) / 1.4, 0, 1);
  p.speed = p.running = 0;
  // Momentum carries the body on, then the turf stops it.
  const slide = Math.min(dt, .1);
  p.x = clamp(p.x + fall.vx * slide, -52, 52);
  p.z = clamp(p.z + fall.vz * slide, -33.5, 33.5);
  const drag = Math.exp(-dt * (t < .45 ? 1.8 : 6));
  fall.vx *= drag; fall.vz *= drag;
  if (t >= 3.2) {
    p.fall = null;
    p.fallAmount = p.fallRecover = p.fallTime = 0;
    p.action = 'idle';
  }
}

// Breathing, settling and gesture timers while a player is not being steered.
export function idleTick(p, dt) {
  p.animTime = (p.animTime || 0) + dt;
  if (p.emote) p.emoteTime = (p.emoteTime || 0) + dt;
  if (p.actionTime > 0) {
    p.actionTime = Math.max(0, p.actionTime - dt);
    if (!p.actionTime) { p.action = 'idle'; p.emote = null; }
  }
  const ease = damp(dt, 5);
  p.accel = (p.accel || 0) * (1 - ease);
  p.turnRate = 0;
  p.ready = (p.ready || 0) * (1 - ease);
  p.closeControl = (p.closeControl || 0) * (1 - ease);
  p.sidestep = 0;
  if (!p.dive) for (const key of ['keeperReach', 'keeperLow', 'keeperDive']) p[key] = (p[key] || 0) * (1 - ease);
}
