// Advertising for both venues. All sponsors are invented for this demo.
import * as THREE from 'three';
import { damp } from './math.js';

const mark = {
  drop: (c, r) => { c.moveTo(0, -r); c.bezierCurveTo(r * 1.1, r * .1, r * .7, r, 0, r); c.bezierCurveTo(-r * .7, r, -r * 1.1, r * .1, 0, -r); },
  bolt: (c, r) => [[.25, -1], [-.6, .15], [-.05, .15], [-.25, 1], [.6, -.2], [.05, -.2]].forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x * r, y * r)),
  star: (c, r) => { for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, q = i % 2 ? r * .45 : r; c[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q); } },
  peak: (c, r) => [[-1, .8], [-.25, -.8], [.15, 0], [.4, -.4], [1, .8]].forEach(([x, y], i) => c[i ? 'lineTo' : 'moveTo'](x * r, y * r)),
  wing: (c, r) => { c.moveTo(-r, r * .5); c.quadraticCurveTo(0, -r * .2, r, -r * .8); c.quadraticCurveTo(r * .4, r * .6, -r, r * .5); },
  ring: (c, r) => { c.arc(0, 0, r, 0, 7); c.moveTo(r * .5, 0); c.arc(0, 0, r * .5, 0, 7, true); },
  leaf: (c, r) => { c.moveTo(-r * .8, r * .8); c.quadraticCurveTo(-r, -r, r * .9, -r * .9); c.quadraticCurveTo(r, r, -r * .8, r * .8); },
  paw: (c, r) => { c.arc(0, r * .35, r * .5, 0, 7); for (const [x, y] of [[-.65, -.2], [-.25, -.7], [.25, -.7], [.65, -.2]]) { c.moveTo((x + .24) * r, y * r); c.arc(x * r, y * r, r * .24, 0, 7); } },
};

export const SPONSORS = [
  { name: 'SORAMIZU', tag: '山の天然水', bg: '#0b5fae', to: '#0a89c9', fg: '#ffffff', accent: '#9fe4ff', mark: 'drop' },
  { name: 'NEKOMARU BANK', tag: 'まるっと、安心。', bg: '#f3efe4', to: '#ffffff', fg: '#14513f', accent: '#e2703a', mark: 'paw' },
  { name: 'GOROGORO ENERGY', tag: '最後の1分まで', bg: '#15161a', to: '#2a2d33', fg: '#f6e445', accent: '#f6e445', mark: 'bolt' },
  { name: 'FUWARI AIR', tag: 'TOKYO — ANYWHERE', bg: '#d7263d', to: '#ef4a56', fg: '#ffffff', accent: '#ffd9dc', mark: 'wing' },
  { name: 'PONPOKO NOODLES', tag: '3分で、しあわせ', bg: '#f7b718', to: '#ffd04d', fg: '#7a1616', accent: '#b3261e', mark: 'ring' },
  { name: 'HOSHIKUZU TELECOM', tag: 'つながる、どこでも', bg: '#1b1f5e', to: '#4430a0', fg: '#ffffff', accent: '#ffd95c', mark: 'star' },
  { name: 'YAMAPPO GEAR', tag: 'OUTDOOR SINCE 1974', bg: '#1f4a35', to: '#2f6b4c', fg: '#f2eddc', accent: '#c9d86a', mark: 'peak' },
  { name: 'MOKUMOKU TEA', tag: 'ひと息、いれよう', bg: '#e9efdc', to: '#f8faf0', fg: '#2f5a2a', accent: '#6fa53a', mark: 'leaf' },
];
const MESSAGES = [
  { name: 'GOOOOOAL!!', bg: '#d7263d', to: '#f7b718', fg: '#ffffff' },
  { name: "LET'S GO!!", bg: '#123c8c', to: '#28a4d8', fg: '#ffffff' },
];
// Atlas rows: every sponsor's name, every sponsor's slogan, the messages.
const SLOGANS = SPONSORS.length;
export const GOAL_ROW = SPONSORS.length * 2, ROAR_ROW = GOAL_ROW + 1;
export const TEAM_ROW = GOAL_ROW + MESSAGES.length; // one per side, repainted for the teams
const ROWS = TEAM_ROW + 2;
export const AD_ASPECT = 8;

function paint(ctx, ad, y, width, height) {
  const gradient = ctx.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, ad.bg);
  gradient.addColorStop(1, ad.to);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, y, width, height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = ad.fg;
  const font = (size, weight) => `${weight} ${size}px "Helvetica Neue", Arial, "Hiragino Sans", "Noto Sans JP", sans-serif`;
  if (!ad.mark) {
    ctx.font = font(height * .82, 'italic 900');
    ctx.fillText(ad.name, width / 2, y + height * .54, width * .94);
    return;
  }
  ctx.save();
  ctx.translate(height * .62, y + height * .5);
  ctx.fillStyle = ad.accent;
  ctx.beginPath();
  mark[ad.mark](ctx, height * .32);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = ad.fg;
  ctx.textAlign = 'left';
  ctx.font = font(height * .56, 800);
  const start = height * 1.15, room = width * .7;
  ctx.fillText(ad.name, start, y + height * .52, room - start * .2);
  const used = Math.min(ctx.measureText(ad.name).width, room - start * .2);
  ctx.fillStyle = ad.accent;
  ctx.font = font(height * .25, 700);
  ctx.fillText(ad.tag, start + used + height * .3, y + height * .58, width - start - used - height * .5);
}

// Second frame of a sponsor's spot: slogan between two logos, colours swapped.
function paintSlogan(ctx, ad, y, width, height) {
  ctx.fillStyle = ad.accent;
  ctx.fillRect(0, y, width, height);
  ctx.fillStyle = ad.bg;
  ctx.fillRect(0, y + height * .08, width, height * .84);
  for (const x of [height * .7, width - height * .7]) {
    ctx.save();
    ctx.translate(x, y + height * .5);
    ctx.fillStyle = ad.accent;
    ctx.beginPath();
    mark[ad.mark](ctx, height * .3);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = ad.fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${height * .56}px "Helvetica Neue", Arial, "Hiragino Sans", "Noto Sans JP", sans-serif`;
  ctx.fillText(ad.tag, width / 2, y + height * .53, width - height * 2.6);
}

// The LED picture: the outgoing and incoming rows meet in a roll, a wipe or
// blinds; a sheen crosses the name, messages flash and run along the board.
const LED_HEAD = `
#include <map_pars_fragment>
#ifdef USE_MAP
uniform vec4 ledShow; // from row, to row, transition 0..1, style
uniform vec3 ledFx;   // time, sideways run, flash
vec3 ledRow(float row, vec2 at) {
  return texture2D(map, vec2(at.x, 1. - (row + 1. - clamp(at.y, .012, .988)) / ${ROWS}.)).rgb;
}
#endif`;
const LED_BODY = `
#ifdef USE_MAP
vec2 at = vec2(vMapUv.x, vMapUv.y * ${ROWS}. - ${ROWS - 1}.);
float k = ledShow.z;
vec2 old = at + vec2(ledFx.y, 0.), new = old;
float cut;
if (ledShow.w < .5) { cut = step(at.y, k); old.y -= k; new.y += 1. - k; }
else if (ledShow.w < 1.5) { cut = step(fract(at.x), k); }
else { cut = step(fract(at.x * 8. + at.y * .35), k); }
vec3 picture = mix(ledRow(ledShow.x, old), ledRow(ledShow.y, new), k >= 1. ? 1. : cut);
float sheen = fract(ledFx.x * .28) * 2.2 - .6;
picture += .38 * smoothstep(.09, 0., abs(fract(at.x) - sheen - at.y * .07));
picture *= 1. + ledFx.z * .45 * sin(ledFx.x * 16.);
diffuseColor.rgb *= picture;
#endif`;

// Panels are quads whose texture coordinates address one row of the atlas.
// Each entry: from/to = left and right ends as read by the viewer.
export function adPanels(entries) {
  const position = [], uv = [], index = [];
  for (const { from, to, bottom, top, row = 0, repeat, lean = 0, out = [0, 0] } of entries) {
    const width = Math.hypot(to[0] - from[0], to[1] - from[1]), height = top - bottom;
    const turns = repeat ?? Math.max(1, Math.round(width / height / AD_ASPECT));
    const base = position.length / 3;
    position.push(from[0], bottom, from[1], to[0], bottom, to[1],
      to[0] + out[0] * lean, top, to[1] + out[1] * lean, from[0] + out[0] * lean, top, from[1] + out[1] * lean);
    const v = 1 - (row + 1) / ROWS;
    uv.push(0, v, turns, v, turns, v + 1 / ROWS, 0, v + 1 / ROWS);
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// Wraps an LED ribbon around a swept path at distance d, facing inward.
export function adRibbon(path, d, bottom, top) {
  const entries = [];
  const height = top - bottom;
  // Straight runs become whole panels; corner facets share one between them.
  const spans = [];
  for (let i = 0; i < path.length - 1; i++) {
    const p = path[i], q = path[i + 1];
    const a = [p.x + p.nx * d, p.z + p.nz * d], b = [q.x + q.nx * d, q.z + q.nz * d];
    // Seen from inside, text runs left to right against the outward turn.
    const reads = (b[0] - a[0]) * -p.nz + (b[1] - a[1]) * p.nx > 0;
    spans.push(reads ? { from: a, to: b } : { from: b, to: a });
  }
  for (const span of spans) {
    const width = Math.hypot(span.to[0] - span.from[0], span.to[1] - span.from[1]);
    entries.push({ ...span, bottom, top, repeat: width / height / AD_ASPECT });
  }
  // Keep the picture continuous across facets.
  const geometry = adPanels(entries), uv = geometry.attributes.uv;
  let u = 0;
  const reversed = spans.length > 1 && Math.hypot(spans[0].from[0] - spans[1].to[0], spans[0].from[1] - spans[1].to[1]) < 1e-6;
  const order = spans.map((_, i) => reversed ? spans.length - 1 - i : i);
  for (const i of order) {
    const turns = entries[i].repeat;
    uv.setX(i * 4, u); uv.setX(i * 4 + 3, u);
    uv.setX(i * 4 + 1, u + turns); uv.setX(i * 4 + 2, u + turns);
    u += turns;
  }
  return geometry;
}

export class Adverts {
  constructor(anisotropy = 4) {
    this.texture = null;
    this.boards = [];
    this.time = 0;
    if (typeof document === 'undefined') return;
    const canvas = document.createElement('canvas'), row = 128;
    canvas.width = row * AD_ASPECT;
    canvas.height = row * ROWS;
    const ctx = canvas.getContext('2d');
    SPONSORS.forEach((ad, i) => {
      paint(ctx, ad, i * row, canvas.width, row);
      paintSlogan(ctx, ad, (SLOGANS + i) * row, canvas.width, row);
    });
    MESSAGES.forEach((ad, i) => paint(ctx, ad, (GOAL_ROW + i) * row, canvas.width, row));
    this.texture = this.skin(new THREE.CanvasTexture(canvas), anisotropy);
    this.canvas = canvas;
  }

  // Each side's own goal board: shirt colour, country, bars of the shorts.
  setTeams(teams) {
    if (!this.canvas) return;
    const ctx = this.canvas.getContext('2d'), width = this.canvas.width, row = width / AD_ASPECT;
    teams.forEach((team, i) => {
      const y = (TEAM_ROW + i) * row, css = c => '#' + c.toString(16).padStart(6, '0');
      const bright = (team.shirt >> 16) * .3 + (team.shirt >> 8 & 255) * .59 + (team.shirt & 255) * .11 > 150;
      paint(ctx, { name: team.cheer ?? `GOAL! ${team.english}`, bg: css(team.shirt), to: css(team.shirt), fg: bright ? '#14202c' : '#ffffff' }, y, width, row);
      ctx.fillStyle = css(team.shorts);
      ctx.fillRect(0, y, width, row * .09);
      ctx.fillRect(0, y + row * .91, width, row * .09);
    });
    this.texture.needsUpdate = true;
  }

  skin(texture, anisotropy) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    return texture;
  }

  // Printed boards react to the light; each panel keeps its own sponsor.
  printed(geometry) {
    return new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ map: this.texture, side: THREE.DoubleSide }));
  }

  // LED boards glow and play short spots: name, slogan, next sponsor.
  // Geometry must address row 0; `shift` starts at another sponsor.
  led(geometry, { shift = 0, brightness = .82, every = 9 } = {}) {
    const material = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false });
    material.color.setScalar(brightness);
    const show = { value: new THREE.Vector4(shift, shift, 1, 0) }, fx = { value: new THREE.Vector3() };
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, { ledShow: show, ledFx: fx });
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_pars_fragment>', LED_HEAD).replace('#include <map_fragment>', LED_BODY);
    };
    material.customProgramCacheKey = () => 'led';
    this.boards.push({ shift, every, row: shift, show: show.value, fx: fx.value, cuts: 0 });
    return new THREE.Mesh(geometry, material);
  }

  // `message` is a row to hold on every LED board (GOAL_ROW, ROAR_ROW).
  update(dt, message = null) {
    this.time += dt;
    for (const board of this.boards) {
      const spot = this.time / board.every, sponsor = (board.shift + Math.floor(spot)) % SPONSORS.length;
      const due = message ?? sponsor + (spot % 1 > .58 ? SLOGANS : 0);
      board.show.z = Math.min(1, board.show.z + dt / .7);
      if (due !== board.row && (board.show.z >= 1 || message !== null)) {
        board.show.set(board.row, due, 0, message === null ? board.cuts++ % 3 : 1);
        board.row = due;
      }
      const loud = board.row >= GOAL_ROW;
      board.fx.x = this.time;
      // Messages run along the board; it comes back to rest for sponsors.
      board.fx.y = loud ? board.fx.y + dt * .45 : board.fx.y + (Math.round(board.fx.y) - board.fx.y) * damp(dt, 5);
      board.fx.z = loud ? 1 : 0;
    }
  }
}
