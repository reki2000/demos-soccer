import { THIGH, SHIN, HIP_HEIGHT } from './limb-ik.js';
import {keeperArmScale} from './keeper.js';
import * as THREE from 'three';
import { addMesh as mesh, disposeObject } from './scene-kit.js';
import { getPlayerProfile } from './roster.js';
import { buildImportedHead } from './face.js';
import { fnv1a } from './seeded.js';
import { addHand } from './hands.js';
import { shirtTexture } from './kits.js';
export { posePlayer } from './player-pose.js';

const material = color => new THREE.MeshStandardMaterial({ color, roughness: .85, flatShading: true });

function joint(parent, x, y, z = 0) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}


function segment(parent, top, bottom, length, mat, y = -length / 2) {
  return mesh(parent, new THREE.CylinderGeometry(top, bottom, length, 8), mat, 0, y);
}

// Cross-sections run from the lowest point to the highest in joint space.
function shapedSegment(parent, rings, depth, mat) {
  const profile = rings.map(([y, radius]) => new THREE.Vector2(radius, y));
  const part = mesh(parent, new THREE.LatheGeometry(profile, 16), mat, 0, 0);
  part.scale.z = depth;
  return part;
}

// The head is the imported CC0 base model (face.js / head-model.js),
// morphed per player: face type drives jaw, eyes, brows, nose and lips,
// and the hairstyle picks one of the model's hair variants. A stable
// per-player seed keeps each face's jitter identical across rebuilds.
function addHead(head, profile) {
  buildImportedHead(head, material, {
    face: profile.face, skinTone: profile.skin, hairColor: profile.hairColor,
    hairstyle: profile.hairstyle, seed: fnv1a(profile.name ?? ''), f: 1,
  });
}

// Black verticals for a basketball official's shirt.
function stripes() {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 4;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 256, 4);
  ctx.fillStyle = '#14161a';
  for (let x = 0; x < 256; x += 16) ctx.fillRect(x, 0, 8, 4);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createPlayer(p, team) {
  const g = new THREE.Group();
  const profile = p.profile ?? getPlayerProfile(team.id, p.role ? p.id % 18 : p.slot);
  const kit = material(p.slot === 0 ? (p.team === 0 ? 0xef8050 : 0x62c4b5) : team.shirt);
  if (team.stripes && typeof document !== 'undefined') kit.map = stripes();
  // The body of the shirt carries the pattern, the sleeves stay plain.
  const body = kit.clone(), pattern = p.slot === 0 || p.role ? null : shirtTexture(team);
  if (pattern) { body.map = pattern; body.color.set(0xffffff); }
  const shorts = material(p.slot === 0 ? 0x283b34 : team.shorts);
  const skin = material(profile.skin);
  const sock = material(p.slot === 0 ? 0x364c3b : team.shirt);
  const boot = material(p.role === 'referee' ? 0x17191c : p.id % 3 === 0 ? 0xf49b66 : 0x24302b);
  const trim = material(p.slot === 0 ? 0xf4f1e5 : team.shorts);
  const pelvis = joint(g, 0, HIP_HEIGHT);
  pelvis.scale.x = profile.build;
  segment(pelvis, .165, .175, .18, shorts, .035).scale.z = .62;
  const torso = joint(pelvis, 0, .08);
  body.flatShading = kit.flatShading = sock.flatShading = skin.flatShading = false;
  shapedSegment(torso, [[.01, 0], [.01, .168], [.06, .171], [.15, .153],
    [.28, .173], [.39, .204], [.46, .212], [.49, .19], [.53, .098], [.54, .07]],
    .63, body);
  shapedSegment(torso, [[.132, .157], [.153, .156]], .64, trim);
  shapedSegment(torso, [[.525, .104], [.545, .078], [.548, .067]], .84, trim);
  const head = joint(torso, 0, .72);
  // The imported head is cut at the jaw line; a slim neck cylinder on
  // the torso bridges the collar to the jaw (the model's own long,
  // slanted neck looked wrong against the stylised body).
  mesh(torso, new THREE.CylinderGeometry(.05, .05, .16, 8), skin, 0, .60, -.04);
  addHead(head, profile);
  const keeper=p.slot===0 && !p.role;
  const legScale=keeper?1:.96+.014*(p.slot%6);
  const shoulders=keeper?1:.91+.033*((p.slot+2)%7);
  torso.scale.set(shoulders,1-(legScale-1)*1.15,1);
  pelvis.position.y+= (legScale-1)*(THIGH+SHIN);
  const glove=keeper ? material(0xe7eddd) : null;
  const legs = [], arms = [];
  const trousers = p.role === 'coach' || team.trousers;
  for (const side of [-1, 1]) {
    const hip = joint(pelvis, side * .092, 0);
    hip.scale.setScalar(legScale);
    segment(hip, .095, .08, .23, shorts);
    segment(hip, .078, .055, .23, trousers ? shorts : skin, -.345).scale.z = profile.build;
    const knee = joint(hip, 0, -THIGH);
    mesh(knee, new THREE.IcosahedronGeometry(.06, 1), trousers ? shorts : skin, 0, -.005);
    shapedSegment(knee, [[-SHIN, .039], [-.40, .041], [-.29, .047],
      [-.17, .064], [-.11, .068], [-.045, .058], [0, .053]],
      1.08*profile.build, trousers ? shorts : sock);
    const ankle = joint(knee, 0, -SHIN);
    const shoe = mesh(ankle, new THREE.SphereGeometry(.1, 16, 10), boot, 0, -.04, .065);
    shoe.scale.set(.66, .52, 1.45);
    legs.push({ hip, knee, ankle });
    const shoulder = joint(torso, side * .205, .465);
    shoulder.scale.setScalar(keeper ? keeperArmScale({...p,profile}) : .95+.018*(p.slot%7));
    segment(shoulder, .078, .064, .15, kit);
    segment(shoulder, .056, .042, .15, skin, -.225);
    const elbow = joint(shoulder, 0, -.30);
    segment(elbow, .046, .03, .26, skin);
    const hand = mesh(elbow, new THREE.SphereGeometry(keeper?.075:.052,12,8),glove??skin,0,-.285);
    hand.scale.set(keeper?.97:.8,keeper?1.29:1.25,keeper?.63:.65);
    const plain=[hand];
    if(keeper){
      segment(elbow,.046,.053,.06,trim,-.23);
      const thumb=mesh(elbow,new THREE.SphereGeometry(.027,8,6),glove,-side*.056,-.277,.02);
      thumb.scale.set(.72,1.45,.75);
      thumb.rotation.z=-side*.42;
      plain.push(thumb);
    }
    arms.push({ shoulder, elbow, palm: hand, hand: addHand(elbow, side, glove ?? skin, plain, { y: -.235, size: keeper ? 1.3 : 1 }), side });
  }
  if (typeof document !== 'undefined' && !['coach', 'referee'].includes(p.role)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = ['brazil', 'argentina', 'england', 'germany'].includes(team.id) && p.slot !== 0 ? '#203048' : '#ffffff';
    ctx.font = 'bold 46px Arial';
    ctx.textAlign = 'center';
    ctx.fillText(String(p.slot + 1), 32, 48);
    const number = mesh(torso, new THREE.PlaneGeometry(.23, .25),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true }), 0, .30, -.128);
    number.rotation.y = Math.PI;
    // A smaller number on the chest, on the wearer's right.
    mesh(torso, new THREE.PlaneGeometry(.115, .125), number.material, -.066, .365, .131).rotation.set(-.10, -.30, 0);
  }
  const heightScale = profile.height / 195.5;
  g.scale.setScalar(heightScale);
  return { g, pelvis, torso, head, legs, arms, heightScale, legScale, profile, keeper };
}

export const disposePlayer = model => disposeObject(model.g, true);
