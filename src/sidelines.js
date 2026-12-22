import { clamp } from './math.js';
import * as THREE from 'three';
import { strideFrequency } from './gait.js';
import { createPlayer, posePlayer, disposePlayer } from './player.js';
import { getPlayerProfile } from './roster.js';
import { disposeObject } from './scene-kit.js';
import { Official, RAISED, arm, pointAt, pointAlong, whistle, keepClear } from './officials.js';

const mat = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: .85, flatShading: true, ...options });
function box(parent, w, h, d, material, x, y, z) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
// Referees are the one group allowed to look older: they keep grey or
// silver hair, while players, reserves and coaches draw from the young
// hair-colour pool in roster.js.
const REFEREE_HAIR = [0x8a8d90, 0xd9d3c3, 0x6e6e6e];
export function createActor(id, team, kit, role) {
  const state = { id, slot: 1, team, x: 0, z: 0, vx: 0, vz: 0, phase: id, running: 0,
    angle: Math.PI, action: 'idle', contest: 0, jump: 0, role };
  if (role === 'referee') {
    state.profile = { ...getPlayerProfile('japan', id % 18), height: 178 + id % 3 * 4, hairColor: REFEREE_HAIR[id % REFEREE_HAIR.length] };
  }
  return { state, model: createPlayer(state, kit) };
}

export function createSidelines(teams) {
  const group = new THREE.Group();
  const furniture = new THREE.Group();
  group.add(furniture);
  const actors = [];
  const refs = [];
  const staff = [];
  const reserves = [];
  for (let i = 0; i < 3; i++) {
    const person = createActor(40 + i, 0, { id: 'referee', shirt: 0xf2b543, shorts: 0x17232b }, 'referee');
    person.state.x = i === 1 ? -20 : i === 2 ? 20 : -10;
    person.state.z = i === 1 ? -35.4 : i === 2 ? 35.4 : 12;
    person.model.g.name = i === 0 ? '主審' : `副審 ${i}`;
    group.add(person.model.g);
    actors.push(person);
    refs.push(Object.assign(new Official(person), { role: i }));
    if (i > 0) {
      const flag = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(.014, .014, .6, 5), mat(0x1c2929));
      // The cloth hangs from the far end of the stick.
      flag.add(pole);
      box(flag, .29, .25, .01, mat(0xffcf32, { side: THREE.DoubleSide }), .15, -.17, 0);
      box(flag, .145, .125, .012, mat(0xf47b2b), .077, -.11, 0);
      box(flag, .145, .125, .012, mat(0xf47b2b), .222, -.233, 0);
      flag.position.set(0, -.52, .02);
      person.model.arms[1].elbow.add(flag);
    }
  }
  for (let team = 0; team < 2; team++) {
    const centre = team === 0 ? -19 : 19;
    const frame = mat(0x41504e), seat = mat(teams[team].shirt);
    box(furniture, 10, .15, 1, frame, centre, .52, 41.5);
    box(furniture, 10, .62, .14, frame, centre, .86, 42);
    for (const x of [-4.8, 4.8]) {
      box(furniture, .07, 2.3, .07, frame, centre + x, 1.15, 42.5);
      box(furniture, .07, 2.3, .07, frame, centre + x, 1.15, 40.2);
    }
    box(furniture, 10.2, .07, 2.4, mat(0xabc3c7, { transparent: true, opacity: .3 }), centre, 2.3, 41.35);
    // Painted technical area sits between the pitch and advertising boards.
    const points = [[centre - 5, .065, 35], [centre + 5, .065, 35], [centre + 5, .065, 37.5],
      [centre - 5, .065, 37.5], [centre - 5, .065, 35]].map(p => new THREE.Vector3(...p));
    furniture.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color: 0xd8e0c9 })));
    for (let i = 0; i < 7; i++) {
      box(furniture, .75, .12, .8, seat, centre - 3.9 + i * 1.3, .63, 41.5);
      const reserve = createActor(50 + team * 10 + i, team, teams[team], 'reserve');
      reserve.state.x = centre - 3.9 + i * 1.3;
      reserve.state.z = 41.4;
      reserve.state.angle = Math.PI;
      reserve.model.g.name = `控え選手 ${team + 1}-${i + 1}`;
      group.add(reserve.model.g);
      reserves.push(reserve);
      actors.push(reserve);
      const bib = new THREE.Mesh(new THREE.CylinderGeometry(.24, .171, .37, 8),
        mat(team === 0 ? 0xed8658 : 0x97c654));
      bib.scale.z = .66;
      bib.position.y = .29;
      reserve.model.torso.add(bib);
    }
    const coach = createActor(70 + team, team, { id: 'coach', shirt: 0x23333e, shorts: 0x23333e }, 'coach');
    coach.state.x = centre;
    coach.state.z = 36.7;
    coach.model.g.name = team === 0 ? 'ホーム監督' : 'アウェイ監督';
    group.add(coach.model.g);
    staff.push(coach);
    actors.push(coach);
  }
  return { group, furniture, actors, refs, staff, reserves, elapsed: 0 };
}

const CENTRE = { x: 0, z: 0 };
// The assistant's flag points along the touchline.
const flagAlong = (assistant, dir, up) => pointAlong(assistant, dir, { up, shape: 'fist' });

// Turns a change in the match into signals by the referee and assistants.
function decide(sidelines, match) {
  const [referee, ...assistants] = sidelines.refs;
  const { restart, celebration, ended } = match;
  const now = ended ? 'fulltime' : celebration ? 'goal' + celebration.phase : restart ? restart.type : match.setPiece ? 'setPiece' : 'play';
  const before = sidelines.phase;
  sidelines.phase = now;
  if (before === undefined || now === before) {
    // Somebody went down and nothing was given: "play on".
    const down = match.players.filter(p => p.fallTime > 0).length;
    if (now === 'play' && down > (sidelines.down ?? 0) && !referee.step) {
      const sweep = (o, t) => { const both = { ...arm(.25, -.35 + Math.min(1, t * 2) * .4, 1, { elbow: -.25 }) }; return { left: both, right: both }; };
      referee.signal([{ seconds: 1.3, signal: sweep }]);
    }
    sidelines.down = down;
    return;
  }
  const b = { ...match.ball }, end = Math.sign(b.x) || 1, near = assistants[end < 0 ? 0 : 1];
  const flag = (assistant, seconds, signal) => assistant.signal([{ seconds, hold: true, signal: (o, t) => {
    // The flag always stays in the left hand, so the body turns if need be.
    const parts = signal(o, t);
    return parts.left ? parts : { left: { ...parts.right, out: -parts.right.out } };
  } }]);
  if (now === 'freeKick') {
    const spot = restart.spot ?? b, dir = match.direction(restart.team), stand = { x: spot.x - dir * 2.5, z: spot.z + (spot.z > 0 ? -3 : 3) };
    referee.signal([
      whistle(1, o => ({ right: arm(.12, .9, .35, { shape: 'open' }) }), { at: stand, face: spot }),
      { seconds: 2.6, at: stand, face: spot, signal: o => pointAlong(o, dir, { up: .12 }) },
      // Wall and takers are kept apart with open palms.
      { seconds: 1.8, at: stand, face: spot, signal: (o, t) => { const palm = arm(.2, .05, 1, { elbow: -.5 + .3 * Math.sin(t * 6) }); return { left: palm, right: palm }; } },
    ]);
    const helper = assistants[spot.x < 0 ? 0 : 1];
    if (Math.hypot(helper.state.x - spot.x, helper.state.z - spot.z) < 24) flag(helper, 1.5, (o, t) => ({ left: { ...arm(.32 * Math.sin(t * 13), 1, .1, { shape: 'fist' }), quick: true } }));
  } else if (now === 'throwIn') {
    const dir = match.direction(restart.team);
    referee.signal([{ seconds: 1.5, signal: o => pointAlong(o, dir, { up: .1 }) }]);
    flag(assistants[b.z < 0 ? 0 : 1], 1.7, o => flagAlong(o, dir, .75));
  } else if (now === 'corner') {
    const corner = { x: end * 52.5, z: Math.sign(b.z) * 34 };
    referee.signal([whistle(.6), { seconds: 1.5, signal: o => pointAt(o, corner, { up: -.05 }) }]);
    flag(near, 1.7, o => flagAlong(o, end, -.75));
  } else if (now === 'goalKick') {
    referee.signal([{ seconds: 1.5, signal: o => pointAt(o, { x: end * 47, z: 0 }, { up: -.12 }) }]);
    flag(near, 1.6, () => ({ left: arm(.05, .02, 1, { shape: 'fist' }) }));
  } else if (now === 'goalcelebrate') {
    referee.signal([whistle(1, {}, { hold: true }), { seconds: 2.2, face: CENTRE, hold: true, signal: o => pointAt(o, CENTRE, { up: .08 }) }, { seconds: 4, at: { x: end * 12, z: 9 } }]);
    // No flag: the assistant confirms by running back to halfway.
    near.signal([{ seconds: 3.6, at: { x: end * 3, z: near.state.z } }]);
  } else if (now === 'halftime' || now === 'fulltime') {
    const both = { left: arm(.3, 1, .1, {}), right: arm(.3, 1, .1, {}) };
    referee.signal([whistle(1.3, { right: RAISED.palm }, { hold: true }), { seconds: 1.8, hold: true, signal: o => now === 'fulltime' ? both : pointAt(o, CENTRE) }]);
  } else if (now === 'play' && ['halftime', 'kickoff', 'goalreturn'].includes(before) || now === 'setPiece' && before === 'freeKick') {
    referee.signal([whistle(.9, { right: arm(.15, .15, 1, {}) })]);
  }
}

export function updateSidelines(sidelines, match, dt, playing) {
  if (playing) sidelines.elapsed += dt;
  const time = sidelines.elapsed, step = playing ? dt : 0;
  const b = match.ball;
  if (playing) decide(sidelines, match);
  for (const official of sidelines.refs) {
    official.advance(step);
    const i = official.role, p = official.state, act = official.step;
    let spot = act?.at ?? (act?.hold ? p : null);
    if (!spot && i === 0) {
      // Diagonal patrol: behind and to one side of the ball.
      const dir = match.direction(match.owner?.team ?? match.flight?.from ?? 0);
      spot = keepClear({ x: clamp(b.x - 10 * dir, -44, 44), z: clamp(b.z + (b.z > 0 ? -9 : 9), -27, 27) }, match.players, 3);
    } else if (!spot) {
      const dir = i === 1 ? -1 : 1;
      const defence = match.players.filter(p => match.direction(p.team) === -dir)
        .map(p => p.x * dir).sort((a, b) => b - a);
      spot = { x: clamp(Math.max(defence[1], b.x * dir) * dir, i === 1 ? -51 : 0, i === 1 ? 0 : 51), z: i === 1 ? -35.4 : 35.4 };
    }
    official.move(spot, act?.face ?? b, step, i ? 6.6 : 6);
    official.pose(b, playing ? dt : 0);
  }
  for (let i = 0; i < sidelines.staff.length; i++) {
    const { state: p, model } = sidelines.staff[i];
    p.x = (i === 0 ? -19 : 19) + Math.sin(time * .27 + i * 2) * 1.4;
    p.running = playing ? Math.abs(Math.cos(time * .27 + i * 2)) * .08 : 0;
    p.angle = Math.atan2(b.x - p.x, b.z - p.z);
    p.speed = p.running * 4;
    if (playing) p.phase += dt * Math.PI * 2 * strideFrequency(p.speed);
    posePlayer(model, p);
    const gesture = Math.max(0, Math.sin(time * .75 + i * 3));
    model.arms[1].shoulder.rotation.x = -1.2 * gesture;
    model.arms[1].elbow.rotation.x = -.2 - .3 * gesture;
  }
  for (const { state: p, model } of sidelines.reserves) {
    posePlayer(model, p);
    model.g.position.y = -.45 * model.heightScale;
    model.torso.rotation.x = .13 + Math.sin(time * .4 + p.id) * .03;
    model.head.rotation.y = Math.sin(time * .23 + p.id) * .2;
    for (const leg of model.legs) {
      leg.hip.rotation.x = -Math.PI / 2;
      leg.knee.rotation.x = Math.PI / 2;
      leg.ankle.rotation.x = 0;
    }
    for (const arm of model.arms) {
      arm.shoulder.rotation.x = -.3;
      arm.elbow.rotation.x = -1.05;
    }
  }
}

export function disposeSidelines(sidelines) {
  sidelines.actors.forEach(actor => disposePlayer(actor.model));
  disposeObject(sidelines.furniture);
  sidelines.group.removeFromParent();
}
