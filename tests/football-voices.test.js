import test from 'node:test';
import assert from 'node:assert/strict';
import { ArenaAudio } from '../basketball/audio.js';

test('football voices use distinct Japanese speakers when available and separate pitch and pace even with one voice', () => {
  const japanese = name => ({lang:'ja-JP', name});
  const lead = japanese('Takumi Male'), partner = japanese('Kyoko Female');
  for (const voices of [[partner, lead], [lead], []]) {
    const spoken = [];
    const audio = new ArenaAudio({
      SpeechSynthesisUtterance: class {},
      speechSynthesis: {getVoices:()=>voices, speak:v=>spoken.push(v), cancel(){}, resume(){}}
    });
    audio.voicePreference='male';
    audio.splitVoices=true;
    audio.setCommentary(true);
    audio.speak('実況です',true,'play');
    audio.speak('いいですね',true,'analysis');
    const [play,analysis]=spoken;
    assert.equal(play.voice,voices.length ? lead : undefined);
    assert.equal(analysis.voice,voices[0]);
    assert.ok(analysis.rate < play.rate && analysis.pitch < play.pitch);
  }
});
