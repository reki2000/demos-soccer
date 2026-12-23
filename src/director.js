// The television director: which camera is on air during goals, replays and
// stoppages. Returns { key, shot, focus } or null for the viewer's own camera.
// A new `key` is a cut; `focus` is the point that stays sharp in a close-up.
const { sin, cos, min, max, floor, hypot } = Math;
const STANDARD = { lift: 0, wanted: 1.3 };

// In front of a player's face, slightly to one side.
export function faceShot(p, angle = p.angle, { distance = 2.5, height = 1.62, fov = 30, side = .45 } = {}) {
  const tall = (p.profile?.height ?? 180) / 182, a = angle + side;
  return { shot: [[p.x + sin(a) * distance, height * tall + .08, p.z + cos(a) * distance], [p.x, (height - .14) * tall, p.z], fov],
    focus: [p.x, 1.5, p.z], fit: { wanted: .95 } };
}

// The beaten man worth a look: an outfield player near the goal.
function rival(match, c) {
  const end = match.direction(c.team) * 52;
  return (match.onPitch ?? match.players).filter(p => p.team !== c.team && p.slot !== 0 && !p.fall)
    .sort((a, b) => hypot(a.x - end, a.z) - hypot(b.x - end, b.z))[0];
}

export function celebrationCut(c) {
  const t = c.elapsed, first = c.style === 'leap' ? 4.2 : 3.6;
  if (t < .75) return 'net';
  if (t < first) return 'scorer';
  const order = c.scorer % 2 ? ['crowd', 'rival'] : ['rival', 'crowd'];
  return t < first + 1.1 ? order[0] : t < first + 2.2 ? order[1] : 'huddle';
}

export class Director {
  constructor() { this.key = null; this.held = null; }

  // `referee` is where the man with the whistle stands.
  choose(m, mode, referee) {
    const plan = this.plan(m, mode, referee);
    const key = plan?.key ?? null, cut = key !== this.key;
    this.key = key;
    return plan && { fit: STANDARD, ...plan, cut };
  }

  // A camera set up at the cut keeps its bearing while the subject turns.
  hold(key, make) {
    if (this.held?.key !== key) this.held = { key, value: make() };
    return this.held.value;
  }

  plan(m, mode, referee) {
    if (m.replay) return this.replay(m);
    if (m.celebration) return this.celebration(m, referee);
    if (mode !== 'follow' && mode !== 'broadcast') return null;
    return this.stoppage(m, referee);
  }

  replay(m) {
    const { replay: r, ball: b } = m, p = m.players[r.shooter], dir = m.direction(p.team), key = `replay ${r.cut}`;
    if (r.angle === 'behind') { // over the crossbar from behind the goal
      return { key, shot: [[dir * 56.3, 3.3, max(-4, min(4, b.z * .3)) + 1.4], [dir * min(b.x * dir, 51.8), b.y * .7 + .6, b.z], 44], fit: { wanted: 1 } };
    }
    if (r.angle === 'low') { // on the grass in front of the striker, then after the ball
      const at = this.hold(key, () => ({ x: p.x, z: p.z, side: p.z > 0 ? -1 : 1 }));
      const after = max(0, min(1, (r.since - .02) / .22)), chase = after * after * (3 - 2 * after);
      const mix = (from, to) => from + (to - from) * chase;
      return { key, shot: [[at.x + dir * 3.1, .55, at.z + at.side * 3.6], [mix(p.x, b.x), mix(.95, b.y + .2), mix(p.z, b.z)], mix(44, max(14, min(44, 2 * Math.atan(5 / hypot(b.x - at.x - dir * 3.1, b.z - at.z - at.side * 3.6)) * 180 / Math.PI)))],
        focus: chase < .5 ? [p.x, 1, p.z] : null };
    }
    return { key, shot: [[b.x - dir * 6, 3.6 + max(0, b.y - 1) * .4, b.z + 7], [b.x, b.y + .3, b.z], 47] };
  }

  celebration(m, referee) {
    const c = m.celebration, p = m.players[c.scorer], b = m.ball, dir = m.direction(c.team);
    if (c.phase === 'review') return this.official(referee, 'review');
    if (c.phase !== 'celebrate') return { key: 'return', shot: [[8, 42, 58], [0, 0, 0], 55], fit: null };
    const cut = celebrationCut(c), key = `goal ${cut}`, t = c.elapsed;
    if (cut === 'net') return { key, shot: [[b.x - dir * 8, 3.4, b.z + 6], [b.x, b.y, b.z], 48], fit: { lift: .4 } };
    if (cut === 'crowd') {
      // Every club fills the end it starts in front of.
      const end = c.team === 0 ? -1 : 1, z = p.id % 3 * 7 - 7;
      return { key, shot: [[end * 55.5, 3.5 + t * .05, z + 2.4], [end * 63.5, 3.05, z - 1 + t * .12], 27], focus: [end * 62.2, 3, z], fit: { wanted: .8 } };
    }
    if (cut === 'rival') {
      const { id, angle } = this.hold(key, () => { const q = rival(m, c) ?? p; return { id: q.id, angle: q.angle }; });
      return { key, ...faceShot(m.players[id], angle) };
    }
    if (cut === 'scorer') {
      // Backing away in front of the run, so the face is always in the picture.
      const ahead = this.hold(key, () => Math.atan2(c.target.x - p.x, c.target.z - p.z)) + .55 * c.laneSide * dir;
      return { key, shot: [[p.x + sin(ahead) * 3.7, 1.9, p.z + cos(ahead) * 3.7], [p.x, 1.25, p.z], 45], focus: [p.x, 1.3, p.z], fit: { lift: .3 } };
    }
    // The pile: a slow arc round the front of it.
    const from = this.hold(key, () => p.angle) + (t - 7) * .12 - .5;
    return { key, shot: [[p.x + sin(from) * 4.4, 1.9, p.z + cos(from) * 4.4], [p.x, 1.35, p.z], 44], focus: [p.x, 1.3, p.z], fit: { lift: .3 } };
  }

  official(referee, name, booked = null) {
    if (!referee) return null;
    // With a card he faces the offender; the camera looks past that shoulder.
    const angle = booked ? Math.atan2(booked.x - referee.x, booked.z - referee.z) : this.hold(name, () => referee.angle);
    return { key: name, ...faceShot(referee, angle, { distance: 3.5, height: booked ? 1.95 : 1.75, fov: 36, side: booked ? -.75 : .3 }) };
  }

  stoppage(m, referee) {
    const r = m.restart, piece = m.setPiece;
    if (piece?.type === 'penalty') {
      const dir = m.direction(piece.team);
      return { key: 'penalty', shot: [[41.5 * dir - dir * 8, 2.5, -2.6], [52 * dir, 1.15, 0], 40] };
    }
    if (!r) return null;
    const card = r.card, t = r.elapsed;
    if (card && t > 1.2 && t < 3.5) return this.official(referee, 'card', m.players[card.player]);
    if (r.focus == null || t < (card ? 3.5 : .55) || t > (card ? 5 : 2.6)) return null;
    const p = m.players[r.focus];
    if (!p || p.gone || p.slideTime > 0 || p.action === 'slideup' || p.fall) return null;
    const angle = this.hold(`face ${p.id} ${floor(m.time)}`, () => p.angle);
    return { key: `face ${p.id}`, ...faceShot(p, angle) };
  }
}
