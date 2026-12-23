// Articulated hands for close-ups. One geometry per side holds a relaxed
// hand plus morphs for the other shapes; away from the camera each player
// falls back to the plain hand built with the body.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { angleDelta, damp } from './math.js';

// Root on the palm, lengths of the three bones, thickness and splay.
const FINGERS = [
  { x: .030, y: -.090, bones: [.036, .024, .019], r: .0095, splay: .10 },
  { x: .010, y: -.095, bones: [.040, .027, .020], r: .0098, splay: .03 },
  { x: -.010, y: -.092, bones: [.037, .025, .019], r: .0094, splay: -.04 },
  { x: -.029, y: -.084, bones: [.029, .019, .017], r: .0084, splay: -.13 },
];
const THUMB = { x: .032, y: -.028, bones: [.038, .031, .024], r: .0115 };
// Curl per finger (index to little), thumb fold and how far fingers spread.
const SHAPES = {
  relaxed: { curl: [.28, .34, .40, .46], thumb: .25, spread: .5 },
  open: { curl: [.02, .02, .03, .05], thumb: -.12, spread: 1.7 },
  fist: { curl: [1.52, 1.55, 1.55, 1.55], thumb: 1.15, spread: .1 },
  point: { curl: [.02, 1.5, 1.55, 1.55], thumb: 1.1, spread: .1 },
  three: { curl: [.02, .02, .03, 1.5], thumb: 1.2, spread: 1.5 },
  two: { curl: [.02, .02, 1.5, 1.55], thumb: 1.2, spread: 1.6 },
  four: { curl: [.02, .02, .03, .05], thumb: 1.25, spread: 1.4 },
  grip: { curl: [.30, .28, .30, .34], thumb: .12, spread: 2.1 },
};
const MORPHS = Object.keys(SHAPES).slice(1);

function shapeGeometry({ curl, thumb, spread }, side) {
  const parts = [];
  // Palm: a rounded slab, fuller at the heel of the thumb.
  const palm = new THREE.SphereGeometry(1, 12, 9), p = palm.attributes.position;
  const square = v => Math.sign(v) * Math.abs(v) ** .62;
  for (let i = 0; i < p.count; i++) {
    const x = square(p.getX(i)), y = square(p.getY(i)), z = square(p.getZ(i));
    p.setXYZ(i, x * (.036 + .005 * (1 - y) / 2 * (y < 0 ? 1 : .6)), y * .050 - .050, z * (.0145 + (x > .2 ? .004 : 0)));
  }
  parts.push(palm);
  parts.push(new THREE.CylinderGeometry(.027, .029, .03, 10).scale(1, 1, .72).translate(0, .004, 0));
  const chain = (root, joints, bones, r) => {
    const at = new THREE.Matrix4().makeTranslation(root.x, root.y, root.z ?? 0);
    bones.forEach((length, k) => {
      at.multiply(joints[k]);
      const bone = new THREE.CapsuleGeometry(r * (1 - k * .09), length, 3, 7).translate(0, -length / 2, 0);
      parts.push(bone.applyMatrix4(at));
      at.multiply(new THREE.Matrix4().makeTranslation(0, -length, 0));
    });
  };
  const turn = (x, y, z) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(x, y, z, 'ZYX'));
  FINGERS.forEach((finger, i) => {
    // Fingers close towards the palm side (+z).
    const c = curl[i];
    chain(finger, [turn(-c * .95, 0, finger.splay * spread), turn(-c * 1.12, 0, 0), turn(-c * .72, 0, 0)], finger.bones, finger.r);
  });
  chain({ ...THUMB, z: .004 }, [turn(-.35 - thumb * .55, -thumb * .9, .78 - thumb * .42), turn(-.1 - thumb * .2, 0, -.12 - thumb * .75), turn(0, 0, -.1 - thumb * .7)], THUMB.bones, THUMB.r);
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

// Adds a detailed hand under a wrist or forearm. `plain` lists the meshes it
// replaces up close. Local axes: fingers -y, palm +z, thumb outward.
export function addHand(parent, side, material, plain, { y = 0, size = 1 } = {}) {
  const skin = material.clone();
  skin.flatShading = false;
  const mesh = new THREE.Mesh(handGeometry(side), skin);
  mesh.position.y = y;
  mesh.scale.setScalar(size);
  mesh.rotation.y = -side * Math.PI / 2;
  mesh.castShadow = true;
  mesh.visible = false;
  parent.add(mesh);
  return { mesh, plain, side };
}

const FISTS = new Set(['archer', 'badge', 'bump', 'fists', 'flex', 'pound']);
const PALMS = new Set(['piggyback', 'heart', 'airplane', 'cheer', 'highfive', 'hug', 'leap', 'appeal', 'clap', 'handsOnHead', 'bentOver', 'protest']);
// Which shape, how strongly, and where the palm faces (forearm turn).
function gesture(model, p, side) {
  const natural = -side * Math.PI / 2, main = side === model.arms[1].side, still = { shape: 'relaxed', weight: 0, turn: natural };
  if (p.hands?.[side]) return p.hands[side]; // officials spell their signals out
  if (p.fall || p.action === 'dive') return { shape: 'open', weight: 1, turn: natural };
  if (FISTS.has(p.emote)) return { shape: 'fist', weight: 1, turn: p.emote === 'flex' ? 0 : natural };
  if (p.emote === 'three') return main ? { shape: 'three', weight: 1, turn: Math.PI } : still;
  if (p.emote === 'sky') return { shape: 'point', weight: 1, turn: Math.PI };
  if (p.emote === 'ice') return main ? { shape: 'point', weight: 1, turn: natural } : { shape: 'fist', weight: 1, turn: Math.PI };
  if (p.emote === 'point') return { shape: 'point', weight: 1, turn: natural };
  if (PALMS.has(p.emote)) return { shape: 'open', weight: .85, turn: p.emote === 'cheer' || p.emote === 'highfive' ? Math.PI : p.emote === 'appeal' ? 0 : natural };
  if (p.jump?.type === 'contest' || p.act?.name === 'swipe') return { shape: 'open', weight: 1, turn: Math.PI };
  // Sprinters close their hands loosely.
  return { shape: 'fist', weight: Math.min(.62, (p.speed || 0) * .1), turn: natural };
}

const ballPoint = new THREE.Vector3(), palmPoint = new THREE.Vector3(), eye = new THREE.Vector3();
// Shows the fingers of players who fill enough of the frame and shapes them.
// `reach` is the distance at which a 90° lens still deserves them.
export function updateHands(model, p, ball, camera, dt, { radius = .11, reach = 4.6 } = {}) {
  model.pelvis.getWorldPosition(palmPoint);
  const lens = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const near = eye.setFromMatrixPosition(camera.matrixWorld).distanceTo(palmPoint) * lens < reach * (model.closeUp ? 1.1 : 1);
  const appeared = near && !model.closeUp;
  model.closeUp = near;
  for (const { hand } of model.arms) {
    const { mesh, plain, side } = hand;
    if (mesh.visible !== near) {
      mesh.visible = near;
      for (const part of plain) {
        part.visible = !near;
        // Part of a fused body: it folds away with its joint.
        if (part.userData.size) near ? part.scale.setScalar(0) : part.scale.copy(part.userData.size);
      }
    }
    if (!near) continue;
    let { shape, weight, turn } = gesture(model, p, side);
    if (ball) {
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
    MORPHS.forEach((name, i) => {
      const goal = name === shape ? weight : 0;
      mesh.morphTargetInfluences[i] += (goal - mesh.morphTargetInfluences[i]) * share;
    });
  }
}
