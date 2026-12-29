import * as THREE from 'three';

// Share the on-field geometry and materials, but keep the front view independent
// of the player's animated neck. The match owns and disposes the shared assets.
export function createPortrait(canvas) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 4);
  const key = new THREE.DirectionalLight(0xfff3df, 2.1);
  key.position.set(-2, 3, 4);
  scene.add(key, new THREE.HemisphereLight(0xffffff, 0xffe1d5, 1.85));
  scene.background = new THREE.Color(0x354b46);
  let renderer, source, head;
  canvas.addEventListener('webglcontextrestored', () => { source = null; });
  return model => {
    if (!model || source === model.head) return;
    if (!renderer) {
      if (!canvas.getContext('webgl2', {antialias:true})) {
        canvas.hidden = true;
        return;
      }
      renderer = new THREE.WebGLRenderer({canvas, antialias:true});
    }
    if (head) scene.remove(head);
    source = model.head;
    head = source.clone();
    head.position.set(0, 0, 0);
    head.rotation.set(0, 0, 0);
    head.visible = true;
    scene.add(head);
    const bounds = new THREE.Box3().setFromObject(head);
    const size = bounds.getSize(new THREE.Vector3());
    camera.zoom = 1.8 / Math.max(size.x, size.y);
    bounds.getCenter(camera.position);
    camera.position.z += 1;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  };
}
