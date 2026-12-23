// A person is modelled from thirty-odd small parts, each a draw call of its
// own, and a second one for the shadow. Before going on the pitch the parts
// are fused: plain colours become vertex colours of one skin that rigidly
// follows the same joints, so posing works exactly as before.
import * as THREE from 'three';

const WHITE = new THREE.Color(0xffffff);
const plain = m => m.isMeshStandardMaterial && !m.map && !m.transparent;

// Copies the parts into one geometry. `parts` lists {geometry, matrix, color,
// flat, bone}; bones are given only for a skin.
function combine(parts, { colors, uvs, skinned }) {
  const pieces = parts.map(({ geometry, matrix, flat }) => {
    // Facets need their own corners; a clone keeps shared geometry intact.
    const piece = flat && geometry.index ? geometry.toNonIndexed() : geometry.clone();
    piece.applyMatrix4(matrix);
    if (flat) piece.computeVertexNormals();
    return piece;
  });
  const vertices = pieces.reduce((n, g) => n + g.attributes.position.count, 0);
  const corners = pieces.reduce((n, g) => n + (g.index ?? g.attributes.position).count, 0);
  const array = size => new Float32Array(vertices * size);
  const position = array(3), normal = array(3), color = colors && array(3), uv = uvs && array(2);
  const skinIndex = skinned && new Uint8Array(vertices * 4), skinWeight = skinned && new Uint8Array(vertices * 4);
  const index = new (vertices > 65535 ? Uint32Array : Uint16Array)(corners);
  let v = 0, c = 0;
  pieces.forEach((g, k) => {
    const count = g.attributes.position.count, own = parts[k];
    position.set(g.attributes.position.array, v * 3);
    normal.set(g.attributes.normal.array, v * 3);
    if (uv && g.attributes.uv) uv.set(g.attributes.uv.array, v * 2);
    for (let i = v; i < v + count; i++) {
      if (color) own.color.toArray(color, i * 3);
      if (skinned) { skinIndex[i * 4] = own.bone; skinWeight[i * 4] = 255; }
    }
    const from = g.index?.array, n = from?.length ?? count;
    for (let i = 0; i < n; i++) index[c + i] = v + (from ? from[i] : i);
    v += count;
    c += n;
    g.dispose();
  });
  const result = new THREE.BufferGeometry();
  const add = (name, data, size, unit = false) => data && result.setAttribute(name, new THREE.BufferAttribute(data, size, unit));
  add('position', position, 3);
  add('normal', normal, 3);
  add('color', color, 3);
  add('uv', uv, 2);
  add('skinIndex', skinIndex, 4);
  add('skinWeight', skinWeight, 4, true);
  result.setIndex(new THREE.BufferAttribute(index, 1));
  return result;
}

const coloured = roughness => new THREE.MeshStandardMaterial({ vertexColors: true, roughness });
function shadows(mesh, on = true) {
  mesh.castShadow = mesh.receiveShadow = on;
  return mesh;
}

// Heads keep their two levels of detail, one mesh each.
function fuseHead(lod) {
  for (const { object } of lod.levels) {
    const parts = object.children.filter(o => o.isMesh && plain(o.material));
    if (parts.length < 2) continue;
    const geometry = combine(parts.map(o => { o.updateMatrix(); return { geometry: o.geometry, matrix: o.matrix, color: o.material.color, flat: o.material.flatShading }; }), { colors: true });
    const roughness = parts[0].material.roughness;
    object.remove(...parts);
    object.add(shadows(new THREE.Mesh(geometry, coloured(roughness))));
  }
}

// Fuses a freshly built model from createPlayer or createAthlete in place.
export function fuseModel(model) {
  const root = model.g, buckets = new Map(), swapped = new Map();
  // The plain hands come and go with their scale: they stay as joints.
  const loose = new Set(model.arms.flatMap(arm => arm.hand.plain));
  const collect = node => {
    if (node.isLOD) return fuseHead(node);
    if (node.isMesh && node.visible) {
      const key = plain(node.material) ? 'plain' : node.material;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(node);
    }
    for (const child of node.children) collect(child);
  };
  collect(root);
  for (const [key, meshes] of buckets) {
    if (meshes.length < 2) continue;
    const bones = [], boneOf = joint => { if (!bones.includes(joint)) bones.push(joint); return bones.indexOf(joint); };
    const still = new THREE.Matrix4(), parts = [], same = meshes.every(o => o.parent === meshes[0].parent && !loose.has(o));
    for (const o of meshes) {
      let joint = o.parent, matrix = still;
      if (loose.has(o)) {
        joint = new THREE.Object3D();
        joint.position.copy(o.position);
        joint.quaternion.copy(o.quaternion);
        joint.scale.copy(o.scale);
        o.parent.add(joint);
        swapped.set(o, joint);
      } else { o.updateMatrix(); matrix = o.matrix; }
      parts.push({ geometry: o.geometry, matrix, color: o.material.color ?? WHITE, flat: o.material.flatShading, bone: boneOf(joint) });
    }
    const home = meshes[0].parent, first = meshes[0].material;
    for (const o of meshes) o.removeFromParent();
    const geometry = combine(parts, { colors: key === 'plain', uvs: !!first.map, skinned: !same });
    const material = key === 'plain' ? coloured(first.roughness) : first;
    // Facets are in the normals now.
    material.flatShading = false;
    if (same) { home.add(shadows(new THREE.Mesh(geometry, material), !material.transparent)); continue; }
    const skin = shadows(new THREE.SkinnedMesh(geometry, material), !material.transparent);
    // Every vertex is stored in the space of its joint.
    skin.bind(new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4())), new THREE.Matrix4());
    skin.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 2.4);
    root.add(skin);
  }
  for (const arm of model.arms) {
    const { hand } = arm;
    hand.open = swapped.get(hand.open) ?? hand.open;
    hand.closed = swapped.get(hand.closed) ?? hand.closed;
    hand.plain = [hand.open, hand.closed];
  }
  return model;
}

// Furniture never moves: the plain parts directly under `group` become one mesh.
export function fuseStill(group) {
  const parts = group.children.filter(o => o.isMesh && !o.isInstancedMesh && plain(o.material));
  if (parts.length < 2) return;
  const geometry = combine(parts.map(o => { o.updateMatrix(); return { geometry: o.geometry, matrix: o.matrix, color: o.material.color, flat: o.material.flatShading }; }), { colors: true });
  const material = coloured(parts[0].material.roughness);
  group.remove(...parts);
  group.add(shadows(new THREE.Mesh(geometry, material)));
}
