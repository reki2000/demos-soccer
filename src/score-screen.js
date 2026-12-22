// The venue's video boards: score, clock and the current sponsor, redrawn
// only when something on them changes.
import * as THREE from 'three';
import { SPONSORS } from './adverts.js';

const hex = color => '#' + new THREE.Color(color).getHexString();

export class ScoreScreen {
  constructor() {
    this.shown = '';
    this.texture = null;
    if (typeof document !== 'undefined') {
      this.canvas = document.createElement('canvas');
      this.canvas.width = 1024;
      this.canvas.height = 512;
      this.texture = new THREE.CanvasTexture(this.canvas);
      this.texture.colorSpace = THREE.SRGBColorSpace;
      this.texture.anisotropy = 4;
    }
    this.material = new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false, color: 0xdedede });
  }

  panel(width, height) { return new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.material); }

  // teams: [{code, color}], score, clock and period as shown to the public.
  update({ teams, score, clock, period, flash = '' }) {
    const sponsor = SPONSORS[Math.floor((this.turn = (this.turn ?? 0)) / 12) % SPONSORS.length];
    const key = [teams.map(t => t.code + t.color), score, clock, period, flash].join('|');
    if (key === this.shown || !this.canvas) return;
    this.shown = key;
    this.turn++;
    const ctx = this.canvas.getContext('2d'), W = 1024, H = 512;
    const font = size => `800 ${size}px "Helvetica Neue", Arial, "Hiragino Sans", "Noto Sans JP", sans-serif`;
    ctx.fillStyle = '#0b1118';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    teams.forEach((team, i) => {
      const x = i ? W - 330 : 0;
      const fade = ctx.createLinearGradient(x, 0, x + 330, 0);
      fade.addColorStop(i ? 1 : 0, hex(team.color));
      fade.addColorStop(i ? 0 : 1, '#0b1118');
      ctx.fillStyle = fade;
      ctx.fillRect(x, 0, 330, 380);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = 'rgba(8,14,22,.75)';
      ctx.lineWidth = 12;
      ctx.font = font(96);
      ctx.strokeText(team.code, i ? W - 150 : 150, 190);
      ctx.fillText(team.code, i ? W - 150 : 150, 190);
    });
    ctx.fillStyle = '#ffffff';
    if (flash) {
      ctx.fillStyle = '#ffd84a';
      ctx.font = font(120);
      ctx.fillText(flash, W / 2, 76, 520);
    } else {
      ctx.fillStyle = '#ffcf5a';
      ctx.font = font(72);
      ctx.fillText(`${period}  ${clock}`, W / 2, 76, 480);
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = font(190);
    ctx.fillText(`${score[0]} - ${score[1]}`, W / 2, 238, 460);
    ctx.fillStyle = sponsor.bg;
    ctx.fillRect(0, 380, W, H - 380);
    ctx.fillStyle = sponsor.fg;
    ctx.font = font(72);
    ctx.fillText(sponsor.name, W / 2, 448, W * .9);
    this.texture.needsUpdate = true;
  }
}
