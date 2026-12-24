import * as THREE from 'three';
import {addMesh as mesh} from '../src/scene-kit.js';
import {addHand} from '../src/hands.js';
import {limb, boot} from '../src/body-shape.js';
import {shirtTexture} from '../src/kits.js';
import {buildHead, addNeck, faceFor, SQUAD_FACE_POOLS, HAIRSTYLES} from '../src/face.js';

const shape = (parent, mat, sections, sides = 8, options) => mesh(parent, limb(sections, sides, options), mat);
const material = (color, roughness = .8) => new THREE.MeshStandardMaterial({color, roughness, flatShading: true});
export const HIP_HEIGHT = .99;
export const HIP_WIDTH = .095;
export const FOREARM = .425; // elbow to palm
// Face types (eye/brow shapes, iris, nose/lips, skin, hair colour) and hairstyles come
// from the shared face.js system, same as the soccer squads.
export function createAthlete(player, team) {
  const group = new THREE.Group();
  // Everything hangs from the pelvis at hip height, so the whole body can
  // lean, roll or fall over; the torso bends separately at the waist.
  const pelvis = new THREE.Group();
  const torso = new THREE.Group();
  group.add(pelvis);
  pelvis.add(torso);
  const main = material(team.color);
  const trim = material(team.trim);
  const faceSeed = [...(team.id ?? 'tokyo')].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) + (player.look ?? player.id) * 31 + player.slot * 7;
  const face = faceFor(SQUAD_FACE_POOLS[team.id] ?? SQUAD_FACE_POOLS.tokyo, faceSeed);
  const skin = material(face.skin);
  const look = player.look ?? player.id;
  // A coach wears a suit, a substitute a warm-up top; players the club jersey.
  const cloth = team.suit ? main : null, sleeve = cloth ?? skin;
  const jersey = main.clone(), pattern = cloth || player.warmup ? null
    : shirtTexture({id: 'court-' + team.id, shirt: team.color, pattern: team.pattern, accent: team.accent, accent2: team.accent2});
  if (pattern) {jersey.map = pattern; jersey.color.set(0xffffff);}
  const shoe = material(player.slot % 2 ? 0xf3f0e6 : 0x27394b);
  const legRatio=.97+.016*player.slot;
  const hipRise=.93*(legRatio-1);
  pelvis.position.y=HIP_HEIGHT+hipRise;
  const frame=.94+player.slot*.032;
  torso.scale.set(frame,1-hipRise,1+(frame-1)*.7);
  // A pelvis mass bridges waist and thighs at the hip line.
  shape(pelvis, trim, [[-.10, .150, .110], [-.04, .182, .130], [.05, .180, .130], [.09, .160, .118]], 10);
  // Slim athletic torso: narrower waist, still wider left/right than
  // front/back, like a jersey on a lean frame. (Y values are hip-relative.)
  shape(torso, jersey, [[.045, .192, .142], [.10, .188, .140], [.20, .172, .130], [.34, .198, .150], [.46, .220, .158],
    [.53, .204, .138], [.58, .138, .104], [.60, .088, .070]], 12);
  shape(torso, trim, [[-.06, .178, .130], [.10, .172, .128]], 12);
  // Neckline in the trim colour.
  mesh(torso,new THREE.CylinderGeometry(.088,.098,.045,8),trim,0,.585,-.045)
    .scale.set(1,1,.9);
  // From inside the neckline to under the skull, behind the jaw.
  addNeck(torso, skin, [[.56, -.035, .080, .066], [.63, -.040, .063, .056], [.68, -.043, .057, .057], [.76, -.040, .057, .066]]);
  const head = new THREE.Group();
  head.position.set(0, .83, 0);
  torso.add(head);
  // The head shared with soccer, shaped by face type.
  buildHead(head, material, {
    face, skinTone: face.skin, hairColor: face.hair,
    hairstyle: HAIRSTYLES[(look * 7 + player.slot * 3) % HAIRSTYLES.length],
    seed: faceSeed, f: 1.02, seat: -.25,
  });
  const legs = [], arms = [];
  for (const side of [-1, 1]) {
    const thigh = new THREE.Group();
    thigh.scale.set(.9+player.slot*.052,legRatio,1);
    thigh.position.set(side * HIP_WIDTH,0,0);
    thigh.rotation.order = 'ZXY';
    pelvis.add(thigh);
    shape(thigh, sleeve, [[-.48, .054, .058, .004], [-.40, .062, .067, .006], [-.28, .077, .082, .006], [-.10, .080, .084]]);
    shape(thigh, trim, [[-.245, .098, .104], [-.12, .094, .100], [.05, .084, .094]]);
    // Shorts side stripe in the jersey colour.
    mesh(thigh, new THREE.BoxGeometry(.018,.19,.05), main, side * .092,-.115,0);
    const knee = new THREE.Group();
    knee.position.y = -.47;
    thigh.add(knee);
    mesh(knee, new THREE.IcosahedronGeometry(.062,1), sleeve, 0,0,0);
    shape(knee, sleeve, [[-.46, .038, .042], [-.36, .041, .046, -.002], [-.24, .056, .064, -.010], [-.14, .064, .074, -.014], [-.06, .058, .064, -.006], [0, .054, .056]]
      .map(([y, x, z, f]) => cloth ? [y, .066, .068] : [y, x, z, f]));
    const ankle = new THREE.Group();
    ankle.position.y = -.46;
    knee.add(ankle);
    mesh(ankle, boot(), shoe, 0, -.018, 0).scale.set(1.12, 1, 1);
    // Light sole under the shoe.
    mesh(ankle, boot(true), material(0xf3f0e6), 0, -.018, 0).scale.set(1.12, 1, 1);
    legs.push({hip:thigh, knee, ankle});
    const arm = new THREE.Group();
    arm.scale.setScalar(.97+.022*player.slot);
    arm.position.set(side * .222,.54,0);
    torso.add(arm);
    const upper = cloth ?? (player.warmup ? main : skin);
    shape(arm, upper, [[-.26, .043, .046], [-.19, .050, .056, .003], [-.12, .057, .062, .003], [-.05, .070, .076], [.01, .064, .072], [.04, .038, .048]]);
    const elbow = new THREE.Group();
    elbow.position.y = -.245;
    arm.add(elbow);
    mesh(elbow,new THREE.IcosahedronGeometry(.047,1),sleeve,0,0,0);
    shape(elbow, sleeve, [[-.26, .031, .027], [-.20, .036, .033], [-.09, .051, .049], [-.02, .046, .047]]);
    const wrist = new THREE.Group();
    wrist.position.y=-.255;
    elbow.add(wrist);
    const palmPoint=new THREE.Object3D();
    palmPoint.position.set(0,-.17,.02);
    wrist.add(palmPoint);
    arms.push({shoulder:arm, elbow, wrist, palmPoint, side, hand:addHand(wrist,side,skin,{size:1.12})});
  }
  if (typeof document !== 'undefined' && !cloth && !player.warmup) {addNumber(torso, player.number); addChest(torso, player.number, team);}
  const heightScale = player.height / 1.99;
  group.scale.setScalar(heightScale);
  return {g: group, pelvis, torso, head, legs, arms, heightScale, legRatio, hipRise,
    shin: .46, forearm: FOREARM, ground: 0, playerId: player.id};
}

// Club and number across the chest, on a patch that follows the body.
function addChest(torso, value, team) {
  const plate = document.createElement('canvas');
  plate.width = 256; plate.height = 224;
  const ctx = plate.getContext('2d');
  ctx.fillStyle = ctx.strokeStyle = '#' + (team.trim ?? 0x20252c).toString(16).padStart(6, '0');
  ctx.textAlign = 'center';
  ctx.font = '900 58px Arial';
  ctx.fillText(team.city ?? '', 128, 60, 236);
  ctx.font = '900 142px Arial';
  ctx.fillText(String(value), 128, 192, 200);
  const map = new THREE.CanvasTexture(plate);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const patch = mesh(torso, new THREE.CylinderGeometry(.199, .180, .25, 12, 1, true, -.78, 1.56),
    new THREE.MeshStandardMaterial({map, transparent: true, roughness: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2}), 0, .325, 0);
  patch.scale.set(1.12, 1, .84);
  patch.castShadow = false;
}

function addNumber(torso, value) {
  const plate = document.createElement('canvas');
  plate.width = 128; plate.height = 128;
  const ctx = plate.getContext('2d');
  ctx.fillStyle = '#fff6e6';ctx.textAlign='center';ctx.font='bold 75px Arial';
  ctx.fillText(String(value),64,89);
  // Number faces backward (-local Z). It no longer appears on the chest.
  const number=mesh(torso,new THREE.PlaneGeometry(.32,.32),
    new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(plate),
      transparent:true,side:THREE.DoubleSide,depthWrite:false}),0,.36,-.17);
  number.rotation.y=Math.PI;
}
