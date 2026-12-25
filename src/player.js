import { THIGH, SHIN, HIP_HEIGHT } from './limb-ik.js';
import {keeperArmScale} from './keeper.js';
import * as THREE from 'three';
import { addMesh as mesh, disposeObject } from './scene-kit.js';
import { getPlayerProfile } from './roster.js';
import { buildHead, addNeck } from './face.js';
import { fnv1a } from './seeded.js';
import { addHand } from './hands.js';
import { limb, boot } from './body-shape.js';
import { shirtTexture } from './kits.js';
export { posePlayer } from './player-pose.js';

const material = color => new THREE.MeshStandardMaterial({ color, roughness: .85, flatShading: true });

function joint(parent, x, y, z = 0) {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}


// Sections from the lowest to the highest: see body-shape.js.
const shape = (parent, mat, sections, sides, options) => mesh(parent, limb(sections, sides, options), mat);

// The head (face.js, head-shape.js) is shaped per player: the face type drives
// jaw, eyes, brows, nose and lips, and the hairstyle its hair. A stable
// per-player seed keeps each face's jitter identical across rebuilds.
function addHead(head, profile) {
  buildHead(head, material, {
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
  const stud = material(0xe9e6da), leather = material(p.role === 'referee' ? 0x17191c : p.id % 3 === 0 ? 0xe8452f : 0x24302b);
  const trim = material(p.slot === 0 ? 0xf4f1e5 : team.shorts);
  const pelvis = joint(g, 0, HIP_HEIGHT);
  pelvis.scale.x = profile.build;
  shape(pelvis, shorts, [[-.055, .172, .108], [.04, .170, .110], [.125, .152, .098]], 10, { square: .06 });
  const torso = joint(pelvis, 0, .08);
  shape(torso, body, [[-.005, .176, .116], [.10, .156, .104], [.20, .164, .110, .004], [.33, .196, .130, .010],
    [.42, .210, .124, .006], [.470, .206, .100, 0], [.508, .168, .086, -.004], [.54, .078, .068, -.004]], 12, { square: .05 });
  shape(torso, trim, [[.505, .096, .084, -.004], [.538, .084, .076, -.004], [.550, .070, .064, -.004]], 12);
  const head = joint(torso, 0, .715, .034);
  // From inside the collar to under the skull, behind the jaw.
  addNeck(torso, skin, [[.50, -.006, .066, .056], [.56, -.008, .057, .052], [.61, -.010, .054, .054], [.68, -.006, .055, .064]]);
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
    shape(hip, shorts, [[-.245, .094, .098], [-.13, .092, .098], [.02, .082, .092]], 8);
    shape(hip, trousers ? shorts : skin, [[-THIGH - .02, .050, .054, .004], [-.38, .062, .066, .006], [-.29, .074, .079, .008], [-.20, .078, .082, .006]].map(([y, x, z, f]) => [y, x, z * profile.build, f]), 8);
    const knee = joint(hip, 0, -THIGH);
    mesh(knee, new THREE.IcosahedronGeometry(.057, 1), trousers ? shorts : skin, 0, -.004, .003);
    shape(knee, trousers ? shorts : sock, [[-SHIN - .01, .036, .040], [-.36, .038, .043, -.002], [-.25, .052, .060, -.010],
      [-.15, .062, .072, -.014], [-.07, .056, .062, -.006], [-.02, .053, .056]].map(([y, x, z, f = 0]) => [y, x, z * profile.build, f]), 8);
    const ankle = joint(knee, 0, -SHIN);
    mesh(ankle, boot(), leather);
    mesh(ankle, boot(true), stud);
    legs.push({ hip, knee, ankle });
    const shoulder = joint(torso, side * .205, .465);
    shoulder.scale.setScalar(keeper ? keeperArmScale({...p,profile}) : .95+.018*(p.slot%7));
    shape(shoulder, kit, [[-.165, .070, .072], [-.08, .065, .072], [-.01, .057, .071], [.014, .036, .056], [.025, .014, .032]], 8);
    shape(shoulder, skin, [[-.315, .038, .041], [-.25, .044, .049, .003], [-.18, .049, .054, .003], [-.12, .050, .053]], 8);
    const elbow = joint(shoulder, 0, -.30);
    shape(elbow, skin, [[-.262, .027, .023], [-.20, .032, .029], [-.09, .046, .044], [-.03, .044, .044], [.02, .036, .038]], 8);
    if (keeper) shape(elbow, trim, [[-.26, .053, .050], [-.20, .046, .044]], 8);
    arms.push({ shoulder, elbow, palm: joint(elbow, 0, -.285), hand: addHand(elbow, side, glove ?? skin, { y: -.235, size: keeper ? 1.3 : 1 }), side });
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
  // Colours by themselves, for the plain body seen from far away.
  const look = { shirt: body.color, sleeve: kit.color, shorts: shorts.color, skin: skin.color, sock: sock.color, boots: leather.color,
    hair: profile.hairColor, gloves: glove?.color, trousers: !!trousers, pattern };
  return { g, pelvis, torso, head, legs, arms, heightScale, legScale, profile, keeper, look };
}

export const disposePlayer = model => disposeObject(model.g, true);
