import * as THREE from 'three';
import { clamp, smoothstep } from './math.js';
import { aimLimb, SHIN } from './limb-ik.js';
import { sampleClip } from './motion-clips.js';

// Pose building blocks shared by the footballers and the basketball players.
// A model is { g, pelvis, torso, head, legs, arms, heightScale }; `shin`,
// `forearm` (elbow to palm) and `ground` override the football rig's values.
const target = new THREE.Vector3(), point = new THREE.Vector3(), elbowPole = new THREE.Vector3();
const ankleLevel = new THREE.Quaternion();
export const toward = (joint, axis, value, weight) => { joint.rotation[axis] += (value - joint.rotation[axis]) * weight; };
// 0 -> 1 -> 0 over the unit interval, zero outside it.
export const hump = t => t <= 0 || t >= 1 ? 0 : Math.sin(t * Math.PI);

// Reach the foot to a world point, keeping the sole level with the ground.
export function reachFoot(model, leg, world, pole, weight) {
  aimLimb(leg.hip, leg.knee, model.shin ?? SHIN, world, pole, weight);
  ankleLevel.copy(model.pelvis.quaternion).multiply(leg.hip.quaternion).multiply(leg.knee.quaternion).invert();
  leg.ankle.quaternion.slerp(ankleLevel, weight);
}

// Put a hand on a point given in chest space (shoulders at y .465).
export function placeHand(model, arm, x, y, z, weight) {
  if (weight <= 0) return;
  model.torso.localToWorld(target.set(x, y, z));
  elbowPole.set(arm.side, -.35, -.35);
  aimLimb(arm.shoulder, arm.elbow, model.forearm ?? .285, target, elbowPole, weight);
}

export function poseArm(arm, pitch, out, elbow, weight = 1, twist = 0) {
  toward(arm.shoulder, 'x', pitch, weight);
  toward(arm.shoulder, 'y', arm.side * twist, weight);
  toward(arm.shoulder, 'z', arm.side * out, weight);
  toward(arm.elbow, 'x', elbow, weight);
}

export function applyClip(model, name, at, { mirror = false, weight = 1, arms = 1 } = {}) {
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

export function restOnTurf(model, weight, liftOnly = false) {
  model.g.updateMatrixWorld(true);
  const ground = model.ground ?? .04;
  let lowest = Infinity;
  for (const [joint, x, y, z, radius] of supports(model)) {
    joint.localToWorld(point.set(x, y, z));
    lowest = Math.min(lowest, point.y - radius * model.heightScale);
  }
  if (!liftOnly || lowest < ground) model.g.position.y += (ground - lowest) * weight;
}

// Idle life: breathing, weight shifting and small arm/head drift so
// standing players never freeze like mannequins.
export function idleLife(model, p, amount, ready = 0) {
  const { pelvis, torso, head, arms } = model;
  const idleT = (p.animTime || 0) + (p.id || 0) * 1.37;
  if (amount > 0 && p.animTime) {
    const shift = Math.sin(idleT * .55);
    pelvis.position.x += shift * .022 * amount * (1 - ready);
    torso.rotation.x += Math.sin(idleT * 1.9) * .012 * amount;
    torso.rotation.z += -shift * .022 * amount;
    head.rotation.y += Math.sin(idleT * .45 + (p.id || 0) * 1.7) * .10 * amount;
    for (let i = 0; i < 2; i++) {
      arms[i].shoulder.rotation.z += arms[i].side * Math.sin(idleT * 1.1 + i * 2.4) * .03 * amount;
      arms[i].elbow.rotation.x += Math.sin(idleT * 1.3 + i * 1.1) * .05 * amount;
    }
  }
}

// Inertial blending: when the driving action changes, remember how far the
// last displayed pose was from the new one and let that offset decay, so
// steady motion is never lagged and contacts stay exact once settled.
const identity = new THREE.Quaternion(), offset = new THREE.Quaternion();
export function settle(model, p, key, duration, dt) {
  const joints = model.joints ??= [model.pelvis, model.torso, model.head,
    ...model.legs.flatMap(l => [l.hip, l.knee, l.ankle]), ...model.arms.flatMap(a => [a.shoulder, a.elbow])];
  const height = () => model.g.position.y;
  let b = model.blend;
  if (!b) b = model.blend = { key, age: 1, x: p.x, z: p.z, y: height(), lift: 0,
    last: joints.map(o => o.quaternion.clone()), off: joints.map(() => new THREE.Quaternion()) };
  if (Math.hypot(p.x - b.x, p.z - b.z) > 1.5) { b.key = key; b.age = 1; } // a cut, not a movement
  else if (key !== b.key) {
    b.key = key;
    b.age = 0;
    b.duration = duration;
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
