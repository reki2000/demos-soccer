// Recorder for the arena feed: big plays come back from other angles at the
// next dead ball, and the best of them again after the final buzzer.
import { angleDelta, mixPoint } from '../src/math.js';

const LEAD = 3.4, FRAME = 1 / 30, SPACING = 45, TOP = 6;
const RANK = { oop: 5, dunk: 3, block: 3.4, three: 2, two: 1 };
const COPIED = ['id', 'team', 'slot', 'number', 'bench', 'look', 'height', 'shootHand', 'action', 'plan', 'intent', 'emote', 'emoteFor', 'variation', 'eyeOn'];
const BLENDED = ['x', 'z', 'vx', 'vz', 'speed', 'phase', 'stride', 'spin', 'low', 'push', 'landing', 'beaten', 'accel', 'turnRate', 'sidestep', 'animTime', 'emoteTime', 'actionTime', 'lift'];
const NESTED = ['jump', 'act', 'fall', 'feint'];
const plain = value => value ? structuredClone(value) : null;

function frameOf(match, at) {
  return { at, elapsed: match.elapsed, quarter: match.quarter, clock: match.clock, shotClock: match.shotClock, possession: match.possession, score: [...match.score],
    ball: { ...match.ball }, owner: match.owner?.id ?? null, flight: plain(match.flight), ballControl: plain(match.ballControl), pause: match.pause,
    scoredInbound: match.scoredInbound && { picker: match.scoredInbound.picker, phase: match.scoredInbound.phase, lifted: match.scoredInbound.lifted, time: match.scoredInbound.time, from: match.scoredInbound.from },
    players: match.players.map(p => {
      const copy = { heading: p.heading };
      for (const key of COPIED) copy[key] = p[key];
      for (const key of BLENDED) copy[key] = p[key] ?? 0;
      for (const key of NESTED) copy[key] = plain(p[key]);
      return copy;
    }) };
}

// Numbers of the same action move on between two frames; a new action does not.
function blendAction(a, b, t) {
  if (!a || !b || a.name !== b.name || a.type !== b.type || a.style !== b.style || a.kind !== b.kind) return a;
  const out = { ...a };
  for (const key in a) if (typeof a[key] === 'number' && typeof b[key] === 'number') out[key] = a[key] + (b[key] - a[key]) * t;
  return (b.t ?? b.elapsed ?? b.at ?? 0) >= (a.t ?? a.elapsed ?? a.at ?? 0) ? out : a;
}

// Angles by kind of play: [angle, from, to, rate], seconds around the key moment.
export function cutsOf(clip, instant = true) {
  const { releasedAt: out, resultAt: end } = clip, first = clip.frames[0].at, last = clip.frames.at(-1).at;
  const plan = clip.kind === 'block' ? [['side', end - 1.3, end + .9, .5], ['floor', end - .55, end + .45, .25]]
    : clip.kind === 'three' ? [['shooter', out - .8, end + .5, .62], ['rim', end - .75, end + .55, .4]]
    : clip.kind === 'two' ? [['side', out - 1.2, end + .7, .55]]
    : [['rim', out - (clip.kind === 'oop' ? 1.6 : 1.0), end + .9, .55], ['floor', end - .65, end + .75, .33]];
  return (instant ? plan : [plan[0], ...plan.slice(1)]).map(([angle, from, to, rate]) => ({ angle, from: Math.max(first, from), to: Math.min(last, to), rate }))
    .filter(cut => cut.to - cut.from > .15);
}

export class Highlights {
  constructor() { this.reset(); }
  reset() {
    this.clock = this.since = 0;
    this.ring = []; this.clips = []; this.pending = null;
    this.queued = null; this.lastShown = -Infinity;
    this.running = null; this.digest = null; this.finished = false;
  }

  event(type, info, match) {
    if (type === 'shot' || type === 'dunk') this.shotAt = this.clock + (match.flight?.gather ?? .4);
    const kind = type === 'block' ? 'block' : type === 'score' && info.big ? info.oop ? 'oop' : info.dunk ? 'dunk' : info.points === 3 ? 'three' : 'two' : null;
    if (!kind || this.pending) return;
    this.pending = { kind, player: info.player, team: info.team, frames: [...this.ring], resultAt: this.clock,
      releasedAt: Math.min(this.clock, this.shotAt ?? this.clock), until: this.clock + 1.4,
      rank: RANK[kind] + (info.clutch ? 4 : 0) + (info.andOne ? 1 : 0) + match.quarter * .1 };
  }

  capture(dt, match) {
    this.clock += dt;
    this.since += dt;
    if (this.since < FRAME) return;
    this.since %= FRAME;
    const frame = frameOf(match, this.clock);
    this.ring.push(frame);
    while (this.ring[0].at < this.clock - LEAD) this.ring.shift();
    if (!this.pending) return;
    this.pending.frames.push(frame);
    if (this.clock >= this.pending.until) this.finish();
  }

  finish() {
    const clip = this.pending;
    this.pending = null;
    if (!clip || clip.frames.length < 12) return;
    this.queued = { clip, at: this.clock };
    this.clips.push(clip);
    // Keep the best plays, and always the latest one.
    if (this.clips.length > TOP + 1) {
      const worst = this.clips.slice(0, -1).reduce((a, b) => b.rank < a.rank ? b : a);
      this.clips.splice(this.clips.indexOf(worst), 1);
    }
  }

  // Called at every step: is this a good moment to look at it again?
  startInstant(match) {
    const q = this.queued;
    if (!q || this.running || match.ended) return false;
    if (this.clock - q.at > 14) { this.queued = null; return false; }
    const dead = match.pause > 0 && match.moment?.t > 3.9 || match.freeThrows?.phase === 'pickup';
    if (!dead || this.clock - this.lastShown < SPACING && q.clip.rank < 5) return false;
    this.queued = null;
    this.lastShown = this.clock;
    return this.play([q.clip], true);
  }
  // After the final buzzer, in the order they happened.
  startDigest() {
    this.finish();
    const best = [...this.clips].sort((a, b) => b.rank - a.rank).slice(0, TOP).sort((a, b) => a.resultAt - b.resultAt);
    this.queued = null;
    return this.play(best, false);
  }
  play(clips, instant) {
    const cuts = clips.flatMap((clip, index) => cutsOf(clip, instant).map(cut => ({ ...cut, clip, index })));
    this.running = cuts.length ? { instant, cuts, cut: 0, elapsed: 0, clips: clips.length } : null;
    return !!this.running;
  }
  skip() {
    const now = this.running;
    if (!now) return;
    if (now.instant) { this.running = null; return; }
    // In the digest: on to the next play.
    const index = now.cuts[now.cut].index;
    while (now.cuts[now.cut]?.index === index) now.cut++;
    now.elapsed = 0;
    if (!now.cuts[now.cut]) this.running = null;
  }

  // Advances the picture and returns what the cameras should see, or null.
  update(dt, live) {
    const now = this.running;
    if (!now) return null;
    let cut = now.cuts[now.cut];
    now.elapsed += dt * cut.rate;
    if (cut.from + now.elapsed >= cut.to) {
      now.elapsed = 0;
      cut = now.cuts[++now.cut];
      if (!cut) { this.running = null; this.finished = !now.instant; return null; }
    }
    return this.view(cut, cut.from + now.elapsed, now, live);
  }

  view(cut, at, now, live) {
    const { frames } = cut.clip;
    let i = 0;
    while (i < frames.length - 2 && frames[i + 1].at < at) i++;
    const a = frames[i], b = frames[i + 1], t = Math.max(0, Math.min(1, (at - a.at) / Math.max(.001, b.at - a.at)));
    const players = a.players.map((p, n) => {
      const next = b.players[n], copy = { ...p };
      for (const key of BLENDED) if (!['emoteTime', 'landing', 'beaten', 'actionTime'].includes(key) || (key === 'emoteTime' ? next[key] >= p[key] : next[key] <= p[key])) copy[key] = p[key] + (next[key] - p[key]) * t;
      for (const key of NESTED) copy[key] = blendAction(p[key], next[key], t);
      copy.heading = p.heading + angleDelta(next.heading, p.heading) * t;
      return copy;
    });
    // Everything not recorded, the methods included, comes from the live match.
    return Object.assign(Object.create(live), a, { players, ball: mixPoint(a.ball, b.ball, t), owner: a.owner == null ? null : players[a.owner],
      flight: blendAction(a.flight, b.flight, t), freeThrows: null, ballReturn: null, ended: false, moment: null, after: null,
      replay: { angle: cut.angle, cut: now.cut, total: now.cuts.length, index: cut.index, clips: now.clips, instant: now.instant,
        kind: cut.clip.kind, player: cut.clip.player, sinceOut: at - cut.clip.releasedAt, sinceResult: at - cut.clip.resultAt } });
  }
}
