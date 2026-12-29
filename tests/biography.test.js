import test from 'node:test';
import assert from 'node:assert/strict';
import { countries } from '../src/simulation.js';
import { getPlayerProfile } from '../src/roster.js';
import { biography } from '../src/biography.js';

test('all football biographies stay consistent with the player and debut age',()=>{
  const identities = new Set();
  for (const {id} of countries) for(let slot=0;slot<11;slot++){
    const {name,age,origin,career,story}=getPlayerProfile(id,slot);
    assert.ok(origin && story);
    assert.ok(Number(career.match(/(\d+)歳/)[1])<=age);
    assert.deepEqual(biography(id,slot,age),{origin,career,story});
    identities.add(name);
  }
  assert.equal(identities.size,88);
});
