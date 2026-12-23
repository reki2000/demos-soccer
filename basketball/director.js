// Which arena camera is on air. Same contract as the football director:
// { key, shot, focus, fit, cut }, or null for the viewer's own camera.
import { COURT } from './court.js';
import { huddleSpot } from './plays.js';

const { sin, cos, min, max, hypot, atan2, floor } = Math;
const STANDARD = { lift: 0, wanted: 1.3 };

// From in front of a player, slightly to one side, face and shoulders.
export function closeUp(p, angle, { distance = 2.7, height = p.height * .93, fov = 30, side = .4, drop = .16 } = {}) {
  const a = angle + side, rise = p.lift || 0;
  return { shot: [[p.x + sin(a) * distance, height + .1 + rise, p.z + cos(a) * distance], [p.x, height - drop + rise, p.z], fov],
    focus: [p.x, height, p.z], fit: { wanted: .95 } };
}

// The side from which nobody stands between the lens and the face.
function clearSide(m, p, angle, distance = 2.7, side = .4) {
  const hidden = s => m.players.filter(q => {
    if (q === p) return false;
    const a = angle + s, dx = q.x - p.x, dz = q.z - p.z, along = dx * sin(a) + dz * cos(a);
    return along > .2 && along < distance + .4 && Math.abs(dx * cos(a) - dz * sin(a)) < .55;
  }).length;
  return [side, -side, side * 2.2, -side * 2.2].reduce((best, s) => hidden(s) < hidden(best) ? s : best);
}

export class CourtDirector {
  constructor() { this.key = null; this.held = new Map(); }

  // `bench` tells where substitutes and coaches are, `referee` who made the call.
  choose(m, mode, { referee, coaches } = {}) {
    const before = [...this.held.keys()], plan = this.plan(m, mode, referee, coaches), key = plan?.key ?? null, cut = key !== this.key;
    // What the last picture kept in mind goes with it.
    if (cut) before.forEach(name => this.held.delete(name));
    this.key = key;
    return plan && { fit: STANDARD, ...plan, cut };
  }
  // A value that stays as it was when this picture began.
  hold(key, make) {
    if (!this.held.has(key)) this.held.set(key, make());
    return this.held.get(key);
  }

  portrait(m, p, key) {
    const [angle, side] = this.hold(key, () => [p.heading, clearSide(m, p, p.heading)]);
    return closeUp(p, angle, { side });
  }

  plan(m, mode, referee, coaches) {
    if (m.replay) { this.reviewed = true; return this.replay(m); }
    // Once a play has been shown again there is no going back to the cheers.
    if (m.moment !== this.moment) { this.moment = m.moment; this.reviewed = false; }
    if (mode !== 'follow' && mode !== 'broadcast') return null;
    if (m.ended) return this.aftermath(m);
    if (m.freeThrows) return m.moment?.big && m.moment.t < 4.2 ? this.celebration(m) : this.freeThrow(m, referee);
    const state = m.scoredInbound ?? m.ballReturn;
    if (!state) return null;
    if (state.timeout) return this.timeout(m, state, coaches);
    if (state.sub?.done && state.time < 9 && state.time > state.seconds - 3.4) {
      const p = m.players[state.sub.player];
      return { key: 'substitute', ...closeUp(p, this.hold('substitute', () => p.heading), { distance: 3.2 }) };
    }
    if (m.moment?.big) return this.celebration(m);
    if (m.moment?.kind === 'foul') return this.foul(m, referee);
    return null;
  }

  replay(m) {
    const { replay: r, ball: b } = m, p = m.players[r.player], key = `replay ${r.instant ? 'instant' : 'digest'} ${r.cut}`;
    // A block happens at the rim the blocker defends.
    const hoop = m.basket(r.kind === 'block' ? 1 - p.team : p.team), dir = Math.sign(hoop.x);
    if (r.angle === 'rim') { // over the corner of the backboard
      const side = this.hold(key, () => p.z > 0 ? -1 : 1);
      return { key, shot: [[dir * 14.0, 4.35, side * 2.5], [hoop.x - dir * 1.4 + (b.x - hoop.x) * .30, 2.05 + (b.y - 2.05) * .28, b.z * .35], 50], fit: { wanted: 1.1 } };
    }
    if (r.angle === 'floor') { // lying on the baseline
      const side = this.hold(key, () => p.z > 0 ? 1 : -1);
      return { key, shot: [[dir * 14.7, .5, side * 3.3], [p.x * .7 + b.x * .3, max(1.5, b.y * .72), p.z * .7 + b.z * .3], 46], focus: [p.x, 1.6, p.z], fit: { wanted: 1 } };
    }
    if (r.angle === 'shooter') { // over the shoulder, then after the ball
      const at = this.hold(key, () => ({ x: p.x, z: p.z, a: atan2(p.x - hoop.x, p.z - hoop.z) + (p.z > 0 ? -.33 : .33) }));
      const go = max(0, min(1, r.sinceOut / .5)), mix = (u, v) => u + (v - u) * go * go * (3 - 2 * go);
      return { key, shot: [[at.x + sin(at.a) * 3.4, 2.0, at.z + cos(at.a) * 3.4], [mix(p.x * .7 + hoop.x * .3, b.x * .5 + hoop.x * .5), mix(2.0, b.y * .6 + 1.1), mix(p.z * .7, b.z * .6)], 46] };
    }
    const side = this.hold(key, () => p.z > 1.5 ? -1 : 1);
    return { key, shot: [[p.x - dir * .8, 1.7, p.z + side * 5.4], [p.x * .5 + b.x * .5, 1.25 + b.y * .32, p.z * .5 + b.z * .5], 44], focus: [p.x, 1.6, p.z], fit: { wanted: 1.1 } };
  }

  celebration(m) {
    const { moment: c } = m, p = m.players[c.player];
    if (c.t < .85 || p.fall || this.reviewed) return null;
    if ((m.bump?.off || this.key === 'bump') && c.t < 4.6) {
      const [a, b] = this.hold('pair', () => [m.bump.a, m.bump.b]).map(id => m.players[id]), x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
      const across = this.hold('bump', () => { const line = atan2(b.x - a.x, b.z - a.z) + Math.PI / 2; return cos(line) > 0 ? line : line + Math.PI; });
      return { key: 'bump', shot: [[x + sin(across) * 4, 1.75, z + cos(across) * 4], [x, 2.05, z], 50], focus: [x, 1.5, z], fit: { wanted: 1 } };
    }
    if (c.t < 2.5) { // backing away in front of him
      const [ahead, side] = this.hold('scorer', () => { const a = p.speed > .8 ? atan2(p.vx, p.vz) : p.heading; return [a, clearSide(m, p, a, 3.4)]; });
      return { key: 'scorer', ...closeUp(p, ahead, { distance: 3.4, fov: 38, drop: .32, side }), fit: { lift: .2 } };
    }
    if (c.t < 3.9) {
      if (c.player % 2) { // his bench on its feet
        const s = huddleSpot(c.team);
        return { key: 'bench', shot: [[s.x + 3.6, 1.75, 5.5], [s.x - 1.2, 1.15, 9.3], 42], fit: { wanted: 1.1 } };
      }
      const q = m.players[this.hold('rival', () => m.players.filter(o => o.team !== c.team && !o.fall).sort((a, b) => hypot(a.x - p.x, a.z - p.z) - hypot(b.x - p.x, b.z - p.z))[1].id)];
      return { key: 'rival', ...this.portrait(m, q, 'rival angle ' + q.id) };
    }
    return null;
  }

  foul(m, referee) {
    const { moment: c } = m;
    if (c.t > .9 && c.t < 2.3) {
      const p = m.players[c.player];
      if (!p.fall) return { key: `foul ${floor(m.elapsed - c.t)}`, ...this.portrait(m, p, `foul ${p.id}`) };
    }
    if (referee?.step && c.t >= 2.3 && c.t < 3.6 && hypot(referee.state.x, referee.state.z) > 0) return this.official(referee.state);
    return null;
  }
  official(p) {
    const a = this.hold('referee', () => p.angle) + .3;
    return { key: 'referee', shot: [[p.x + sin(a) * 3.4, 1.8, p.z + cos(a) * 3.4], [p.x, 1.45, p.z], 36], focus: [p.x, 1.5, p.z], fit: { wanted: .95 } };
  }

  freeThrow(m, referee) {
    const ft = m.freeThrows, p = m.players[ft.shooter], dir = m.direction(ft.team);
    if (ft.state === 'setup' && ft.phase === 'ritual') {
      if (ft.at < 1.75) return { key: 'line', ...closeUp(p, dir * Math.PI / 2, { distance: 3.1, fov: 32, side: -.55, drop: .24 }) };
      return { key: 'release', ...this.behindLine(p, dir) };
    }
    if (ft.state === 'flight') return { key: 'release', ...this.behindLine(p, dir) };
    return ft.state === 'setup' && m.moment?.kind === 'foul' ? this.foul(m, referee) : null;
  }
  behindLine(p, dir) {
    return { shot: [[p.x - dir * 3.9, 2.3, p.z + 1.5], [dir * COURT.basketX, 2.55, 0], 42], fit: { wanted: 1.1 } };
  }

  timeout(m, state, coaches) {
    const t = state.time;
    if (t < 2.6 || t > state.seconds - 3.6) return null;
    const c = huddleSpot(state.timeout.team);
    if (t < 5.8) return { key: 'huddle', shot: [[c.x + 2.9 - t * .12, 2.5, c.z - 3.1], [c.x, 1.45, c.z + .3], 42], fit: { wanted: 1 } };
    const coach = coaches?.[state.timeout.team];
    if (!coach) return null;
    return { key: 'coach', shot: [[coach.x + .9, 1.72, coach.z - 2.7], [coach.x, 1.5, coach.z], 32], focus: [coach.x, 1.6, coach.z], fit: { wanted: .95 } };
  }

  aftermath(m) {
    const a = m.after;
    if (!a) return null;
    const p = m.players[a.hero], t = a.t;
    if (a.tie) return null;
    if (t < 6.2) {
      const from = this.hold('mob', () => p.heading) + .4 + t * .07;
      return { key: 'mob', shot: [[p.x + sin(from) * 5, 2.0, p.z + cos(from) * 5], [p.x, 1.55, p.z], 46], focus: t > 1.5 ? [p.x, 1.5, p.z] : null, fit: { lift: .2 } };
    }
    if (t < 8) {
      const q = m.players[this.hold('beaten', () => m.players.find(o => o.team !== a.team && o.slot === 2).id)];
      return { key: 'beaten', ...this.portrait(m, q, 'beaten angle') };
    }
    return { key: 'hall', shot: [[13 - (t - 8) * .4, 7.2, 10.8], [-3, 2.6, -2], 58], fit: { wanted: 1 } };
  }
}
