import { announcerName, createPicker, fillTemplate } from './announcer-name.js';
import { COMMENTARY_BANK } from './commentary-lines.js';
import { RULES_BANK } from './commentary-rules.js';
import { TALK_BANK } from './commentary-talk.js';
import { createScriptPicker, turnOver, turnSeconds } from './booth.js';
import { playerPosition } from './roster.js';

const TACTIC_NAMES = { balanced: 'バランス', possession: 'ポゼッション', counter: 'カウンター', press: 'ハイプレス' };

const EVENT_CATEGORIES = {
  'KICK OFF': ['kickoff', 80], 'GOAL!': ['goal', 100], SHOT: ['shot', 65],
  SAVED: ['save', 75], BLOCKED: ['block', 70], 'GOAL KICK': ['goalKick', 80],
  'CORNER KICK': ['corner', 80], 'THROW IN': ['throwIn', 80], FOUL: ['foul', 85],
  'HALF TIME': ['halftime', 90], 'SECOND HALF': ['secondHalf', 90], 'FULL TIME': ['fulltime', 100],
  HEADER: ['headerPass', 60], 'CHEST CONTROL': ['chest', 40], 'HEAVY TOUCH': ['heavyTouch', 60], 'ONE TWO': ['oneTwo', 62],
  OFFSIDE: ['offside', 85], 'YELLOW CARD': ['yellowCard', 86], 'RED CARD': ['redCard', 95], PENALTY: ['penalty', 95],
  'VAR CHECK': ['varCheck', 96], 'NO GOAL': ['noGoal', 100],
};

// Calls that cut a talk short in the middle of a sentence, and sound like it.
const SUDDEN = new Set(['shot', 'headerShot', 'foul', 'heavyTouch']);
const CHAT_GAP = 11;

export class Commentary {
  // `onCaption` returns true if a voice reads the line; `speaking` tells whether it still does.
  constructor(onCaption = () => {}, random = Math.random, speaking = () => false) {
    this.speaking = speaking;
    this.onCaption = onCaption;
    this.random = random;
    this.enabled = true;
    this.clear();
  }

  clear() {
    this.now = 0;
    this.current = null;
    this.pending = [];
    this.pick = createPicker(this.random);
    this.pickTalk = createScriptPicker(this.random);
    this.talk = null;
    this.lastTalk = 0;
    this.goals = new Map();
    this.lastPossessionTeam = null;
    this.lastCategory = new Map();
    this.nextAmbient = 0;
    this.previous = {};
    this.lastTurnover = -100;
    this.analysisSlot = null;
    this.lastAnalysis = new Map();
    this.onCaption(null);
  }

  reset(match, teams) {
    this.clear();
    this.event('KICK OFF', match, teams);
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.current = this.talk = this.analysisSlot = null;
    this.pending = [];
    this.nextAmbient = this.now;
    this.onCaption(null);
  }

  context(match, teams) {
    const player = match.celebration ? match.players[match.celebration.scorer]
      : match.restart?.focus != null ? match.players[match.restart.focus] : match.owner ?? (match.flight ? match.players[match.flight.passer] : null)
        ?? match.players[match.lastTouchPlayer];
    const team = match.celebration?.team ?? match.restart?.team ?? match.setPiece?.team ?? player?.team ?? 0;
    const receiver = match.flight?.target != null ? match.players[match.flight.target] : null;
    const profile = player?.profile;
    const settings = match.settings[player?.team ?? team] ?? match.settings[team];
    const surname = (p, fallback) => announcerName(p?.profile?.nameJa, p?.profile?.name,
      teams[p?.team]?.id === 'japan', fallback);
    return {
      player: surname(player, `${(player?.slot ?? 0) + 1}番の選手`),
      receiver: surname(receiver, '前方の味方'),
      parried: player?.action==='parry' || (match.loose && match.players[match.lastTouchPlayer]?.action==='parry'),
      minute: Math.floor(match.time / 60),
      margin: match.score[team] - match.score[1 - team],
      shots: match.shots[team], shotsAgainst: match.shots[1 - team],
      homeGoals: match.score[0], awayGoals: match.score[1],
      homeShots: match.shots[0], awayShots: match.shots[1],
      lead: Math.abs(match.score[0] - match.score[1]),
      leader: teams[match.score[0] >= match.score[1] ? 0 : 1].name,
      chaser: teams[match.score[0] >= match.score[1] ? 1 : 0].name,
      goals: this.goals.get(player?.id) ?? 0,
      keeper: player?.slot === 0, tacticKey: settings?.tactic,
      team: teams[team].name, opponent: teams[1 - team].name,
      score: `${match.score[0]}対${match.score[1]}`,
      clock: `${String(Math.floor(match.time / 60)).padStart(2, '0')}:${String(Math.floor(match.time % 60)).padStart(2, '0')}`,
      formation: settings?.formation ?? '',
      tactic: TACTIC_NAMES[settings?.tactic] ?? '',
      position: player ? playerPosition(player.slot, settings?.formation ?? '4-3-3') : '',
      age: profile?.age ?? '', height: profile?.height ?? '',
      number: profile?.number ?? '', foot: profile?.foot ?? '',
    };
  }

  event(title, match, teams) {
    const mapping = EVENT_CATEGORIES[title];
    if (!mapping) return;
    let [category, priority] = mapping;
    const scorer = match.celebration?.scorer;
    if (scorer != null && title === 'GOAL!') this.goals.set(scorer, (this.goals.get(scorer) ?? 0) + 1);
    if (scorer != null && title === 'NO GOAL') this.goals.set(scorer, Math.max(0, (this.goals.get(scorer) ?? 0) - 1));
    if (title === 'GOAL!') {
      const team = match.celebration?.team;
      if (team != null) {
        if (match.score[team] === match.score[1 - team]) category = 'equalizer';
        else if (match.score[team] === match.score[1 - team] + 1) category = 'goalLead';
      }
    }
    if (title === 'HEADER' && (match.flight?.shot || match.owner)) category = 'headerShot';
    this.offer(category, this.context(match, teams), priority);
  }

  offer(category, context, priority = 20) {
    if (!this.enabled) return;
    const since = this.now - (this.lastCategory.get(category) ?? -100);
    if (since < (priority >= 80 ? .6 : 5)) return;
    const item = { category, context, priority, expires: this.now + (priority >= 80 ? 4 : 1.6) };
    // Only something bigger cuts a sentence short; a talk lets a throw-in go by.
    const cuts = this.current && priority > this.current.priority
      && (this.current.talk ? priority > 60 && category !== 'throwIn' : priority >= 40);
    if (!this.current || cuts || (turnOver(this.current, this.now, this.speaking) && !this.talk?.turns.length && priority >= this.current.priority)) {
      this.show(item);
    } else if (priority >= 40) {
      this.pending = this.pending.filter(p => p.category !== category && p.expires > this.now);
      this.pending.push(item);
      this.pending.sort((a, b) => b.priority - a.priority);
      this.pending = this.pending.slice(0, 3);
    }
  }

  show(item) {
    const lines = COMMENTARY_BANK[item.category] ?? RULES_BANK[item.category];
    // Avoid recently used lines and the same opening (ids come in fives) on consecutive calls.
    const line = lines[this.pick(item.category, lines.length, i => Math.floor(Number(lines[i].id.split('-').at(-1)) / 5))];
    const cutIn = this.current?.talk && !turnOver(this.current, this.now, this.speaking) && SUDDEN.has(item.category);
    const text = (cutIn ? 'おっと、' : '') + fillTemplate(line.text, item.context);
    this.talk = this.analysisSlot = null;
    this.current = { ...item, id: line.id, text, role: 'play', from: this.now, until: this.now + Math.max(3.4, Math.min(7, text.length / 12)) };
    this.lastCategory.set(item.category, this.now);
    this.nextAmbient = this.current.until + .4;
    this.caption(this.current);
    // Major moments are talked over once this call ends (see startTalk).
    if (item.priority >= 55 && TALK_BANK[item.category]) {
      this.analysisSlot = { category: item.category, context: item.context, expires: this.current.until + 2.5, spoken: this.current.spoken };
    }
  }

  // The two talk it over: `turns` are read out in order until a bigger moment.
  startTalk(category, context) {
    const turns = this.pickTalk(TALK_BANK[category], context);
    if (!turns) return false;
    this.talk = { category, context, turns };
    this.lastAnalysis.set(category, this.now);
    this.nextTurn();
    return true;
  }

  nextTurn() {
    const { category, context, turns } = this.talk, turn = turns.shift();
    this.lastTalk = this.now;
    this.current = { category: `talk:${category}`, context, priority: 30, talk: true, id: `talk-${category}`, ...turn,
      from: this.now, until: this.now + turnSeconds(turn.text) };
    this.nextAmbient = this.current.until + .4;
    this.caption(this.current);
  }

  caption({ text, context, category, id, role }) {
    this.current.spoken = this.onCaption({ text, clock: context.clock, category, id, role }) === true;
  }

  update(dt, match, teams, playing) {
    if (!this.enabled || (!playing && !match.ended)) return;
    this.now += dt;
    if (this.current && turnOver(this.current, this.now, this.speaking)) {
      if (this.talk?.turns.length) this.nextTurn();
      else {
        const slot = this.analysisSlot;
        this.current = this.talk = this.analysisSlot = null;
        this.onCaption(null);
        this.pending = this.pending.filter(p => p.expires > this.now);
        // The talk about a big moment comes before leftovers of routine play.
        const urgent = this.pending[0]?.priority > 60;
        const talks = slot && !urgent && this.now <= slot.expires + (slot.spoken ? 5 : 0)
          && this.now - (this.lastAnalysis.get(slot.category) ?? -100) >= 18 && this.startTalk(slot.category, slot.context);
        if (!talks && this.pending.length) this.show(this.pending.shift());
      }
    }
    const context = this.context(match, teams);
    const state = {
      flight: match.flight, control: match.control, duel: match.duel, loose: !!match.loose,
      ownerTeam: match.owner?.team, piece: match.setPiece, phase: match.setPiece?.phase,
      celebration: match.celebration?.phase,
    };
    const old = this.previous;
    if (state.flight && state.flight !== old.flight && !state.flight.shot && !state.flight.header && !state.flight.throwIn) {
      this.offer(state.flight.speculative ? 'throughPass' : state.flight.lofted ? 'longPass' : 'pass', context, 25);
    }
    if (state.duel && state.duel !== old.duel) this.offer('duel', context, 35);
    if (state.control && state.control !== old.control && match.owner?.action === 'foot') this.offer('footTrap', context, 25);
    if (state.loose && !old.loose) this.offer('loose', context, 25);
    if (old.loose && match.owner) this.offer('recovery', context, 40);
    if (this.lastPossessionTeam != null && state.ownerTeam != null && this.lastPossessionTeam !== state.ownerTeam) {
      this.lastTurnover = this.now;
      this.offer('turnover', context, 45);
    }
    if (state.ownerTeam != null) this.lastPossessionTeam = state.ownerTeam;
    if (state.piece?.type === 'freeKick' && state.piece !== old.piece) this.offer('freeKick', context, 55);
    if (state.phase === 'runup' && old.phase !== 'runup') this.offer('runup', context, 40);
    if (state.celebration === 'return' && old.celebration !== 'return') this.offer('return', context, 35);
    this.previous = state;
    if (match.ended || this.current || this.now < this.nextAmbient) return;
    if (match.celebration) {
      this.offer(match.celebration.phase === 'celebrate' ? 'celebration' : 'return', context);
      return;
    }
    if (match.pause || match.setPiece || !match.owner) return;
    // A quiet spell: the two chat about how the game is going.
    if (this.now - this.lastTalk > CHAT_GAP && this.random() < .7 && this.startTalk('chat', context)) return;
    const p = match.owner;
    const options = ['dribble'];
    if (p.slot === 0) options.splice(0, 1, 'goalkeeper');
    else {
      if (p.x * match.direction(p.team) > 25) options.push('attack');
      if (Math.abs(p.z) > 22) options.push('wide');
      if (match.settings[p.team].tactic === 'possession') options.push('possession');
      if (match.settings[p.team].tactic === 'counter' && this.now - this.lastTurnover < 6) options.push('counter');
      if (match.players.filter(q => q.team !== p.team && Math.hypot(q.x - p.x, q.z - p.z) < 7).length >= 2) options.push('press');
      if (match.players.some(q => q.team === p.team && q.intent?.role === 'support' && Math.hypot(q.x - p.x, q.z - p.z) < 18)) options.push('support');
      if (match.players.some(q => q.team !== p.team && q.intent?.role === 'mark')) options.push('marking');
    }
    if (match.time >= 4800) options.push('closing');
    const eligible = options.filter(category => this.now - (this.lastCategory.get(category) ?? -100) > 12);
    if (eligible.length) this.offer(eligible[Math.floor(this.random() * eligible.length)], context);
    this.nextAmbient = Math.max(this.nextAmbient, this.now + 2);
  }
}
