// Articulated hands for close-ups. One geometry per side holds a relaxed
// hand plus morphs for the other shapes; away from the camera each player
// falls back to the plain hand built with the body.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { angleDelta, damp } from './math.js';

// Root on the palm, lengths of the three bones, thickness and splay.
const FINGERS = [
  { x: .0315, y: -.088, bones: [.038, .025, .020], r: .0108, splay: .11 },
  { x: .0105, y: -.094, bones: [.042, .028, .021], r: .0112, splay: .035 },
  { x: -.0105, y: -.091, bones: [.039, .026, .020], r: .0108, splay: -.045 },
  { x: -.0305, y: -.083, bones: [.030, .020, .018], r: .0096, splay: -.14 },
];
const THUMB = { root: [.026, -.020, .004], r: .0128 };
// Curl per finger (index to little, 1 is closed), how far fingers spread and
// where the thumb's two joints and tip are: it lies over the closed fingers
// in a fist, along the index finger at rest and away from them on a ball.
const CLOSED = [[.041, -.046, .029], [.031, -.066, .051], [.008, -.077, .057]];
const FOLDED = [[.040, -.046, .024], [.019, -.063, .036], [-.004, -.071, .037]];
export const SHAPES = {
  relaxed: { curl: [.24, .30, .36, .42], spread: .4, thumb: [[.045, -.050, .015], [.052, -.079, .026], [.049, -.100, .036]] },
  open: { curl: [.02, .02, .03, .05], spread: 1.9, thumb: [[.052, -.043, .010], [.075, -.063, .013], [.094, -.079, .013]] },
  flat: { curl: [.06, .06, .07, .09], spread: .12, thumb: [[.046, -.050, .010], [.050, -.081, .013], [.046, -.104, .014]] },
  loose: { curl: [.66, .70, .74, .78], spread: .12, thumb: [[.045, -.049, .022], [.043, -.073, .041], [.031, -.093, .050]] },
  fist: { curl: [1, 1, 1, 1], spread: .05, thumb: CLOSED },
  point: { curl: [.02, 1, 1, 1], spread: .05, thumb: [CLOSED[0], [.027, -.067, .050], [.003, -.078, .056]] },
  three: { curl: [.02, .02, .03, 1], spread: 1.6, thumb: FOLDED },
  two: { curl: [.02, .02, 1, 1], spread: 1.8, thumb: [FOLDED[0], [.020, -.066, .046], [-.003, -.076, .056]] },
  four: { curl: [.02, .02, .03, .05], spread: 1.5, thumb: FOLDED },
  grip: { curl: [.30, .27, .29, .34], spread: 2.3, thumb: [[.054, -.042, .018], [.075, -.057, .036], [.088, -.068, .056]] },
};
const MORPHS = Object.keys(SHAPES).slice(1);

const DOWN = new THREE.Vector3(0, -1, 0);
// Joints and tips of the five fingers, thumb last, for a left hand.
export function handJoints({ curl, thumb, spread }) {
  const turn = (x, z) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, 0, z, 'ZYX'));
  const chains = FINGERS.map((finger, i) => {
    const c = curl[i], at = new THREE.Matrix4().makeTranslation(finger.x, finger.y, 0), points = [new THREE.Vector3().setFromMatrixPosition(at)];
    // Fingers close towards the palm side (+z): knuckle, middle, last joint.
    [turn(-c * 1.42, finger.splay * spread), turn(-c * 1.80, 0), turn(-c * 1.05, 0)].forEach((joint, k) => {
      at.multiply(joint).multiply(new THREE.Matrix4().makeTranslation(0, -finger.bones[k], 0));
      points.push(new THREE.Vector3().setFromMatrixPosition(at));
    });
    return points;
  });
  return [...chains, [THUMB.root, ...thumb].map(p => new THREE.Vector3(...p))];
}

function shapeGeometry(shape, side, fine = true) {
  const parts = [];
  // Palm: a rounded slab, fuller at the heels of the thumb and little finger.
  const palm = new THREE.SphereGeometry(1, fine ? 14 : 6, fine ? 10 : 5), p = palm.attributes.position;
  const square = v => Math.sign(v) * Math.abs(v) ** .62;
  for (let i = 0; i < p.count; i++) {
    const x = square(p.getX(i)), y = square(p.getY(i)), z = square(p.getZ(i));
    const heel = z > 0 ? .006 * Math.max(0, y + .2) * Math.abs(x) : 0;
    p.setXYZ(i, x * (.0385 + .005 * (1 - y) / 2 * (y < 0 ? 1 : .6)), y * .051 - .049, z * (.0155 + (x > .2 ? .003 : 0)) + heel);
  }
  parts.push(palm);
  parts.push(new THREE.CylinderGeometry(.029, .029, .03, fine ? 10 : 6, 1, !fine).scale(1, 1, .74).translate(0, .004, 0));
  handJoints(shape).forEach((points, i) => {
    const r = i === 4 ? THUMB.r : FINGERS[i].r;
    // Seen from afar two bones a finger are plenty.
    const chain = fine ? points : [points[0], points[1], points[2].clone().lerp(points[3], .7)];
    for (let k = 1; k < chain.length; k++) {
      const from = chain[k - 1], along = chain[k].clone().sub(from), length = along.length(), radius = r * (1 - (k - 1) * .08);
      const bone = fine ? new THREE.CapsuleGeometry(radius, length, 3, 8)
        : new THREE.CylinderGeometry(radius * 1.1, radius * (k === chain.length - 1 ? .5 : 1), length, 4, 1, true);
      bone.translate(0, -length / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(DOWN, along.normalize())).translate(from.x, from.y, from.z);
      parts.push(bone);
    }
  });
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  // Drawn as a left hand (side +1); the right hand mirrors it.
  if (side < 0) {
    for (const name of ['position', 'normal']) {
      const a = geometry.attributes[name];
      for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
    }
    const index = geometry.index;
    for (let i = 0; i < index.count; i += 3) { const a = index.getX(i); index.setX(i, index.getX(i + 1)); index.setX(i + 1, a); }
  }
  geometry.deleteAttribute('uv');
  return geometry;
}

const cache = new Map();
function handGeometry(side) {
  if (!cache.has(side)) {
    const geometry = shapeGeometry(SHAPES.relaxed, side);
    geometry.morphAttributes.position = [];
    geometry.morphAttributes.normal = [];
    for (const name of MORPHS) {
      const shape = shapeGeometry(SHAPES[name], side);
      geometry.morphAttributes.position.push(shape.attributes.position);
      geometry.morphAttributes.normal.push(shape.attributes.normal);
    }
    cache.set(side, geometry);
  }
  return cache.get(side);
}

// The hands seen from the stands have few faces, but a thumb where it belongs
// and two states: open or closed.
const plainCache = new Map();
function plainGeometry(shape, side) {
  const key = shape + side;
  if (!plainCache.has(key)) plainCache.set(key, shapeGeometry(SHAPES[shape], side, false));
  return plainCache.get(key);
}

// Adds the hand under a wrist or forearm: `mesh` with all the fingers for
// close-ups and the plain `open` and `closed` ones for the rest.
// Local axes: fingers -y, palm +z, thumb outward.
export function addHand(parent, side, material, { y = 0, size = 1 } = {}) {
  const place = (geometry, skin) => {
    const mesh = new THREE.Mesh(geometry, skin);
    mesh.position.y = y;
    mesh.scale.setScalar(size);
    mesh.rotation.y = -side * Math.PI / 2;
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const skin = material.clone();
  skin.flatShading = false;
  const mesh = place(handGeometry(side), skin);
  mesh.visible = false;
  const open = place(plainGeometry('open', side), material), closed = place(plainGeometry('loose', side), material);
  open.scale.setScalar(0);
  return { mesh, open, closed, plain: [open, closed], side, size };
}

const FISTS = new Set(['archer', 'badge', 'bump', 'fists', 'flex', 'pound', 'kneeSlide']);
const FLAT = new Set(['heart', 'hug', 'piggyback', 'clap', 'handsOnHead', 'handsOnHips', 'bentOver', 'despair']);
const PALMS = new Set(['airplane', 'cheer', 'highfive', 'leap', 'appeal', 'protest']);
const CLOSED_SHAPES = new Set(['relaxed', 'loose', 'fist', 'point']);
const FORWARD = Math.PI;
// Which shape, how strongly, and where the palm faces (forearm turn).
export function gesture(model, p, side) {
  const natural = -side * Math.PI / 2, main = side === model.arms[1].side, act = p.act, speed = p.speed || 0;
  const as = (shape, weight = 1, turn = natural) => ({ shape, weight, turn });
  if (p.hands?.[side]) return p.hands[side]; // officials spell their signals out
  if (p.fall || p.fallTime > 0 || p.action === 'dive' || p.slideTime > 0) return as('open');
  if (FISTS.has(p.emote)) return as('fist', 1, p.emote === 'flex' ? 0 : natural);
  if (p.emote === 'three') return main ? as('three', 1, FORWARD) : as('relaxed');
  if (p.emote === 'sky') return as('point', 1, FORWARD);
  if (p.emote === 'ice') return main ? as('point') : as('fist', 1, FORWARD);
  if (p.emote === 'point') return main ? as('point') : as('relaxed');
  if (FLAT.has(p.emote)) return as('flat');
  if (PALMS.has(p.emote)) return as('open', .85, p.emote === 'cheer' || p.emote === 'highfive' ? FORWARD : p.emote === 'appeal' ? 0 : natural);
  if (p.jump?.grip) return as('fist', 1, FORWARD); // hanging on the ring
  if (act) {
    const shooter = side === (act.hand ?? p.shootHand ?? 1), gone = act.gather != null && act.t > act.gather;
    // A pass leaves with the thumbs turned down and the palms outward.
    if (act.name === 'pass' && gone) return as('open', .7, -natural);
    // The shooting wrist folds over; the guide hand stays up, thumb back.
    if (gone && ['shot', 'layup', 'dunk', 'freeThrow'].includes(act.name)) return shooter ? as('relaxed', 1, FORWARD) : as('flat');
    if (act.name === 'swipe' || act.name === 'block' || act.name === 'rebound') return as('open', 1, FORWARD);
  }
  if (p.jump?.type === 'contest') return as('open', 1, FORWARD);
  // Defenders show their palms, dribblers fend off with the free hand.
  if (model.guard > .5) return as('open', .9, FORWARD);
  if (model.screen > .5) return as('fist');
  if (model.keeper) return as('open', speed > 4 ? .4 : .9, FORWARD);
  if (p.action === 'throw') return as('open', .8, FORWARD);
  // Balancing on one leg spreads the fingers.
  if (['kick', 'windup', 'header', 'chest', 'thigh', 'cushion', 'feint', 'stumble', 'wrongfoot', 'shield'].includes(p.action)) return as('open', .65);
  // Runners close their hands loosely, thumb on the index finger.
  return as('loose', Math.min(1, speed * .28));
}

const ballPoint = new THREE.Vector3(), palmPoint = new THREE.Vector3(), eye = new THREE.Vector3();
// Shapes the hands, with all the fingers for players who fill enough of the
// frame. `reach` is the distance at which a 90° lens still deserves them.
export function updateHands(model, p, ball, camera, dt, { radius = .11, reach = 5.6 } = {}) {
  model.pelvis.getWorldPosition(palmPoint);
  const lens = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const near = eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(palmPoint) * lens < reach * (model.closeUp ? 1.1 : 1);
  const appeared = near && !model.closeUp;
  const atBall = ball && palmPoint.distanceTo(ballPoint.set(ball.x, ball.y, ball.z)) < 2;
  model.closeUp = near;
  for (const { hand } of model.arms) {
    const { mesh, open, closed, side, size } = hand;
    mesh.visible = near;
    let { shape, weight, turn } = gesture(model, p, side);
    if (atBall) {
      mesh.parent.updateWorldMatrix(true, false);
      palmPoint.set(0, mesh.position.y - .07 * mesh.scale.y, 0).applyMatrix4(mesh.parent.matrixWorld);
      if (palmPoint.distanceTo(ballPoint.set(ball.x, ball.y, ball.z)) < radius + .11) {
        // The forearm turns until the palm lies against the ball.
        mesh.parent.worldToLocal(ballPoint);
        shape = 'grip'; weight = 1; turn = Math.atan2(ballPoint.x, ballPoint.z);
      }
    }
    const share = appeared || !dt ? 1 : damp(dt, 14);
    mesh.rotation.y += angleDelta(turn, mesh.rotation.y) * share;
    if (near) {
      open.scale.setScalar(0);
      closed.scale.setScalar(0);
      MORPHS.forEach((name, i) => {
        const goal = name === shape ? weight : 0;
        mesh.morphTargetInfluences[i] += (goal - mesh.morphTargetInfluences[i]) * share;
      });
    } else {
      const spread = weight > .5 && !CLOSED_SHAPES.has(shape);
      open.rotation.y = closed.rotation.y = mesh.rotation.y;
      open.scale.setScalar(spread ? size : 0);
      closed.scale.setScalar(spread ? 0 : size);
    }
  }
}
