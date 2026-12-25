// Scenery that never moves: meshes sharing a material become one draw call.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Merges the plain meshes under `group` in place, instanced and special ones
// (own render order, no shadow where others have one) staying apart.
export function mergeStill(group) {
  group.updateMatrixWorld(true);
  const toGroup = group.matrixWorld.clone().invert(), alike = new Map();
  group.traverse(o => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || !o.visible || o.children.length) return;
    const key = [o.material.uuid, o.castShadow, o.receiveShadow, o.renderOrder, Object.keys(o.geometry.attributes).sort()].join();
    if (!alike.has(key)) alike.set(key, []);
    alike.get(key).push(o);
  });
  for (const meshes of alike.values()) {
    if (meshes.length < 2) continue;
    const pieces = meshes.map(o => {
      const matrix = toGroup.clone().multiply(o.matrixWorld);
      const piece = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      piece.applyMatrix4(matrix);
      // A mirrored piece turns its faces inside out.
      if (matrix.determinant() < 0) for (const { array, itemSize } of Object.values(piece.attributes)) {
        for (let i = 0; i < array.length; i += itemSize * 3) for (let k = 0; k < itemSize; k++) {
          const from = i + itemSize + k, to = from + itemSize;
          [array[from], array[to]] = [array[to], array[from]];
        }
      }
      return piece;
    });
    const [first] = meshes, merged = new THREE.Mesh(mergeGeometries(pieces), first.material);
    merged.name = first.name;
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    merged.renderOrder = first.renderOrder;
    pieces.forEach(g => g.dispose());
    for (const o of meshes) { o.geometry.dispose(); o.removeFromParent(); }
    group.add(merged);
  }
  return group;
}
