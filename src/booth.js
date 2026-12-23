// The two people in the commentary booth. A talk is a short script of turns
// that alternate between the play-by-play voice (実) and the analyst (解).
import { fillTemplate } from './announcer-name.js';

// `[when, '実 …', '解 …']`: `when` (or null) checks the script against the match,
// so nobody claims something the score or the statistics do not show.
const ROLES = { 実: 'play', 解: 'analysis' };
export const readScript = ([when, ...lines]) => ({ when, turns: lines.map(line => ({ role: ROLES[line[0]], text: line.slice(2) })) });
export const readScripts = bank => Object.fromEntries(Object.entries(bank).map(([key, scripts]) => [key, scripts.map(readScript)]));

// Picks among the scripts that hold now, always one that was used longest ago.
export function createScriptPicker(random = Math.random) {
  const used = new Map();
  let count = 0;
  return (scripts, context) => {
    const at = script => used.get(script) ?? 0;
    const fitting = (scripts ?? []).filter(script => !script.when || script.when(context));
    if (!fitting.length) return null;
    const oldest = Math.min(...fitting.map(at)), options = fitting.filter(script => at(script) === oldest);
    const script = options[Math.min(options.length - 1, Math.floor(random() * options.length))];
    used.set(script, ++count);
    return script.turns.map(turn => ({ role: turn.role, text: fillTemplate(turn.text, context) }));
  };
}

// Subtitles alone need reading time. With a voice, the partner comes in as
// soon as the sentence is over; the limit covers engines that never report it.
export const turnSeconds = text => Math.max(1.9, Math.min(7, .7 + text.length / 12));
export const turnOver = (turn, now, speaking) => (turn.spoken
  ? now - turn.from > 1.3 && !speaking() || now > turn.until + 5
  : now >= turn.until);

// Runs calls and the talk that follows them. `say(turn)` shows the turn and
// returns true if a voice reads it.
export class Booth {
  constructor(say, speaking = () => false) {
    this.say = say;
    this.speaking = speaking;
    this.clear();
  }

  clear() {
    this.now = 0;
    this.current = null;
    this.queue = [];
    this.lastTalk = -100;
  }

  // A call takes the microphone from a lesser one, or once the last has had
  // its moment. Routine calls (rank under 55) never cut into a talk.
  takes(rank) {
    const { current } = this;
    if (!current || turnOver(current, this.now, this.speaking)) return !this.queue.length || rank >= 55;
    return rank > current.rank && (!current.talk || rank >= 55)
      || rank >= 55 && this.now - current.from > (current.rank >= 70 ? 2.2 : 1);
  }

  call(turn, talk = []) {
    if (!this.takes(turn.rank)) return false;
    this.queue = (talk ?? []).map(t => ({ ...t, type: turn.type, rank: 40, talk: true }));
    if (this.queue.length) this.lastTalk = this.now;
    this.open({ ...turn, role: 'play' });
    return true;
  }

  // A conversation of its own, when nobody is talking.
  chat(talk) {
    if (!talk?.length || this.queue.length || (this.current && !turnOver(this.current, this.now, this.speaking))) return false;
    this.queue = talk.map(t => ({ ...t, type: 'chat', rank: 40, talk: true }));
    this.open(this.queue.shift());
    return true;
  }

  open(turn) {
    this.current = { ...turn, from: this.now, until: this.now + turnSeconds(turn.text) };
    this.current.spoken = this.say(this.current) === true;
    if (turn.talk) this.lastTalk = this.now;
  }

  update(dt) {
    this.now += dt;
    if (this.current && turnOver(this.current, this.now, this.speaking) && this.queue.length) this.open(this.queue.shift());
  }
}
