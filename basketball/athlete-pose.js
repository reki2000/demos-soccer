import * as THREE from 'three';
import { angleDelta, clamp, damp, lerp, smoothstep } from '../src/math.js';
import { aimLimb } from '../src/limb-ik.js';
import { gaitPose, bodyLean, strideTempo, solveLeg } from '../src/gait.js';
import { toward, hump, poseArm, applyClip, restOnTurf, idleLife, settle } from '../src/pose-kit.js';
import { poseEmote } from '../src/emotes.js';
import { HIP_HEIGHT, FOREARM } from './athlete.js';
import { guardPose } from './guard-pose.js';
import { defenseAnimationState, guardShuffle } from './defensive-motion.js';
import { runningLegPose, LEG_LENGTHS } from './leg-gait.js';
import { jumpHeight, LANDING } from './athletic-motion.js';
import { BALL_RADIUS, PASS_CATCH } from './ball-motion.js';
import { strideOf } from './tactics.js';
import { COURT } from './court.js';

// Layers, bottom to top: running or defensive footwork, stance and jump,
// arms, gestures and falls, then both hands reaching the actual ball.
// Finally settle() melts away jumps between unrelated actions.
const ANKLE = .115;            // ankle above the floor when the sole is flat
const target = new THREE.Vector3(), bend = new THREE.Vector3(), shoulder = new THREE.Vector3();
const planar = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// Reach a palm to an offset from the ball, given along the body's axes.
function palmTo(model, i, ball, right, up, ahead, amount) {
  if (amount <= 0) return;
  const { shoulder: upper, elbow, wrist, side } = model.arms[i];
  const yaw = model.g.rotation.y, c = Math.cos(yaw), s = Math.sin(yaw);
  target.set(ball.x + c * right + s * ahead, ball.y + up, ball.z - s * right + c * ahead);
  bend.set(side * .35, -1, -.42);
  aimLimb(upper, elbow, FOREARM, target, bend, amount);
  wrist.rotation.x *= 1 - amount;
}
const cradle = (model, ball, amount, up = .02) => {
  for (let i = 0; i < 2; i++) palmTo(model, i, ball, model.arms[i].side * .11, up, -.02, amount);
};

// How the rig is used this frame: one record, so the layers below only
// combine weights and never look at the match themselves.
function readSituation(model, p, match) {
  const flight = match.flight, ball = match.ball, control = match.ballControl;
  const act = p.act, t = act?.t ?? 0;
  const motion = defenseAnimationState(match, p, p.fall || p.glide ? null : guardPose(match, p));
  const restart = match.scoredInbound ?? match.ballReturn, ft = match.freeThrows;
  const incoming = flight?.kind === 'pass' && flight.to === p.id;
  const untilCatch = incoming ? flight.duration * (1 - flight.t) - PASS_CATCH : Infinity;
  const owner = match.owner === p;
  // Someone bending down for, or holding, a dead ball.
  let holding = 0, stooping = 0;
  if (restart?.picker === p.id) {
    if (restart.phase === 'pickup') holding = smoothstep(restart.lifted / .16);
    else if (restart.phase === 'held') holding = 1;
    else if (restart.phase === 'approach') stooping = .8 * smoothstep(1 - (planar(p, ball) - .55) / .6);
  }
  if (ft?.state === 'setup') {
    if (p.id === ft.helper) holding = ft.phase === 'pickup' ? smoothstep(ft.at / .16) : 0;
    if (p.id === ft.helper && ft.phase === 'loose') stooping = .8 * smoothstep(1 - (planar(p, ball) - .55) / .6);
    if (p.id === ft.shooter) holding = ft.phase === 'toss' ? smoothstep((ft.at / ft.tossTime - .6) / .3)
      : ft.phase === 'ritual' && (ft.at < .2 || ft.at > 1.42) ? 1 : 0;
  }
  const secure = owner && ['secure', 'pump'].includes(control?.mode);
  if (secure) holding = 1;
  const dribbling = owner && control?.mode === 'dribble' || ft?.phase === 'ritual' && ft.state === 'setup' && ft.shooter === p.id && !holding;
  const jump = p.jump, height = jumpHeight(p);
  const load = !jump?.load ? 0 : jump.elapsed < 0 ? smoothstep((1 + jump.elapsed / jump.load) / .75) : 1 - smoothstep(jump.elapsed / .13);
  return { match, flight, ball, control, act, t, guard: motion.guard, running: motion.runFacing, ft, incoming, untilCatch,
    holding, stooping, dribbling, owner, height, jump,
    load,
    air: jump && jump.elapsed > 0 ? smoothstep(jump.elapsed / .12) * (1 - smoothstep((jump.elapsed / jump.duration - .72) / .28)) : 0,
    land: p.landing > 0 ? Math.sin(Math.PI * (p.landing / LANDING) ** .7) : 0,
    raise: ft?.state === 'setup' && ft.shooter === p.id ? ft.raise || 0 : 0 };
}

export function poseAthlete(model, p, match, dt) {
  const { g, pelvis, torso, head, legs, arms, heightScale } = model;
  const now = readSituation(model, p, match);
  const { guard, act, t, ball, height, jump, load, air, land, holding, dribbling, flight } = now;
  const step = dt === undefined ? 1 : Math.min(dt, .08);
  const speed = p.speed || 0;

  // Defenders square up to their man; everyone else follows the simulation.
  const facing = guard ? guard.faceAngle : p.heading ?? 0;
  model.yaw ??= facing;
  model.yaw += angleDelta(facing, model.yaw) * (dt === undefined ? 1 : damp(step, guard ? 7 : now.owner || act ? 30 : 13));
  const yaw = model.yaw;
  g.position.set(p.x, height + (p.lift || 0), p.z);
  g.rotation.set(0, yaw + (p.spin || 0), 0);

  // --- Footwork -----------------------------------------------------------
  const tempo = strideTempo(strideOf(p)), phase = p.stride ?? p.phase;
  const gait = gaitPose(phase, speed, heightScale, tempo);
  const swing = gaitPose(phase - .45, speed, heightScale, tempo);
  const run = gait.moving, sprint = smoothstep((speed - .9) / 2.6);
  let along = 1, across = 0;
  if (Math.hypot(p.vx, p.vz) > .15) {
    const travel = Math.atan2(p.vx, p.vz) - yaw - (p.spin || 0);
    along = Math.cos(travel); across = Math.sin(travel);
  }
  const shuffle = guard ? guardShuffle(p, yaw) : null;
  model.guard = lerp(model.guard ?? (guard ? 1 : 0), guard ? 1 : 0, dt === undefined ? 1 : damp(step, 9));
  const stance = model.guard;
  if (shuffle) shuffle.groundOffset = -.081 * shuffle.amount;

  // --- Weights ------------------------------------------------------------
  const low = now.owner ? p.low || 0 : 0;
  const shooting = act && ['shot', 'layup', 'dunk', 'freeThrow'].includes(act.name) ? act : null;
  const follow = act ? 1 - smoothstep((t - act.duration + .3) / .3) : 0;
  const passing = act?.name === 'pass' ? hump(clamp(t / act.duration, 0, 1) ** .6) : 0;
  const swipe = act?.name === 'swipe' ? hump(t / act.duration) : 0;
  const pump = act?.name === 'pump' ? hump(t / act.duration) : 0;
  const beaten = clamp((p.beaten || 0) / .3, 0, 1) * hump(clamp((.62 - (p.beaten || 0)) / .62, .12, .9));
  const feint = p.feint;
  // Lean one way, then push off to the other.
  const sway = feint ? feint.side * Math.sin(clamp(feint.t / .62, 0, 1) * Math.PI * 2) : 0;
  const sell = Math.abs(sway), sellSide = Math.sign(sway);
  const hesitate = feint?.style === 'hesi' ? hump(feint.t / .42) : 0;
  const screen = match.possession === p.team && p.plan === 'screen' && !guard && !match.pause && !match.freeThrows && !now.incoming
    && match.owner !== p ? 1 - smoothstep((speed - .5) / .7) : 0;
  model.screen = lerp(model.screen ?? 0, screen, damp(step, 8));
  const screening = model.screen;
  const receive = now.incoming ? smoothstep(1 - Math.max(0, now.untilCatch) / .34) : 0;
  const boards = ['shot', 'rebound'].includes(flight?.kind) && !shooting && !p.jump && !p.fall
    && planar(p, match.basket(flight.team)) < 3.6 ? 1 - .6 * run * sprint : 0;
  model.boards = lerp(model.boards ?? 0, boards, damp(step, 9));
  const box = model.boards;
  // Reaching for a ball below the waist folds the hips and the knees.
  model.stoop = lerp(model.stoop ?? 0, Math.max(holding, now.stooping) * clamp((.98 - ball.y) / .8, 0, 1), damp(step, 13));
  const stoop = model.stoop;
  // Roles flip from one frame to the next; knees and hands need longer.
  model.drop = lerp(model.drop ?? 0, guard?.crouch ?? 0, damp(step, 10));
  const drop = model.drop;
  const hanging = jump?.hang > 0 || jump?.grip && jump.elapsed < jump.duration * .56;

  const crouch = drop * .85 + .05 * stance + .10 * low + .17 * load + .15 * land + .035 * receive + .10 * box * (1 - air)
    + .34 * stoop + .07 * screening + .05 * swipe + .05 * passing + .10 * beaten + .05 * sell - .03 * hesitate + .07 * hump(now.raise) + .03 * pump;
  const hipOffset = lerp(gait.hipOffset * .9 - .010 * (1 - run), -.02, Math.max(stance * .6, air)) - crouch;
  pelvis.position.set(Math.cos(phase + .25) * .012 * run * (1 - air), HIP_HEIGHT + model.hipRise + hipOffset, -.10 * stoop);

  const lean = bodyLean(speed, p.turnRate || 0, p.accel || 0);
  const stride = Math.cos(phase + .25), beat = Math.sin(phase);
  const grounded = 1 - air;
  const pitch = ((.05 + .15 * sprint) * along * run + lean.pitch * along) * grounded * (1 - stance * .6);
  pelvis.rotation.set(
    pitch * .42 + .10 * low + .10 * box * grounded + .22 * stoop + .08 * drop * 4 * stance * grounded,
    stride * (.06 + .10 * sprint) * along * run * grounded * (1 - stance),
    (beat * .035 * run + lean.roll * .45 - across * .04 * run) * grounded);
  torso.rotation.set(
    pitch * .58 + .13 * low + .07 * stance + .30 * load + .22 * land + .62 * stoop + .10 * box * grounded
      + .16 * passing + .16 * swipe + .06 * receive - .14 * beaten - .12 * hesitate * (1 - low) - .05 * pump,
    -stride * (.10 + .15 * sprint) * along * run * grounded * (1 - stance),
    (-beat * .03 * run + lean.roll * .55 - across * .05 * run) * grounded - sellSide * .24 * sell + beaten * .26 * (p.id % 2 ? 1 : -1));
  // Bring the off shoulder between the defender and the ball.
  if (dribbling && now.control) torso.rotation.y += -(now.control.hand || 1) * .30 * low;

  // --- Legs ---------------------------------------------------------------
  const thigh = LEG_LENGTHS.upper * model.legRatio, shin = LEG_LENGTHS.lower * model.legRatio;
  const plantSide = shooting?.style === 'jumper' ? 0 : -(shooting?.hand ?? 1); // take off from the opposite foot
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1, foot = gait.feet[i], leg = legs[i];
    let footZ = foot.z * along, footY = foot.y - .095 + ANKLE, footPitch = foot.pitch * (.35 + .65 * Math.max(0, along));
    let footX = foot.z * across * .8 + side * (.012 - .045 * sprint * Math.max(0, along) * run
      + .10 * low + .13 * box + .10 * stoop + .17 * screening + .10 * land + .03 * load + .06 * receive * (1 - run) + .12 * beaten + .05 * hump(now.raise));
    if (across && !foot.stance) footZ += .10 * Math.abs(across) * run;
    if (stance > .01) {
      const g2 = runningLegPose(p.phase, speed, true, side, guard?.footSpread ?? .1, p.accel, p.turnRate, shuffle);
      const reach = -(LEG_LENGTHS.upper * Math.cos(g2.hipX) + LEG_LENGTHS.lower * Math.cos(g2.hipX + g2.kneeX));
      const ahead = -(LEG_LENGTHS.upper * Math.sin(g2.hipX) + LEG_LENGTHS.lower * Math.sin(g2.hipX + g2.kneeX));
      const base = g2.stance ? ANKLE : HIP_HEIGHT + reach * Math.cos(g2.hipZ) + (shuffle?.groundOffset ?? 0);
      // A staggered stance: the inside foot half a shoe ahead.
      footZ = lerp(footZ, ahead + side * (p.id % 2 ? .07 : -.07) * (1 - run), stance);
      footX = lerp(footX, -reach * Math.sin(g2.hipZ) + side * .05, stance);
      footY = lerp(footY, Math.max(ANKLE, base), stance);
      footPitch *= 1 - stance;
    }
    // Weight goes forward onto one foot behind a pass, a swipe or a pickup.
    const front = side === (p.shootHand || 1) ? -1 : 1;
    footZ += front * (.17 * passing + .15 * swipe + .16 * stoop + .12 * low * (1 - run) + .08 * hump(now.raise));
    if (feint?.style === 'legs' && sell) footZ += side * -feint.side * .22 * sell;
    if (sell && feint.t < .3 && side === sellSide) footX += side * .20 * sell;
    if (load && shooting && plantSide) footZ += (side === plantSide ? .20 : -.22) * load;
    if (air) {
      let z = side * .03 - .05, y = ANKLE + .05, tilt = .62, x = side * .02;
      if (plantSide && ['layup', 'dunk'].includes(shooting?.style)) {
        // The free knee drives up, the take-off leg trails.
        const drive = side !== plantSide;
        z = drive ? .16 : -.24; y = ANKLE + (drive ? .42 : .14); tilt = drive ? .35 : .85;
        if (hanging) { z = -.16 - .10 * Math.sin((jump.hang || 0) * 9); y = ANKLE + (drive ? .34 : .20); tilt = .8; }
      } else if (jump?.type === 'rebound') { z = -.16; y = ANKLE + .17; tilt = .75; x = side * .09; }
      else if (jump?.type === 'contest') { z = -.10 + side * .05; y = ANKLE + .08; x = side * .04; }
      footZ = lerp(footZ, z, air); footY = lerp(footY, y, air); footX = lerp(footX, x, air); footPitch = lerp(footPitch, tilt, air);
    }
    const out = footX * (1 / Math.max(.8, heightScale)), depth = footY - pelvis.position.y;
    const swingOut = Math.atan2(out + side * .004, -depth);
    const { hipX, kneeX } = solveLeg(footZ, -Math.hypot(depth, out), thigh, shin);
    leg.hip.rotation.set(hipX - pelvis.rotation.x, 0, swingOut - pelvis.rotation.z);
    leg.knee.rotation.set(kneeX, 0, 0);
    leg.ankle.rotation.set(-(hipX + kneeX) + footPitch, 0, -swingOut);
  }

  // --- Arms ---------------------------------------------------------------
  for (let i = 0; i < 2; i++) {
    const arm = arms[i], side = arm.side, lag = swing.feet[i];
    const lagHip = solveLeg(lag.z * (.35 + .65 * Math.max(0, along)), lag.y - .095 + ANKLE - pelvis.position.y, thigh, shin).hipX;
    const drive = clamp(-lagHip - .16 * sprint, -1, 1);
    arm.shoulder.rotation.set(drive * (.60 + .45 * sprint) * run - .05 * (1 - run), -side * .16 * sprint * run,
      side * (.10 + .08 * run + .25 * Math.abs(across) * run + .45 * land + .5 * beaten + .30 * box + .10 * load));
    arm.elbow.rotation.set(-.20 - (.24 + 1.05 * sprint - drive * .40 * sprint) * run - .40 * land - .7 * box, 0, 0);
    arm.wrist.rotation.set(-.12, 0, 0);
    if (guard) {
      const aim = guard.arms[i], pose = (model.guardArms ??= guard.arms.map(a => ({ ...a })))[i];
      for (const key in aim) pose[key] = lerp(pose[key], aim[key], damp(step, 11));
      const w = stance * (1 - swipe);
      toward(arm.shoulder, 'x', pose.shoulderX, w); toward(arm.shoulder, 'y', 0, w); toward(arm.shoulder, 'z', pose.shoulderZ, w);
      toward(arm.elbow, 'x', pose.elbowX, w); toward(arm.elbow, 'z', pose.elbowZ, w);
      toward(arm.wrist, 'x', pose.wristX, w);
    }
    if (box && !guard) poseArm(arm, -.95, .75, -1.25, box * grounded);
    if (beaten) poseArm(arm, side * .5 - .3, 1.05, -.6, beaten);
    if (screening) poseArm(arm, -.72, -.10, -1.75, screening, -.5);
    if (receive) poseArm(arm, -1.05, .12, -.62, receive);
    if (now.owner && dribbling) {
      // The free forearm wards the defender off, or pumps in the open floor.
      const free = side !== now.control.hand;
      if (free) poseArm(arm, -.55, .55, -1.35, clamp(low * 1.2 - .1, 0, 1), -.3);
      else poseArm(arm, -.50, .22, -.75, .8);
    }
    // Swing both arms back in the crouch and throw them up at take-off.
    if (load && !shooting) poseArm(arm, .55, .28, -.45, load);
    if (air && !shooting) {
      const up = jump?.type === 'contest' ? [-2.85, .10, -.12] : [-2.75, .20, -.25];
      const lead = jump?.type === 'contest' && i === p.id % 2 ? .55 : 0; // one hand challenges, the other balances
      poseArm(arm, up[0] + lead, up[1] + lead * .5, up[2] - lead * .8, Math.min(1, air * 1.4) * smoothstep(jump.elapsed / .24));
    }
  }
  if (p.emote && !p.fall && !holding && !receive) poseEmote(model, p, run);

  // --- Clips --------------------------------------------------------------
  const down = p.fall ? smoothstep(p.fall.at / .14) : 0;
  if (p.fall) {
    applyClip(model, p.fall.style, p.fall.at, { mirror: p.fall.side < 0, weight: down });
    g.position.y *= 1 - down;
  }
  idleLife(model, p, (1 - run) * (1 - down) * grounded * (1 - holding), stance);
  lookAround(model, p, now, down, step);
  if (p.fall) restOnTurf(model, down);

  g.updateMatrixWorld(true);
  if (!p.fall) reachBall(model, p, now, { shooting, follow, swipe, holding, hanging });
  if (dt !== undefined) {
    const key = `${act?.name ?? ''}|${p.emote ?? ''}|${p.fall?.style ?? ''}|${guard ? 1 : 0}|${jump ? 1 : 0}|${now.owner ? now.control?.mode : ''}|${now.incoming}|${holding > 0}`;
    settle(model, p, key, p.fall ? .2 : shooting ? .11 : p.emote ? .28 : .15, dt);
  }
}

function lookAround(model, p, { match, ball, owner, shooting }, down, step) {
  const { pelvis, torso, head } = model;
  const dx = ball.x - p.x, dz = ball.z - p.z, gap = Math.hypot(dx, dz);
  const bearing = Math.atan2(dx, dz) - model.g.rotation.y;
  // The ball-handler keeps the eyes up; everyone else tracks the ball.
  let yaw = owner ? 0 : .80 * Math.sin(bearing) * Math.min(gap, 1);
  let lift = owner ? 0 : Math.atan2(ball.y - p.height * .92, Math.max(gap, 1.2));
  // A passer turns his face to the receiver before the ball goes, and a
  // shooter keeps his eyes on the ring.
  const mate = p.eyeOn == null ? null : match.players[p.eyeOn];
  if (mate) {
    yaw = clamp(angleDelta(Math.atan2(mate.x - p.x, mate.z - p.z), model.g.rotation.y), -1.5, 1.5);
    lift = 0;
  } else if (shooting) {
    const rim = { x: Math.sign(Math.sin(p.heading ?? 0) || 1) * COURT.basketX, z: 0 }, far = Math.hypot(rim.x - p.x, p.z);
    if (far > .8) { yaw = angleDelta(Math.atan2(rim.x - p.x, -p.z), model.g.rotation.y); lift = Math.atan2(COURT.rimHeight - p.height * .92 - (p.jump ? .4 : 0), far); }
  }
  model.eyes = lerp(model.eyes ?? 0, mate ? 1 : 0, damp(step, 9));
  const gaze = damp(step, mate ? 13 : 9);
  model.gazeYaw = lerp(model.gazeYaw ?? 0, yaw, gaze);
  model.gazePitch = lerp(model.gazePitch ?? 0, -.62 * lift, gaze);
  if (p.emote) return;
  toward(head, 'x', clamp(-(torso.rotation.x + pelvis.rotation.x) * .75 + model.gazePitch, -.8, .5), 1 - down);
  const chest = clamp(model.gazeYaw * .25, -.3, .3) * model.eyes * (1 - down);
  torso.rotation.y += chest;
  toward(head, 'y', clamp(model.gazeYaw - (torso.rotation.y + pelvis.rotation.y) * .8, -1.2, 1.2), 1 - down);
  toward(head, 'z', -(torso.rotation.z + pelvis.rotation.z) * .6, 1 - down);
}

// Hands and ball. Weights fade in and out so that a palm never lets go of
// the ball before the simulation does.
function reachBall(model, p, now, { shooting, follow, swipe, holding, hanging }) {
  const { ball, flight, control, act, t, jump } = now;
  const { arms } = model;
  if (shooting) {
    const main = shooting.hand === 1 ? 1 : 0, off = 1 - main, one = shooting.style !== 'jumper';
    const since = t - shooting.gather, snap = smoothstep(since / .13);
    const shootArm = arms[main], guide = arms[off];
    if (since < 0) {
      const u = t / shooting.gather, side = arms[main].side;
      const rising = smoothstep((u - .35) / .4);
      // The guide hand leaves a lay-up or one-handed dunk on the way up.
      palmTo(model, main, ball, side * .10 * (1 - rising), lerp(.02, -.09, rising), lerp(-.03, -.07, rising), 1);
      poseArm(guide, -1.5, .45, -1.0, one ? rising : 0);
      palmTo(model, off, ball, -side * .11, .02, 0, one ? 1 - rising : 1);
    } else if (hanging && jump?.grip || flight?.dunk && flight.made) {
      // Through the ring and straight onto it.
      const { rim } = flight ?? {};
      target.copy(jump?.grip ?? { x: rim.x - Math.sign(rim.x) * .114, y: rim.y - .16, z: 0 });
      bend.set(shootArm.side * .3, -.4, .6);
      aimLimb(shootArm.shoulder, shootArm.elbow, FOREARM, target, bend, 1);
      poseArm(guide, -1.2, .5, -.8);
    } else {
      // Follow-through: elbow locked, wrist folded over, guide hand open.
      const dunk = shooting.style === 'dunk', layup = shooting.style === 'layup';
      poseArm(shootArm, dunk ? lerp(-2.7, -1.1, snap) : -2.72, .06, dunk ? -.45 : -.10, follow);
      toward(shootArm.wrist, 'x', layup ? .35 : -1.15 * snap, follow);
      poseArm(guide, layup || dunk ? -.9 : -2.35 + .35 * snap, layup || dunk ? .55 : .22 + .12 * snap, layup || dunk ? -.8 : -.45, follow);
      toward(guide.wrist, 'x', -.1, follow);
    }
    return;
  }
  if (act?.name === 'pass') {
    if (t < act.gather) cradle(model, ball, 1);
    else for (const arm of arms) {
      // Arms extend after the ball, thumbs turned down, then relax.
      const pitch = act.style === 'overhead' ? -1.95 : act.style === 'bounce' ? -.95 : -1.42;
      poseArm(arm, pitch, .10, -.10, follow);
      toward(arm.wrist, 'x', -.55, follow);
    }
    return;
  }
  if (holding > 0) { cradle(model, ball, holding); return; }
  if (now.raise > 0) { cradle(model, ball, 1); return; }
  if (now.dribbling) {
    const hand = control?.mode === 'dribble' ? control.hand : p.shootHand;
    // The palm rides the ball at the top and waits for it above the floor.
    const top = 1.16 - .40 * (p.low || 0);
    const sweep = control?.sweep;
    const contact = i => smoothstep((ball.y - top + .42) / .26) * (sweep && arms[i].side !== hand ? 1 - smoothstep(sweep.t / sweep.duration * 2.4) : 1);
    if (sweep) {
      palmTo(model, hand === 1 ? 0 : 1, ball, 0, BALL_RADIUS, -.02, contact(hand === 1 ? 0 : 1) * (sweep.t < sweep.duration * .5 ? 1 : 0));
      palmTo(model, hand === 1 ? 1 : 0, ball, 0, BALL_RADIUS, 0, sweep.t > sweep.duration * .5 ? contact(hand === 1 ? 1 : 0) : 0);
    } else palmTo(model, hand === 1 ? 1 : 0, ball, 0, BALL_RADIUS, -.01, contact(hand === 1 ? 1 : 0));
    return;
  }
  if (now.incoming) {
    const reach = flight.stage === 'catch' ? 1 : smoothstep(1 - Math.max(0, now.untilCatch) / .22);
    for (let i = 0; i < 2; i++) {
      const near = arms[i].side === flight.hand;
      const late = p.speed > 1.25 && !near ? smoothstep(1 - Math.max(0, now.untilCatch) / .12) * .8 : 1;
      // Hand over to the dribbling palm while the ball is brought down.
      const settleIn = flight.stage === 'catch' ? clamp(-now.untilCatch / PASS_CATCH, 0, 1) : 0;
      palmTo(model, i, ball, arms[i].side * .10 * (1 - settleIn), lerp(.02, near ? BALL_RADIUS : .02, settleIn), -.02,
        reach * late * (near ? 1 : 1 - settleIn));
    }
    return;
  }
  if (act?.name === 'block' && flight?.kind === 'shot') {
    // One long arm to the ball, for as long as it is in reach.
    const i = act.arm ??= (ball.x - p.x) * Math.cos(model.g.rotation.y) - (ball.z - p.z) * Math.sin(model.g.rotation.y) > 0 ? 1 : 0;
    arms[i].shoulder.getWorldPosition(shoulder);
    const gap = Math.hypot(shoulder.x - ball.x, shoulder.y - ball.y, shoulder.z - ball.z);
    palmTo(model, i, ball, 0, .06, -.04, smoothstep(1 - (gap - .75) / .5));
    return;
  }
  if (act?.name === 'rebound' && flight?.kind === 'rebound') {
    // Only stretch for a ball that is actually within reach.
    for (let i = 0; i < 2; i++) {
      arms[i].shoulder.getWorldPosition(shoulder);
      const gap = Math.hypot(shoulder.x - ball.x, shoulder.y - ball.y, shoulder.z - ball.z);
      palmTo(model, i, ball, arms[i].side * .11, 0, -.02, smoothstep(1 - (gap - .72) / .45));
    }
    return;
  }
  if (swipe > 0) {
    const across = (ball.x - p.x) * Math.cos(model.g.rotation.y) - (ball.z - p.z) * Math.sin(model.g.rotation.y);
    const i = act.arm ??= across > 0 ? 1 : 0;
    palmTo(model, i, ball, 0, .02, 0, swipe * (1 - smoothstep((planar(p, ball) - 1) / .8)));
  }
}
