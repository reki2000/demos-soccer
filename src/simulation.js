import { clamp, smoothstep, angleDelta, damp, trackSpeed, arcPoint } from './math.js';
import {gloveReach,keeperHold} from './keeper.js';
import { isDown, flightPoint, descentPoint, leapLead, startLeap, updateLeap, startDive, updateDive, endDive, diveLeft,
  startFall, updateFall, idleTick } from './player-actions.js';
import { strideFrequency,strideTempo } from './gait.js';
import { GOAL_LINE, SPOT, inBox, freeKickPlan, waitingSpots } from './set-play.js';
import { offsideLine, isOffside, cardFor, book } from './rules.js';
import { assignMarks, considerCharge, openMate, shortPass, laneWidth, startOneTwo, updateCombo, returnPass } from './combination.js';

function receivingAngle(vx, vz, direction, opening) {
  const source=Math.atan2(-vx,-vz), exit=Math.atan2(direction,0);
  return source+angleDelta(exit, source)*opening;
}

export const countries = [
 {id:'japan',name:'日本',english:'JAPAN',code:'JPN',flag:'🇯🇵',shirt:0x245cde,shorts:0xf4f1e5,pattern:'waves',accent:0x7fa6ff},
 {id:'brazil',name:'ブラジル',english:'BRAZIL',code:'BRA',flag:'🇧🇷',shirt:0xf4d44b,shorts:0x234faf,pattern:'yoke',accent:0x2c8a4e},
 {id:'france',name:'フランス',english:'FRANCE',code:'FRA',flag:'🇫🇷',shirt:0x253875,shorts:0xf4f1e5,pattern:'hoop',accent:0xd23b45,accent2:0xf4f1e5},
 {id:'argentina',name:'アルゼンチン',english:'ARGENTINA',code:'ARG',flag:'🇦🇷',shirt:0x9edbf0,shorts:0x222c36,pattern:'stripes',accent:0xf7f7f2},
 {id:'england',name:'イングランド',english:'ENGLAND',code:'ENG',flag:'🏴\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}',shirt:0xf1f0e6,shorts:0x24365e,pattern:'yoke',accent:0xc43a44},
 {id:'germany',name:'ドイツ',english:'GERMANY',code:'GER',flag:'🇩🇪',shirt:0xeeeade,shorts:0x20252a,pattern:'hoop',accent:0x20252a,accent2:0xd8a92f},
 {id:'spain',name:'スペイン',english:'SPAIN',code:'ESP',flag:'🇪🇸',shirt:0xb52c37,shorts:0x233464,pattern:'pinstripes',accent:0xe9b93c},
 {id:'portugal',name:'ポルトガル',english:'PORTUGAL',code:'POR',flag:'🇵🇹',shirt:0xb63737,shorts:0x29634c,pattern:'band',accent:0xe3c04a,accent2:0x29634c}
];
export const formations={
 '4-3-3':[[-49,0],[-32,-24],[-34,-8],[-34,8],[-32,24],[-12,-18],[-17,0],[-12,18],[10,-24],[16,0],[10,24]],
 '4-4-2':[[-49,0],[-32,-24],[-34,-8],[-34,8],[-32,24],[-10,-25],[-14,-8],[-14,8],[-10,25],[14,-11],[14,11]],
 '3-5-2':[[-49,0],[-33,-20],[-36,0],[-33,20],[-9,-28],[-14,-13],[-18,0],[-14,13],[-9,28],[14,-10],[14,10]]
};

// How a scorer celebrates once clear of the box, and how the beaten side takes it.
const CELEBRATIONS = ['kneeSlide', 'leap', 'airplane', 'sky', 'fists', 'heart', 'badge'];
const CELEBRATE_TIME = 8.6;
const DEJECTION = ['handsOnHead', 'handsOnHips', 'headDown', 'bentOver'];
// How much of the way to the next touch the ball is ahead of the runner:
// tight control rolls evenly, a knock-on is struck hard and then slows.
const DRIBBLE = { close: { cycles: .4, push: 1.35 }, carry: { cycles: .8, push: 1.75 }, sprint: { cycles: 1.3, push: 2.3 } };
const FEINTS = [ // indices are read by posePlayer
  { name: 'シザースで揺さぶる', duration: .54 },
  { name: '体の揺れで逆を取る', duration: .44 },
  { name: 'ルーレットでかわす', duration: .70 },
  { name: '足裏でボールを引いて外す', duration: .50 },
];

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Gravity, a damped bounce on the turf, then rolling or air drag.
function rollBall(b, v, dt, bounce, rolling, air) {
  b.x += v.vx * dt;
  b.z += v.vz * dt;
  v.vy -= 9.8 * dt;
  b.y += v.vy * dt;
  if (b.y < .15) { b.y = .15; v.vy = v.vy < -.85 ? -v.vy * bounce : 0; }
  const drag = Math.exp(-dt * (b.y <= .16 ? rolling : air));
  v.vx *= drag;
  v.vz *= drag;
}
// Sorts candidates by XZ distance to a point (stable: ties keep array order).
const byDistance = (players, point) => players.sort((a, b) => distance(a, point) - distance(b, point));

export class Match {
  constructor(onEvent = () => {}, random = Math.random) {
    this.onEvent = onEvent;
    this.random = random;
    this.settings = [
      { formation: '4-3-3', tactic: 'balanced' },
      { formation: '4-3-3', tactic: 'balanced' },
    ];
    this.reset();
  }

  direction(team) {
    return (team === 0 ? 1 : -1) * (this.half === 1 ? 1 : -1);
  }

  reset() {
    this.time = 0;
    this.half = 1;
    this.score = [0, 0];
    this.shots = [0, 0];
    this.passes = [0, 0];
    this.possession = [.1, .1];
    this.ended = false;
    this.celebration = null;
    this.pause = 0;
    this.restart = null;
    this.aerials = [0, 0];
    this.fouls = [0, 0];
    this.miscontrols = [0, 0];
    this.throwIns = [0, 0];
    this.duels = [0, 0];
    this.offsides = [0, 0];
    this.corners = [0, 0];
    this.cards = [{ yellow: 0, red: 0 }, { yellow: 0, red: 0 }];
    this.offside = null;
    this.tainted = null;
    this.players = Array.from({ length: 22 }, (_, id) => ({
      id, team: id < 11 ? 0 : 1, slot: id % 11, turnRate: 0, phase: id * .8, decisionIn: this.random() * 1.4,
      pace: .91 + this.random() * .18, personality: this.random(), actionDuration: 0, keeperReach: 0, keeperDive: 0,
      feintCooldown: this.random() * 3, yellow: 0, sentOff: false, gone: false,
    }));
    this.onPitch = [...this.players];
    this.marks = new Map(); // defender id -> id of his man
    this.markIn = 0;
    this.chargeIn = 2;
    this.kickoff(0);
  }

  kickoff(team) {
    this.haltPlayers();
    for (const p of this.onPitch) {
      Object.assign(p, this.restartPosition(p, team));
      p.angle = Math.atan2(this.direction(p.team), 0);
      p.intent = { x: p.x, z: p.z, role: 'hold' };
      p.decisionIn = .15 + this.random() * 1.25;
      p.tackleCooldown = 0;
    }
    this.dropPlay();
    this.lastTouch = team;
    this.owner = this.starter(team);
    this.offside = this.tainted = null;
    this.lastTouchPlayer = this.owner.id;
    this.ball = { x: 0, z: 0, y: .15 };
    this.cooldown = 1.2;
    this.kicking = { player: this.owner.id, target: this.kickoffMate(team).id, elapsed: 0, phase: 'wait' };
  }

  // The midfielder just behind the centre circle's middle who gets the first ball.
  kickoffMate(team) {
    const places = formations[this.settings[team].formation];
    return this.onPitch.filter(p => p.team === team && p.slot > 4 && p !== this.starter(team))
      .sort((a, b) => Math.abs(places[a.slot][1]) + places[a.slot][0] * .1 - Math.abs(places[b.slot][1]) - places[b.slot][0] * .1)[0]
      ?? this.players[team * 11];
  }

  // Everyone stays in his own half until the ball has been played, and it is
  // played back: the starter steps up to it and finds the man behind him.
  updateKickoff(dt) {
    const k = this.kicking, p = this.players[k.player], mate = this.players[k.target], dir = this.direction(p.team);
    k.elapsed += dt;
    for (const q of this.onPitch) {
      if (q === p) continue;
      idleTick(q, dt);
      if (isDown(q)) continue;
      this.standDown(q, dt);
      q.animTime -= dt;
      this.turnTo(q, this.ball, dt, 3);
      q.ready = Math.max(q.ready || 0, clamp(1 - distance(q, this.ball) / 30, 0, .7));
    }
    const back = Math.atan2(mate.x - this.ball.x, mate.z - this.ball.z);
    if (k.phase === 'wait') {
      this.standDown(p, dt);
      this.turnTo(p, this.ball, dt, 4);
      if (k.elapsed > 1.3) k.phase = 'step';
    } else if (k.phase === 'step') {
      // Beside the ball on the halfway line, side on to his own goal.
      const beside = { x: -.02 * dir, z: mate.z < 0 ? .38 : -.38 };
      const ready = this.walkTo(p, beside, 1.7, dt);
      p.angle += angleDelta(back, p.angle) * damp(dt, distance(p, beside) < .5 ? 10 : 3);
      if (ready && Math.abs(angleDelta(back, p.angle)) < .25) {
        k.phase = 'swing';
        k.elapsed = 0;
        p.speed = p.running = 0;
        p.kickPower = 0;
        this.animateAction(p, 'windup', .22);
      }
    } else {
      p.actionTime = Math.max(0, p.actionTime - dt);
      p.angle += angleDelta(back, p.angle) * damp(dt, 12);
      if (k.elapsed < .22) return;
      const length = distance(mate, this.ball);
      this.kick(mate, false, false, 18, { x: mate.x, z: mate.z, peak: .16, speed: 11 + length * .15 });
      this.offside = null;
    }
  }

  // Centre forward, or whoever is left up front.
  starter(team) {
    const nine = this.players[team * 11 + 9];
    return nine.sentOff ? this.onPitch.filter(p => p.team === team).at(-1) : nine;
  }

  sendOff(p) {
    p.sentOff = true;
    this.onPitch = this.players.filter(q => !q.sentOff);
    this.standStill(p);
    p.emoteDelay = 0;
  }

  // A dismissed player trudges to the tunnel while the game goes on.
  updateDismissed(dt) {
    for (const p of this.players) {
      if (!p.sentOff || p.gone) continue;
      p.gone = this.walkTo(p, { x: 0, z: 36.6 }, 2.4, dt);
      p.emote = 'headDown';
      p.emoteTime = (p.emoteTime || 0) + dt;
    }
  }

  haltPlayers() {
    for (const p of this.onPitch) {
      this.standStill(p);
      endDive(p);
      Object.assign(p, { jump: 0, jumpPhase: 0, leap: null, slideTime: 0, coastX: 0, coastZ: 0,
        ready: 0, closeControl: 0, sidestep: 0, accel: 0, turnRate: 0, fall: null, fallTime: 0, fallAmount: 0, fallRecover: 0 });
    }
  }

  standStill(p) {
    Object.assign(p, { running: 0, speed: 0, vx: 0, vz: 0, action: 'idle', actionTime: 0, contest: 0, emote: null, emoteTime: 0,
      spin: 0, burst: 0, touchIn: null, holding: false });
  }

  dropPlay() {
    this.owner = this.flight = this.loose = this.duel = this.control = this.kicking = null;
    this.setPiece = this.dribble = this.feint = this.strike = this.passing = null;
    this.charge = this.combo = null;
  }

  // The whistle: play is dead, but bodies keep their momentum, land their
  // jumps and finish their dives instead of freezing mid-stride.
  // `extra` says why: { call, card, focus } for officials, captions and camera.
  stopForRestart(type, team, seconds, spot = null, extra = null) {
    this.pause = seconds;
    this.restart = { type, team, spot, elapsed: 0, ...extra };
    this.offside = this.tainted = null;
    this.dropPlay();
    if (spot && type !== 'throwIn') {
      this.restart.spots = waitingSpots(this, type, team, spot, this.setPieceTaker(type, team, spot));
    }
    for (const p of this.onPitch) {
      const { vx = 0, vz = 0, speed = 0, running = 0 } = p;
      const sliding = p.slideTime > 0 || p.action === 'slideup';
      this.standStill(p);
      if (sliding) { p.slideTime = 0; this.animateAction(p, 'slideup', .95); }
      else if (!p.dive) Object.assign(p, { coastX: vx, coastZ: vz, speed, running });
    }
  }

  updatePause(dt) {
    const { type, spot, spots, card } = this.restart;
    this.restart.elapsed += dt;
    if (card && !card.shown && this.restart.elapsed > 1.9) {
      const offender = this.players[card.player];
      card.shown = book(this, offender, card.type);
      this.onEvent(card.shown === 'red' ? 'RED CARD' : 'YELLOW CARD',
        card.shown === 'red' ? (card.type === 'red' ? '一発退場' : '2枚目の警告で退場') : '危険な接触に警告');
      if (card.shown === 'red') this.sendOff(offender);
    }
    const walker = spot && type !== 'halftime' && this.setPieceTaker(type, this.restart.team, spot);
    for (const p of this.onPitch) {
      idleTick(p, dt);
      if (isDown(p)) continue;
      const coast = Math.hypot(p.coastX || 0, p.coastZ || 0);
      if (p === walker && coast < 1.5) {
        this.walkTo(p, spot, 4.2, dt);
        p.animTime -= dt;
      } else if (coast > .12) {
        const step = Math.min(dt, .1);
        p.x = clamp(p.x + p.coastX * step, -51, 51);
        p.z = clamp(p.z + p.coastZ * step, -33.5, 33.5);
        const keep = Math.exp(-dt * 2.6);
        p.coastX *= keep; p.coastZ *= keep;
        p.speed = coast * keep;
        p.running = clamp(p.speed / 4, 0, 1);
        p.phase += dt * Math.PI * 2 * strideFrequency(p.speed) * strideTempo(p);
      } else if (spots?.has(p.id) && this.restart.elapsed > .5 + p.personality * .8) {
        this.takePosition(p, spots.get(p.id), spot, dt);
        p.animTime -= dt;
      } else {
        p.coastX = p.coastZ = 0;
        p.speed = p.running = 0;
        this.turnTo(p, this.restart.spot ?? this.ball, dt, 2.5);
      }
    }
    // Nobody restarts before the taker has reached the ball.
    if (walker && this.pause === 0 && this.restart.elapsed < 9 && distance(walker, spot) > 1.2) this.pause = .01;
  }

  takePosition(p, place, spot, dt) {
    if (distance(p, place) > .4) this.walkTo(p, place, 5.4 * p.pace, dt);
    else { this.standDown(p, dt); this.turnTo(p, spot, dt, 4); }
  }

  turnTo(p, point, dt, rate) {
    const dx = point.x - p.x, dz = point.z - p.z;
    if (Math.hypot(dx, dz) > .5) p.angle += clamp(angleDelta(Math.atan2(dx, dz), p.angle) * damp(dt, rate), -6 * dt, 6 * dt);
  }

  gesture(p, emote, seconds) {
    if (!p || isDown(p)) return;
    this.animateAction(p, 'emote', seconds);
    p.emote = emote;
    p.emoteTime = 0;
  }

  resumeRestart() {
    const { type, team, spot, spots } = this.restart;
    this.restart = null;
    if (type === 'halftime') {
      this.half = 2;
      this.kickoff(1);
      this.onEvent('SECOND HALF', '陣地を交代して、後半キックオフ');
    } else if (type === 'kickoff') {
      this.kickoff(team);
    } else if (['throwIn', 'freeKick', 'corner', 'penalty'].includes(type)) {
      this.beginSetPiece(type, team, spot, spots);
    } else {
      this.beginSetPiece('goalKick', team, { x: -47 * this.direction(team), z: 0 }, spots);
    }
  }

  // `plan` {x, z, peak, speed} sends the ball to a chosen point instead.
  kick(target, shot = false, header = false, incomingSpeed = 18, plan = null) {
    const p = this.owner;
    if (!p) return;
    const dir = this.direction(p.team);
    const range = shot ? 0 : distance(p, target);
    const lead = header ? 0 : Math.min(1.1, range / 24);
    const through = !plan && !shot && !header && (target.slot >= 8 || this.settings[p.team].tactic === 'counter')
      && this.random() < .55 ? 3 + this.random() * 5 : 0;
    const error = header ? .6 : .35 + range * .055;
    const tx = plan ? plan.x : shot ? dir * 54 : target.x + (target.vx || 0) * lead + dir * through + (this.random() - .5) * error;
    const tz = plan ? plan.z : shot ? (this.random() - .5) * (header ? 14 : 10) : target.z + (target.vz || 0) * lead + (this.random() - .5) * error;
    this.lastTouch = p.team;
    this.lastTouchPlayer = p.id;
    this.loose = null;
    this.dribble = this.feint = this.strike = this.passing = null;
    p.touchIn = null;
    p.holding = false;
    p.spin = 0;
    const length = Math.hypot(tx - this.ball.x, tz - this.ball.z);
    if (!header && !['throw', 'bowl'].includes(p.action)) {
      p.kickPower = shot ? 1 : clamp((length - 16) / 26, 0, .8);
      this.animateAction(p, 'kick', .35 + .2 * p.kickPower);
      p.kickRelease = { x: p.x, z: p.z, angle: p.angle, ballX: this.ball.x, ballZ: this.ball.z, ballY: this.ball.y };
    }
    const peak = header ? .15 : shot ? .7 + length * .035 : length > 20 ? Math.min(9, 1.8 + (length - 20) * .25) : .3 + length * .025;
    this.flight = {
      from: p.team, passer: p.id, target: shot ? null : target.id,
      x: this.ball.x, z: this.ball.z, tx, tz, progress: 0,
      duration: length / (shot ? (header ? 21 : 31) : peak > 2.5 ? 18 : 24),
      startY: this.ball.y, peak, lofted: peak > 2.5, shot, header, speculative: through > 0,
      // The receiver either attacks a lofted ball in the air or lets it drop to the chest.
      settle: peak > 2.5 && this.random() < .5,
    };
    if (plan) Object.assign(this.flight, { peak: plan.peak, lofted: plan.peak > 2.5, duration: length / plan.speed, settle: false, cross: !!plan.cross, quick: !!plan.quick });
    if (plan?.oneTwo) startOneTwo(this, p, target);
    else if (this.combo?.wall === p.id && target?.id === this.combo.runner && plan?.quick) {
      this.combo.phase = 'back';
      this.onEvent('ONE TWO', 'ワンツーで抜け出す');
    }
    // Judged when the ball is played; it only counts once they touch it.
    this.offside = !shot && isOffside(this, target) && target.x * dir > this.ball.x * dir
      ? { player: target.id, team: p.team, spot: { x: target.x, z: target.z }, missed: 1 - this.random() < .22 } : null;
    if (header) {
      // A header redirects only part of the incoming energy; gravity then brings it down.
      const outgoingSpeed = shot ? clamp(incomingSpeed * .75 || 12, 10, 14)
        : plan ? plan.speed : clamp((Number.isFinite(incomingSpeed) ? incomingSpeed : 18) * .38, 4, 9);
      this.flight.vx = (tx - this.ball.x) / Math.max(length, .1) * outgoingSpeed;
      this.flight.vz = (tz - this.ball.z) / Math.max(length, .1) * outgoingSpeed;
      this.flight.vy = plan?.vy ?? .4;
      this.flight.elapsed = 0;
      this.flight.duration = (this.flight.vy + Math.sqrt(this.flight.vy ** 2 + 19.6 * Math.max(.01, this.ball.y - .15))) / 9.8;
    }
    if (shot) {
      this.shots[p.team]++;
      this.onEvent(header ? 'HEADER' : 'SHOT', header ? 'ヘディングシュート！' : 'シュート！');
    }
    this.owner = null;
    this.cooldown = .6;
  }

  update(dt) {
    if (this.ended || !Number.isFinite(dt) || dt <= 0) return;
    this.advance(dt);
    this.updateGaze();
  }

  advance(dt) {
    this.updateBodies(dt);
    this.updateDismissed(dt);
    if (this.celebration) { this.updateCelebration(dt); return; }
    if (this.pause > 0) {
      this.pause = Math.max(0, this.pause - dt);
      this.updatePause(dt);
      if (this.pause === 0) this.resumeRestart();
      return;
    }
    this.time += dt * 12;
    if (this.half === 1 && this.time >= 2700) {
      this.time = 2700;
      this.stopForRestart('halftime', 1, 3);
      this.onEvent('HALF TIME', '前半終了 · まもなく後半へ');
      return;
    }
    if (this.time >= 5400) {
      this.time = 5400;
      this.ended = true;
      this.duel = null;
      this.control = null;
      this.haltPlayers();
      this.onEvent('FULL TIME', '試合終了');
      return;
    }
    this.cooldown -= dt;
    if (this.setPiece) { this.updateSetPiece(dt); return; }
    if (this.kicking) {
      if (this.owner?.id === this.kicking.player && Math.hypot(this.ball.x, this.ball.z) < .01) { this.updateKickoff(dt); return; }
      this.kicking = null;
    }
    const controlling = this.owner?.team ?? this.flight?.from ?? this.lastTouch;
    if (!this.loose) this.possession[controlling] += dt;
    considerCharge(this, dt);
    updateCombo(this, dt);
    this.movePlayers(dt, controlling);
    if (this.control) this.updateControl(dt);
    else if (this.duel) this.updateDuel(dt);
    else if (this.owner) this.updateOwner(dt);
    else if (this.flight) this.updateFlight(dt);
    else if (this.loose) this.updateLoose(dt);
    if (!this.pause) this.checkBoundary();
  }

  // Where the man on the ball looks when it is not at the ball: at the team-mate
  // he is about to find, then down for the strike. In between he glances about.
  updateGaze() {
    for (const p of this.players) p.look = 0;
    if (this.pause > 0 || this.celebration || this.duel || this.control) return;
    const p = this.owner, piece = this.setPiece, strike = this.strike;
    if (!p || isDown(p)) return;
    let at = null;
    if (this.kicking) {
      if (this.kicking.phase !== 'swing') at = this.players[this.kicking.target];
    } else if (piece) {
      // Up from the ball until the run-up starts; a throw follows the hands.
      if (piece.phase === 'throw' || piece.phase === 'set' || piece.phase === 'retreat') {
        at = piece.plan === 'pass' ? this.players[piece.target] : { x: p.x + piece.direction.x * 20, z: p.z + piece.direction.z * 20 };
      }
    } else if (strike) {
      if (strike.time > .10) at = strike.shot ? { x: 52.5 * this.direction(p.team), z: 0 } : strike.plan ?? strike.target;
    } else if (this.passing?.player === p.id) at = this.passing.target;
    else if (p.action === 'bowl') at = p.throwTo;
    else if (!this.feint && (p.holding || p.speed > .5)) {
      const beat = p.animTime * .45 + p.id * .37;
      if (beat % 1 < (p.holding ? .75 : .3)) {
        // One team-mate a glance, from those ahead of the ball.
        const dir = this.direction(p.team);
        const mates = this.onPitch.filter(q => q.team === p.team && q !== p && q.slot !== 0 && (q.x - p.x) * dir > -6 && distance(q, p) < 40);
        at = mates[Math.floor(beat) % mates.length];
      }
    }
    if (at) { p.look = 1; p.lookX = at.x; p.lookZ = at.z; }
  }

  updateBodies(dt) {
    for (const p of this.onPitch) {
      updateFall(p, dt);
      updateDive(p, dt);
      updateLeap(p, dt);
    }
  }

  restartPosition(p, restartingTeam) {
    const f = formations[this.settings[p.team].formation][p.slot];
    const dir = this.direction(p.team);
    let x = (p.slot === 0 ? f[0] : Math.min(-3, f[0] - 12)) * dir;
    const z = f[1] * dir;
    // The taker waits a step behind the ball; his man stands inside the circle.
    if (p === this.starter(restartingTeam)) return { x: -.7 * dir, z: .6 * dir };
    if (p.team === restartingTeam && p === this.kickoffMate(restartingTeam)) return { x: -7.2 * dir, z: -5 * dir };
    if (p.team !== restartingTeam && p.slot !== 0 && Math.hypot(x, z) < 9.15) x = -9.5 * dir;
    return { x, z };
  }

  startCelebration(team, restartingTeam) {
    const scorer = this.players[this.lastTouchPlayer]?.team === team
      ? this.players[this.lastTouchPlayer] : this.starter(team);
    const friends = byDistance(this.onPitch.filter(p => p.team === team && p !== scorer && p.slot !== 0), scorer).slice(0, 6).map(p => p.id);
    const flight = this.flight;
    const velocity = {
      vx: this.loose?.vx ?? flight?.vx ?? (flight ? (flight.tx-flight.x)/flight.duration : this.direction(team)*6),
      vz: this.loose?.vz ?? flight?.vz ?? (flight ? (flight.tz-flight.z)/flight.duration : 0),
      vy: this.loose?.vy ?? (flight?.header ? flight.vy-9.8*flight.elapsed :
        flight ? (.15-(flight.startY??.15)+4*(flight.peak??1.3)*(1-2*flight.progress))/flight.duration : 0),
    };
    const review = this.tainted?.team === team ? this.tainted : null;
    this.stopForRestart('kickoff', restartingTeam, 0);
    const laneSide = scorer.z >= 0 ? 1 : -1;
    // One fixed destination: the corner arc on the scorer's side. The old
    // code re-aimed at a point relative to the scorer every frame, so the
    // "target" kept escaping sideways and scorers drifted diagonally
    // toward the touchline instead of running a celebration line.
    const target = { x: this.direction(team) * 46.5, z: laneSide * 29 };
    const style = CELEBRATIONS[Math.min(CELEBRATIONS.length - 1, Math.floor(this.random() * CELEBRATIONS.length))];
    this.celebration = { team, restartingTeam, scorer: scorer.id, friends, elapsed: 0, phase: 'celebrate', laneSide, target, velocity, style, review };
    scorer.action = 'celebrate';
    for (const p of this.onPitch) {
      p.emoteTime = p.ride = 0;
      if (p.team === team) p.emote = p === scorer ? (style === 'kneeSlide' ? 'fists' : style) : p.id % 2 ? 'fists' : 'cheer';
      else p.emote = p.slot === 0 ? 'despair' : DEJECTION[p.id % DEJECTION.length];
      p.emoteDelay = p === scorer ? .12 : p.team === team ? .15 + p.personality * .35 : .4 + p.personality * .9;
    }
  }

  // Emotes start a beat after the ball goes in, each player in their own time.
  updateEmote(p, dt) {
    if (p.emoteDelay > 0) p.emoteDelay -= dt;
    else if (p.emote && !isDown(p)) p.emoteTime += dt;
  }

  walkTo(p, target, speed, dt) {
    const dx = target.x - p.x, dz = target.z - p.z, gap = Math.hypot(dx, dz);
    p.animTime = (p.animTime || 0) + dt;
    if (isDown(p)) return false;
    // Set off and pull up over a few strides rather than instantly.
    const pace = Math.min(speed, Math.max(p.speed || 0, 1.3) + 7 * dt, gap * 3 + .6);
    const move = Math.min(gap, pace * dt);
    trackSpeed(p, dt > 0 ? move / dt : 0, dt);
    p.running = clamp(p.speed / 4, 0, 1);
    if (gap > .001) {
      p.x += dx / gap * move;
      p.z += dz / gap * move;
      if (gap > .3 && p.strideDirection !== -1) p.angle += clamp(angleDelta(Math.atan2(dx, dz), p.angle) * damp(dt, 9), -8 * dt, 8 * dt);
    }
    p.phase += dt * Math.PI * 2 * strideFrequency(p.speed)*strideTempo(p);
    return gap < .25;
  }

  updateCelebration(dt) {
    const c = this.celebration;
    c.elapsed += dt;
    const scorer = this.players[c.scorer];
    if (c.phase === 'celebrate') {
      const v = c.velocity;
      if (v) {
        const b = this.ball, dir = this.direction(c.team);
        rollBall(b, v, dt, .28, 4.5, 1.3);
        b.z = clamp(b.z,-3.55,3.55);
        // The net gives, takes the pace off the ball and drops it.
        const deep = dir * b.x - (GOAL_LINE + 2.4 - 1.58 * clamp(b.y / 2.44, 0, 1) - .13);
        if (deep > 0) {
          const step = Math.min(dt, 1 / 30);
          v.vx -= (dir * deep * 700 + v.vx * 24) * step;
          v.vz *= Math.exp(-9 * step);
          v.vx = dir * Math.max(-1.2, dir * v.vx);
          b.x = dir * Math.min(dir * b.x, GOAL_LINE + 3);
        }
      }
      this.updateScorer(c, scorer, dt);
      for (const p of this.onPitch) {
        this.updateEmote(p, dt);
        if (p === scorer) continue;
        const index = c.friends.indexOf(p.id);
        if (index >= 0) this.joinScorer(c, p, scorer, index, dt);
        else if (p.team === c.team) {
          // The rest jog over and stop a few metres short; the keeper celebrates alone.
          if (p.slot === 0 || distance(p, scorer) < 2.3 + p.slot * .14) { this.standDown(p, dt); this.turnTo(p, scorer, dt, 5); }
          else this.walkTo(p, scorer, 4.2 * p.pace, dt);
          p.action = 'celebrate';
        } else {
          p.action = 'dejected';
          const trudge = c.elapsed > 1.2 + p.personality * 1.6 && p.slot !== 0;
          if (trudge) this.walkTo(p, this.restartPosition(p, c.restartingTeam), 1.35 + p.personality * .4, dt);
          else this.standDown(p, dt);
        }
      }
      if (c.elapsed >= CELEBRATE_TIME) {
        c.phase = c.review ? 'review' : 'return';
        c.elapsed = 0;
        this.ball = c.review ? { ...c.review.spot, y: .15 } : { x: 0, z: 0, y: .15 };
        if (c.review) this.onEvent('VAR CHECK', 'オフサイドの可能性を確認中');
        this.onPitch.forEach(p => { p.action = 'idle'; p.emote = null; p.emoteTime = p.ride = p.jump = 0; });
      }
      return;
    }
    if (c.phase === 'review') { this.updateReview(c, dt); return; }
    let allReady = true;
    for (const p of this.onPitch) {
      const spot = this.restartPosition(p, c.restartingTeam);
      const ready = this.walkTo(p, spot, clamp(distance(p, spot) * .28, 2.2, 5.8) * p.pace, dt);
      if (!ready) allReady = false;
      if (ready) this.turnTo(p, { x: p.x + this.direction(p.team) * 5, z: p.z }, dt, 5);
    }
    if (allReady) {
      const team = c.restartingTeam;
      this.celebration = null;
      this.restart = null;
      this.kickoff(team);
      this.onEvent('KICK OFF', '両チームが陣地に戻り、試合再開');
    }
  }

  // Everyone waits for the referee; the flag that stayed down is put right.
  updateReview(c, dt) {
    for (const p of this.onPitch) {
      idleTick(p, dt);
      if (isDown(p)) continue;
      this.standDown(p, dt);
      p.animTime -= dt;
      this.turnTo(p, { x: this.direction(c.team) * 30, z: 0 }, dt, 3);
    }
    if (!c.overturned && c.elapsed > 3.4) {
      c.overturned = true;
      this.score[c.team]--;
      this.offsides[c.team]++;
      for (const p of this.onPitch) if (p.slot) this.gesture(p, p.team !== c.team ? 'fists' : p.id % 2 ? 'handsOnHead' : 'protest', 1.8);
      this.onEvent('NO GOAL', 'VAR · オフサイドで得点取り消し');
    }
    if (c.elapsed < 5.8) return;
    this.celebration = null;
    this.stopForRestart('freeKick', 1 - c.team, 1.5, { ...c.review.spot }, { call: 'review' });
  }

  callOffside(p) {
    const { spot, team } = this.offside;
    this.offsides[team]++;
    this.stopForRestart('freeKick', 1 - team, 2.6, { x: clamp(spot.x, -50, 50), z: clamp(spot.z, -32, 32) }, { call: 'offside', focus: p.id });
    this.gesture(p, p.id % 2 ? 'handsOnHead' : 'protest', 1.8);
    this.onEvent('OFFSIDE', 'オフサイドの判定');
  }

  // Someone has the ball under control: settle whether they were offside.
  judgeTouch(p) {
    if (this.tainted && this.tainted.team !== p.team) this.tainted = null;
    const call = this.offside;
    this.offside = null;
    if (call?.player !== p.id) return false;
    if (call.missed) { this.tainted = call; return false; }
    this.offside = call;
    this.callOffside(p);
    return true;
  }

  standDown(p, dt) {
    const speed = Math.max(0, (p.speed || 0) - 9 * dt);
    if (speed > 0 && !isDown(p)) {
      p.x = clamp(p.x + Math.sin(p.angle) * speed * dt, -52, 52);
      p.z = clamp(p.z + Math.cos(p.angle) * speed * dt, -33.5, 33.5);
      p.phase += dt * Math.PI * 2 * strideFrequency(speed) * strideTempo(p);
    }
    trackSpeed(p, speed, dt);
    p.running = clamp(speed / 4, 0, 1);
    p.animTime = (p.animTime || 0) + dt;
  }

  updateScorer(c, scorer, dt) {
    const t = c.elapsed;
    scorer.action = 'celebrate';
    const toCorner = distance(scorer, c.target);
    // Sprint away first, then the set piece of the celebration.
    if (c.style === 'kneeSlide' && !c.slideAt && (t > 2 || toCorner < 7)) {
      c.slideAt = t; c.slideSpeed = Math.max(4.6, scorer.speed);
      scorer.emote = 'kneeSlide'; scorer.emoteTime = 0; scorer.emoteDelay = 0;
    }
    if (c.slideAt) {
      const s = t - c.slideAt;
      c.slideSpeed *= Math.exp(-dt * (s < .25 ? .8 : 2.1));
      scorer.x = clamp(scorer.x + Math.sin(scorer.angle) * c.slideSpeed * dt, -51.5, 51.5);
      scorer.z = clamp(scorer.z + Math.cos(scorer.angle) * c.slideSpeed * dt, -33, 33);
      scorer.speed = scorer.running = scorer.accel = 0;
      scorer.animTime = (scorer.animTime || 0) + dt;
      return;
    }
    if (c.style === 'leap' && scorer.emoteTime > 1.9) {
      this.standDown(scorer, dt);
      if (!c.leapt && scorer.emoteTime > 2.2) { c.leapt = true; startLeap(scorer, .55); }
      // Turn once in the air, to land with the back to where the run was going.
      scorer.spin = Math.PI * smoothstep((scorer.jumpPhase - 1) / .95) * (scorer.jumpPhase >= 1 ? 1 : 0);
      if (c.leapt && !scorer.leap && !c.turned) { c.turned = true; scorer.angle += Math.PI; }
      if (c.turned) scorer.spin = 0;
      return;
    }
    if (c.arrived || toCorner < .4 || (c.style === 'sky' && t > 4.3)) {
      c.arrived = true;
      this.standDown(scorer, dt);
      this.turnTo(scorer, { x: scorer.x + this.direction(c.team) * 2, z: scorer.z + c.laneSide * 4 }, dt, 4);
    } else this.walkTo(scorer, c.target, (t < 1.8 ? 6 : 4.6) * scorer.pace, dt);
  }

  // The first friend jumps on the scorer's back, two hug from the sides and
  // the others close the ring.
  joinScorer(c, p, scorer, index, dt) {
    const settled = scorer.speed < .6 && c.elapsed > 1.5;
    const down = scorer.emote === 'kneeSlide' || !!scorer.leap;
    const ring = settled ? (down ? 1.25 : 1.05) : 2;
    const [side, behind] = settled && !down && index < 3 ? [[0, -.62], [.50, -.12], [-.52, -.1]][index]
      : index < 3 ? [[1.05, .05], [-1.1, -.4], [1.6, -1.3]][index]
      : [Math.sin((index - 4) * .95) * ring, Math.cos((index - 4) * .95) * ring * (settled ? 1 : -1)];
    const spot = {
      x: scorer.x + Math.cos(scorer.angle) * side + Math.sin(scorer.angle) * behind,
      z: scorer.z - Math.sin(scorer.angle) * side + Math.cos(scorer.angle) * behind,
    };
    if (index === 0 && settled && !down && !p.ride && c.elapsed < CELEBRATE_TIME - 2.2 && distance(p, spot) < .3) p.ride = .001;
    if (p.ride) { this.rideOn(c, p, scorer, dt); return; }
    this.walkTo(p, spot, 6.6, dt);
    const near = distance(p, scorer) < 2.4;
    let emote = p.id % 2 ? 'fists' : 'cheer', action = 'celebrate';
    if (near && index === 0 && !settled) { emote = 'highfive'; action = 'highfive'; }
    else if (near && settled && !down && distance(p, spot) < .5) emote = 'hug';
    if (near) {
      if (settled) this.turnTo(p, scorer, dt, 6);
      else p.angle += angleDelta(scorer.angle, p.angle) * damp(dt, 6);
      if (settled && index > 3 && !p.leap && this.random() < dt * .8) startLeap(p, .2);
    }
    if (p.emote !== emote) { p.emote = emote; p.emoteTime = 0; }
    p.action = action;
  }

  rideOn(c, p, scorer, dt) {
    const off = c.elapsed > CELEBRATE_TIME - .7 || scorer.speed > .8;
    p.ride = clamp(p.ride + dt * (off ? -2.4 : 2.6), 0, 1);
    const up = smoothstep(p.ride), behind = .62 - .33 * up;
    p.x = scorer.x - Math.sin(scorer.angle) * behind;
    p.z = scorer.z - Math.cos(scorer.angle) * behind;
    p.angle += angleDelta(scorer.angle, p.angle) * damp(dt, 10);
    p.jump = .52 * up + .10 * Math.sin(Math.PI * p.ride);
    p.speed = p.running = 0;
    if (p.emote !== 'piggyback') { p.emote = 'piggyback'; p.emoteTime = 0; }
    p.action = 'celebrate';
  }

  releaseLoose(vx, vz, vy, team) {
    this.dropPlay();
    this.lastTouch = team;
    this.loose = { vx, vz, vy, age: 0 };
    for (const p of this.onPitch) p.decisionIn = Math.min(p.decisionIn, .2);
  }

  updateLoose(dt) {
    const loose = this.loose;
    loose.age += dt;
    rollBall(this.ball, loose, dt, .38, 1.1, .1);
    if (this.checkBoundary()) return;
    if (loose.age < .22 || this.ball.y > .9) return;
    const winner = byDistance(this.onPitch.filter(p => !isDown(p) && distance(p, this.ball) < 1.15), this.ball)[0];
    if (winner) this.startControl(winner, this.ball.y > .65 ? 'cushion' : 'foot');
  }

  checkBoundary() {
    if (this.pause || this.setPiece || this.celebration) return false;
    const b = this.ball;
    // The whole ball must cross the line.
    if (Math.abs(b.z) > 34.11) {
      const team = 1 - this.lastTouch;
      this.throwIns[team]++;
      this.stopForRestart('throwIn', team, 1.2, { x: clamp(b.x, -51, 51), z: Math.sign(b.z) * 34.3 });
      this.onEvent('THROW IN', 'タッチラインを割ってスローイン');
      return true;
    }
    if (Math.abs(b.x) <= 52.61) return false;
    const end = Math.sign(b.x);
    const attacking = this.direction(0) === end ? 0 : 1;
    const defending = 1 - attacking;
    if (Math.abs(b.z) < 3.55 && b.y < 2.33) {
      this.score[attacking]++;
      this.startCelebration(attacking, defending);
      this.onEvent('GOAL!', `${attacking === 0 ? 'HOME' : 'AWAY'} のゴール！`);
    } else if (this.lastTouch === defending) {
      this.corners[attacking]++;
      this.stopForRestart('corner', attacking, 3.4, { x: end * 52, z: (b.z < 0 ? -1 : 1) * 33.5 });
      this.onEvent('CORNER KICK', 'コーナーキック');
    } else {
      const shooter = this.flight?.shot || this.flight?.header ? this.players[this.lastTouchPlayer] : null;
      this.stopForRestart('goalKick', defending, shooter ? 1.9 : 1.5, { x: end * 47, z: 0 }, { focus: shooter?.id });
      // So close: the shooter cannot believe it.
      this.gesture(shooter, shooter?.id % 2 ? 'handsOnHead' : 'handsOnHips', 1.4);
      this.onEvent('GOAL KICK', 'ゴールキック');
    }
    return true;
  }

  setPieceTaker(type, team, spot) {
    return type === 'goalKick' ? this.players[team * 11] : type === 'penalty' ? this.starter(team)
      : byDistance(this.onPitch.filter(p => p.team === team && p.slot !== 0), spot)[0];
  }

  beginSetPiece(type, team, spot, spots = null) {
    const taker = this.setPieceTaker(type, team, spot);
    endDive(taker);
    taker.action = 'idle';
    taker.emote = null;
    taker.speed = taker.running = 0;
    taker.x = spot.x;
    taker.z = spot.z;
    taker.vx = taker.vz = 0;
    const targets = this.onPitch.filter(p => p.team === team && p !== taker && p.slot !== 0)
      .sort((a, b) => type === 'goalKick' ? Math.abs(distance(a, spot) - 27) - Math.abs(distance(b, spot) - 27)
        : distance(a, spot) - distance(b, spot));
    const target = targets[0];
    const plan = type === 'corner' ? 'cross' : type === 'penalty' ? 'shoot' : type === 'freeKick' ? freeKickPlan(this, team, spot) : 'pass';
    const shoot = plan === 'shoot';
    const aim = shoot ? { x: 54 * this.direction(team), z: 0 } : plan === 'cross' ? { x: 44 * this.direction(team), z: 0 } : target;
    const dx = aim.x - spot.x, dz = aim.z - spot.z, length = Math.max(.01, Math.hypot(dx, dz));
    const direction = { x: dx / length, z: dz / length };
    taker.angle = type === 'throwIn' ? (spot.z > 0 ? Math.PI : 0) : Math.atan2(direction.x, direction.z);
    this.owner = taker;
    this.lastTouch = team;
    this.lastTouchPlayer = taker.id;
    this.ball = { x: spot.x, z: spot.z, y: type === 'throwIn' ? 1.95 : .15 };
    this.setPiece = { type, team, player: taker.id, elapsed: 0, duration: .8, target: target.id, shoot, plan, spots,
      spot: { ...spot }, direction, phase: type === 'throwIn' ? 'throw' : 'retreat',
      back: { x: spot.x - direction.x * (type === 'goalKick' ? 3 : 2.5),
        z: spot.z - direction.z * (type === 'goalKick' ? 3 : 2.5) } };
    if (type === 'throwIn') this.animateAction(taker, 'throw', .8);
    const clearance = type === 'throwIn' ? 2 : 9.15, guard = this.players[(1 - team) * 11];
    for (const p of this.onPitch) {
      if (p.team === team || p === guard || distance(p, taker) >= clearance) continue;
      const dx = p.x - taker.x, dz = p.z - taker.z, gap = Math.hypot(dx, dz);
      p.x = clamp(taker.x + (gap > .01 ? dx / gap : -this.direction(team)) * clearance, -50, 50);
      p.z = clamp(taker.z + (gap > .01 ? dz / gap : 0) * clearance, -32, 32);
    }
  }

  updateSetPiece(dt) {
    const piece = this.setPiece;
    const p = this.players[piece.player];
    piece.elapsed += dt;
    for (const q of this.onPitch) {
      if (q === p) continue;
      idleTick(q, dt);
      if (isDown(q)) continue;
      const place = piece.spots?.get(q.id);
      if (place) this.takePosition(q, place, piece.spot, dt);
      else { this.standDown(q, dt); this.turnTo(q, piece.spot, dt, 3); }
      q.animTime -= dt;
      q.ready = Math.max(q.ready || 0, clamp(1 - distance(q, piece.spot) / 26, 0, .8));
    }
    p.actionTime = Math.max(0, piece.duration - piece.elapsed);
    if (piece.type !== 'throwIn') {
      this.ball = { x: piece.spot.x, z: piece.spot.z, y: .15 };
      p.action = 'idle';
      if (piece.phase === 'retreat') {
        p.strideDirection = -1;
        const ready = this.walkTo(p, piece.back, 1.6, dt);
        p.angle += angleDelta(Math.atan2(piece.direction.x, piece.direction.z), p.angle) * damp(dt, 8);
        if (ready) { piece.phase = 'set'; piece.elapsed = 0; }
        return;
      }
      p.strideDirection = 1;
      if (piece.phase === 'set') {
        p.speed = p.running = 0;
        if (piece.elapsed >= (piece.type === 'penalty' ? 1.4 : piece.plan === 'pass' ? .3 : .8)) { piece.phase = 'runup'; piece.elapsed = 0; }
        return;
      }
      const plant = { x: piece.spot.x - piece.direction.x * .3, z: piece.spot.z - piece.direction.z * .3 };
      const ready = this.walkTo(p, plant, 4.4, dt);
      if (!ready) return;
      p.angle = Math.atan2(piece.direction.x, piece.direction.z);
    }
    if (piece.type === 'throwIn') {
      const t = clamp(piece.elapsed / piece.duration, 0, 1);
      const reach = -.15 + t * .45;
      this.ball.x = p.x + Math.sin(p.angle)*reach;
      this.ball.z = p.z + Math.cos(p.angle)*reach;
      // Over the head, within reach of his arms.
      this.ball.y = (1.95 + Math.sin(t * Math.PI) * .10) * (p.profile?.height ?? 185) / 195.5;
    }
    if (piece.type === 'throwIn' && piece.elapsed < piece.duration) return;
    const targets = byDistance(this.onPitch.filter(q => q.team === p.team && q !== p && q.slot !== 0), p);
    const target = this.players[piece.target] ?? targets[0];
    this.setPiece = null;
    const cross = piece.plan === 'cross' && this.planCross(p, true);
    if (piece.type === 'penalty') this.takePenalty(p);
    else if (piece.shoot) {
      // Up over the wall and down again.
      const dir = this.direction(p.team), range = Math.hypot(GOAL_LINE - p.x * dir, p.z);
      this.kick(null, true, false, 18, { x: dir * 54, z: (this.random() - .5) * 8.4, peak: 2.5 + range * .035 + this.random() * .8, speed: 24 });
    } else this.kick(cross ? cross.target : target, false, false, 18, cross || null);
    if (piece.type !== 'freeKick') this.offside = null;
    if (piece.type === 'throwIn') {
      const side = Math.sign(p.z);
      this.flight.tx = clamp(p.x + clamp(target.x - p.x, -4.5, 4.5), -50, 50);
      const inward = clamp(34 - target.z * side, 6, 10);
      this.flight.tz = side * (34 - inward);
      this.flight.duration = Math.max(.9, Math.hypot(this.flight.tx - this.ball.x, this.flight.tz - this.ball.z) / 8);
      this.flight.peak = 1;
      this.flight.lofted = true;
      this.flight.speculative = false;
      this.flight.throwIn = true;
    }
    if (piece.type === 'throwIn') { this.animateAction(p, 'throw', .8); p.actionTime = .16; } // follow through
    p.decisionIn = 0;
    p.strideDirection = 1;
  }

  takePenalty(p) {
    const dir = this.direction(p.team), side = this.random() < .5 ? -1 : 1, keeper = this.players[(1 - p.team) * 11];
    const z = side * (1.3 + this.random() * 2.35), peak = .4 + this.random() * 3.4;
    this.kick(null, true, false, 18, { x: dir * 54, z, peak, speed: 26 });
    // The keeper has to guess, and is right a little more often than not.
    const f = this.flight, t = (keeper.x - f.x) / (f.tx - f.x), at = f.z + (f.tz - f.z) * t;
    const reads = this.random() < .58 ? 1 : -1;
    const across = -(at * reads - keeper.z) * Math.sin(keeper.angle);
    startDive(keeper, across, .15 + 4 * peak * t * (1 - t), t * f.duration + .04);
  }

  // Find someone in the box and a ball that suits: pulled back low from the
  // goal line, or hung up for a header. `dead` is a corner or free kick.
  planCross(p, dead = false) {
    const dir = this.direction(p.team), side = Math.sign(p.z) || 1, goalDistance = GOAL_LINE - p.x * dir;
    const inside = this.onPitch.filter(q => q.team === p.team && q !== p && q.slot !== 0 && q.x * dir > 34 && Math.abs(q.z) < 13
      && distance(p, q) > 7 && (dead || !isOffside(this, q)));
    if (!inside.length) return null;
    const pick = list => list[Math.floor(this.random() * list.length * .999)];
    const back = inside.filter(q => q.x * dir < p.x * dir - 2);
    if (!dead && goalDistance < 11 && back.length && this.random() < .6) {
      const target = pick(back);
      return { target, x: target.x + (target.vx || 0) * .5, z: target.z + (target.vz || 0) * .5, peak: .35, speed: 21, cross: true };
    }
    const target = pick(inside);
    const x = clamp(target.x * dir + 1.8, 40, 47.5), z = clamp(target.z + (this.random() - .5) * 2.4, -9, 9);
    return { target, x: x * dir, z, peak: 3 + this.random() * 1.4, speed: dead ? 19 : 18, cross: true };
  }

  chooseIntent(p, controlling, nearest) {
    const intent = this.chooseRole(p, controlling, nearest);
    // Attackers watch the last defender, not always closely enough.
    if (p.team === controlling && p !== this.owner && p.slot !== 0 && !['receive', 'recover'].includes(intent.role)) {
      const dir = this.direction(p.team), line = offsideLine(this, p.team) - .7 + (this.random() < (intent.role === 'run' ? .5 : .2) ? 2.8 : 0);
      if (intent.x * dir > line) intent.x = line * dir;
    }
    return intent;
  }

  chooseRole(p, controlling, nearest) {
    const dir = this.direction(p.team);
    const s = this.settings[p.team];
    const f = formations[s.formation][p.slot];
    const attacking = p.team === controlling;
    const ball = this.ball;
    if (this.loose && p.slot !== 0 && nearest[p.team].indexOf(p) < 2) {
      return { x: ball.x + this.loose.vx * .25, z: ball.z + this.loose.vz * .25, role: 'recover' };
    }
    if (this.flight?.target === p.id) {
      const f = this.flight;
      const spot = f.lofted && !f.header ? descentPoint(f, f.settle ? 1.35 : 2.2) : { x: f.tx, z: f.tz };
      return { x: spot.x, z: spot.z, role: 'receive' };
    }
    if (this.combo?.runner === p.id && this.combo.phase === 'out') return { ...this.combo.spot, role: 'burst' };
    if (this.charge?.player === p.id) {
      // Beaten by the pass, he overruns the spot before he can turn.
      return this.charge.late === null ? { x: ball.x, z: ball.z, role: 'charge' }
        : { x: p.x + p.vx * .3, z: p.z + p.vz * .3, role: 'charge' };
    }
    if (this.charge?.left === p.id && this.charge.late === null && this.owner) return this.showFor(p, this.owner);
    if (p.slot === 0) {
      return { x: -49 * dir, z: clamp(ball.z * .25, -5, 5), role: 'keeper' };
    }
    if (p === this.owner) {
      const opponent = byDistance(this.onPitch.filter(q => q.team !== p.team), p)[0];
      // Turn into space instead of dribbling straight through a defender.
      const evade = distance(opponent, p) < 6
        ? (p.z >= opponent.z ? 1 : -1) * 4 : 0;
      // Out wide, run at the line; near it, cut in.
      if (Math.abs(p.z) > 13 && p.x * dir > 4) {
        const side = Math.sign(p.z), deep = p.x * dir > 45.5;
        return { x: p.x + dir * (deep ? 1 : 10), z: deep ? p.z - side * 6 : side * clamp(Math.abs(p.z) + 1, 0, 28) + evade * .5, role: 'carry' };
      }
      return { x: p.x + dir * 10, z: p.z * .94 + evade, role: 'carry' };
    }
    const rank = nearest[p.team].indexOf(p);
    const pressCount = s.tactic === 'press' ? 3 : 1;
    // Near goal a second and third man get between the ball and the posts.
    if (!attacking && ball.x * dir < -20 && (rank === pressCount || rank === pressCount + 1)) {
      const gx = -GOAL_LINE * dir - ball.x, gz = -ball.z, far = Math.hypot(gx, gz) || 1;
      const back = Math.min(far * .6, rank === pressCount ? 3 : 6), side = rank === pressCount ? .4 : -.7;
      return { x: ball.x + gx / far * back - gz / far * side, z: ball.z + gz / far * back + gx / far * side, role: 'cover' };
    }
    if (!attacking && rank >= 0 && rank < pressCount) {
      // The second presser covers the passing lane rather than piling onto the ball.
      return {
        x: ball.x - dir * (rank === 0 ? 0 : 2.5),
        z: ball.z + (rank === 0 ? 0 : rank === 1 ? 3.5 : -3.5),
        role: rank === 0 ? 'press' : 'cover',
      };
    }
    // With the ball out wide the box fills up: near post, far post, the spot.
    if (attacking && ball.x * dir > 24 && Math.abs(ball.z) > 11 && p.slot >= 6) {
      const side = Math.sign(ball.z), far = f[1] * dir * side < 0;
      const [out, z] = p.slot >= 8 ? (Math.abs(f[1]) < 6 ? [6.5, 1.8] : far ? [6, -5] : [9.5, 3]) : p.slot === 6 ? [12, -1] : [15, far ? -6 : 7];
      return { x: (GOAL_LINE - out) * dir, z: z * side + Math.sin(this.time / 40 + p.id * 2) * 1.2, role: 'box' };
    }
    // Three men stay within a short pass: one behind the ball, one level on
    // the other side and one between the lines.
    if (attacking && rank >= 0 && rank < (p.slot > 4 ? 3 : 2)) {
      const first = nearest[p.team][0], open = first.z < ball.z ? -1 : 1;
      const [ahead, wide] = [[-4 - p.personality * 3, open * (6 + p.personality * 3)],
        [1 + p.personality * 4, -open * (7 + p.personality * 4)], [9 + p.personality * 3, open * (3 + p.personality * 4)]][rank];
      return { x: ball.x + dir * (ahead + (s.tactic === 'counter' ? 4 : 0)), z: clamp(ball.z + wide, -30, 30), role: 'support' };
    }
    // Defenders hold their line; midfielders and forwards advance by different amounts.
    let { x, z } = this.zone(p, attacking);
    let role = 'hold';
    if (!attacking && p.slot <= 8) {
      const man = this.players[this.marks.get(p.id)];
      if (man && !man.sentOff) {
        // Goal side of his man, within touching distance once the ball is near.
        const gx = -GOAL_LINE * dir - man.x, gz = -man.z, far = Math.hypot(gx, gz) || 1;
        const off = Math.min(far, distance(man, ball) < 20 ? 1.6 + p.personality * 1.2 : 3 + p.personality * 2);
        x = man.x + (man.vx || 0) * .3 + gx / far * off;
        z = man.z + (man.vz || 0) * .3 + gz / far * off;
        role = 'mark';
      }
    } else if (attacking && p.slot >= 8 && p.personality > .3) {
      x += dir * (s.tactic === 'counter' ? 12 : 5);
      z += Math.sin(this.time / 105 + p.id * 1.9) * 4;
      role = 'run';
    }
    // Possession support is local: distant players retain width and shape.
    if (attacking && s.tactic === 'possession' && distance(p, ball) < 25 && p.slot > 4) {
      x += (ball.x - x) * .15;
      z += (ball.z - z) * .12;
    }
    return { x, z, role };
  }

  // A player's place in the formation, sliding up and down with the ball.
  zone(p, attacking) {
    const dir = this.direction(p.team), f = formations[this.settings[p.team].formation][p.slot];
    const depth = clamp(this.ball.x * dir + 18, -8, 40);
    const push = p.slot <= 4 ? depth * .2 : p.slot <= 7 ? depth * .48 : depth * .7;
    return { x: (f[0] + push + (attacking ? 3 : -3)) * dir, z: f[1] * dir };
  }

  // Left alone by his marker, he steps out of the charger's shadow to be found.
  showFor(p, carrier) {
    const d = this.players[this.charge.player], dir = this.direction(p.team);
    const dx = p.x - carrier.x, dz = p.z - carrier.z, far = Math.hypot(dx, dz) || 1;
    const side = Math.sign((d.x - carrier.x) * dz - (d.z - carrier.z) * dx) || 1;
    return { x: p.x - dz / far * side * 5 + dir, z: clamp(p.z + dx / far * side * 5, -30, 30), role: 'show' };
  }

  updateMarks(dt, controlling, nearest) {
    this.markIn -= dt;
    // While somebody has left his man, nobody else has noticed yet.
    if (this.charge || this.markIn > 0 && this.marksOf === 1 - controlling) return;
    const defending = this.marksOf = 1 - controlling;
    this.markIn = .4;
    const presser = nearest[defending][0];
    assignMarks(this, defending, this.onPitch.filter(p => p.team === defending && p.slot > 0 && p.slot <= 8 && p !== presser)
      .map(p => [p.id, this.zone(p, false)]));
  }

  movePlayers(dt, controlling) {
    const nearest = [0, 1].map(team => byDistance(this.onPitch
      .filter(p => p.team === team && p.slot !== 0 && p !== this.owner), this.ball));
    this.updateMarks(dt, controlling, nearest);
    // Compute velocities from the same snapshot so array order gives no player an advantage.
    const velocities = this.onPitch.map(p => {
      p.decisionIn -= dt;
      if (p.actionTime > 0) {
        p.actionTime = Math.max(0, p.actionTime - dt);
        if (p.actionTime === 0 && !this.control) p.action = 'idle';
      }
      if (p.emote) { p.emoteTime += dt; if (p.action !== 'emote') p.emote = null; }
      if (!p.leap && p.slot !== 0) this.considerLeap(p);
      p.tackleCooldown = Math.max(0, p.tackleCooldown - dt);
      p.feintCooldown = Math.max(0, (p.feintCooldown || 0) - dt);
      p.burst = Math.max(0, (p.burst || 0) - dt);
      if(p.slot===0){
        const threat=this.flight?.shot&&this.flight.from!==p.team;
        const gap=distance(p,this.ball);
        const reach=threat&&gap<12?clamp((12-gap)/8,0,1):p.action==='catch'?1:0;
        p.keeperReach+=(reach-p.keeperReach)*damp(dt, 10);
        const f=this.flight;
        const ahead=threat?Math.min(.20,Math.max(0,(1-f.progress)*f.duration)):0;
        const tx=this.ball.x+(ahead ? ahead*(f.vx??(f.tx-f.x)/f.duration) : 0);
        const tz=this.ball.z+(ahead ? ahead*(f.vz??(f.tz-f.z)/f.duration) : 0);
        const across=(tx-p.x)*Math.cos(p.angle)-(tz-p.z)*Math.sin(p.angle);
        const parrying=p.action==='parry';
        const aiming=threat&&gap<7;
        const side=aiming?clamp(across/.9,-1,1):parrying?p.saveSide*p.actionTime/p.actionDuration:0;
        const low=aiming||p.action==='catch'?clamp((1.4-this.ball.y)/1.05,0,1):parrying?p.actionTime/p.actionDuration*clamp((1.4-p.saveY)/1.05,0,1):0;
        p.keeperLow=(p.keeperLow||0)+(low-(p.keeperLow||0))*damp(dt, 17);
        p.keeperDive+=(side-p.keeperDive)*damp(dt, 14);
        if(threat && !p.dive)this.considerDive(p,f);
      }
      const immediate = (this.loose && p.intent?.role !== 'recover' && nearest[p.team].indexOf(p) < 2) || (this.flight?.target === p.id && p.intent?.role !== 'receive')
        || (p === this.owner && p.intent?.role !== 'carry')
        || (this.charge?.player === p.id && p.intent?.role !== 'charge');
      if (!p.intent || p.decisionIn <= 0 || immediate) {
        p.intent = this.chooseIntent(p, controlling, nearest);
        const { role } = p.intent;
        p.decisionIn = p === this.owner ? .18 + this.random() * .2 : role === 'charge' ? .04 : role === 'burst' || role === 'show' ? .12
          : role === 'mark' ? .2 + this.random() * .4 : .4 + this.random() * 1.1;
      }
      // Only a loose-ball chase may step up to the lines, so a ball resting there stays reachable.
      const edge = p.intent.role === 'recover' ? 2 : 0;
      const tx = clamp(p.intent.x, -50 - edge, 50 + edge), tz = clamp(p.intent.z, -31 - edge * 1.25, 31 + edge * 1.25);
      const dx = tx - p.x, dz = tz - p.z, dist = Math.hypot(dx, dz);
      const participating = this.duel && (this.duel.attacker === p.id || this.duel.defender === p.id);
      let speed = (p.slot === 0 ? 4 : p === this.owner ? this.dribblePace(p) : 5.2) * p.pace;
      const { role } = p.intent;
      if (role === 'charge') speed = this.charge?.late == null ? 6.8 * p.pace : 3.5;
      else if (role === 'burst' || role === 'receive' && this.flight?.quick && dist > 1.2) speed = 6.3 * p.pace;
      else if (role === 'mark' && distance(p, this.ball) < 22) speed *= dist > 2 ? 1 : .6;
      else if (role === 'hold' || role === 'mark') speed *= dist > 12 ? .85 : dist > 4 ? .65 : .4;
      // Long recovery runs and chases open up into a sprint.
      else if (p !== this.owner && p.slot !== 0 && (dist > 9 || p.intent.role === 'box')) speed *= 1.14;
      if (this.settings[p.team].tactic === 'press' && p.intent.role === 'press') speed += .6;
      if (participating) speed = .75;
      // A trap is taken in stride: it only takes the edge off the run.
      if (this.control?.player === p.id) speed = this.control.pace;
      if (participating && p.slideTime > 0) speed = 3.4 * (1 - p.slideTime);
      if (this.feint?.player === p.id) speed = Math.max([2.6, 2.8, 2.2, 1.8][p.feintStyle], this.feint.entry * [.88, .9, .7, .6][p.feintStyle]);
      if (this.strike?.player === p.id && this.strike.slow) speed *= .5;
      if (p.action === 'wrongfoot') speed *= .22;
      if (p.action === 'stumble') speed *= .6;
      if (p.slot === 0 && (p.action === 'catch' || p.action === 'bowl')) speed = p.action === 'bowl' ? 1.2 : 0;
      if (isDown(p) && !participating) speed = 0;
      // Receivers run onto the ball instead of pulling up to wait for it.
      const arrival = p.intent.role === 'receive' ? clamp((dist - .2) / 1.1, 0, 1) : clamp((dist - .55) / 2, 0, 1);
      let vx = dist > .01 ? dx / dist * speed * arrival : 0;
      let vz = dist > .01 ? dz / dist * speed * arrival : 0;
      for (const q of this.onPitch) {
        if (q === p) continue;
        const gap = distance(p, q);
        const radius = q.team === p.team ? 2.2 : 1.2;
        if (gap < radius) {
          const angle = (p.id < q.id ? 1 : -1);
          const awayX = gap > .01 ? (p.x - q.x) / gap : angle;
          const awayZ = gap > .01 ? (p.z - q.z) / gap : 0;
          const force = (radius - gap) * 2.7;
          vx += awayX * force;
          vz += awayZ * force;
        }
      }
      const magnitude = Math.hypot(vx, vz);
      if (magnitude > speed) { vx *= speed / magnitude; vz *= speed / magnitude; }
      if (p.leap) {
        // Airborne: only the momentum chosen at take-off counts.
        const { drift } = p.leap;
        return drift && p.jumpPhase < 2 ? { vx: drift.vx, vz: drift.vz } : { vx: vx * .3, vz: vz * .3 };
      }
      return { vx, vz };
    });
    this.onPitch.forEach((p, i) => {
      p.animTime = (p.animTime || 0) + dt;
      if (p.dive) return;
      // Exploding out of a feint or into a header bites harder than jogging into place.
      const blend = damp(dt, p.burst > 0 || p.leap ? 13 : 6);
      p.vx += (velocities[i].vx - p.vx) * blend;
      p.vz += (velocities[i].vz - p.vz) * blend;
      p.x = clamp(p.x + p.vx * dt, -52, 52);
      p.z = clamp(p.z + p.vz * dt, -33.5, 33.5);
      const actualSpeed = Math.hypot(p.vx, p.vz);
      trackSpeed(p, actualSpeed, dt);
      p.running = clamp(actualSpeed / 4, 0, 1);
      p.turnRate = 0;
      const toBall = distance(p, this.ball);
      const guarding = p.slot !== 0 && p.team !== controlling && !this.loose && p !== this.owner
        && ['press', 'cover', 'mark'].includes(p.intent.role);
      const near = guarding ? clamp((11 - toBall) / 4, 0, 1) : 0;
      p.ready = (p.ready || 0) + ((p.slot === 0 ? clamp((34 - toBall) / 14, 0, 1) : near * clamp(1.4 - actualSpeed / 4, 0, 1)) - (p.ready || 0)) * damp(dt, 5);
      p.closeControl = (p.closeControl || 0) + ((p === this.owner && p.dribbleMode === 'close' ? 1 : 0) - (p.closeControl || 0)) * damp(dt, 6);
      if (this.strike?.player === p.id) {
        p.angle += clamp(angleDelta(this.strike.angle, p.angle) * damp(dt, 12), -9 * dt, 9 * dt);
      }
      else if (actualSpeed > .2 && !p.contest && !p.leap && this.control?.player!==p.id) {
        // Containing defenders keep their chest to the ball and shuffle;
        // everyone else turns to where they are running. Quick turns at speed
        // need a wider arc than a pivot on the spot.
        const heading = Math.atan2(p.vx, p.vz), facing = Math.atan2(this.ball.x - p.x, this.ball.z - p.z);
        const contain = near > .3 && actualSpeed < 3.4 && toBall > 1.2;
        const turn = clamp(angleDelta(contain ? facing : heading, p.angle) * damp(dt, 8), -7 * dt, 7 * dt);
        p.angle += turn;
        p.turnRate = turn / dt;
      }
      else if (actualSpeed <= .2 && !p.contest && !p.leap && this.control?.player !== p.id && p !== this.owner) this.turnTo(p, this.ball, dt, 2.5);
      const travel = actualSpeed > .3 ? Math.abs(angleDelta(Math.atan2(p.vx, p.vz), p.angle)) : 0;
      p.sidestep = (p.sidestep || 0) + (smoothstep(travel / 1.2) - (p.sidestep || 0)) * damp(dt, 8);
      const incoming=this.flight;
      const preparing=p.slot!==0 && incoming?.target===p.id && (1-incoming.progress)*incoming.duration<.32;
      if(preparing || this.control?.player===p.id){
        const facing=preparing ? receivingAngle(incoming.tx-incoming.x,incoming.tz-incoming.z,this.direction(p.team),.46)
          : this.control.facing;
        p.angle+=angleDelta(facing, p.angle)*damp(dt, 10);
      }
      if (p.slot === 0) {
        // Keep the chest facing play even while the keeper retreats or shuffles sideways.
        const facing = p === this.owner ? Math.atan2(this.direction(p.team), 0)
          : Math.atan2(this.ball.x - p.x, this.ball.z - p.z);
        p.angle += angleDelta(facing, p.angle) * damp(dt, 12);
      }
      p.phase += dt * Math.PI * 2 * strideFrequency(actualSpeed)*strideTempo(p);
    });
  }

  // Time a jump so its peak meets a lofted ball; markers contest it too.
  considerLeap(p) {
    const f = this.flight;
    if (!f || f.throwIn || f.progress < .35 || !(f.lofted || f.header) || isDown(p) || p.id === f.passer && f.progress < .7) return;
    if (p.id === f.target && f.settle || p.id !== f.target && p.personality < .25) return;
    if (distance(p, { x: f.tx ?? this.ball.x, z: f.tz ?? this.ball.z }) > 7) return;
    for (let ahead = .20; ahead <= .52; ahead += .04) {
      const q = flightPoint(f, this.ball, ahead);
      const height = q.y - 1.95;
      if (height < .1 || height > .58) continue;
      const gap = Math.hypot(q.x - p.x, q.z - p.z);
      if (gap > .5 + ahead * 3.4 || Math.abs(leapLead(height) - ahead) > .05) continue;
      const reach = Math.max(0, gap - .22) / gap || 0;
      startLeap(p, height, { vx: (q.x - p.x) * reach / ahead, vz: (q.z - p.z) * reach / ahead });
      return;
    }
  }

  // Read the shot after a human reaction time, then commit to one side.
  considerDive(p, f) {
    const seen = f.header ? f.elapsed : f.progress * f.duration;
    if (seen < .17 + p.personality * .10) return;
    const vx = f.vx ?? (f.tx - f.x) / f.duration, vz = f.vz ?? (f.tz - f.z) / f.duration;
    const time = ((p.x - this.ball.x) * vx + (p.z - this.ball.z) * vz) / (vx * vx + vz * vz || 1);
    if (time <= .06 || time > .46) return;
    const q = flightPoint(f, this.ball, time);
    const across = (q.x - p.x) * Math.cos(p.angle) - (q.z - p.z) * Math.sin(p.angle);
    const size = Math.abs(across);
    if (size > 3.4 || q.y > 3) return;
    if (size > .85) { if (time < .27 + size * .075) startDive(p, across, q.y, time); }
    else if (q.y > 2.05 && time < leapLead(.4)) startLeap(p, clamp(q.y - 1.95, .1, .5));
  }

  // How hard to run with the ball: tight near an opponent, flat out into space.
  dribblePace(p) {
    if (p.burst > 0) { p.dribbleMode = 'sprint'; return 6.3; }
    const ahead = { x: p.x + Math.sin(p.angle) * 4.5, z: p.z + Math.cos(p.angle) * 4.5 };
    let nearest = Infinity, blocking = Infinity;
    for (const q of this.onPitch) {
      if (q.team === p.team || isDown(q)) continue;
      nearest = Math.min(nearest, distance(p, q));
      blocking = Math.min(blocking, distance(ahead, q));
    }
    const loosen = p.dribbleMode === 'close' ? .8 : 0, open = p.dribbleMode === 'sprint' ? 1 : 0;
    p.dribbleMode = nearest < 3.2 + loosen ? 'close' : blocking > 6.5 - open && nearest > 5 - open ? 'sprint' : 'carry';
    return { close: 3.2, carry: 4.4, sprint: 5.7 }[p.dribbleMode];
  }

  startFeint(defender) {
    const p = this.owner, roll = this.random();
    const style = roll < .36 ? 0 : roll < .68 ? 1 : roll < .84 ? 2 : 3;
    const { name, duration } = FEINTS[style];
    // Sell the side the defender already leans towards, leave by the other.
    const lateral = (defender.x - p.x) * Math.cos(p.angle) - (defender.z - p.z) * Math.sin(p.angle);
    p.feintSide = lateral >= 0 ? 1 : -1;
    if (Math.abs(p.z) > 25) p.feintSide = Math.sign(p.z) * Math.sign(Math.cos(p.angle)) * -Math.sign(Math.sin(p.angle)) || p.feintSide;
    p.feintStyle = style;
    p.feintCooldown = 4 + this.random() * 5;
    this.animateAction(p, 'feint', duration);
    this.feint = { player: p.id, defender: defender.id, elapsed: 0, duration, entry: p.speed,
      success: this.random() < .62, bx: this.ball.x - p.x, bz: this.ball.z - p.z };
    p.touchIn = null;
    this.onEvent('FEINT', name);
  }

  updateFeint(dt) {
    const f = this.feint, p = this.owner, defender = this.players[f.defender];
    f.elapsed += dt;
    const t = clamp(f.elapsed / f.duration, 0, 1), side = p.feintSide;
    // The ball stays close under control; each trick handles it differently.
    let ahead = .50, across = 0;
    if (p.feintStyle === 1) across = -side * .12 * smoothstep(t);
    if (p.feintStyle === 2) { // rolled under the sole while the body turns around it
      p.spin = -side * Math.PI * 2 * smoothstep(t);
      ahead = .50 - .16 * Math.sin(t * Math.PI);
    }
    if (p.feintStyle === 3) { ahead = .52 - .34 * Math.sin(Math.min(1, t * 1.5) * Math.PI); across = -side * .30 * smoothstep((t - .5) / .5); }
    const heading = p.angle, blend = smoothstep(t / .25);
    const x = Math.sin(heading) * ahead + Math.cos(heading) * across, z = Math.cos(heading) * ahead - Math.sin(heading) * across;
    this.ball = { x: p.x + f.bx + (x - f.bx) * blend, y: .15, z: p.z + f.bz + (z - f.bz) * blend };
    // The sole hands the ball from one foot to the other half-way through.
    p.touchIn = p.feintStyle >= 2 ? .13 * Math.max(1 - smoothstep(t / .15), 1 - smoothstep(Math.abs(t - .5) / .14)) : null;
    p.touchAge = 1;
    p.touchSide = t < .5 ? side : -side;
    if (f.success && !f.bitten && t > .45 && !isDown(defender)) {
      f.bitten = true;
      defender.feintSide = side;
      defender.tackleCooldown = Math.max(defender.tackleCooldown, 1.3);
      this.animateAction(defender, 'wrongfoot', .6);
    }
    if (t < 1) return;
    this.feint = null;
    p.action = 'idle';
    p.actionTime = 0;
    p.spin = 0;
    p.burst = .75;
    const exit = heading - side * .75;
    p.intent = { x: p.x + Math.sin(exit) * 7, z: clamp(p.z + Math.cos(exit) * 7, -29, 29), role: 'carry' };
    p.decisionIn = .6;
    this.cooldown = Math.max(this.cooldown, .45);
    this.dribble = null;
  }

  startDuel(defender) {
    const attacker = this.owner;
    this.duel = { attacker: attacker.id, defender: defender.id, elapsed: 0, duration: .45 + this.random() * .45 };
    // A challenger arriving at speed may go to ground.
    defender.slideTime = 0;
    if (defender.speed > 2.6 && this.random() < .34) {
      defender.slideTime = .001;
      defender.tackleSide = this.random() < .5 ? -1 : 1;
      this.duel.duration = .6;
    }
    this.feint = this.strike = this.passing = null;
    attacker.spin = 0;
    attacker.touchIn = null;
    attacker.action = 'shield';
    defender.action = 'tackle';
    attacker.contest = defender.contest = .1;
    defender.tackleCooldown = 2;
    this.cooldown = 1;
  }

  updateDuel(dt) {
    const duel = this.duel;
    const attacker = this.players[duel.attacker], defender = this.players[duel.defender];
    duel.elapsed += dt;
    const progress = clamp(duel.elapsed / duel.duration, 0, 1);
    attacker.contest = defender.contest = Math.sin(progress * Math.PI);
    // Shield on the side away from the defender, while the challenger reaches for it.
    const away = Math.atan2(attacker.x - defender.x, attacker.z - defender.z);
    const ease = damp(dt, 11), sliding = defender.slideTime > 0;
    if (sliding) defender.slideTime = clamp(progress, .001, 1);
    attacker.angle += angleDelta(away, attacker.angle) * ease;
    defender.angle += angleDelta(away, defender.angle) * ease;
    this.ball.x += (attacker.x + Math.sin(away) * .6 - this.ball.x) * ease;
    this.ball.z += (attacker.z + Math.cos(away) * .6 - this.ball.z) * ease;
    this.ball.y = .15;
    if (progress < 1 && distance(attacker, defender) < 3) return;
    const fromBehind = (defender.x - attacker.x) * this.direction(attacker.team) < -.3;
    const foulRisk = (inBox(attacker.x, attacker.z, this.direction(attacker.team)) ? .5 : 1) * ((fromBehind ? .2 : .06) + (sliding ? .05 : 0) + (this.settings[defender.team].tactic === 'press' ? .06 : 0));
    if (distance(attacker, defender) < 2.5 && this.random() < foulRisk) {
      this.fouls[defender.team]++;
      const dir = this.direction(attacker.team), penalty = inBox(attacker.x, attacker.z, dir);
      const card = cardFor(this, { fromBehind, sliding, promising: attacker.x * dir > 25 });
      this.stopForRestart(penalty ? 'penalty' : 'freeKick', attacker.team, penalty ? 5.6 : card ? 5.2 : 3.5,
        penalty ? { x: SPOT * dir, z: 0 } : { x: clamp(attacker.x, -50, 50), z: attacker.z },
        { call: penalty ? 'penalty' : 'foul', focus: defender.id, card: card && { type: card, player: defender.id }, at: { x: attacker.x, z: attacker.z } });
      // Clipped from behind or slid through: over the front. Otherwise barged sideways.
      const across = (attacker.x - defender.x) * Math.cos(attacker.angle) - (attacker.z - defender.z) * Math.sin(attacker.angle);
      Object.assign(attacker, { vx: attacker.coastX, vz: attacker.coastZ, coastX: 0, coastZ: 0 });
      startFall(attacker, sliding || fromBehind ? 0 : 1, across >= 0 ? 1 : -1);
      this.gesture(defender, 'appeal', 2.6);
      const mates = byDistance(this.onPitch.filter(q => q.team === attacker.team && q !== attacker && q.slot !== 0), attacker);
      if (distance(mates[0], attacker) < 22) this.gesture(mates[0], 'protest', 2);
      this.onEvent(penalty ? 'PENALTY' : 'FOUL', penalty ? 'エリア内のファウル · ペナルティキック' : '接触によるファウル · フリーキック');
      return;
    }
    const front = (defender.x - attacker.x) * this.direction(attacker.team) > 0;
    const strength = ((defender.profile?.strength ?? 75) - (attacker.profile?.strength ?? 75)) * .003;
    const chance = .36 + (front ? .13 : 0) + (this.settings[defender.team].tactic === 'press' ? .08 : 0) + strength;
    const won = distance(attacker, defender) < 2.7 && this.random() < chance;
    if (sliding) {
      defender.slideTime = 0;
      this.duel = null;
      this.duels[(won ? defender : attacker).team]++;
      this.animateAction(defender, 'slideup', .95);
      defender.contest = attacker.contest = 0;
      attacker.action = 'idle';
      attacker.tackleCooldown = defender.tackleCooldown = 1.5;
      if (won) {
        // The slide pokes the ball away; nobody controls it lying down.
        const poke = defender.angle + (this.random() - .5) * 1.4;
        this.lastTouchPlayer = defender.id;
        this.releaseLoose(Math.sin(poke) * 6.5, Math.cos(poke) * 6.5, .5, defender.team);
        this.animateAction(attacker, 'stumble', .5);
      } else {
        this.cooldown = .8;
        attacker.burst = .6;
        startLeap(attacker, .16);
      }
      return;
    }
    this.owner = won ? defender : attacker;
    if (won) this.offside = this.tainted = null;
    this.lastTouch = this.owner.team;
    this.lastTouchPlayer = this.owner.id;
    this.duels[this.owner.team]++;
    this.cooldown = .8;
    attacker.action = defender.action = 'idle';
    attacker.contest = defender.contest = 0;
    attacker.tackleCooldown = defender.tackleCooldown = 1.5;
    attacker.decisionIn = defender.decisionIn = 0;
    this.duel = this.dribble = null;
  }

  updateOwner(dt) {
    const p = this.owner;
    const dir = this.direction(p.team);
    if (p.slot === 0 && (p.action === 'catch' || p.holding)) { this.carryInHands(p, dt); return; }
    if (this.feint?.player === p.id) { this.updateFeint(dt); return; }
    this.updateDribble(p, dt);
    if (this.strike) {
      if (this.strike.player !== p.id) this.strike = null;
      else if ((this.strike.time -= dt) <= 0) {
        const { target, shot, plan } = this.strike;
        // A short ball is weighted at the moment it is played.
        const now = !plan?.quick ? plan : plan.back ? returnPass(this) ?? plan : { ...shortPass(this, target), oneTwo: plan.oneTwo };
        this.kick(target, shot, false, 18, now);
      }
      return;
    }
    if (p.slot !== 0 && this.quickPlay(p, dt)) return;
    const defender = byDistance(this.onPitch.filter(q => q.team !== p.team && q.slot !== 0 && q.tackleCooldown <= 0 && distance(q, p) < 1.9), p)[0];
    if (p.slot !== 0 && defender && this.cooldown <= 0 && this.random() < dt * 3.5) {
      this.startDuel(defender);
      return;
    }
    if (this.passing) {
      if (this.passing.player !== p.id) this.passing = null;
      else {
        if ((this.passing.time -= dt) > 0) return;
        const { target } = this.passing;
        this.passing = null;
        if (this.onPitch.includes(target)) { this.prepareKick(target, false, distance(p, target) < 18 ? shortPass(this, target) : null); return; }
      }
    }
    if (p.slot !== 0 && p.speed > 1.6 && p.feintCooldown <= 0 && !p.burst && this.cooldown < .5) {
      const opponent = byDistance(this.onPitch.filter(q => q.team !== p.team && q.slot !== 0 && !isDown(q)), p)[0];
      const gap = distance(opponent, p);
      const facing = ((opponent.x - p.x) * Math.sin(p.angle) + (opponent.z - p.z) * Math.cos(p.angle)) / gap;
      if (gap > 1.5 && gap < 3.6 && facing > .35 && this.random() < dt * 3) { this.startFeint(opponent); return; }
    }
    if (this.cooldown > 0) return;
    const goalDistance = 52.5 - p.x * dir;
    const pressed = this.onPitch.some(q => q.team !== p.team && distance(p, q) < 3);
    if (p.slot !== 0 && goalDistance < 26 && Math.abs(p.z) > 11 && this.random() < dt * (goalDistance < 8 ? 5 : pressed ? 2.2 : 1.2)) {
      const plan = this.planCross(p);
      if (plan) { this.prepareKick(plan.target, false, plan); return; }
    }
    if (p.slot !== 0 && goalDistance < 23 && Math.abs(p.z) < (goalDistance < 9 ? 9 : 14) && this.random() < dt * 1.7) {
      this.prepareKick(null, true);
      return;
    }
    // Under pressure at the back: get rid of it, over the line if need be.
    if (p.slot !== 0 && p.x * dir < -27 && pressed && this.random() < dt * 1.6) {
      const side = Math.sign(p.z) || 1, behind = p.x * dir < -42 && Math.abs(p.z) > 5 && this.random() < .55;
      const x = behind ? -55 * dir : clamp(p.x + dir * (18 + this.random() * 22), -46, 46), z = behind ? p.z + side * 5 : side * (22 + this.random() * 20);
      const target = byDistance(this.onPitch.filter(q => q.team === p.team && q !== p && q.slot !== 0), { x, z })[0];
      this.prepareKick(target, false, { x, z, peak: behind ? .8 : 4 + this.random() * 3, speed: behind ? 13 : 19 });
      return;
    }
    // He keeps the ball to draw the charging marker a little closer.
    if (this.charge?.at === p.id && this.charge.left !== null && this.charge.read && this.charge.late === null) return;
    const tactic = this.settings[p.team].tactic;
    const rate = tactic === 'possession' ? 1.6 : tactic === 'counter' ? .5 : .95;
    if (this.random() >= dt * rate && Math.abs(p.z) <= 30 && goalDistance >= 4) return;
    // Mostly the nearest free man; now and then a long ball changes the picture.
    const long = this.random() < (tactic === 'possession' ? .07 : tactic === 'counter' ? .4 : .16);
    const candidates = this.onPitch
      .filter(q => q.team === p.team && q !== p && q.slot !== 0 && distance(q, p) > 4 && distance(q, p) < 38
        && !(isOffside(this, q, .5) && this.random() < .6))
      .map(q => {
        const space = Math.min(...this.onPitch.filter(o => o.team !== p.team).map(o => distance(o, q)));
        const forward = (q.x - p.x) * dir;
        return { q, score: long ? space * .7 + forward * .6 + this.random() * 9
          : Math.min(space, 7) * .7 + Math.min(laneWidth(this, p.team, p, q), 3) * 2 + forward * .16 - Math.abs(distance(p, q) - 10) * .4 + this.random() * 5 };
      })
      .sort((a, b) => b.score - a.score);
    // A look at him first, a short one with an opponent close.
    if (candidates.length) this.passing = { player: p.id, target: candidates[0].q, time: pressed ? .16 : .34 };
  }

  // The answers to a defender who comes for the ball: the return ball of a
  // one-two, or a quick pass past him. True once a pass is on its way.
  quickPlay(p, dt) {
    if (this.combo?.wall === p.id) {
      const plan = returnPass(this);
      if (plan) { this.prepareKick(this.players[this.combo.runner], false, { ...plan, back: true }); return true; }
      return false;
    }
    const c = this.charge, dir = this.direction(p.team);
    let mate = null;
    if (c?.at === p.id && c.late === null) {
      // Does he see it coming? If so he waits until the man is fully committed.
      c.read ??= this.random() < .88;
      if (c.read && c.left !== null) this.passing = null;
      const gap = distance(this.players[c.player], p);
      if (c.read && c.age > .15 && gap < 4.2) {
        mate = openMate(this, p, { favour: c.left });
        // The man left alone is worth waiting for, up to the last moment.
        if (c.left !== null && mate?.id !== c.left && gap > 2.4) mate = null;
      }
    } else if (this.cooldown <= 0 && this.random() < dt * 1.1) {
      // Somebody stands in the way: round him with a one-two.
      const blocked = this.onPitch.some(q => q.team !== p.team && q.slot !== 0 && !isDown(q)
        && distance(p, q) < 5.5 && (q.x - p.x) * dir > 1 && Math.abs(q.z - p.z) < 3.5);
      if (blocked) mate = openMate(this, p, { reach: 12 });
      if (mate && (mate.x - p.x) * dir < -2) mate = null;
    }
    if (!mate) return false;
    const room = p.x * dir < 44 && distance(p, mate) < 14 && (mate.x - p.x) * dir > -4;
    this.passing = null;
    this.prepareKick(mate, false, { ...shortPass(this, mate), oneTwo: room && this.random() < (c ? .65 : 1) });
    return true;
  }

  // Lays the ball off without stopping it. False if there is nothing on.
  playFirstTime(p, f) {
    let target = null, plan = null;
    if (this.combo?.wall === p.id) { target = this.players[this.combo.runner]; plan = returnPass(this); }
    else if (this.onPitch.some(q => q.team !== p.team && distance(p, q) < 3.2) && this.random() < .4) {
      target = openMate(this, p, { reach: 13 });
      if (target) plan = shortPass(this, target);
    }
    if (!plan || target.id === f.passer && this.combo?.wall !== p.id) return false;
    if (Math.abs(angleDelta(Math.atan2(plan.x - p.x, plan.z - p.z), p.angle)) > 2.2) return false;
    this.owner = p;
    this.kick(target, false, false, 18, { ...plan, x: plan.x + (this.random() - .5) * .8, z: plan.z + (this.random() - .5) * .8 });
    return true;
  }

  // Swing the leg back and strike on the next touch of the ball.
  prepareKick(target, shot = false, plan = null) {
    const p = this.owner, d = this.dribble;
    const aim = shot ? { x: 54 * this.direction(p.team), z: 0 } : plan ?? target;
    const angle = Math.atan2(aim.x - p.x, aim.z - p.z);
    // Shaping to play it sideways or back takes longer than a ball in stride.
    const turn = Math.max(0, Math.abs(angleDelta(angle, p.angle)) - .5) * .10;
    const time = clamp((1 - (d?.u ?? 1)) * (d?.span ?? 0), shot ? .18 : .11, shot ? .34 : .24) + turn;
    if (d) { d.span = d.u * d.span + time; d.u = 1 - time / d.span; }
    p.kickPower = shot ? 1 : target && distance(p, target) > 20 ? .5 : 0;
    p.touchSide = p.profile?.foot === '左' ? -1 : 1;
    if (d) d.side = p.touchSide;
    this.animateAction(p, 'windup', time);
    this.strike = { player: p.id, target, shot, plan, time, angle, slow: turn > .06 };
  }

  // The ball is only driven at the moments a boot meets it. In between it
  // rolls on its own, slowing down, so that the runner arrives with the
  // right foot swinging through at the next touch.
  updateDribble(p, dt) {
    let d = this.dribble;
    if (!d || d.player !== p.id) {
      p.touchedSide = null;
      d = this.dribble = { player: p.id, u: 0, span: .28, push: 1.4, x: this.ball.x, y: this.ball.y, z: this.ball.z,
        side: p.profile?.foot === '左' ? -1 : 1 };
    }
    d.u += dt / d.span;
    if (d.u >= 1 && !this.strike) {
      const mode = DRIBBLE[p.dribbleMode] ?? DRIBBLE.carry;
      const rate = Math.max(.9, strideFrequency(p.speed) * strideTempo(p));
      const favoured = p.profile?.foot === '左' ? -1 : 1;
      // Close control alternates feet; longer touches favour the stronger one.
      d.side = p.dribbleMode === 'close' ? -d.side : favoured;
      const contact = .80 - (d.side === -1 ? 0 : .5);
      let cycles = ((contact - p.phase / (Math.PI * 2)) % 1 + 1) % 1;
      while (cycles < mode.cycles) cycles += 1;
      p.touchedSide = p.touchSide;
      Object.assign(d, { u: 0, span: cycles / rate, push: mode.push, x: this.ball.x, y: this.ball.y, z: this.ball.z });
    }
    const u = clamp(d.u, 0, 1), left = (1 - u) * d.span;
    const pace = clamp(p.speed / 5, 0, 1);
    const ahead = .40 + .08 * pace, beside = d.side * .10;
    const sin = Math.sin(p.angle), cos = Math.cos(p.angle);
    // Where the next touch will happen if the runner keeps going.
    const x = p.x + (p.vx || 0) * left + sin * ahead + cos * beside;
    const z = p.z + (p.vz || 0) * left + cos * ahead - sin * beside;
    const roll = 1 - Math.pow(1 - u, d.push);
    this.ball.x = d.x + (x - d.x) * roll;
    this.ball.z = d.z + (z - d.z) * roll;
    this.ball.y = Math.max(.15, d.y + (.15 - d.y) * Math.min(1, u * 2));
    p.touchIn = left;
    p.touchAge = p.touchedSide ? u * d.span : 1;
    p.touchSide = d.side;
  }

  // Gather the ball, get up if need be, look for a team-mate and release it.
  carryInHands(p, dt) {
    const settle = p.saveX == null ? 1 : smoothstep(((p.actionDuration || 0) - p.actionTime) / .26);
    const hold = p.action === 'catch' || p.holding ? keeperHold(p) : this.ball;
    const from = { x: p.saveX ?? hold.x, y: p.saveY ?? hold.y, z: p.saveZ ?? hold.z };
    for (const axis of ['x', 'y', 'z']) this.ball[axis] = p.action === 'catch' ? from[axis] + (hold[axis] - from[axis]) * settle : hold[axis];
    if (p.dive) return;
    if (p.action === 'bowl') {
      const q = 1 - p.actionTime / p.actionDuration;
      if (q < .62 && p.actionTime > 0) {
        const hand = p.profile?.foot === '左' ? -1 : 1, back = smoothstep(q / .4), fling = smoothstep((q - .42) / .2);
        const side = hand * .34 * back, ahead = .30 - .5 * back + .75 * fling;
        this.ball.x = p.x + Math.sin(p.angle) * ahead + Math.cos(p.angle) * side;
        this.ball.z = p.z + Math.cos(p.angle) * ahead - Math.sin(p.angle) * side;
        this.ball.y = 1.25 + .72 * back - .12 * fling;
        return;
      }
      this.kick(p.throwTo);
      if (this.flight) { this.flight.peak = Math.min(this.flight.peak, 1.6); this.flight.lofted = false; this.flight.settle = false; }
      return;
    }
    if (p.action === 'catch' || this.cooldown > 0) return;
    if (this.random() >= dt * 1.4) return;
    const dir = this.direction(p.team);
    const mates = this.onPitch.filter(q => q.team === p.team && q !== p && distance(p, q) > 8);
    const free = mates.map(q => ({ q, space: Math.min(...this.onPitch.filter(o => o.team !== p.team).map(o => distance(o, q))) - distance(p, q) * .12 }))
      .sort((a, b) => b.space - a.space)[0].q;
    if (distance(free, p) < 30 && this.random() < .7) {
      p.throwTo = free;
      this.animateAction(p, 'bowl', .8);
    } else {
      // Drop-kick it long, struck just before it reaches the grass.
      const target = [...mates].sort((a, b) => (b.x - a.x) * dir)[Math.floor(this.random() * 3)];
      this.ball = { x: p.x + Math.sin(p.angle) * .42, y: .42, z: p.z + Math.cos(p.angle) * .42 };
      this.kick(target);
    }
  }

  animateAction(p, action, duration) {
    p.action = action;
    p.actionTime = p.actionDuration = duration;
  }

  tryAerialContact(f, progress) {
    if (progress < .52 || this.ball.y < .85 || this.ball.y > 2.8) return false;
    const candidates = byDistance(this.onPitch.filter(p => p.id !== f.passer && p.slot !== 0
      && (p.team !== f.from || p.id === f.target) && !isDown(p) && distance(p, this.ball) < (this.ball.y > 1.65 ? 1 : 1.3)), this.ball);
    const p = candidates[0];
    if (!p) return false;
    const headHeight = 1.88 + p.jump;
    if (this.ball.y > headHeight + .25) return false;
    const heading = this.ball.y > 1.65;
    // Wait for the ball to drop if chesting it, or for the peak of the jump.
    if (heading && (f.settle && p.id === f.target || p.leap && p.jumpPhase < 1.3)) return false;
    const incomingSpeed = f.header ? Math.hypot(f.vx, f.vz)
      : Math.hypot(f.tx - f.x, f.tz - f.z) / Math.max(f.duration || 1, .1);
    if (this.judgeTouch(p)) return true;
    const teamPass = p.team === f.from && !f.shot;
    this.flight = null;
    this.owner = p;
    this.lastTouch = p.team;
    this.lastTouchPlayer = p.id;
    this.aerials[p.team]++;
    if (teamPass) this.passes[f.from]++;
    if (heading) {
      this.animateAction(p, 'header', .5);
      const dir = this.direction(p.team);
      p.angle += clamp(angleDelta(Math.atan2(dir, 0), p.angle), -.9, .9);
      const goalDistance = 52.5 - p.x * dir;
      if (goalDistance < 15 && Math.abs(p.z) < 12) {
        this.kick(null, true, true, incomingSpeed);
      } else if (p.x * dir < -34 && !teamPass) {
        // Headed clear: high and wide, or behind if there is nothing better.
        const behind = p.x * dir < -43 && this.random() < .6, side = Math.sign(p.z) || (this.random() < .5 ? -1 : 1);
        const x = behind ? -54 * dir : p.x + dir * 12, z = behind ? side * 9 : p.z + side * (2 + this.random() * 9);
        const target = byDistance(this.onPitch.filter(q => q.team === p.team && q !== p && q.slot !== 0), { x, z })[0];
        this.kick(target, false, true, incomingSpeed, { x, z, peak: .15, speed: behind ? 8 : 9 + this.random() * 4, vy: 2.5 + this.random() * 2 });
        this.onEvent('HEADER', 'ヘディングでクリア');
      } else {
        const target = this.onPitch.filter(q => q.team === p.team && q !== p && q.slot !== 0
          && distance(p, q) > 2 && distance(p, q) < 14)
          .sort((a, b) => (b.x - a.x) * dir - (distance(p, b) - distance(p, a)) * .35)[0];
        if (target) {
          this.kick(target, false, true, incomingSpeed);
          this.onEvent('HEADER', teamPass ? 'ヘディングで味方へつなぐ' : 'ヘディングでクリア');
        } else this.startControl(p, 'chest');
      }
    } else {
      this.startControl(p, this.ball.y > 1.1 ? 'chest' : this.ball.y > .78 ? 'thigh' : 'cushion', f);
    }
    return true;
  }

  startControl(p, action, incoming = this.loose) {
    if (this.judgeTouch(p)) { return; }
    this.owner = p;
    this.lastTouch = p.team;
    this.lastTouchPlayer = p.id;
    this.loose = this.dribble = this.feint = this.strike = this.passing = null;
    p.touchIn = null;
    const pressure = this.onPitch.some(q => q.team !== p.team && distance(p, q) < 3.5);
    const errorRate = (action === 'chest' ? .15 : action === 'cushion' || action === 'thigh' ? .12 : .055) + (pressure ? .13 : 0);
    this.control = { player: p.id, elapsed: 0, duration: action === 'chest' ? .64 : action === 'thigh' ? .54 : .42,
      pace: Math.max(.9, p.speed * (action === 'chest' ? .6 : action === 'thigh' ? .7 : pressure ? .7 : .85)), height: this.ball.y,
      x: this.ball.x, z: this.ball.z, miscontrol: this.random() < errorRate };
    const vx=incoming?.vx ?? (incoming ? (incoming.tx-incoming.x)/incoming.duration : 0);
    const vz=incoming?.vz ?? (incoming ? (incoming.tz-incoming.z)/incoming.duration : 0);
    const lateral=vx*Math.cos(p.angle)-vz*Math.sin(p.angle);
    p.receiveSide=Math.abs(lateral)>1 ? -Math.sign(lateral) : p.profile?.foot==='左'?-1:1;
    this.control.facing=Math.hypot(vx,vz)>1
      ? receivingAngle(vx,vz,this.direction(p.team),pressure?.15:.46) : p.angle;
    this.control.exitLead=pressure?.27:.48;
    this.control.speed=Math.min(1,Math.hypot(vx,vz)/18);
    this.animateAction(p, action, this.control.duration);
    this.cooldown = this.control.duration + .25;
    if (action === 'chest') this.onEvent('CHEST CONTROL', '胸で受けて足元に収める');
  }

  updateControl(dt) {
    const c = this.control;
    const p = this.players[c.player];
    c.elapsed += dt;
    const t = Math.min(c.elapsed / c.duration, 1);
    const chest = p.action === 'chest';
    // First meet the incoming ball, then withdraw the contact surface to absorb its speed.
    const thigh = p.action === 'thigh';
    const contact = chest ? .22 : thigh ? .36 : .43;
    const meet = chest ? 1.43 : thigh ? .98 * (p.profile?.height ?? 180) / 180 : c.height;
    const settle = c.exitLead ?? .45;
    const side=chest?0:(p.receiveSide||1)*.14;
    const contactX = p.x + Math.sin(p.angle) * contact+Math.cos(p.angle)*side;
    const contactZ = p.z + Math.cos(p.angle) * contact-Math.sin(p.angle)*side;
    if (t < .3) {
      const approach = 1 - Math.pow(1 - t / .3, 2);
      this.ball.x = c.x + (contactX - c.x) * approach;
      this.ball.z = c.z + (contactZ - c.z) * approach;
      this.ball.y = c.height + (meet - c.height) * approach;
    } else {
      const drop = (t - .3) / .7;
      const reach = contact + (settle-contact)*drop - (chest?0:.12)*(c.speed??0)*Math.sin(drop*Math.PI);
      this.ball.x = p.x + Math.sin(p.angle)*reach+Math.cos(p.angle)*side*(1-drop);
      this.ball.z = p.z + Math.cos(p.angle)*reach-Math.sin(p.angle)*side*(1-drop);
      // Chest and thigh pop the ball up a little before it falls to the feet.
      const pop = chest ? .30 : thigh ? .42 : 0;
      this.ball.y = .15 + (meet - .15) * (1 - drop * drop) + pop * drop * (1 - drop);
    }
    if (c.miscontrol && t > .6) {
      const angle = p.angle + (this.random() - .5) * 1.2;
      this.miscontrols[p.team]++;
      this.animateAction(p, 'stumble', .45);
      this.releaseLoose(Math.sin(angle) * 5.5, Math.cos(angle) * 5.5, .7, p.team);
      this.onEvent('HEAVY TOUCH', 'トラップが流れる · ルーズボール');
      return;
    }
    if (t === 1) {
      this.control = this.dribble = null;
      p.action = 'idle';
      p.actionTime = 0;
    }
  }

  tryGloveContact(f, start) {
    const p=this.players[(1-f.from)*11], end=this.ball;
    if(!p)return false;
    const dx=end.x-start.x,dy=end.y-start.y,dz=end.z-start.z;
    const projection=clamp(((p.x-start.x)*dx+(p.z-start.z)*dz)/(dx*dx+dz*dz||1),0,1);
    if(Math.hypot(start.x+projection*dx-p.x,start.z+projection*dz-p.z)>1.8)return false;
    const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy,dz)/.065));
    for(let i=1;i<=steps;i++){
      const t=i/steps, b={x:start.x+t*dx,y:start.y+t*dy,z:start.z+t*dz};
      if(Math.abs(b.x)>52.61 || Math.abs(b.z)>34)break;
      const reach=gloveReach(p,b);
      if(reach.closest>.585+.095)continue;
      this.ball=b;
      p.saveSide=reach.side;
      p.saveX=b.x;p.saveY=b.y;p.saveZ=b.z;
      this.flight=null;
      this.lastTouch=p.team;this.lastTouchPlayer=p.id;
      if(reach.both<.685 && b.y>.55){
        this.owner=p;this.cooldown=1+diveLeft(p);
        p.holding=true;
        this.animateAction(p,'catch',.85);
      }else{
        // At full stretch both gloves lead the way: push it on in the direction of the dive.
        const outward=p.dive?p.diveSide*6.2:reach.side*5;
        const wide=-Math.sin(p.angle)*outward;
        // Anything heading away from the middle is turned behind for a corner.
        const round=Math.abs(b.z)>.8 && wide*b.z>0;
        this.releaseLoose(round?-this.direction(p.team)*1.9:this.direction(p.team)*(p.dive?2.4:3.8)+Math.cos(p.angle)*outward,
          round?Math.sign(b.z)*Math.max(9,Math.abs(wide)):wide,1.3,p.team);
        this.animateAction(p,'parry',.56);
      }
      // The denied shooter reacts while play goes on around them.
      const shooter=this.players[f.passer];
      if(p.action==='catch' && shooter && !isDown(shooter))this.gesture(shooter,'handsOnHead',1.1);
      this.onEvent('SAVED',p.action==='catch'?'両手でキャッチ':'片手で外へ弾いた');
      return true;
    }
    return false;
  }

  // Bodies thrown in the way: the ball flies on, slower and somewhere else.
  tryBlock(f, t) {
    if (t < .03 || this.ball.y > 2.05) return false;
    f.passed ??= new Set();
    for (const p of this.onPitch) {
      if (p.team === f.from || p.slot === 0 || isDown(p) || f.passed.has(p.id)) continue;
      const gap = distance(p, this.ball);
      if (gap > 1.05) continue;
      f.passed.add(p.id);
      if (gap > .45 && this.random() < (this.ball.y > 1.2 ? .65 : .25)) continue;
      const vx = f.vx ?? (f.tx - f.x) / f.duration, vz = f.vz ?? (f.tz - f.z) / f.duration, pace = Math.hypot(vx, vz) || 1;
      const keep = .3 + this.random() * .34, off = (this.random() < .5 ? -1 : 1) * (4 + this.random() * 7);
      this.releaseLoose(vx * keep - vz / pace * off, vz * keep + vx / pace * off, 1 + this.random() * 3.4, p.team);
      this.animateAction(p, 'stumble', .45);
      this.onEvent('BLOCKED', 'ディフェンダーがブロック');
      return true;
    }
    return false;
  }

  updateFlight(dt) {
    const f = this.flight;
    const previous={...this.ball};
    let t;
    if (f.header) {
      f.elapsed += dt;
      f.progress = f.elapsed / f.duration;
      t = Math.min(f.progress, 1);
      this.ball.x = f.x + f.vx * f.elapsed;
      this.ball.z = f.z + f.vz * f.elapsed;
      this.ball.y = Math.max(.15, f.startY + f.vy * f.elapsed - 4.9 * f.elapsed * f.elapsed);
      if (this.ball.y <= .15) t = 1;
    } else {
      f.progress += dt / Math.max(.1, f.duration);
      t = Math.min(f.progress, 1);
      this.ball = arcPoint({ x: f.x, y: f.startY ?? .15, z: f.z }, { x: f.tx, y: .15, z: f.tz }, t, f.peak ?? (f.shot ? 1.3 : 1.5));
    }
    if(f.shot && t>.10 && this.tryGloveContact(f,previous))return;
    if (this.checkBoundary()) return;
    if (this.tryAerialContact(f, t)) return;
    if (f.shot && this.tryBlock(f, t)) return;
    const interceptor = this.onPitch.find(p => p.team !== f.from && !isDown(p) && !f.shot
      && distance(p, this.ball) < (p.slot === 0 ? 2.2 : 1.1)
      && this.ball.y < (p.slot === 0 ? 2.4 : .85) && t > .12);
    if (interceptor) {
      this.offside = this.tainted = null;
      this.owner = interceptor;
      this.lastTouch = interceptor.team;
      this.lastTouchPlayer = interceptor.id;
      this.flight = null;
      this.cooldown = .55;
      if(interceptor.slot===0){interceptor.saveX=this.ball.x;interceptor.saveY=this.ball.y;interceptor.saveZ=this.ball.z;this.animateAction(interceptor,'catch',.85);interceptor.holding=true;interceptor.keeperReach=1;this.cooldown=1}
      return;
    }
    if (t < 1) return;
    this.flight = null;
    const receiver = byDistance(this.onPitch.filter(p => !(f.shot && p.slot===0) && !isDown(p) && distance(p, this.ball) < 1.25), this.ball)[0];
    if (receiver) {
      if (!f.shot && receiver.team === f.from) this.passes[f.from]++;
      if (f.quick && receiver.team === f.from && receiver.slot !== 0) {
        if (this.judgeTouch(receiver)) return;
        if (this.playFirstTime(receiver, f)) return;
      }
      this.startControl(receiver, 'foot', f);
    } else {
      const duration = Math.max(f.duration, .1);
      this.releaseLoose(f.header ? f.vx * .55 : (f.tx - f.x) / duration * .32,
        f.header ? f.vz * .55 : (f.tz - f.z) / duration * .32, f.header ? .25 : .6, f.from);
    }
  }
}
