// The three-person crew: a lead on the baseline, a trail behind the ball and
// a centre on the far sideline. Whoever is closest makes the call.
import { clamp } from '../src/math.js';
import { createActor } from '../src/sidelines.js';
import { Official, RAISED, arm, fingers, pointAt, pointAlong, whistle, nearest, keepClear } from '../src/officials.js';
import { COURT } from './simulation.js';

const TABLE = { x: 0, z: 14 };
const flick = shape => ({ seconds: 1, signal: (o, t) => ({ right: t < .38
  ? arm(.12, 1, .12, { shape, turn: Math.PI }) : { ...arm(.16, .30, .9, { elbow: -.35, shape, turn: Math.PI }), quick: true } }) });

// Shirt numbers go to the table in fingers: up to five on one hand, up to
// ten on two, anything larger digit by digit.
export function numberSigns(number) {
  const sign = n => n <= 5 ? { right: fingers(n) } : { right: fingers(5), left: fingers(n - 5) };
  return number <= 10 ? [sign(number)] : [sign(Math.floor(number / 10)), sign(number % 10)];
}
const FOULS = {
  // Chop on the wrist.
  hack: (o, t) => ({ left: arm(-.12, .12, .9, { shape: 'fist', elbow: -.45 }),
    right: { ...arm(-.28, .12 + .42 * Math.max(0, Math.sin(t * 11)), .8, { elbow: -.5 }), quick: true } }),
  // Both palms shove forward.
  push: (o, t) => { const out = Math.max(0, Math.sin(t * 7)); const palm = { ...arm(.10, .05, 1, { elbow: -1.5 * (1 - out) - .1 }), quick: true }; return { left: palm, right: palm }; },
  // Hands on the hips for a block.
  block: () => { const hip = arm(.62, -.75, -.12, { elbow: -1.55, shape: 'fist' }); return { left: hip, right: hip }; },
};

export function createReferees(group) {
  const kit = { id: 'referee', shirt: 0xe9eae6, shorts: 0x171b21, stripes: true, trousers: true };
  const officials = [[13, -6], [-6, -7.95], [2, 7.95]].map(([x, z], i) => {
    const person = createActor(80 + i, 0, kit, 'referee');
    Object.assign(person.state, { x, z, angle: z < 0 ? 0 : Math.PI });
    person.model.g.name = `審判 ${i + 1}`;
    group.add(person.model.g);
    return new Official(person);
  });

  // Where the crew stands for this phase of play.
  function station(i, match) {
    const b = match.ball, dir = match.direction(match.possession), ft = match.freeThrows;
    // The crew meets at centre court while the teams are in their huddles.
    const dead = match.scoredInbound ?? match.ballReturn;
    if (dead?.timeout && dead.time < dead.seconds - 3.5) return { x: (i - 1) * 1.1, z: -1.2 - (i % 2) * .7 };
    if (i === 2) return { x: clamp(b.x * .55 + dir * 2.5, -9.5, 9.5), z: 7.95 };
    const end = i === 0 ? 1 : -1, leads = end === dir;
    if (ft) return leads ? { x: end * 14.55, z: -3.4 } : { x: -end * 6.2, z: -7.95 };
    // The lead slides along the baseline with the ball; the trail follows play.
    if (leads) return { x: end * 14.75, z: clamp(b.z * .5 - 1.2, -6.2, 5) + (Math.abs(b.z) < 1.4 ? -1.8 : 0) };
    return { x: end > 0 ? clamp(b.x + 4.4, -5, 12) : clamp(b.x - 4.4, -12, 5), z: -7.95 };
  }

  function update(match, dt) {
    officials.forEach((o, i) => {
      o.advance(dt);
      const step = o.step;
      const spot = step?.at ?? (step?.hold ? o.state : station(i, match));
      const off = Math.abs(spot.z) > COURT.width / 2 || Math.abs(spot.x) > COURT.length / 2;
      o.move(off || spot === o.state ? spot : keepClear(spot, match.players, 1.1), step?.face ?? match.ball, dt, step?.at ? 4.6 : 6.4);
      o.pose(match.ball, dt);
    });
  }

  // Decisions arrive with the simulation's own events.
  function call(type, info, match) {
    if (type === 'pass') return;
    const b = { ...match.ball };
    const idle = () => { const free = officials.filter(o => !o.step); return free.length ? free : officials; };
    const own = tag => officials.filter(o => o.step?.tag === tag);
    if (type === 'shot' && info.points === 3) {
      const o = nearest(officials.filter(o => Math.abs(o.state.x) < 13.5), b);
      if (!o.step) o.signal([{ tag: 'attempt', seconds: 3.2, signal: () => ({ right: RAISED.three }) }]);
    } else if (type === 'miss') own('attempt').forEach(o => o.signal([]));
    else if (type === 'score') {
      const o = own('attempt')[0] ?? nearest(officials, b);
      o.signal(info.points === 3 ? [{ seconds: 1.5, signal: () => ({ right: RAISED.three, left: RAISED.three }) }] : [flick('two')]);
    } else if (type === 'freeThrowMade') nearest(idle(), b).signal([flick('point')]);
    else if (type === 'freeThrowAttempt') nearest(idle(), b).signal([{ seconds: 1.6, signal: () => ({ right: fingers(1) }) }]);
    else if (type === 'foul') {
      const offender = match.players[info.player], victim = match.players[info.victim], o = nearest(officials, victim);
      const kind = info.shooting ? 'hack' : ['push', 'block', 'hack'][info.player % 3];
      const free = info.bonus || info.shooting, dir = match.direction(victim.team);
      // Free throws leave time to jog towards the table and report there; a
      // side-out is called briskly on the spot before the ball comes in.
      const table = { x: clamp(o.state.x, -6.5, 6.5), z: 6.3 }, pace = free ? 1 : .62;
      const report = (seconds, signal) => ({ seconds: seconds * pace, face: TABLE, signal, ...(free ? { at: table } : { hold: true }) });
      officials.forEach(other => other !== o && other.signal([{ seconds: 1.3, hold: true, signal: () => ({ right: RAISED.fist }) }]));
      o.signal([
        whistle(.8 * pace, { right: RAISED.fist }, { hold: true, face: offender }),
        { seconds: .9 * pace, hold: true, face: offender, signal: self => { const point = pointAt(self, offender); return point.left ? { ...point, right: RAISED.fist } : { ...point, left: RAISED.fist }; } },
        ...free ? [{ seconds: 2.4, at: table, face: TABLE, until: self => Math.hypot(self.state.x - table.x, self.state.z - table.z) < .8 }] : [],
        ...numberSigns(offender.number).map(hands => report(.75, () => hands)),
        report(.95, FOULS[kind]),
        report(1.2, self => free ? { right: fingers(1) } : pointAlong(self, dir)),
      ]);
    } else if (type === 'charge') {
      // Hand behind the head, then a punch towards the other end.
      const offender = match.players[info.player], o = nearest(officials, offender), dir = match.direction(1 - info.team);
      o.signal([
        whistle(.7, { right: RAISED.fist }, { hold: true, face: offender }),
        { seconds: 1, hold: true, face: offender, signal: () => ({ right: arm(.75, .55, -.10, { elbow: -2.3 }), left: arm(.62, -.75, -.12, { elbow: -1.55, shape: 'fist' }) }) },
        { seconds: 1.2, hold: true, face: TABLE, signal: self => pointAlong(self, dir, { shape: 'fist', up: .12 }) },
      ]);
    } else if (type === 'out') {
      const o = nearest(officials, b), dir = match.direction(info.team);
      o.signal([whistle(.8, { right: RAISED.palm }, { hold: true }), { seconds: 1.3, hold: true, signal: self => pointAlong(self, dir) }]);
    } else if (type === 'timeout') {
      // A T of palm and fingers.
      const o = nearest(officials, { x: info.team ? 4 : -4, z: 7 });
      o.signal([whistle(.7, { right: RAISED.palm }, { hold: true, face: TABLE }),
        { seconds: 2, hold: true, face: TABLE, signal: () => ({ left: arm(-.42, .18, .78, { elbow: -1.25 }), right: arm(-.10, -.10, .85, { elbow: -1.75 }) }) }]);
    } else if (type === 'substitution') {
      const o = nearest(idle(), { x: 0, z: 7.5 });
      o.signal([{ seconds: 1.5, hold: true, face: TABLE, signal: (_, t) => ({ right: { ...arm(-.15, .35, .85, { elbow: -.9 - .8 * Math.max(0, Math.sin(t * 6)) }), quick: true } }) }]);
    } else if (type === 'violation' && info.kind === 'travel') {
      const o = nearest(officials, b), dir = match.direction(1 - info.team);
      const roll = t => (side => ({ ...arm(-.18, .10 + .16 * Math.sin(t * 10 + side), .80 + .12 * Math.cos(t * 10 + side), { elbow: -1.2, shape: 'fist' }), quick: true }));
      o.signal([whistle(.7, { right: RAISED.palm }, { hold: true }),
        { seconds: 1.4, hold: true, face: TABLE, signal: (_, t) => ({ right: roll(t)(0), left: roll(t)(Math.PI) }) },
        { seconds: 1.1, hold: true, face: TABLE, signal: self => pointAlong(self, dir) }]);
    } else if (type === 'violation') {
      const o = nearest(officials, b), dir = match.direction(1 - info.team);
      o.signal([
        whistle(.9, { right: RAISED.palm }, { hold: true }),
        // Fingers tap the shoulder: shot clock.
        { seconds: 1.3, hold: true, face: TABLE, signal: (_, t) => ({ right: { ...arm(.62, .12, .5, { elbow: -2.35 - .22 * Math.sin(t * 13), shape: 'open' }), quick: true } }) },
        { seconds: 1.2, hold: true, face: TABLE, signal: self => pointAlong(self, dir) },
      ]);
    } else if (type === 'quarter' || type === 'fulltime') {
      officials.forEach((o, i) => o.signal([i ? { seconds: 1.6, hold: true, signal: () => ({ right: RAISED.palm }) } : whistle(1.8, { right: RAISED.fist }, { hold: true })]));
    }
  }
  return { officials, update, call };
}
