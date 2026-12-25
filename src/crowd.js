// Supporters for both sports. Every person is one instance of a small body
// whose vertex shader seats, stands, claps and waves it, so thousands of
// people move without touching their matrices again.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { lcg } from './seeded.js';
import { damp } from './math.js';

// Colour slots a vertex can take: shirt, skin, hair, trousers, scarf.
const SHIRT = 0, SKIN = 1, HAIR = 2, LEGS = 3, SCARF = 4;
const HIP = .47, SHOULDER = .93;

function part(geometry, slot, { stand = null, pivot = null } = {}) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const count = flat.attributes.position.count, position = flat.attributes.position;
  const lift = new Float32Array(count * 3), limb = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    // `lift` is how each vertex travels when its owner gets up.
    const move = stand ? stand(position.getX(i), position.getY(i), position.getZ(i)) : [0, .42, .12];
    lift.set(move, i * 3);
    limb.set(pivot ? [...pivot, slot] : [0, 0, 0, slot], i * 4);
  }
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', position);
  result.setAttribute('normal', flat.attributes.normal);
  result.setAttribute('lift', new THREE.BufferAttribute(lift, 3));
  result.setAttribute('limb', new THREE.BufferAttribute(limb, 4));
  return result;
}

// Thighs lie forward when seated and swing under the hips when standing.
const thigh = (x, y, z) => { const reach = z + .11; return [0, .42 - reach, .12 - reach * .95]; };
const shin = (x, y) => [0, y * .1, -.24];

function bodyGeometry(near) {
  const parts = [];
  const sides = near ? 6 : 4, turn = near ? 0 : Math.PI / 4;
  const cylinder = (top, bottom, height, n = sides) => new THREE.CylinderGeometry(top, bottom, height, n, 1, true).rotateY(turn);
  parts.push(part(cylinder(.15, .155, .42).scale(1.2, 1, .72).translate(0, .69, -.08), SHIRT));
  // Shoulders close the top of the torso and slope to the neck.
  parts.push(part(cylinder(.055, .15, .085).scale(1.2, 1, .72).translate(0, .942, -.08), SHIRT));
  const head = near ? new THREE.SphereGeometry(.108, 6, 4) : new THREE.OctahedronGeometry(.125, 0);
  parts.push(part(head.scale(.9, 1.2, 1).translate(0, 1.115, -.05), SKIN));
  const hair = near ? new THREE.SphereGeometry(.122, 6, 2, 0, Math.PI * 2, 0, Math.PI * .5) : new THREE.ConeGeometry(.14, .13, 4, 1, true);
  parts.push(part(hair.scale(.92, 1.12, 1.02).rotateX(-.28).translate(0, near ? 1.14 : 1.215, -.066), HAIR));
  for (const side of [-1, 1]) {
    // Arms hang from the shoulder; the shader swings them about it.
    const x = side * .205, still = { pivot: [x, SHOULDER, -.08] };
    if (near) {
      parts.push(part(cylinder(.07, .055, .42, 5).rotateX(-Math.PI / 2 + .04).translate(side * .09, HIP, .1), LEGS, { stand: thigh }));
      parts.push(part(cylinder(.055, .04, .45, 4).translate(side * .09, .235, .29), LEGS, { stand: shin }));
      // The forearm turns inward so clapping hands meet.
      parts.push(part(cylinder(.05, .04, .25, 5).translate(x, SHOULDER - .125, -.08), SHIRT, still));
      parts.push(part(cylinder(.036, .03, .25, 4).translate(0, -.125, 0).rotateZ(-side * .5)
        .translate(x, SHOULDER - .245, -.08), SKIN, still));
    } else {
      parts.push(part(cylinder(.05, .035, .46, 3).translate(0, -.23, 0).rotateZ(-side * .2).translate(x, SHOULDER, -.08), SHIRT, still));
    }
  }
  if (near) {
    parts.push(part(cylinder(.1, .13, .07, 6).translate(0, .965, -.07), SCARF));
    parts.push(part(new THREE.PlaneGeometry(.075, .3).translate(.06, .82, .055), SCARF));
  } else {
    parts.push(part(new THREE.PlaneGeometry(.3, .42).rotateX(-Math.PI / 2).translate(0, HIP + .05, .1), LEGS, { stand: thigh }));
    parts.push(part(new THREE.PlaneGeometry(.28, .45).translate(0, .25, .31), LEGS, { stand: shin }));
  }
  const loose = mergeGeometries(parts);
  for (const piece of parts) piece.dispose();
  // Shared corners run through the vertex shader once, not once per triangle.
  const geometry = mergeVertices(loose);
  loose.dispose();
  return geometry;
}

// Across the ground a person is a few pixels: a prism for the body, two
// cones for the head, single faces for the limbs.
// From high above, not even those.
function speckGeometry(limbs = true) {
  const cone = (top, bottom, height) => new THREE.CylinderGeometry(top, bottom, height, 3, 1, true);
  const arm = side => new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(
    [-.05, 0, 0, .05, 0, 0, side * .09, -.46, 0].map((v, i) => v + [side * .205, SHOULDER, -.08][i % 3]), 3));
  const parts = [
    part(cone(.10, .20, .50).scale(1.15, 1, .72).translate(0, .73, -.08), SHIRT),
    part(cone(.125, .05, .19).translate(0, 1.075, -.05), SKIN),
    part(cone(.02, .13, .13).translate(0, 1.225, -.06), HAIR),
    part(new THREE.PlaneGeometry(.3, .42).rotateX(-Math.PI / 2).translate(0, HIP + .05, .1), LEGS, { stand: thigh }),
  ];
  if (limbs) parts.push(part(new THREE.PlaneGeometry(.28, .45).translate(0, .25, .31), LEGS, { stand: shin }));
  else parts.splice(1, 1);
  if (limbs) for (const side of [-1, 1]) {
    const flat = arm(side);
    flat.computeVertexNormals();
    parts.push(part(flat, SHIRT, { pivot: [side * .205, SHOULDER, -.08] }));
  }
  const loose = mergeGeometries(parts), geometry = mergeVertices(loose);
  for (const piece of [...parts, loose]) piece.dispose();
  return geometry;
}

const DECLARE = `
attribute vec3 lift; attribute vec4 limb;
attribute vec3 skinTone; attribute vec3 hairTone; attribute vec3 legTone; attribute vec4 mood;
uniform float crowdTime; uniform vec2 crowdCheer; uniform vec2 crowdWave; uniform vec3 crowdBall; uniform vec3 crowdTeams[2];
#include <common>`;
// mood: phase, eagerness 0..1, supported team, light (negative: no scarf).
const MOVE = `
#include <begin_vertex>
float ph = mood.x, cheer = mood.z < .5 ? crowdCheer.x : crowdCheer.y;
float up = smoothstep(0., .45, cheer - (1. - mood.y) * .75);
// The wave runs round the bowl: everyone rises as its crest passes.
float seatAngle = atan(instanceMatrix[3].z, instanceMatrix[3].x);
float crest = abs(mod(seatAngle - crowdWave.x + 9.42478, 6.28318) - 3.14159);
up = max(up, crowdWave.y * smoothstep(.34, .12, crest) * step(.12, mood.y));
float singing = step(.80, mood.y) * (1. - up);
float rise = max(up, singing);
transformed += lift * rise;
float beat = sin(crowdTime * (5.6 + mood.y) + ph);
transformed.y += up * abs(beat) * .10 * step(.3, limb.y + position.y);
if (limb.x != 0.) {
  float side = sign(limb.x);
  float clapping = max(singing, smoothstep(.45, .6, sin(crowdTime * .33 + ph * 7.)) * (1. - up));
  float swing = mix(mix(-.72, -1.15, clapping), -2.75 + .25 * beat, up);
  float open = -up * (.3 + .1 * beat);
  vec3 arm = position - limb.xyz;
  float c = cos(swing), s = sin(swing);
  arm.yz = mat2(c, s, -s, c) * arm.yz;
  c = cos(side * open); s = sin(side * open);
  arm.xy = mat2(c, s, -s, c) * arm.xy;
  arm.x -= side * clapping * (.13 + .13 * sin(crowdTime * 10. + ph)) * length(arm);
  transformed = limb.xyz + arm + lift * rise;
  transformed.y += up * abs(beat) * .10;
}
// Heads and shoulders follow the ball; some lean over to a neighbour.
vec3 toBall = transpose(mat3(instanceMatrix)) * (crowdBall - instanceMatrix[3].xyz);
float turn = clamp(atan(toBall.x, max(toBall.z, .01)), -1.1, 1.1) * mix(.35, .8, smoothstep(.95, 1.05, position.y));
turn = (turn + sin(crowdTime * .45 + ph * 5.) * .12) * smoothstep(.45, .75, position.y);
float tc = cos(turn), ts = sin(turn);
transformed.xz = mat2(tc, -ts, ts, tc) * transformed.xz;
transformed.z += sin(crowdTime * .8 + ph) * .03 * max(0., position.y - .5);
float sway = sin(crowdTime * .9 + ph * 3.) * .07 + singing * sin(crowdTime * 2.6) * .16;
transformed.x += sway * max(0., position.y - .5);
if (limb.w > 3.5 && mood.w < 0.) transformed = vec3(0., .7, 0.);`;
const TINT = `
#include <color_vertex>
if (limb.w > 3.5) vColor.rgb = crowdTeams[int(mood.z + .5)];
else if (limb.w > 2.5) vColor.rgb = legTone;
else if (limb.w > 1.5) vColor.rgb = hairTone;
else if (limb.w > .5) vColor.rgb = skinTone;
// Bodies pack together: light fades towards the legs and the back rows.
vColor.rgb *= abs(mood.w) * mix(.45, 1., smoothstep(.2, 1., position.y));`;

function crowdMaterial(uniforms) {
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', DECLARE)
      .replace('#include <begin_vertex>', MOVE).replace('#include <color_vertex>', TINT);
  };
  material.customProgramCacheKey = () => 'crowd';
  return material;
}

// Everyday clothes are mostly dark or neutral; the bright ones stand out.
const CLOTHES = [0x23272e, 0x2e3a4a, 0x3c4046, 0x5b6067, 0x8b8f92, 0xd8d6cf, 0xefece4, 0x1d3a5f, 0x47607a,
  0x5c3a32, 0x7a2f33, 0x66705a, 0x9b8a6d, 0xb9673f, 0xcaa652, 0x416d68, 0x6d5b7b];
const TROUSERS = [0x20242b, 0x2b3648, 0x36445c, 0x4a4a48, 0x6b6250, 0x8f8672];
const SKINS = [0xf1cbb0, 0xe2b88d, 0xd2a07a, 0xb98259, 0x8f5f3f, 0x5f3e2b];
const HAIRS = [0x17181a, 0x252220, 0x3a2a20, 0x614430, 0xa78653, 0x8d8f8f, 0xc9c6bf];

// `people` lists {x, y, z, facing, block, fan, far, light}: y is the tread
// under the feet, block 0/1 the supported team, fan 0..1 how partisan. With
// `eased` the shapes are left to easeCrowd, and `far` does not matter.
export function createCrowd(colors, people, seed = 1931, { eased = false } = {}) {
  const random = lcg(seed), pick = list => list[Math.floor(random() * list.length)];
  const group = new THREE.Group();
  group.name = '観客';
  const uniforms = {
    crowdTime: { value: 0 }, crowdCheer: { value: new THREE.Vector2() },
    crowdWave: { value: new THREE.Vector2() }, crowdBall: { value: new THREE.Vector3() },
    crowdTeams: { value: colors.map(c => new THREE.Color(c)) },
  };
  const material = crowdMaterial(uniforms);
  // Sectors around the bowl keep off-screen supporters out of the frame.
  const sectors = new Map();
  for (const person of people) {
    const angle = Math.floor((Math.atan2(person.z, person.x) / Math.PI + 1) * (eased ? 11 : 6));
    const key = `${angle}|${person.far && !eased ? 1 : 0}`;
    if (!sectors.has(key)) sectors.set(key, []);
    sectors.get(key).push(person);
  }
  const shapes = [bodyGeometry(true), bodyGeometry(false), speckGeometry(), speckGeometry(false)];
  const object = new THREE.Object3D(), color = new THREE.Color();
  const meshes = [];
  for (const [key, members] of sectors) {
    const finest = Number(key.at(-1)), count = members.length;
    // The same people in every shape; `levels` runs from fine to coarse.
    const levels = shapes.slice(finest).map(base => {
      const geometry = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'lift', 'limb']) geometry.setAttribute(name, base.attributes[name]);
      return geometry.setIndex(base.index);
    });
    const [geometry] = levels;
    const share = (name, attribute) => levels.forEach(level => level.setAttribute(name, attribute));
    const tones = ['skinTone', 'hairTone', 'legTone'].map(name => {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(count * 3), 3);
      share(name, attribute);
      return attribute;
    });
    const mood = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    share('mood', mood);
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    members.forEach((p, i) => {
      const fan = p.fan ?? .4, supporter = random() < fan;
      const size = .88 + random() * .2;
      object.position.set(p.x, p.y, p.z);
      object.rotation.set(0, p.facing, 0);
      object.scale.set(size * (.92 + random() * .22), size, size);
      object.updateMatrix();
      mesh.setMatrixAt(i, object.matrix);
      mesh.setColorAt(i, color.set(supporter ? colors[p.block] : pick(CLOTHES)));
      [SKINS, HAIRS, TROUSERS].forEach((list, k) => {
        color.set(pick(list));
        tones[k].setXYZ(i, color.r, color.g, color.b);
      });
      const light = (p.light ?? 1) * (.86 + random() * .22);
      const scarf = random() < (supporter ? .4 : .04);
      mood.setXYZW(i, random() * 6.283, Math.min(.999, random() * (.75 + fan * .25)), p.block, scarf ? light : -light);
    });
    mesh.computeBoundingSphere();
    mesh.boundingSphere.radius += 1;
    mesh.receiveShadow = true;
    // Where these people are, for judging how close the nearest one is.
    mesh.userData = { finest, levels, spots: members.filter((_, i) => i % 9 === 0) };
    group.add(mesh);
    meshes.push(mesh);
  }
  return { group, meshes, uniforms, count: people.length, score: null, cheer: [0, 0] };
}

// Shapes for each sector by how large its nearest people are in the picture.
// `reach` lists the distances, seen through a 90° lens, up to which each of
// the finer shapes is used.
export function easeCrowd(crowd, camera, reach = [4.5, 8, 48]) {
  const { x, y, z } = camera.position, lens = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  for (const mesh of crowd.meshes) {
    const { finest, levels, spots } = mesh.userData;
    let nearest = Infinity;
    for (const s of spots) nearest = Math.min(nearest, (s.x - x) ** 2 + (s.y - y) ** 2 + (s.z - z) ** 2);
    const size = Math.sqrt(nearest) * lens;
    mesh.geometry = levels[Math.max(0, reach.filter(r => size >= r).length - finest)];
  }
}

const WAVE_EVERY = 48, WAVE_FIRST = 20, WAVE_TIME = 13;

// Goals lift the scorers' supporters off their seats and a celebration keeps
// them up; `tension` [team 0, team 1] brings them forward for a chance. Heads
// follow the ball, and now and then a wave goes round.
export function animateCrowd(crowd, dt, { score = null, celebrating = -1, strength = 1, tension = [0, 0], ball = null } = {}) {
  const time = crowd.uniforms.crowdTime.value += dt;
  if (ball) crowd.uniforms.crowdBall.value.lerp(ball, damp(dt, 4));
  const lap = (time + WAVE_EVERY - WAVE_FIRST) % WAVE_EVERY / WAVE_TIME;
  const wave = crowd.uniforms.crowdWave.value;
  wave.set(lap * Math.PI * 4, time > WAVE_FIRST && lap < 1 ? Math.min(1, lap * 8, (1 - lap) * 8) : 0);
  const level = crowd.uniforms.crowdCheer.value;
  for (const team of [0, 1]) {
    if (score && crowd.score && score[team] > crowd.score[team]) crowd.cheer[team] = 2.6;
    crowd.cheer[team] = Math.max(0, crowd.cheer[team] - dt);
    const target = celebrating === team ? 1 : Math.max(Math.min(strength, crowd.cheer[team]), tension[team]);
    const now = level.getComponent(team);
    level.setComponent(team, now + (target - now) * damp(dt, target > now ? 5 : 1.3));
  }
  if (score) crowd.score = [...score];
}

// Big supporter flags held up in the partisan ends.
export function createFlags(colors, spots) {
  const group = new THREE.Group();
  group.name = '応援旗';
  const time = { value: 0 };
  const cloth = new THREE.PlaneGeometry(1.7, 1.1, 8, 6).translate(.85, 0, 0);
  const stripe = new Float32Array(cloth.attributes.position.count);
  for (let i = 0; i < stripe.length; i++) stripe[i] = Math.abs(cloth.attributes.position.getY(i)) < .1 ? 1 : 0;
  cloth.setAttribute('stripe', new THREE.BufferAttribute(stripe, 1));
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = shader => {
    shader.uniforms.flagTime = time;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', 'attribute float stripe; uniform float flagTime;\n#include <common>')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z;
        transformed.z += sin(position.x * 4. - flagTime * 6. + ph) * .16 * position.x;
        float tilt = sin(flagTime * 1.9 + ph) * .55; float c = cos(tilt), s = sin(tilt);
        transformed.y += 1.2; transformed.xy = mat2(c, s, -s, c) * transformed.xy;`)
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = mix(vColor.rgb, vec3(.86), stripe);');
  };
  const flags = new THREE.InstancedMesh(cloth, material, spots.length);
  const object = new THREE.Object3D(), color = new THREE.Color();
  spots.forEach((spot, i) => {
    object.position.set(spot.x, spot.y + 1.5, spot.z);
    object.rotation.set(0, spot.facing, 0);
    object.updateMatrix();
    flags.setMatrixAt(i, object.matrix);
    flags.setColorAt(i, color.set(colors[spot.block]));
  });
  group.add(flags);
  return { group, update(dt) { time.value += dt; } };
}
