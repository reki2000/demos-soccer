import test from 'node:test';
import assert from 'node:assert/strict';
import { Booth, createScriptPicker, readScripts } from '../src/booth.js';
import { Commentary } from '../src/commentary.js';
import { TALK_BANK } from '../src/commentary-talk.js';
import { TALKS } from '../basketball/commentary-talk.js';
import { createBasketballCommentary } from '../basketball/commentary.js';
import { BasketballMatch, SQUADS } from '../basketball/simulation.js';
import { Match, countries } from '../src/simulation.js';
import { assignProfiles } from '../src/roster.js';
import { lcg } from '../src/seeded.js';

const teams = [countries[0], countries[1]];
function soccer(seed = 4, speaking) {
  const said = [], m = new Match(() => {}, lcg(seed));
  assignProfiles(m, teams);
  const c = new Commentary(x => { if (x) said.push({ ...x, at: c.now }); return !!speaking; }, lcg(seed), speaking);
  return { m, c, said, run: (seconds, ended = false) => { for (let i = 0; i < seconds * 20; i++) c.update(.05, { ...m, owner: null, flight: null, pause: 1, ended, direction: t => m.direction(t) }, teams, true); } };
}

test('every script alternates between the two voices', () => {
  for (const bank of [TALK_BANK, TALKS]) for (const [key, scripts] of Object.entries(bank)) for (const { turns } of scripts) {
    assert.ok(turns.length >= 2 && turns.length <= 5, key);
    turns.forEach((turn, i) => {
      assert.ok(['play', 'analysis'].includes(turn.role), key);
      if (i) assert.notEqual(turn.role, turns[i - 1].role, `${key}: ${turn.text}`);
    });
  }
});

test('a goal is talked over in several turns, with the scorer counted', () => {
  const { m, c, said, run } = soccer();
  c.goals.set(9, 1);
  m.score = [3, 0]; m.celebration = { team: 0, scorer: 9 };
  c.event('GOAL!', m, teams);
  assert.equal(c.goals.get(9), 2);
  run(25);
  const roles = said.filter(x => x.category === 'goal' || x.category === 'talk:goal').map(x => x.role);
  assert.ok(roles.length >= 4, roles.join());
  for (let i = 1; i < roles.length; i++) assert.ok(roles[i] !== roles[i - 1]);
  assert.ok(said.every(x => !/[{}]|undefined/.test(x.text)));
  c.event('NO GOAL', m, teams);
  assert.equal(c.goals.get(9), 1);
});

test('routine play leaves a talk alone; a shot cuts in and ends it', () => {
  const { m, c, run } = soccer();
  c.startTalk('chat', c.context(m, teams));
  const { text } = c.current;
  c.offer('pass', c.context(m, teams), 25);
  c.offer('turnover', c.context(m, teams), 45);
  c.offer('throwIn', c.context(m, teams), 80);
  assert.equal(c.current.text, text);
  c.offer('shot', c.context(m, teams), 65);
  assert.equal(c.current.category, 'shot');
  assert.match(c.current.text, /^おっと、/);
  assert.equal(c.talk, null);
  run(1);
  assert.equal(c.current.category, 'shot');
});

test('the partner waits for the voice to finish, but not for ever', () => {
  let speaking = true;
  const { m, c, run } = soccer(4, () => speaking);
  c.startTalk('chat', c.context(m, teams));
  const first = c.current, over = first.until - c.now;
  run(over + 1);
  assert.equal(c.current, first);
  speaking = false;
  run(.1);
  assert.notEqual(c.current, first);
  speaking = true;
  const stuck = c.current;
  run(stuck.until - c.now + 5.5);
  assert.notEqual(c.current, stuck);
});

test('scripts are chosen by the state of the match and rotate', () => {
  const pick = createScriptPicker(() => 0), bank = readScripts({ a: [[c => c.x > 1, '実 {x}', '解 b'], [null, '実 c', '解 d'], [null, '実 e', '解 f']] });
  assert.equal(pick(bank.a, { x: 0 })[0].text, 'c');
  assert.equal(pick(bank.a, { x: 0 })[0].text, 'e');
  assert.equal(pick(bank.a, { x: 5 })[0].text, '5');
  assert.equal(pick(bank.a, { x: 0 })[0].text, 'c');
  assert.equal(pick(undefined, {}), null);
});

test('the arena booth keeps talking through passes and yields to a basket', () => {
  const said = [], booth = new Booth(turn => { said.push(turn); });
  assert.ok(booth.call({ type: 'score', text: '決めた！', rank: 100 }, [{ role: 'analysis', text: 'いいですね。' }, { role: 'play', text: 'はい。' }]));
  for (let i = 0; i < 60; i++) { booth.update(.05); booth.call({ type: 'pass', text: 'パス', rank: 10 }); }
  assert.deepEqual(said.map(t => t.role), ['play', 'analysis']);
  assert.ok(booth.call({ type: 'score', text: 'また決めた！', rank: 100 }));
  assert.equal(booth.queue.length, 0);
  assert.equal(booth.current.text, 'また決めた！');
});

test('arena talks are complete sentences for every play', () => {
  const match = new BasketballMatch(() => {}, lcg(5)), describe = createBasketballCommentary(lcg(6)), pair = SQUADS.slice(0, 2);
  match.score = [40, 31]; match.points[2] = 14; match.quarter = 4;
  for (const type of Object.keys(TALKS)) for (let i = 0; i < 12; i++) {
    const chat = type === 'chat', dunk = type === 'dunkScore';
    const turns = describe.talk(chat ? 'pass' : dunk ? 'score' : type, { team: i % 2, player: i % 2 ? 7 : 2, victim: 3, points: 2 + i % 2, left: 2, teamFouls: 3, dunk, chat }, match, pair);
    if (!turns) continue;
    assert.ok(turns.length >= 2, type);
    for (const turn of turns) assert.doesNotMatch(turn.text, /[{}*]|undefined|NaN/, type);
  }
});
