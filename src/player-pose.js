import * as THREE from 'three';
import { clamp, smoothstep, lerp } from './math.js';
import { aimLimb, THIGH, SHIN } from './limb-ik.js';
import { keeperShape } from './keeper.js';
import { gaitPose, bodyLean, strideTempo, solveLeg } from './gait.js';
import { sampleClip } from './motion-clips.js';

// Layers, bottom to top: directional locomotion and stance, upper-body
// gestures, key-pose clips, then contact IK (ball, gloves, planted boot).
// Finally discontinuities between actions are melted away in settle().

const target = new THREE.Vector3(), point = new THREE.Vector3();
const elbowPole = new THREE.Vector3(), kneePole = new THREE.Vector3(0, 0, 1);
const ankleLevel = new THREE.Quaternion();
const toward = (joint, axis, value, weight) => { joint.rotation[axis] += (value - joint.rotation[axis]) * weight; };
// 0 -> 1 -> 0 over the unit interval, zero outside it.
const hump = t => t <= 0 || t >= 1 ? 0 : Math.sin(t * Math.PI);

// Reach the foot to a world point, keeping the sole level with the ground.
function reachFoot(model, leg, world, pole, weight) {
  aimLimb(leg.hip, leg.knee, SHIN, world, pole, weight);
  ankleLevel.copy(model.pelvis.quaternion).multiply(leg.hip.quaternion).multiply(leg.knee.quaternion).invert();
  leg.ankle.quaternion.slerp(ankleLevel, weight);
}

// Put a hand on a point given in chest space (shoulders at y .465).
function placeHand(model, arm, x, y, z, weight) {
  if (weight <= 0) return;
  model.torso.localToWorld(target.set(x, y, z));
  elbowPole.set(arm.side, -.35, -.35);
  aimLimb(arm.shoulder, arm.elbow, .285, target, elbowPole, weight);
}

function poseArm(arm, pitch, out, elbow, weight = 1, twist = 0) {
  toward(arm.shoulder, 'x', pitch, weight);
  toward(arm.shoulder, 'y', arm.side * twist, weight);
  toward(arm.shoulder, 'z', arm.side * out, weight);
  toward(arm.elbow, 'x', elbow, weight);
}

function poseKickLegs(model, p, side, progress, weight) {
  const { g, legs, heightScale } = model;
  const release = p.kickRelease;
  const bearing = release?.angle ?? p.angle;
  const cos = Math.cos(bearing), sin = Math.sin(bearing);
  const lift = (p.jump || 0) * heightScale;
  const plantAcross = -side * .20 * heightScale;
  const plantAhead = .13 * heightScale;
  const plantX = (release?.x ?? p.x) + cos * plantAcross + sin * plantAhead;
  const plantZ = (release?.z ?? p.z) - sin * plantAcross + cos * plantAhead;
  const plant = 1 - smoothstep((progress - .30) / .47);
  const swing = smoothstep(progress / .38);
  const power = p.kickPower || 0;
  const strike = legs[side === 1 ? 1 : 0];
  const support = legs[side === 1 ? 0 : 1];

  // The support ankle stays on the release footprint through contact.
  target.set(plantX, .093 * heightScale + lift, plantZ);
  kneePole.set(-side * .14, 0, 1);
  reachFoot(model, support, target, kneePole, plant);

  // Start at the release point, then carry the boot up and across the body.
  const high = .093 + swing * (.37 + .34 * power), ahead = .29 + swing * (.13 + .22 * power);
  target.set(side * (.11 - swing * (.17 + .08 * power)), high, ahead);
  g.localToWorld(target);
  target.y = high * heightScale + lift;
  if (release) {
    const contact = 1 - swing;
    target.x += (release.ballX + cos * side * .065 - sin * .14 - target.x) * contact;
    target.z += (release.ballZ - sin * side * .065 - cos * .14 - target.z) * contact;
    if (release.ballY > .3) target.y = lerp(target.y, release.ballY - .05, contact);
  }
  kneePole.set(side * .20, 0, 1);
  reachFoot(model, strike, target, kneePole, weight);
}

function applyClip(model, name, at, { mirror = false, weight = 1, arms = 1 } = {}) {
  const pose = sampleClip(name, at, mirror);
  const { pelvis, torso, head } = model;
  [[pelvis, pose.body], [torso, pose.chest], [head, pose.head]].forEach(([joint, [x, y, z]]) => {
    toward(joint, 'x', x, weight); toward(joint, 'y', y, weight); toward(joint, 'z', z, weight);
  });
  for (let i = 0; i < 2; i++) {
    const leg = model.legs[i], arm = model.arms[i];
    const [pitch, out, knee, ankle, twist] = i ? pose.rL : pose.lL;
    toward(leg.hip, 'x', pitch, weight);
    toward(leg.hip, 'y', arm.side * twist, weight);
    toward(leg.hip, 'z', arm.side * out, weight);
    toward(leg.knee, 'x', knee, weight);
    toward(leg.ankle, 'x', ankle, weight);
    const [raise, spread, elbow, turn] = i ? pose.rA : pose.lA;
    poseArm(arm, raise, spread, elbow, weight * arms, turn);
    const [x, y, z, w] = i ? pose.rH : pose.lH;
    placeHand(model, arm, x, y, z, w * weight * arms);
  }
}

// Body parts that may bear on the turf: joint, local offset, radius.
function supports(model) {
  if (model.supports) return model.supports;
  const list = [[model.pelvis, 0, 0, 0, .15], [model.torso, 0, .36, 0, .15], [model.torso, 0, .12, 0, .14], [model.head, 0, .06, .02, .13]];
  for (const { knee, ankle } of model.legs) list.push([knee, 0, 0, 0, .065], [ankle, 0, -.04, .16, .045], [ankle, 0, -.04, -.03, .05]);
  for (const { elbow } of model.arms) list.push([elbow, 0, 0, 0, .05], [elbow, 0, -.29, 0, .05]);
  return model.supports = list;
}

function restOnTurf(model, weight, liftOnly = false) {
  model.g.updateMatrixWorld(true);
  let lowest = Infinity;
  for (const [joint, x, y, z, radius] of supports(model)) {
    joint.localToWorld(point.set(x, y, z));
    lowest = Math.min(lowest, point.y - radius * model.heightScale);
  }
  if (!liftOnly || lowest < .04) model.g.position.y += (.04 - lowest) * weight;
}

// The full-body clip that replaces locomotion, if any.
function activeClip(p, progress) {
  if (p.fallTime > 0 || p.fallAmount > 0) {
    return { name: p.fallStyle ? 'barge' : 'trip', at: p.fallTime || 0, mirror: p.fallSide < 0, ease: .14 };
  }
  if ((p.diveStage || 0) > 1) return { name: 'keeperUp', at: p.diveStage - 1, mirror: p.diveSide < 0 };
  if (p.action === 'tackle' && p.slideTime > 0) return { name: 'slide', at: p.slideTime, mirror: p.tackleSide < 0 };
  if (p.action === 'slideup') return { name: 'slideup', at: progress, mirror: p.tackleSide < 0 };
  if (p.emote === 'kneeSlide' && p.emoteTime > 0) return { name: 'kneeSlide', at: p.emoteTime };
  if (p.emote === 'despair' && p.emoteTime > 0) return { name: 'despair', at: p.emoteTime };
  return null;
}

// Celebration, dejection and protest gestures laid over standing or running.
function poseEmote(model, p, run) {
  const { torso, head, arms } = model;
  const t = p.emoteTime || 0, on = smoothstep(t / .25);
  const beat = Math.sin(t * 7.5);
  switch (p.emote) {
    case 'airplane': // arms out like wings, banking from side to side
      for (const arm of arms) poseArm(arm, -.12, 1.42 + arm.side * Math.sin(t * 2.6) * .22, -.16, on);
      torso.rotation.z += Math.sin(t * 2.6) * .20 * on;
      toward(head, 'x', -.22, on);
      break;
    case 'sky': // one, then both arms thanking the sky
      for (const arm of arms) {
        const up = on * (arm.side === 1 ? 1 : smoothstep((t - 2.6) / .5));
        poseArm(arm, -2.75 + beat * .06, .16, -.12, up);
      }
      toward(torso, 'x', -.12, on * (1 - run));
      toward(head, 'x', -.62, on * smoothstep((t - 1.6) / .8));
      break;
    case 'fists': { // alternate pumps, roaring
      const pump = smoothstep(.5 + beat * .8);
      for (const arm of arms) poseArm(arm, arm.side === 1 ? -1.0 - pump * 1.1 : -.55, .28, -1.75 + pump * .35, on);
      torso.rotation.x += (.10 - pump * .22) * on;
      toward(head, 'x', -.25, on);
      break;
    }
    case 'leap': { // spinning jump that lands wide with the arms thrown down
      const landed = smoothstep((t - 3.05) / .2) * (1 - smoothstep((t - 4.9) / .5));
      const flight = hump((t - 2.3) / .85);
      for (const arm of arms) {
        poseArm(arm, -1.5, .5, -1.6, on * (1 - landed) * (1 - flight) * .7);
        poseArm(arm, -2.7, .35, -.35, flight);
        poseArm(arm, .42, .62, -.12, landed);
      }
      toward(torso, 'x', -.24, landed);
      toward(head, 'x', -.35, landed);
      break;
    }
    case 'cheer': // both arms up, bouncing
      for (const arm of arms) poseArm(arm, -2.55 + beat * .2, .32, -.35 + beat * .12, on);
      toward(head, 'x', -.15, on);
      break;
    case 'highfive':
      poseArm(arms[0], -2.0 + Math.sin(t * 9) * .3, .2, -.45, on);
      poseArm(arms[1], -.9, .35, -1.5, on * .8);
      break;
    case 'hug':
      for (const arm of arms) {
        poseArm(arm, -1.42 - arm.side * .22, -.12, -.62, on);
      }
      torso.rotation.x += .20 * on;
      toward(head, 'y', .55, on);
      break;
    case 'handsOnHead':
      torso.rotation.x += .06 * on;
      toward(head, 'x', .18, on);
      for (const arm of arms) placeHand(model, arm, arm.side * .085, .90, .0, on);
      break;
    case 'handsOnHips':
      torso.rotation.x += .10 * on;
      toward(head, 'x', .42, on);
      for (const arm of arms) placeHand(model, arm, arm.side * .19, .06, .035, on);
      break;
    case 'headDown':
      torso.rotation.x += .20 * on;
      toward(head, 'x', .55, on);
      toward(head, 'y', Math.sin(t * 1.6) * .22, on);
      for (const arm of arms) poseArm(arm, -.05, .06, -.12, on * .8);
      break;
    case 'bentOver': // hands on knees, getting the breath back
      torso.rotation.x += .72 * on;
      toward(head, 'x', -.1, on);
      for (const arm of arms) poseArm(arm, -.98, .10, -.10, on);
      break;
    case 'appeal': { // "I got the ball": palms out, shaking the head
      for (const arm of arms) poseArm(arm, -.72 + beat * .07, .58, -.95, on, -.5);
      torso.rotation.x -= .06 * on;
      toward(head, 'y', Math.sin(t * 6) * .32, on);
      break;
    }
    case 'protest': // one arm thrown up towards the referee
      poseArm(arms[1], -2.35 + beat * .14, .22, -.3, on);
      poseArm(arms[0], -.5, .5, -.8, on);
      torso.rotation.x += .08 * on;
      break;
    case 'point': // the keeper organises the line
      poseArm(arms[p.id % 2], -1.5 + beat * .08, .35, -.15, on);
      break;
  }
}

export function posePlayer(model, p, ball, flight, dt) {
  const { g, pelvis, torso, head, legs, arms, heightScale } = model;
  const isKeeper = p.slot === 0 && !p.role;
  const speed = p.speed ?? p.running * 4;
  const tempo = strideTempo(p);
  const phase = p.phase;
  const gait = gaitPose(phase, speed, heightScale, tempo);
  const run = gait.moving, sprint = gait.sprint;
  const action = p.action;
  const keeperActive = ball && isKeeper && action !== 'kick' && action !== 'windup' && action !== 'bowl'
    && (p.keeperReach > .03 || p.keeperLow > .02 || Math.abs(p.keeperDive || 0) > .02 || p.keeperStretch > 0 || action === 'parry' || action === 'catch' || p.holding);
  const keeper = keeperActive ? keeperShape(p) : null;
  // Fade from the ready stance into the save instead of switching over.
  const saving = !keeper ? 0 : ['parry', 'catch'].includes(p.action) || p.holding ? 1
    : clamp(Math.max(p.keeperReach || 0, p.keeperStretch || 0), 0, 1);
  const remaining = flight?.target === p.id && ball && ball.y < 1.1 && Math.hypot(ball.x - p.x, ball.z - p.z) < 4
    ? (1 - flight.progress) * flight.duration : Infinity;
  const prepare = clamp(1 - remaining / .28, 0, 1) || 0;
  const side = p.receiveSide ?? 1;
  const contest = p.contest || 0;
  const actionProgress = p.actionDuration ? clamp(1 - (p.actionTime || 0) / p.actionDuration, 0, 1) : 0;
  const absorb = Math.sin(actionProgress * Math.PI);
  const chestTrap = action === 'chest' ? absorb : 0;
  const thighTrap = action === 'thigh' ? absorb : 0;
  const footTrap = ['foot', 'cushion'].includes(action) ? absorb : 0;
  // The head snaps through the ball early in the action, then recovers.
  const header = action === 'header' ? Math.sin(Math.PI * Math.sqrt(actionProgress)) : 0;
  const kick = action === 'kick' ? 1 - smoothstep((actionProgress - .46) / .54) : 0;
  const power = p.kickPower || 0;
  const kickSide = (p.profile ?? model.profile).foot === '左' ? -1 : 1;
  const windup = action === 'windup' ? hump(actionProgress) : 0;
  const stumble = action === 'stumble' ? absorb : 0;
  const wrongfoot = action === 'wrongfoot' ? absorb : 0;
  const feint = action === 'feint' ? absorb : 0;
  const feintSide = p.feintSide || 1;
  const clip = activeClip(p, actionProgress);
  const grounded = clip ? smoothstep(clip.ease ? clip.at / clip.ease : 1) : 0;

  // Jump: 0..1 loading, 1..2 airborne, 2..3 absorbing the landing.
  const j = p.jumpPhase || 0;
  const load = j > 0 ? smoothstep(j / .7) * (1 - smoothstep((j - .75) / .5)) : 0;
  const air = smoothstep((j - 1) / .35) * (1 - smoothstep((j - 1.6) / .6));
  const land = j >= 2 && j < 3 ? Math.sin(Math.PI * Math.sqrt(j - 2)) : 0;

  // Ready stance of a nearby defender or an alert keeper.
  const ready = (p.ready || 0) * (1 - kick);
  const close = p.closeControl || 0;
  const crouch = .085 * ready + .05 * close * run + .11 * contest + .10 * feint + .13 * wrongfoot
    + .20 * load + .17 * land + .05 * windup + .06 * thighTrap + .03 * chestTrap;
  const bounce = lerp(gait.hipOffset - .012 * (1 - run) - .07 * prepare - .095 * kick - crouch, -(keeper?.drop ?? 0), saving);

  // Arm swing trails the thigh by a short phase lag instead of mirroring it
  // exactly, like a real arm swing lagging behind the leg.
  const ARM_LAG = .45;
  const gaitLag = gaitPose(phase - ARM_LAG, speed, heightScale, tempo);
  const thigh = THIGH * model.legScale, shin = SHIN * model.legScale;
  const hipY = pelvis.position.y + bounce;

  // Direction of travel relative to the chest: backpedal and side-step.
  const spin = p.spin || 0;
  let along = p.strideDirection ?? 1, across = 0;
  if (p.vx != null && Math.hypot(p.vx, p.vz) > .15) {
    const travel = Math.atan2(p.vx, p.vz) - p.angle - spin;
    along = Math.cos(travel); across = Math.sin(travel);
  }
  const forward = Math.max(0, along);

  g.position.set(p.x, .045 + (bounce + (p.jump || 0)) * heightScale, p.z);
  g.rotation.set(0, p.angle + spin, 0, 'YXZ');
  const lean = bodyLean(speed, p.turnRate || 0, p.accel || 0);
  // Sprinters lean from the ankles, so the pelvis takes its share.
  const pitch = ((.05 + .17 * sprint) * along + .03 * close) * run + lean.pitch * along;
  const stride = Math.cos(phase + .25);
  const step = Math.sin(phase);
  pelvis.position.x = lerp((-kickSide * .075 * kick + feintSide * .07 * feint + stride * .012 * run), keeper?.shift ?? 0, saving);
  pelvis.position.z = 0;
  pelvis.rotation.x = pitch * .42 * (1 - kick);
  pelvis.rotation.y = stride * (.06 + .11 * sprint) * along * run * (1 - kick) - kickSide * .12 * kick - kickSide * .30 * windup;
  pelvis.rotation.z = (step * .035 * run + lean.roll * .45 - across * .05 * run) * (1 - kick);
  torso.rotation.x = pitch * .58 + .10 * ready + (action === 'shield' ? -.04 : .20) * contest
    - chestTrap * .32 + thighTrap * .06 + stumble * .42 + .10 * windup - wrongfoot * .16
    + .34 * load - .26 * air * (action === 'header' ? 0 : 1) + header * .46 + .26 * land;
  torso.rotation.y = -stride * (.11 + .16 * sprint) * along * run + (action === 'shield' ? .34 * contest : 0) + kickSide * .34 * windup;
  torso.rotation.z = -step * .03 * run + stumble * .2 + lean.roll * .55 - across * .06 * run
    + wrongfoot * .3 * (p.feintSide || 1);
  toward(torso, 'x', .09 + .20 * power, kick);
  toward(torso, 'y', -kickSide * (.28 + .22 * power), kick);
  torso.rotation.y += side * (prepare * .18 + footTrap * .22);
  toward(torso, 'z', kickSide * (.14 + .10 * power), kick);
  // The gaze stays level while the body works underneath it.
  head.rotation.x = -(torso.rotation.x + pelvis.rotation.x) * .7 + header * .30 - .22 * air + chestTrap * .55 + footTrap * .25;
  head.rotation.y = -(torso.rotation.y + pelvis.rotation.y) * .8;
  head.rotation.z = -(torso.rotation.z + pelvis.rotation.z) * .6;
  if (ball && !p.fallAmount && !p.emote) {
    const dx = ball.x - p.x, dz = ball.z - p.z;
    const distance = Math.hypot(dx, dz);
    // A player can glance across a shoulder. Targets directly behind the
    // back fade out so crossing that seam cannot snap the head side to side.
    const bearing = Math.atan2(dx, dz) - p.angle - spin;
    // A carrier in the open looks up between touches.
    const lookUp = p.touchIn > .2 ? .55 : 1;
    head.rotation.y += .65 * Math.sin(bearing) * Math.min(1, distance);
    head.rotation.x -= .38 * lookUp * Math.atan2(ball.y - 1.65, Math.max(1.4, distance));
  }

  for (let i = 0; i < 2; i++) {
    const foot = gait.feet[i], arm = arms[i], leg = legs[i], s = arm.side;
    let footZ = foot.z * along, footY = foot.y, footPitch = foot.pitch * (.35 + .65 * forward);
    // Feet land under the midline in a run and spread in a ready stance.
    let footX = foot.z * across * .8 + s * (.015 - .055 * sprint * forward * run + .15 * ready + .10 * contest
      + .13 * land + .05 * load + .06 * close * run + .16 * wrongfoot);
    if (across && !foot.stance) footZ += .10 * Math.abs(across) * run; // crossing leg passes in front
    if (p.emote === 'leap') footX += s * .24 * smoothstep((p.emoteTime - 3.0) / .15) * (1 - smoothstep((p.emoteTime - 4.9) / .5));
    const planted = s !== side ? Math.max(footTrap, prepare) : 0;
    footZ += (-.11 - footZ) * planted;
    footY += (.095 - footY) * planted;
    if (action === 'tackle' && i === 1) {
      footZ += contest * .42;
      footY += contest * .075;
    }
    if (s === side && footTrap > 0) {
      footZ += footTrap * (.40 - actionProgress * .17);
      footY += footTrap * (action === 'cushion' ? .43 : .07);
    }
    if (thighTrap && s === side) { footZ += thighTrap * .16; footY += thighTrap * .52; }
    if (air) { // trailing legs: one knee drives up, the other hangs back
      const drive = s === kickSide ? 1 : 0;
      footZ = lerp(footZ, drive ? .02 : -.26, air);
      footY = lerp(footY, .095 + (drive ? .30 : .16), air);
      footPitch = lerp(footPitch, .7, air);
    }
    if (stumble && s === kickSide) { footZ += .32 * stumble; footX += s * .10 * stumble; }
    if (feint) {
      if (p.feintStyle === 0 && s === feintSide) {
        // Step-over: around the front of the ball from inside to outside.
        const a = smoothstep(actionProgress / .62);
        footX = lerp(footX, -s * .20 + s * .62 * a, feint);
        footZ = lerp(footZ, .24 + .52 * Math.sin(a * Math.PI), feint);
        footY = lerp(footY, .11 + .22 * Math.sin(a * Math.PI), feint);
      } else if (p.feintStyle === 1 && s === feintSide) {
        footX += s * .34 * feint;
        footZ = lerp(footZ, .20, feint);
        footY = lerp(footY, .095, feint * .8);
      } else if (p.feintStyle < 2) {
        footZ = lerp(footZ, -.10, feint);
        footY = lerp(footY, .095, feint * .8);
      }
    }
    if (windup && s === kickSide) {
      footZ = lerp(footZ, -.52 - .10 * power, windup);
      footY = lerp(footY, .42 + .16 * power, windup);
      footPitch = lerp(footPitch, .9, windup);
      footX += s * .07 * windup;
    } else if (windup) {
      footZ = lerp(footZ, .16, windup);
      footY = lerp(footY, .095, windup);
    }
    // Two-bone inverse kinematics keeps the supporting boot close to the ground.
    const depth = footY - hipY;
    const swingOut = Math.atan2(footX, -depth);
    const { hipX, kneeX } = solveLeg(footZ, -Math.hypot(depth, footX), thigh, shin);
    leg.hip.rotation.set(hipX - pelvis.rotation.x, s === side ? side * footTrap * .65 : 0, swingOut);
    leg.knee.rotation.set(kneeX, 0, 0);
    leg.ankle.rotation.set(-(hipX + kneeX) + footPitch, 0, -swingOut);

    // Oppose the thigh with a natural lag. Sprinting drives a bent elbow from
    // the hip pocket to chin height; walking lets a nearly straight arm swing.
    const lagged = gaitLag.feet[i];
    const lagHip = solveLeg(lagged.z * (.35 + .65 * forward), lagged.y - hipY, thigh, shin).hipX;
    const drive = clamp(-lagHip - .18 * sprint, -1, 1);
    arm.shoulder.rotation.x = drive * (.60 + .50 * sprint) * run + (.10 * sprint - .06) * run - contest * .15;
    arm.shoulder.rotation.y = -s * .16 * sprint * run;
    arm.shoulder.rotation.z = s * (.09 + (.10 - .03 * sprint) * run + .65 * contest + chestTrap * .72 + thighTrap * .6 + footTrap * .3
      + header * .35 + .32 * ready + .22 * close * run + .75 * stumble + .8 * wrongfoot + .25 * Math.abs(across) * run
      + .5 * land + .09 * clamp(-(p.accel || 0), 0, 5) * run);
    arm.elbow.rotation.set(-.16 - (.22 + 1.12 * sprint - drive * .42 * sprint) * run - .35 * contest - chestTrap * .7
      - .45 * ready - .3 * thighTrap - .3 * close * run, 0, 0);
    if (load || air) {
      poseArm(arm, .75, .25, -.35, load);
      poseArm(arm, action === 'header' ? -.35 : -1.15, .85, -1.0, air);
    }
    if (feint) poseArm(arm, s === feintSide ? -.35 : .15, .85, -.6, feint * .9);
    if (windup) poseArm(arm, s === kickSide ? .55 : -.75, s === kickSide ? .5 : .95, -.5, windup);
    if (isKeeper && action !== 'kick' && action !== 'throw' && action !== 'windup') {
      const reach = p.keeperReach || 0, dive = p.keeperDive || 0;
      arm.shoulder.rotation.x = -.35 - reach * 1.25;
      arm.shoulder.rotation.y = 0;
      arm.shoulder.rotation.z = s * (.32 - reach * .22) - dive * .35;
      arm.elbow.rotation.x = -.55 - .25 * ready + reach * .2;
      torso.rotation.z = -dive * .38;
      torso.rotation.x = .12 + .12 * ready + reach * .12;
    }
    if (action === 'throw') {
      // Ball taken behind the head, then whipped over it.
      const whip = smoothstep((actionProgress - .45) / .4);
      poseArm(arm, -2.95 + whip * 1.6, .10, -1.35 + whip * 1.1);
    }
    if (kick > 0) {
      const balance = s === kickSide;
      arm.shoulder.rotation.x += ((balance ? .36 : -.65 - .25 * power) - arm.shoulder.rotation.x) * kick;
      arm.shoulder.rotation.y *= 1 - kick;
      arm.shoulder.rotation.z += (s * (balance ? .45 : .82) - arm.shoulder.rotation.z) * kick;
      arm.elbow.rotation.x += ((balance ? -.46 : -.79) - arm.elbow.rotation.x) * kick;
    }
  }
  if (feint) {
    // Sell the wrong direction with the shoulders; the hips stay honest.
    const sell = p.feintStyle === 1 ? 1.35 : p.feintStyle === 0 ? .85 : .3;
    torso.rotation.z -= feintSide * .27 * sell * feint;
    torso.rotation.y += feintSide * .30 * sell * feint;
    torso.rotation.x += .12 * feint;
  }
  if (action === 'throw') torso.rotation.x += lerp(-.32, .24, smoothstep((actionProgress - .4) / .4));
  if (action === 'bowl') {
    // Overarm throw from the keeper: cocked behind the ear, then released.
    const arm = arms[kickSide === 1 ? 1 : 0], other = arms[kickSide === 1 ? 0 : 1];
    const whip = smoothstep((actionProgress - .42) / .22);
    poseArm(arm, lerp(-1.7, -2.4, smoothstep(actionProgress / .42)) + whip * 1.9, .45 - .3 * whip, -1.5 + 1.3 * whip);
    poseArm(other, -1.35 + whip * 1.7, .3, -.35);
    torso.rotation.y = kickSide * lerp(.55, -.45, whip);
    torso.rotation.x = lerp(-.12, .28, whip);
  }

  // Idle life: breathing, weight shifting and small arm/head drift so
  // standing players never freeze like mannequins.
  const idleT = (p.animTime || 0) + (p.id || 0) * 1.37, idleAmt = (1 - run) * (1 - kick) * (1 - grounded) * (keeper ? 0 : 1);
  if (idleAmt > 0 && p.animTime) {
    const shift = Math.sin(idleT * .55);
    pelvis.position.x += shift * .022 * idleAmt * (1 - ready);
    torso.rotation.x += Math.sin(idleT * 1.9) * .012 * idleAmt;
    torso.rotation.z += -shift * .022 * idleAmt;
    head.rotation.y += Math.sin(idleT * .45 + (p.id || 0) * 1.7) * .10 * idleAmt;
    for (let i = 0; i < 2; i++) {
      arms[i].shoulder.rotation.z += arms[i].side * Math.sin(idleT * 1.1 + i * 2.4) * .03 * idleAmt;
      arms[i].elbow.rotation.x += Math.sin(idleT * 1.3 + i * 1.1) * .05 * idleAmt;
    }
  }
  if (p.emote && !clip) poseEmote(model, p, run);

  if (clip) {
    const holding = isKeeper && p.holding;
    applyClip(model, clip.name, clip.at, { mirror: clip.mirror, weight: grounded });
    g.position.y += (.045 - g.position.y) * grounded;
    restOnTurf(model, grounded);
    if (holding && ball) poseGloves(model, p, ball, 1);
  } else if (kick > 0) {
    poseKickLegs(model, p, kickSide, actionProgress, kick);
  } else if (keeper) {
    poseKeeper(model, p, ball, keeper, saving);
  } else if (ball && (footTrap > .001 || prepare > 0)) {
    const localSide = (ball.x - p.x) * Math.cos(p.angle) - (ball.z - p.z) * Math.sin(p.angle);
    const useSide = footTrap > 0 ? side : (Math.sign(localSide) || side);
    const touch = footTrap > 0 ? Math.min(1, actionProgress / .20, (1 - actionProgress) / .18) : .55 * prepare;
    footToBall(model, p, ball, useSide, touch);
  } else if (ball && p.touchIn != null && action !== 'thigh' && action !== 'chest') {
    // Dribbling: the boot reaches the ball for each touch and follows through.
    const lead = action === 'windup' ? .09 : .13;
    const near = 1 - smoothstep((Math.hypot(ball.x - p.x, ball.z - p.z) - .75) / .3);
    footToBall(model, p, ball, p.touchSide || 1, near * (1 - smoothstep(p.touchIn / lead)));
    footToBall(model, p, ball, p.touchedSide || 1, near * (1 - smoothstep((p.touchAge ?? 1) / .13)));
  }
  if (action === 'bowl' && p.holding && ball) {
    const arm = arms[kickSide === 1 ? 1 : 0];
    elbowPole.set(arm.side, -.3, -.6);
    aimLimb(arm.shoulder, arm.elbow, .285, target.set(ball.x, ball.y - .06, ball.z), elbowPole, 1);
  }
  if (dt !== undefined) settle(model, p, clip, dt);
}

function footToBall(model, p, ball, side, weight) {
  if (weight <= 0) return;
  const heading = p.angle + (p.spin || 0), leg = model.legs[side === 1 ? 1 : 0];
  // A sole rolling the ball rests on top of it; otherwise contact the inside
  // edge of the boot, with the ankle just behind the ball.
  const sole = p.action === 'feint' && p.feintStyle === 3;
  const beside = sole ? 0 : .10, behind = sole ? .06 : .11;
  target.set(ball.x + Math.cos(heading) * side * beside - Math.sin(heading) * behind,
    sole ? ball.y + .19 : Math.max(.13, Math.min(.72, ball.y)),
    ball.z - Math.sin(heading) * side * beside - Math.cos(heading) * behind);
  kneePole.set(side * .12, 0, 1);
  reachFoot(model, leg, target, kneePole, weight);
}

function poseGloves(model, p, ball, blend) {
  const parry = p.action === 'parry';
  for (const arm of model.arms) {
    const primary = arm.side === (p.saveSide ?? Math.sign(p.keeperDive));
    if (parry) target.set(p.saveX, p.saveY, p.saveZ);
    else target.set(ball.x, ball.y, ball.z);
    arm.shoulder.getWorldPosition(point);
    point.sub(target).normalize();
    target.addScaledVector(point, .10);
    elbowPole.set(arm.side * .65, -1, -.4);
    aimLimb(arm.shoulder, arm.elbow, .285, target, elbowPole, blend * (parry && !primary ? .18 : 1));
  }
}

function poseKeeper(model, p, ball, keeper, saving) {
  const { pelvis, torso, head, legs, arms } = model;
  const full = keeper.full, side = p.diveSide || 1;
  [[pelvis, 0, keeper.roll * full], [torso, keeper.pitch, keeper.roll * (1 - full)]].forEach(([joint, x, z]) => {
    toward(joint, 'x', x, saving); toward(joint, 'y', 0, saving); toward(joint, 'z', z, saving);
  });
  const crouch = Math.min(1, (p.keeperLow || 0) * 1.6) * (1 - full);
  for (let i = 0; i < 2; i++) {
    const s = arms[i].side, leg = legs[i];
    if (crouch > 0) {
      const across = s * (.18 + .19 * crouch);
      const ahead = .07 + s * (p.keeperDive || 0) * .12;
      target.set(p.x + Math.cos(p.angle) * across + Math.sin(p.angle) * ahead,
        .14 + (p.jump || 0) * model.heightScale, p.z - Math.sin(p.angle) * across + Math.cos(p.angle) * ahead);
      kneePole.set(s * .55, 0, 1);
      reachFoot(model, leg, target, kneePole, crouch);
    }
    if (full > 0) {
      // Push off the near leg, which then trails; the far knee drives through.
      const push = 1 - smoothstep(((p.diveRoll || 0) - .35) / .65);
      const near = s === side;
      toward(leg.hip, 'x', near ? -.12 - .68 * push : -.62 - .2 * push, full);
      toward(leg.hip, 'y', 0, full);
      toward(leg.hip, 'z', near ? s * (.05 + .25 * push) : s * .24, full);
      toward(leg.knee, 'x', near ? .25 + 1.25 * push : 1.05 + .5 * push, full);
      toward(leg.ankle, 'x', .55 * (1 - push), full);
      toward(leg.ankle, 'z', 0, full);
      poseArm(arms[i], -2.75, .02, -.15, full);
    }
  }
  toward(head, 'z', -keeper.roll * .35, full);
  if (full > 0) restOnTurf(model, smoothstep(((p.diveStage || 0) - .55) / .35), true);
  const parry = p.action === 'parry', held = p.action === 'catch' || p.holding;
  const near = 1 - smoothstep((Math.hypot(ball.x - p.x, ball.z - p.z) - 2.2) / 3.5);
  const blend = parry ? Math.min(1, 3 * p.actionTime / p.actionDuration) : held ? 1
    : full > 0 ? near : p.keeperReach;
  poseGloves(model, p, ball, blend);
}

// Inertial blending: when the driving action changes, remember how far the
// last displayed pose was from the new one and let that offset decay, so
// steady motion is never lagged and contacts stay exact once settled.
const identity = new THREE.Quaternion(), offset = new THREE.Quaternion();
function settle(model, p, clip, dt) {
  const joints = model.joints ??= [model.pelvis, model.torso, model.head,
    ...model.legs.flatMap(l => [l.hip, l.knee, l.ankle]), ...model.arms.flatMap(a => [a.shoulder, a.elbow])];
  const height = () => model.g.position.y;
  const key = `${p.action}|${p.emote ?? ''}|${clip?.name ?? ''}|${(p.jumpPhase || 0) > 0}`;
  let b = model.blend;
  if (!b) b = model.blend = { key, age: 1, x: p.x, z: p.z, y: height(), lift: 0,
    last: joints.map(o => o.quaternion.clone()), off: joints.map(() => new THREE.Quaternion()) };
  if (Math.hypot(p.x - b.x, p.z - b.z) > 1.5) { b.key = key; b.age = 1; } // a cut, not a movement
  else if (key !== b.key) {
    b.key = key;
    b.age = 0;
    b.duration = clip ? .22 : p.action === 'kick' || p.action === 'windup' ? .09 : p.emote ? .3 : .16;
    b.lift = b.y - height();
    joints.forEach((o, i) => b.off[i].copy(b.last[i]).multiply(offset.copy(o.quaternion).invert()));
  } else b.age += dt / (b.duration || .16);
  if (b.age < 1) {
    const weight = 1 - smoothstep(b.age);
    joints.forEach((o, i) => o.quaternion.premultiply(offset.copy(identity).slerp(b.off[i], weight)));
    model.g.position.y += b.lift * weight;
  }
  b.x = p.x; b.z = p.z; b.y = height();
  joints.forEach((o, i) => b.last[i].copy(o.quaternion));
}
