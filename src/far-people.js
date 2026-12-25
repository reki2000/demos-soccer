// Everybody on and beside the pitch, drawn at once. People who are small in
// the picture share one plain skin that follows the joints of the full
// models, and the same skin, pressed flat along the sunlight, is everybody's
// shadow: two draws instead of several, twice over, for each person.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { limb, farBoot } from './body-shape.js';
import { THIGH, SHIN } from './limb-ik.js';

// Shadows lie just above the turf and its lines.
const GROUND = .055;
const tube = (sections, sides, options) => limb(sections, sides, { open: true, ...options });

// Head and hair as two egg-shaped shells, as large as the modelled ones.
function headParts(model, look) {
  const { skin, hair } = model.head.userData.size, parts = [];
  const shell = (box, from, to, back, color) => {
    const x = (box.max.x - box.min.x) / 2, z = (box.max.z - box.min.z) / 2, middle = (box.max.z + box.min.z) / 2 + back, height = box.max.y - box.min.y;
    const rows = [0, .2, .55, .82, 1].filter(v => v >= from && v <= to);
    parts.push([model.head, limb(rows.map(v => {
      const wide = Math.sqrt(Math.max(.04, 1 - (v * 1.7 - .95) ** 2));
      return [box.min.y + v * height, x * wide, z * wide, middle];
    }), 6), color]);
  };
  shell(skin, 0, 1, 0, look.skin);
  const cap = skin.clone().expandByScalar(.004);
  cap.max.y = hair.max.y;
  shell(cap, .55, 1, -.022, look.hair);
  return parts;
}

// [joint, geometry, colour, printed] for one person from createPlayer.
export function farParts(model) {
  const { pelvis, torso, legs, arms, look, keeper } = model, trousers = look.trousers;
  const parts = [
    [pelvis, tube([[-.055, .172, .108], [.125, .160, .104]], 6), look.shorts],
    [torso, tube([[-.005, .176, .116], [.20, .166, .112, .004], [.42, .212, .126, .006], [.54, .078, .068, -.004]], 8), look.shirt, !!look.pattern],
    [torso, tube([[.52, .062, .056, -.006], [.67, .055, .060, -.006]], 5), look.skin],
    ...headParts(model, look),
  ];
  for (const { hip, knee, ankle } of legs) parts.push(
    [hip, tube([[-.245, .096, .100], [.02, .084, .094]], 6), look.shorts],
    [hip, tube([[-THIGH - .02, .052, .056, .004], [-.20, .079, .084, .006]], 5), trousers ? look.shorts : look.skin],
    [knee, tube([[-SHIN - .01, .038, .042], [-.15, .064, .074, -.014], [.03, .054, .058]], 5), trousers ? look.shorts : look.sock],
    [ankle, farBoot(), look.boots]);
  for (const { shoulder, elbow, side } of arms) parts.push(
    [shoulder, tube([[-.165, .071, .073], [.02, .042, .056]], 5), look.sleeve],
    [shoulder, tube([[-.31, .040, .043], [-.12, .052, .055]], 4), look.skin],
    [elbow, tube([[-.25, .030, .028], [-.05, .047, .046], [.02, .036, .038]], 4), look.skin],
    [elbow, limb([[-.375, .016, .030, .004], [-.31, .024, .046, .004], [-.235, .024, .028]], 4, { turn: side * .5 }), look.gloves ?? look.skin]);
  return parts;
}

export class FarPeople {
  // `people` are models from createPlayer, `extra` more [person, ...part]
  // entries (bibs, flags); `ball` only casts a shadow.
  constructor(people, patterns, extra = [], ball = null) {
    this.people = people;
    // 1: drawn here, 0: drawn by the full model.
    this.shown = new Float32Array(people.length + 1).fill(1);
    // 1: on the ground somewhere, so with a shadow.
    this.present = new Float32Array(people.length + 1).fill(1);
    const bones = [], number = new Map(), pieces = [];
    const add = (who, joint, geometry, color, print) => {
      if (!number.has(joint)) number.set(joint, bones.push(joint) - 1);
      const g = geometry, count = g.attributes.position.count, tone = new THREE.Color(color);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
      const fill = (name, Type, size, values) => {
        const data = new Type(count * size);
        for (let i = 0; i < count; i++) data.set(values, i * size);
        g.setAttribute(name, new THREE.BufferAttribute(data, size));
      };
      fill('color', Float32Array, 3, tone.toArray());
      fill('skinIndex', Uint16Array, 4, [number.get(joint), 0, 0, 0]);
      fill('skinWeight', Float32Array, 4, [1, 0, 0, 0]);
      fill('who', Float32Array, 2, [who, print]);
      pieces.push(g);
    };
    people.forEach((model, who) => {
      for (const [joint, geometry, color, printed] of farParts(model)) add(who, joint, geometry, color, printed ? patterns.indexOf(model.look.pattern) : -1);
    });
    for (const [who, joint, geometry, color] of extra) add(who, joint, geometry, color, -1);
    const bodies = mergeGeometries(pieces);
    if (ball) add(people.length, ball, new THREE.OctahedronGeometry(.115, 1).deleteAttribute('uv'), 0, -1);
    const everything = ball ? mergeGeometries(pieces.map(g => g.index ? g : indexed(g))) : bodies;
    pieces.forEach(g => g.dispose());

    const skeleton = this.skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
    const make = (geometry, material, name) => {
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.name = name;
      mesh.bind(skeleton, new THREE.Matrix4());
      mesh.frustumCulled = false;
      return mesh;
    };
    this.sun = { value: new THREE.Vector3(0, 1, 0) };
    this.tint = { value: new THREE.Vector3(1, 1, 1) };
    this.bodies = make(bodies, bodyMaterial(this.shown, patterns), '遠くの人物');
    this.bodies.receiveShadow = true;
    this.shadows = make(everything, shadowMaterial(this.present, this.sun, this.tint), '人物の影');
    this.shadows.receiveShadow = true;
    this.shadows.renderOrder = 1;
    this.group = new THREE.Group();
    this.group.add(this.bodies, this.shadows);
  }

  // `light` points to the sun; `ambient` and `direct` are the light arriving
  // on the ground without and from it, which sets how dark a shadow is.
  setSun(light, ambient, direct) {
    this.sun.value.copy(light).normalize();
    // The picture is tone mapped and encoded before the shadows multiply it.
    // The powers make up for that: between what turf and white lines would need.
    const left = ambient / (ambient + direct * this.sun.value.y);
    this.tint.value.set(left ** 1.1, left ** .68, left ** .86);
  }

  dispose() {
    for (const mesh of [this.bodies, this.shadows]) { mesh.geometry.dispose(); mesh.material.dispose(); }
    this.skeleton.dispose();
    this.group.removeFromParent();
  }
}

function indexed(geometry) {
  geometry.setIndex(Array.from({ length: geometry.attributes.position.count }, (_, i) => i));
  return geometry;
}

const DECLARE = count => `attribute vec2 who; uniform float shown[${count}];\n`;

function bodyMaterial(shown, patterns) {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const kits = [0, 1].map(i => ({ value: patterns[i] ?? null }));
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { shown: { value: shown }, kitA: kits[0], kitB: kits[1] });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${DECLARE(shown.length)}varying vec3 print;\n#include <common>`)
      .replace('#include <project_vertex>', `print = vec3(uv, who.y);
        if (shown[int(who.x + .5)] < .5) transformed = vec3(0.);
        #include <project_vertex>`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', 'varying vec3 print; uniform sampler2D kitA, kitB;\n#include <common>')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 shirtA = texture2D(kitA, print.xy).rgb, shirtB = texture2D(kitB, print.xy).rgb;
        if (print.z > .5) diffuseColor.rgb = shirtB; else if (print.z > -.5) diffuseColor.rgb = shirtA;`);
  };
  material.customProgramCacheKey = () => 'far-people' + shown.length;
  return material;
}

function shadowMaterial(present, sun, tint) {
  const material = new THREE.ShadowMaterial({ fog: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
    // Limbs overlap; the stencil darkens every pixel once.
    stencilWrite: true, stencilFunc: THREE.EqualStencilFunc, stencilRef: 0, stencilZPass: THREE.IncrementStencilOp,
    side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false });
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { shown: { value: present }, sunlight: sun, tint });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `${DECLARE(present.length)}uniform vec3 sunlight;\n#include <common>`)
      .replace('#include <project_vertex>', `if (shown[int(who.x + .5)] < .5) transformed = vec3(0.);
        else transformed.xz -= sunlight.xz / sunlight.y * max(0., transformed.y - ${GROUND});
        transformed.y = ${GROUND};
        #include <project_vertex>`);
    // No second shadow where the stands already keep the sun away.
    shader.fragmentShader = shader.fragmentShader.replace('uniform vec3 color;', 'uniform vec3 tint;')
      .replace('vec4( color, opacity * ( 1.0 - getShadowMask() ) )', 'vec4( mix( vec3( 1. ), tint, getShadowMask() ), 1. )')
      .replace('#include <colorspace_fragment>', '');
  };
  material.customProgramCacheKey = () => 'flat-shadow' + present.length;
  return material;
}
