// Renderer mechanics shared by the football and basketball scenes.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// Adds a mesh that casts and receives shadows to `parent` at (x, y, z).
export function addMesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const result = new THREE.Mesh(geometry, material);
  result.position.set(x, y, z);
  result.castShadow = true;
  result.receiveShadow = true;
  parent.add(result);
  return result;
}

// The kind of GPU asked for, remembered for both sports. Storage may be blocked.
const POWER_KEY = 'touchline-gpu';
export function savedPower() {
  try { return localStorage.getItem(POWER_KEY) === 'low-power' ? 'low-power' : 'high-performance'; } catch { return 'high-performance'; }
}
export function savePower(power) {
  try { localStorage.setItem(POWER_KEY, power); } catch { /* lasts until the page closes */ }
}

function makeRenderer(power, stencil) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: power, stencil });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return renderer;
}

// Goes on with the same scene on another GPU. A context keeps the GPU it was
// made on, so the renderer is replaced; three.js uploads everything again.
// Throws, with the old picture still running, when no new context can be had.
export function swapRenderer(view, power) {
  const old = view.renderer, next = makeRenderer(power, view.stencil);
  next.setPixelRatio(view.load?.full ?? old.getPixelRatio());
  next.toneMappingExposure = old.toneMappingExposure;
  next.shadowMap.autoUpdate = old.shadowMap.autoUpdate;
  next.shadowMap.needsUpdate = true;
  view.renderer = next;
  view.power = power;
  view.load = null; // how fast the new one is remains to be seen
  view.controls.disconnect();
  old.domElement.replaceWith(next.domElement);
  view.controls.connect(next.domElement);
  view.fit();
  old.dispose();
  old.forceContextLoss();
}

// Scene, renderer, camera, (initially disabled) orbit controls, the ring
// under the ball holder and resize handling, shared by both sports.
export function initView(view, container, o) {
  view.scene = new THREE.Scene();
  view.scene.background = new THREE.Color(o.sky);
  view.scene.fog = new THREE.Fog(o.sky, o.fog[0], o.fog[1]);
  const renderer = view.renderer = makeRenderer(view.power = savedPower(), view.stencil = !!o.stencil);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, o.pixelRatio));
  renderer.toneMappingExposure = o.exposure;
  container.appendChild(renderer.domElement);
  view.camera = new THREE.PerspectiveCamera(o.fov, 1, o.near, o.far);
  view.camera.position.set(...o.position);
  view.cameraTarget = new THREE.Vector3();
  view.controls = Object.assign(new OrbitControls(view.camera, renderer.domElement), { enableDamping: true, enabled: false, ...o.orbit });
  view.mode = 'follow';
  const [inner, outer, segments, color] = o.halo;
  view.halo = new THREE.Mesh(new THREE.RingGeometry(inner, outer, segments),
    new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: .8 }));
  view.halo.rotation.x = -Math.PI / 2;
  view.scene.add(view.halo);
  view.fit = () => {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    view.renderer.setSize(w, h, false);
    view.camera.aspect = w / h;
    view.camera.updateProjectionMatrix();
  };
  view.resize = new ResizeObserver(view.fit);
  view.resize.observe(container);
}

// The halo marks the current ball holder at floor height y.
export function placeHalo(view, owner, y) {
  view.halo.visible = !!owner;
  if (owner) view.halo.position.set(owner.x, y, owner.z);
}

// Frees geometry and materials (with their textures when `maps`) under obj, then detaches it.
export function disposeObject(obj, maps = false) {
  obj.traverse(o => {
    o.geometry?.dispose();
    o.skeleton?.dispose();
    for (const m of [o.material ?? []].flat()) { if (maps) m.map?.dispose(); m.dispose(); }
  });
  obj.removeFromParent();
}

// Switches between scripted cameras and the free orbit camera; the orbit
// starts from where the scripted camera was looking.
export function setCameraMode(view, mode) {
  view.mode = mode;
  view.controls.enabled = mode === 'free';
  if (mode === 'free') {
    view.controls.target.copy(view.cameraTarget);
    view.controls.update();
  }
}

const shotPosition = new THREE.Vector3(), shotTarget = new THREE.Vector3();
// A tall, narrow picture (a phone held upright) shows far less to the sides
// than the framings were made for, so the camera backs away to make up for it.
// `lift` aims lower there, raising the subject above the cards at the bottom.
export function fitShot([position, target, fov], aspect, { wanted = 1.3, limit = 2.4, lift = 0 } = {}) {
  const back = Math.min(limit, Math.max(1, wanted / aspect));
  return [position.map((v, i) => target[i] + (v - target[i]) * back),
    aspect < 1 ? [target[0], target[1] - lift * back, target[2]] : target, fov];
}

// Renders one frame. `shot` is [position, look target, fov] for a scripted
// camera, eased toward with the given blends; null leaves the orbit in charge.
// `focus`, a point, softens everything nearer or farther (needs view.lens).
export function frameCamera(view, shot, blend, targetBlend = blend, focus = null) {
  if (!shot) view.controls.update();
  else {
    const [position, target, fov] = shot, camera = view.camera;
    camera.position.lerp(shotPosition.set(...position), blend);
    view.cameraTarget.lerp(shotTarget.set(...target), targetBlend);
    camera.lookAt(view.cameraTarget);
    camera.fov = THREE.MathUtils.lerp(camera.fov, fov, blend);
    camera.updateProjectionMatrix();
  }
  const lens = view.lens;
  if (lens) lens.amount = focus ? Math.min(1, blend >= 1 ? 1 : lens.amount + blend) : Math.max(0, blend >= 1 ? 0 : lens.amount - blend);
  if (lens?.amount > .02) {
    if (focus) view.focusDistance = Math.max(1, view.camera.position.distanceTo(shotTarget.set(...focus)));
    lens.render(view.renderer, view.scene, view.camera, view.focusDistance);
  } else view.renderer.render(view.scene, view.camera);
}

// Trades sharpness for fluency on slow devices: when most frames of a while
// take too long, fewer pixels are drawn. If that does not help (the display
// itself is slow, or something else is), the full picture comes back.
const WHILE = 60, SLOW = 1 / 42, FEWEST = .8;
export function easeResolution(view, dt) {
  const load = view.load ??= { times: [], full: view.renderer.getPixelRatio(), before: 0, done: false };
  if (load.done || !(dt > 0)) return;
  load.times.push(dt);
  load.time = (load.time ?? 0) + dt;
  // A dozen frames tell enough where each of them takes ages.
  const count = load.times.length;
  if (count < WHILE && !(count >= 12 && load.time > 1.5)) return;
  load.time = 0;
  const typical = load.times.sort((a, b) => a - b)[count >> 1], ratio = view.renderer.getPixelRatio();
  load.times = [];
  if (load.before && typical > load.before * .93) {
    load.done = true;
    view.renderer.setPixelRatio(load.previous);
  } else if (typical > SLOW && ratio > FEWEST) {
    load.before = typical;
    load.previous = ratio;
    view.renderer.setPixelRatio(Math.max(FEWEST, ratio * .8));
  } else load.before = 0;
}
