// Shirt patterns, painted once per team: u runs round the body from the
// chest, v from hem to collar.
import * as THREE from 'three';

const css = color => '#' + color.toString(16).padStart(6, '0');
const PATTERNS = {
  // Vertical stripes; an odd phase centres one on the chest.
  stripes: (c, W, H, second) => { c.fillStyle = second; for (let i = 0; i < 9; i++) c.fillRect((i + .25) * W / 9, 0, W / 18, H); },
  pinstripes: (c, W, H, second) => { c.fillStyle = second; for (let i = 0; i < 26; i++) c.fillRect(i * W / 26, 0, W / 240, H); },
  hoop: (c, W, H, second, third) => { c.fillStyle = second; c.fillRect(0, H * .42, W, H * .10); c.fillStyle = third; c.fillRect(0, H * .36, W, H * .035); },
  waves: (c, W, H, second) => {
    c.strokeStyle = second; c.lineWidth = H * .022; c.globalAlpha = .55;
    for (let y = -1; y < 13; y++) { c.beginPath(); for (let x = 0; x <= W; x += 4) c.lineTo(x, y * H / 11 + Math.sin(x / W * Math.PI * 12 + y * .8) * H * .03); c.stroke(); }
    c.globalAlpha = 1;
  },
  // Panels down both flanks, and the same colour at the hem.
  sides: (c, W, H, second) => { c.fillStyle = second; for (const at of [.25, .75]) { c.beginPath(); c.moveTo((at - .085) * W, H); c.quadraticCurveTo((at - .03) * W, H * .5, (at - .075) * W, 0); c.lineTo((at + .075) * W, 0); c.quadraticCurveTo((at + .03) * W, H * .5, (at + .085) * W, H); c.fill(); } },
  yoke: (c, W, H, second) => { c.fillStyle = second; c.fillRect(0, 0, W, H * .24); },
  band: (c, W, H, second, third) => {
    // A diagonal across the chest, and the same behind.
    for (const [color, width, shift] of [[third, .10, 0], [second, .06, .10]]) {
      c.fillStyle = color;
      for (const at of [-.5, 0, .5, 1]) {
        const x = (at + shift * .6) * W;
        c.beginPath(); c.moveTo(x - W * .16, H); c.lineTo(x - W * (.16 - width), H); c.lineTo(x + W * (.16 + width), 0); c.lineTo(x + W * .16, 0); c.fill();
      }
    }
  },
};

const cache = new Map();
export function shirtTexture(team) {
  if (!PATTERNS[team.pattern] || typeof document === 'undefined') return null;
  if (cache.has(team.id)) return cache.get(team.id);
  const canvas = document.createElement('canvas'), W = canvas.width = 512, H = canvas.height = 256, ctx = canvas.getContext('2d');
  ctx.fillStyle = css(team.shirt);
  ctx.fillRect(0, 0, W, H);
  PATTERNS[team.pattern](ctx, W, H, css(team.accent), css(team.accent2 ?? team.accent));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  cache.set(team.id, texture);
  return texture;
}
