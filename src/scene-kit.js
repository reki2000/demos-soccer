// Renderer mechanics shared by the football and basketball scenes.
import * as THREE from 'three';

// Adds a mesh that casts and receives shadows to `parent` at (x, y, z).
export function addMesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const result = new THREE.Mesh(geometry, material);
  result.position.set(x, y, z);
  result.castShadow = true;
  result.receiveShadow = true;
  parent.add(result);
  return result;
}

// Switches between scripted cameras and the free orbit camera; the orbit
// starts from where the scripted camera was looking.
export function setCameraMode(view, mode, lookTarget) {
  view.mode = mode;
  view.controls.enabled = mode === 'free';
  if (mode === 'free') {
    view.controls.target.copy(lookTarget);
    view.controls.update();
  }
}

// Eases the camera position, its look target and FOV toward a framed shot.
export function easeCamera(camera, lookTarget, position, target, fov, blend, targetBlend = blend) {
  camera.position.lerp(position, blend);
  lookTarget.lerp(target, targetBlend);
  camera.lookAt(lookTarget);
  camera.fov = THREE.MathUtils.lerp(camera.fov, fov, blend);
  camera.updateProjectionMatrix();
}
