import { clamp, smoothstep, angleDelta, damp, trackSpeed } from '../src/math.js';
// Each player maintains an independent intention. The team shape is a guide,
// not a fixed set of targets; on-ball pressure, cuts, help defense and spacing
// all change where players try to move.
import { COURT } from './court.js';
import { strideFrequency, strideTempo } from '../src/gait.js';
import { advanceGlide, isPlanted, startAct } from './athletic-motion.js';
import { worldToLocal } from './ball-motion.js';
import { clearPath } from './plays.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const SPOTS = [
  {depth: 7.9, z: 0}, {depth: 6.5, z: -5.0},
  {depth: 6.5, z: 5.0}, {depth: 3.9, z: -3.1},
  {depth: 3.9, z: 3.1},
];
const COURT_X = COURT.length / 2 - .7;
const COURT_Z = COURT.width / 2 - .7;

export function resetIntent(match) {
  for (const p of match.players) {
    p.thinkIn = 0;
    p.feint = null;
    p.spin = 0;
    p.beaten = 0;
    p.plan = 'transition';
    p.intent = 'transition';
    p.targetX = p.x;
    p.targetZ = p.z;
    p.variation = ((p.id * .173 + .13) % 1) * 2 - 1;
  }
}

// An opponent is truly open if the passing lane is not occupied, not just if
// the defender assigned to the receiver happens to be far away.
export function laneClearance(match, from, to) {
  const dx = to.x - from.x, dz = to.z - from.z;
  const len2 = Math.max(.01, dx * dx + dz * dz);
  let clearance = 10;
  for (const defender of match.players) {
    if (defender.team === from.team) continue;
    const t = clamp(((defender.x - from.x) * dx + (defender.z - from.z) * dz) / len2, 0, 1);
    const px = from.x + t * dx, pz = from.z + t * dz;
    clearance = Math.min(clearance, Math.hypot(defender.x - px, defender.z - pz) + (t < .1 || t > .9 ? .3 : 0));
  }
  return clearance;
}

export function chooseReceiver(match, from) {
  const hoop = match.basket(from.team);
  const choices = match.players.filter(p => p.team === from.team && p !== from);
  return choices.map(p => {
    const closest = match.nearestDefender(p);
    const openness = distance(p, closest);
    const lane = laneClearance(match, from, p);
    const progress = Math.max(0, 10 - distance(p, hoop));
    const reach = distance(from, p);
    const score = Math.min(4, openness) * 1.5 + Math.min(3, lane) * 1.4
      + progress * .55 + (p.plan==='cut'||p.plan==='roll'?1.4:0) - Math.abs(reach - 6) * .11
      + Math.sin(match.elapsed * .4 + p.id * 2.3) * .4
      + match.random() * .12;
    return {p, score};
  }).sort((a, b) => b.score - a.score)[0].p;
}

function offensePlan(match, p, holder) {
  const sign = match.direction(p.team);
  const spot = SPOTS[p.slot];
  // Possession of the ball is a role; player identity/slot does not dictate it.
  if (p === match.owner) {
    const gap = distance(p, match.nearestDefender(p));
    const range = distance(p, match.basket(p.team));
    if (range <= 2.7) {
      // Under the basket the only plan is to finish. Probing from here used
      // to walk the carrier back out to mid-range, so close shots were lost.
      p.plan = 'finish';
      p.targetX = sign * (COURT.basketX - .55);
      p.targetZ = clamp(p.z, -1.1, 1.1) * .55;
      p.intent = p.plan;
      p.thinkIn = .35;
      return;
    }
    if (clearPath(match, p) && match.shotClock > 2) {
      // Nobody back: straight to the rim, and the others fill the lanes.
      p.plan = p.intent = 'break';
      p.targetX = sign * (COURT.basketX - .8);
      p.targetZ = clamp(p.z * .3, -.8, .8);
      p.thinkIn = .3;
      return;
    }
    const availableDrive = gap > 1.45 && range > 1.8 && match.shotClock > 4;
    const chance = (match.random() + p.slot * .14) % 1;
    p.plan = availableDrive && chance < (range > 6.8 ? .30 : .54) ? 'drive' : 'probe';
    if (p.plan === 'drive') {
      p.targetX = sign * (COURT.basketX - Math.max(.78,range-(3.5+chance*2.25)));
      // Advance along one side of the lane rather than all holders taking
      // the same central corridor.
      p.targetZ = clamp(p.z*.45+p.variation*.64,-1.55,1.55);
    } else {
      p.targetX = sign * (COURT.basketX - clamp(range, 4.5, 7.8));
      p.targetZ = clamp(p.z + Math.sin(match.elapsed * .65 + p.id) * 1.55, -5.25, 5.25);
    }
    p.intent = p.plan;
    p.thinkIn = .9 + chance * .85;
    return;
  }

  const selection = (match.random() + p.slot * .19 + Math.sin(p.id) * .09 + 2) % 1;
  const availableCut = match.players.filter(other => other.team === p.team && ['cut', 'roll'].includes(other.plan)).length < 1;
  const ballZ = holder?.z ?? 0;
  const rolling = p.plan === 'screen' && availableCut && selection > .3;
  if (holder?.plan === 'break') {
    p.plan = 'break';
    p.targetX = sign * (COURT.basketX - (p.slot % 2 ? 1.6 : 4.6));
    p.targetZ = (p.slot % 2 ? -1 : 1) * (2.2 + p.slot * .7);
    p.thinkIn = .5;
  } else if (rolling || availableCut && selection < .2 && match.possessionAge > 1.8) {
    // Off a screen the big man rolls to the rim.
    p.plan = rolling ? 'roll' : 'cut';
    p.targetX = sign * (COURT.basketX - .95);
    p.targetZ = clamp(p.variation*.85,-1.2,1.2);
    p.thinkIn = 2.8;
  } else if (holder && selection < .34 && p.slot !== 0) {
    p.plan = 'screen';
    p.targetX = clamp(holder.x + sign * 1.8, -COURT_X, COURT_X);
    p.targetZ = clamp(ballZ + (p.slot % 2 ? -2.0 : 2.0), -COURT_Z, COURT_Z);
    p.thinkIn = 2.4;
  } else {
    p.plan = selection < .65 ? 'space' : 'relocate';
    const spread = p.slot === 0 ? 1.7 : p.slot > 2 ? 1.1 : .65;
    p.targetX = sign * (COURT.basketX - spot.depth + (selection - .5) * spread);
    p.targetZ = clamp(spot.z + p.variation * .9
      + (p.plan === 'relocate' ? (p.slot % 2 ? -1.05 : 1.05) : 0), -COURT_Z, COURT_Z);
    // Fill the vacant side instead of crowding the ball carrier.
    if (holder && Math.abs(p.targetZ - holder.z) < 1.5 && Math.abs(p.targetX - holder.x) < 3) {
      p.targetZ = clamp(p.targetZ + (p.slot % 2 ? -2.2 : 2.2), -COURT_Z, COURT_Z);
    }
    p.thinkIn = 1.5 + selection * 2.1;
  }
  p.intent = p.plan;
}

function defensePlan(match, p, holder, onBallId, helpId) {
  const attacker = match.players[match.possession * 5 + p.slot];
  const basket = match.basket(match.possession);
  const sign = match.direction(match.possession);
  const choice = (match.random() + p.id * .13) % 1;
  if (holder && p.id === onBallId) {
    p.plan = 'contain';
    const toHoopX = Math.sign(basket.x - holder.x);
    p.targetX = clamp(holder.x + toHoopX * 1.75, -COURT_X, COURT_X);
    p.targetZ = clamp(holder.z + (holder.z > 0 ? -.35 : .35), -COURT_Z, COURT_Z);
    p.thinkIn = .33;
  } else if (holder && p.id === helpId && distance(holder, basket) < 8.5) {
    p.plan = 'help';
    p.targetX = clamp(basket.x - sign * (2.5 + choice), -COURT_X, COURT_X);
    p.targetZ = clamp(holder.z * .45 + p.variation * 1.2, -COURT_Z, COURT_Z);
    p.thinkIn = .6;
  } else {
    // Shade the receiver's passing lane while preserving a gap. Defenders
    // deliberately do not use the same coordinates as their assignments.
    p.plan = choice < .3 ? 'deny' : 'mark';
    const gain = p.plan === 'deny' ? .45 : .75;
    p.targetX = clamp(attacker.x + sign * (1.4 + gain), -COURT_X, COURT_X);
    p.targetZ = clamp(attacker.z + (basket.z - attacker.z) * .12 + p.variation * .65,
      -COURT_Z, COURT_Z);
    p.thinkIn = .65 + choice * .75;
  }
  p.intent = p.plan;
}

export function updateMovement(match, dt) {
  const holder = match.owner || (match.flight?.kind === 'pass' ? match.players[match.flight.from] : null);
  const defenders = match.players.filter(p => p.team !== match.possession);
  const onBallId = holder ? [...defenders].sort((a,b) => distance(a,holder) - distance(b,holder))[0].id : -1;
  const helpId = holder ? [...defenders].filter(p => p.id !== onBallId)
    .sort((a,b) => distance(a,match.basket(match.possession)) - distance(b,match.basket(match.possession)))[0].id : -1;

  const board = ['shot', 'rebound'].includes(match.flight?.kind) ? match.basket(match.flight.team) : null;
  for (const p of match.players) {
    if (board && p.id !== match.flight.from && distance(p, board) < 5.5 && p.slot > (p.team === match.possession ? 2 : 0)) {
      // Shot in the air: seal a spot below the rim, defenders on the inside.
      const away = Math.atan2(p.z - board.z, p.x - board.x), depth = p.team === match.possession ? 2.6 : 1.7;
      p.targetX = clamp(board.x + Math.cos(away) * depth, -COURT_X, COURT_X);
      p.targetZ = clamp(board.z + Math.sin(away) * depth, -COURT_Z, COURT_Z);
      continue;
    }
    p.thinkIn -= dt;
    // The defender containing the ball continuously adjusts, others have
    // asynchronous, player-specific decision intervals.
    if (p.thinkIn <= 0 || (p.team !== match.possession && p.plan === 'contain' && p.id !== onBallId)) {
      if (p.team === match.possession) offensePlan(match, p, holder);
      else defensePlan(match, p, holder, onBallId, helpId);
    }
  }

  // Feint sequence: a hard fake step to one side makes the on-ball defender
  // lunge that way; the carrier then crosses the ball over and bursts past
  // on the other side while the defender is still recovering (beaten).
  for (const p of match.players) {
    if (p.beaten > 0) p.beaten = Math.max(0, p.beaten - dt);
    if (!p.feint) continue;
    const f = p.feint;
    f.t += dt;
    const hoop = match.basket(p.team);
    let bx = hoop.x - p.x, bz = hoop.z - p.z;
    const bl = Math.hypot(bx, bz) || 1;
    bx /= bl; bz /= bl;
    const lx = -bz * f.side, lz = bx * f.side;
    const defender = match.players[f.defender];
    if (f.t < .3) {
      p.targetX = clamp(p.x + lx * 1.5 + bx * .3, -COURT_X, COURT_X);
      p.targetZ = clamp(p.z + lz * 1.5 + bz * .3, -COURT_Z, COURT_Z);
      if (defender) {
        defender.targetX = clamp(defender.x + lx * 1.1, -COURT_X, COURT_X);
        defender.targetZ = clamp(defender.z + lz * 1.1, -COURT_Z, COURT_Z);
      }
    } else {
      if (!f.crossed) {
        f.crossed = true;
        const control = match.ballControl;
        if (control?.mode === 'dribble' && f.style !== 'hesi') {
          // The ball sweeps from wherever it is into the other hand.
          control.hand = -control.hand;
          control.cooldown = .9;
          control.sweep = {style: f.style ?? 'cross', hand: control.hand, t: 0,
            duration: f.style === 'spin' ? .46 : .36, from: worldToLocal(p, match.ball)};
        }
        if (defender) defender.beaten = .55;
        if (typeof match.emit === 'function') match.emit('feint', {team: p.team, player: p.id, defender: f.defender, style: f.style ?? 'cross'});
      }
      // A spin turns the back on the defender while rolling past.
      p.spin = f.style === 'spin' ? f.side * Math.PI * 2 * smoothstep((f.t - .3) / (f.dur - .3)) : 0;
      p.targetX = clamp(hoop.x - Math.sign(hoop.x) * .85, -COURT_X, COURT_X);
      p.targetZ = clamp(p.z - lz * 1.1, -1.8, 1.8);
    }
    if (f.t >= f.dur) {
      p.feint = null;
      p.spin = 0;
      p.plan = 'drive';
      p.intent = 'drive';
    }
  }

  // On-ball defenders dig at the dribble without leaving their stance.
  const guardian = match.players[onBallId];
  if (guardian && match.owner && !guardian.jump && !guardian.act && !(guardian.beaten > 0)) {
    guardian.pokeIn = (guardian.pokeIn ?? 1) - dt;
    if (guardian.pokeIn <= 0) {
      guardian.pokeIn = 1.3 + ((guardian.id * 7 + Math.floor(match.elapsed * 10)) % 13) * .13;
      if (distance(guardian, match.owner) < 1.7) startAct(guardian, 'swipe', .42);
    }
  }
  steer(match, dt);
}

// Where everyone walks, jogs or sprints to while the ball is dead.
export function setShape(match, team, {walk = false, reset = false} = {}) {
  const basket = match.basket(team), sign = match.direction(team);
  for (const p of match.players) {
    const spot = SPOTS[p.slot];
    if (reset) {
      const side = match.direction(p.team);
      p.targetX = -side * (8.4 - (p.slot > 2 ? 1.2 : 0));
      p.targetZ = [0, -3.7, 3.7, -1.8, 1.8][p.slot];
      continue;
    }
    const depth = p.team === team ? spot.depth : spot.depth * .72;
    const x = basket.x - sign * depth, z = spot.z * (p.team === team ? 1 : .78);
    const gap = Math.hypot(x - p.x, z - p.z), share = walk ? Math.min(1, 1.6 / Math.max(gap, .01)) : 1;
    p.targetX = p.x + (x - p.x) * share;
    p.targetZ = p.z + (z - p.z) * share;
  }
}

// Accelerated steering rather than teleporting to straight-line waypoints.
// `pace` replaces the live-play speed limits while the ball is dead.
// Dead-ball business may lead `roam` metres past the lines; whoever is still
// out there afterwards walks back in rather than being moved.
function setBounds(p) {
  const beyond = Math.max(p.roam || 0, Math.abs(p.x) - COURT_X, Math.abs(p.z) - COURT_Z, 0);
  p.limitX = COURT_X + beyond; p.limitZ = COURT_Z + beyond;
}
export function steer(match, dt, pace) {
  match.players.forEach(setBounds);
  // Repulsion is evaluated before integration so it changes the movement path.
  const next = [];
  for (const p of match.players) {
    const glide = p.glide ? advanceGlide(p, dt) : null;
    if (glide) {
      next.push({x: clamp(glide.x,-p.limitX,p.limitX), z: clamp(glide.z,-p.limitZ,p.limitZ),
        vx: clamp((glide.x - p.x) / Math.max(dt,.001), -4.5, 4.5), vz: clamp((glide.z - p.z) / Math.max(dt,.001), -4.5, 4.5)});
      continue;
    }
    // Nobody steers in mid-air or while sliding along the floor.
    if (p.fall || p.jump?.elapsed >= 0) {
      const keep = Math.exp(-dt * (p.fall ? 4.5 : .9)), vx = p.vx * keep, vz = p.vz * keep;
      next.push({x: clamp(p.x + vx*dt,-p.limitX,p.limitX), z: clamp(p.z + vz*dt,-p.limitZ,p.limitZ), vx, vz});
      continue;
    }
    let dx = p.targetX - p.x, dz = p.targetZ - p.z;
    const gap = Math.hypot(dx,dz);
    if (gap > .02) {dx /= gap; dz /= gap;}
    else {dx = dz = 0;}
    let sx = 0, sz = 0;
    for (const other of match.players) {
      if (other === p || p.bump === other.id || other.bump === p.id) continue;
      const deltaX = p.x - other.x, deltaZ = p.z - other.z;
      const length = Math.hypot(deltaX, deltaZ);
      const preferred = other.team === p.team ? 1.85 : 1.35;
      if (length >= preferred) continue;
      const strength = ((preferred - length) / preferred) ** 2;
      const deterministicAngle = (p.id * 2.53 + other.id * .41);
      sx += (length > .01 ? deltaX / length : Math.cos(deterministicAngle)) * strength * 2.8;
      sz += (length > .01 ? deltaZ / length : Math.sin(deterministicAngle)) * strength * 2.8;
    }
    // Per-player speed and acceleration make some sprint, some shuffle and
    // others pause to present for the pass.
    const legs = 2.5 + (p.slot === 0 ? .23 : 0) + (p.id % 3) * .23;
    const pace = Math.min(legs, legs * .86 + (p.id % 4) * .1);
    let speedCap = p === match.owner ? 2.35 : p.plan === 'cut' || p.plan === 'roll' ? pace + .65 : pace;
    // Explosive first step out of the crossover; a beaten defender can only shuffle.
    if (p.plan === 'break' && !match.pause) speedCap = p === match.owner ? 3.7 : 3.5;
    if (p.feint && p.feint.t >= .3) speedCap += 1.55;
    if (p.beaten > 0) speedCap *= .45;
    const planted = isPlanted(p) || (p === match.owner && match.ballControl?.mode !== 'dribble');
    if (planted) speedCap = .04;
    else if (p.jump) speedCap = Math.min(speedCap, .9);
    const desiredSpeed = Math.min(speedCap, Math.sqrt(2 * 4.2 * gap));
    let wantX = dx * desiredSpeed + sx * 2.0;
    let wantZ = dz * desiredSpeed + sz * 2.0;
    const wantLength = Math.hypot(wantX,wantZ);
    if (wantLength > speedCap) {wantX *= speedCap/wantLength;wantZ *= speedCap/wantLength;}
    const ax = wantX - p.vx, az = wantZ - p.vz;
    // The first step out of a crossover is explosive: roughly double the
    // normal acceleration cap while bursting past the beaten defender.
    const accelCap = planted ? 13 : p.feint ? p.feint.t >= .3 ? 11 : 8 : 5.1;
    const amount = Math.min(1, accelCap * dt / Math.max(.001, Math.hypot(ax,az)));
    const vx = p.vx + ax * amount, vz = p.vz + az * amount;
    next.push({x: clamp(p.x + vx*dt,-p.limitX,p.limitX),
      z: clamp(p.z + vz*dt,-p.limitZ,p.limitZ),vx,vz});
  }
  for (let i=0;i<match.players.length;i++) {
    const p=match.players[i], n=next[i];
    p.x=n.x;p.z=n.z;p.vx=n.vx;p.vz=n.vz;
  }
  // Guarantee personal space. Both teammates and opponents are kept apart
  // even when their tactical targets cross in a congested lane.
  for (let round=0;round<2;round++) for(let i=0;i<match.players.length;i++) {
    const a=match.players[i];
    for(let j=i+1;j<match.players.length;j++) {
      const b=match.players[j];
      const together=a.bump===b.id||b.bump===a.id;
      const minGap=together ? .3 : a.team===b.team?1.38:1.17;
      const dx=b.x-a.x,dz=b.z-a.z;
      const d=Math.hypot(dx,dz);
      if(d>=minGap)continue;
      const theta=(i*1.9+j*2.7), nx=d>.001?dx/d:Math.cos(theta),nz=d>.001?dz/d:Math.sin(theta);
      // A body in flight or on the floor holds its line; the others give way.
      const fixedA=isCommitted(a), fixedB=isCommitted(b);
      const push=fixedA||fixedB ? Math.min((minGap-d)*.505,1.6*dt)
        : d<.9 ? Math.min((minGap-d)*.505,2.2*dt) : (minGap-d)*.505; // after an embrace: ease apart
      const pushA=fixedA ? 0 : push, pushB=fixedB ? 0 : push;
      a.x=clamp(a.x-nx*pushA,-a.limitX,a.limitX);
      a.z=clamp(a.z-nz*pushA,-a.limitZ,a.limitZ);
      b.x=clamp(b.x+nx*pushB,-b.limitX,b.limitX);
      b.z=clamp(b.z+nz*pushB,-b.limitZ,b.limitZ);
    }
  }
  for(const p of match.players) {
    // Use final displacement rather than requested speed to animate the feet.
    // Collision correction is generally small; apply a smoothed speed cap.
    // Smoothed acceleration and turn rate drive the body's lean and bank in
    // the renderer, so starts, stops and cuts visibly shift the torso.
    trackSpeed(p, Math.min(4.2, Math.hypot(p.vx,p.vz)), dt);
    p.turnRate = 0;
    // The pass/shot gathering animation owns the facing angle until release.
    // Otherwise running steering would turn the thrower away from the receiver.
    if(p.throwTime>0) {
      p.throwTime=Math.max(0,p.throwTime-dt);
      p.heading=p.throwHeading;
    } else if(!p.fall) {
      const applied=angleDelta(lookBearing(match,p), p.heading??0)*damp(dt, 7);
      p.heading=(p.heading??0)+applied;
      if (dt > 0) p.turnRate = clamp(applied / dt, -4, 4);
    }
    p.phase += p.speed*dt*5.4*(1.99/p.height)*(1+clamp(p.accel,-5,6)*.018);
    p.sidestep = p.speed>.3 ? Math.abs(Math.sin(Math.atan2(p.vx,p.vz)-p.heading)) : 0;
    p.stride = (p.stride??p.phase) + dt*Math.PI*2*strideFrequency(p.speed)*strideTempo(strideOf(p));
    p.actionTime=Math.max(0,p.actionTime-dt);
    if(p.actionTime===0)p.action=p===match.owner?'dribble':'idle';
  }
}

const isCommitted = p => !!p.fall || !!p.glide && p.glide.t >= 0 || p.jump?.elapsed >= 0;

// strideTempo reads footballer profiles in centimetres.
export const strideOf = p => ({profile: {height: p.height * 100}, accel: p.accel, sidestep: p.sidestep});

// Runners look where they go; the slower the movement, the more the body
// squares up to the rim (ball-handler) or to the ball (everyone else).
function lookBearing(match, p) {
  const focus = p === match.owner ? match.basket(p.team) : match.ball;
  const dx = focus.x - p.x, dz = focus.z - p.z, gap = Math.max(.6, Math.hypot(dx, dz));
  const pull = p === match.owner ? .8 : 1.5;
  return Math.atan2(p.vx + dx / gap * pull, p.vz + dz / gap * pull);
}
