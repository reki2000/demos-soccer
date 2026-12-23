import * as THREE from 'three';
import {addMesh as mesh} from '../src/scene-kit.js';
import {addHand} from '../src/hands.js';
import {shirtTexture} from '../src/kits.js';
import {buildImportedHead, faceFor, SQUAD_FACE_POOLS, HAIRSTYLES} from '../src/face.js';

const material = (color, roughness = .8) => new THREE.MeshStandardMaterial({color, roughness, flatShading: true});
export const HIP_HEIGHT = .99;
export const HIP_WIDTH = .095;
export const FOREARM = .425; // elbow to palm
const hairColorsB = [0x1b2026, 0x3b2d22, 0x775139, 0x9b7449, 0x7a2e1d]; // athletes are in their 20s-30s: no grey hair
// Face types (eye/brow shapes, iris, nose/lips, skin) and hairstyles come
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
  const hairColor = hairColorsB[(look * 5 + 2) % hairColorsB.length];
  skin.flatShading = main.flatShading = false;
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
  mesh(pelvis, new THREE.SphereGeometry(.16, 10, 8), trim, 0, -.005, 0).scale.set(1.15, .62, .85);
  // Slim athletic torso: narrower waist, still wider left/right than
  // front/back, like a jersey on a lean frame. (Y values are hip-relative.)
  mesh(torso,new THREE.LatheGeometry([
    [.172,.045], [.171,.09], [.154,.20], [.178,.36], [.197,.48],
    [.184,.53], [.125,.58], [.079,.60]
  ].map(([radius,y])=>new THREE.Vector2(radius,y)),16),jersey,0,0,0)
    .scale.set(1.12,1,.84);
  mesh(torso,new THREE.CylinderGeometry(.158,.164,.16,16),trim,0,.02,0)
    .scale.set(1.08,1,.84);
  // Neckline in the trim colour.
  mesh(torso,new THREE.CylinderGeometry(.088,.098,.045,8),trim,0,.585,-.045)
    .scale.set(1,1,.9);
  // The imported head is cut at the jaw line; a slim neck cylinder on
  // the torso bridges the jersey to the jaw (the model's own long,
  // slanted neck looked wrong against the stylised body).
  mesh(torso, new THREE.CylinderGeometry(.05, .05, .19, 8), skin, 0, .695, -.045);
  const head = new THREE.Group();
  head.position.set(0, .83, 0);
  torso.add(head);
  // Imported CC0 head (shared with soccer), morphed by face type.
  buildImportedHead(head, material, {
    face, skinTone: face.skin, hairColor,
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
    mesh(thigh, new THREE.CylinderGeometry(.078,.064,.46,7), sleeve, 0,-.22,0);
    mesh(thigh, new THREE.CylinderGeometry(.092,.078,.21,7), trim, 0,-.055,0);
    // Shorts side stripe in the jersey colour.
    mesh(thigh, new THREE.BoxGeometry(.018,.19,.05), main, side * .088,-.055,0);
    const knee = new THREE.Group();
    knee.position.y = -.47;
    thigh.add(knee);
    mesh(knee, new THREE.IcosahedronGeometry(.07,1), sleeve, 0,0,0);
    mesh(knee, new THREE.LatheGeometry([
      [.044,-.45], [.044,-.36], [.055,-.24], [.067,-.14], [.064,-.07], [.052,0]
    ].map(([r,y])=>new THREE.Vector2(cloth ? .066 : r,y)),14), sleeve, 0,0,0);
    const ankle = new THREE.Group();
    ankle.position.y = -.46;
    knee.add(ankle);
    mesh(ankle, new THREE.SphereGeometry(1,16,10), shoe, 0,-.052,.066).scale.set(.067,.060,.134);
    // Light sole under the shoe.
    mesh(ankle, new THREE.SphereGeometry(1,16,8), material(0xf3f0e6), 0,-.097,.07).scale.set(.069,.018,.136);
    legs.push({hip:thigh, knee, ankle});
    const arm = new THREE.Group();
    arm.scale.setScalar(.97+.022*player.slot);
    arm.position.set(side * .222,.54,0);
    torso.add(arm);
    const upper = cloth ?? (player.warmup ? main : skin);
    mesh(arm,new THREE.SphereGeometry(.081,14,10),upper,0,-.035,0).scale.set(1,1.38,.95);
    mesh(arm,new THREE.CylinderGeometry(.054,.046,.14,7),upper,0,-.17,0);
    const elbow = new THREE.Group();
    elbow.position.y = -.245;
    arm.add(elbow);
    mesh(elbow,new THREE.IcosahedronGeometry(.062,1),sleeve,0,0,0);
    mesh(elbow,new THREE.CylinderGeometry(.052,.042,.25,7),sleeve,0,-.125,0);
    const wrist = new THREE.Group();
    wrist.position.y=-.255;
    elbow.add(wrist);
    const palm=mesh(wrist,new THREE.BoxGeometry(.108,.125,.040),skin,0,-.062,0);
    palm.rotation.x=-.18; // Visible open palm, rather than a spherical fist.
    const plain=[palm];
    for(let finger=-1;finger<=1;finger++) {
      plain.push(mesh(wrist,new THREE.CylinderGeometry(.013,.010,.075,5),skin,finger*.031,-.153,.014));
    }
    const palmPoint=new THREE.Object3D();
    palmPoint.position.set(0,-.17,.02);
    wrist.add(palmPoint);
    arms.push({shoulder:arm, elbow, wrist, palmPoint, side, hand:addHand(wrist,side,skin,plain,{size:1.12})});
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
