import {setupViewControls,bindToggle,bindPlayback,bindFullscreen,bindAudioButtons,bindTeamSelects,setPlayButton,formatClock} from '../src/view-controls.js';
import { BasketballMatch, SQUADS, COURT, playerDisplayName } from './simulation.js';
import { ArenaScene } from './scene.js';
import { mountGpuPicker } from '../src/gpu.js';
import { ArenaAudio } from './audio.js';
import {Highlights} from './highlights.js';
import {createBasketballCommentary} from './commentary.js';
import {Booth} from '../src/booth.js';

const $ = id => document.getElementById(id);
let squads = [SQUADS[0], SQUADS[1]];
let playing = true, speed = 1, scene = null, last = performance.now(), statsElapsed = 0, toastTimer;
let match;
const arenaAudio=new ArenaAudio();
arenaAudio.voicePreference='male'; // Play-by-play and analyst are two different men.
arenaAudio.speechRate=2.0; // Faster play-by-play than the 1.43 default; the analyst follows at 85% of this.
const describePlay=createBasketballCommentary();
const highlights=new Highlights();
let displayMatch;
let holdCallUntil=0;
// The booth decides who has the microphone; subtitle and voice always match.
const booth=new Booth(turn=>{
  showCaption(turn.role,turn.text);
  const spoken=playing&&(turn.talk?arenaAudio.speak(turn.text,true,turn.role)
    :arenaAudio.onEvent(turn.type,{...turn.info,commentary:turn.text,cut:true}));
  if(!spoken&&arenaAudio.speech)arenaAudio.stopSpeech();
  return spoken;
},()=>!!arenaAudio.speech);
function showCaption(role,text){
  const who=document.createElement('b');
  who.textContent=role==='analysis'?'解説・黒木':'実況・桜井';
  $('commentary').classList.toggle('analyst',role==='analysis');
  $('commentary').replaceChildren(who,text);
}
// How much each call matters: 55 and up may cut into a conversation.
// A plain shot does not, its result does.
const RANKS={score:100,fulltime:100,quarter:95,dunk:75,block:75,foul:72,charge:72,violation:72,timeout:72,steal:70,
  freeThrowStart:65,freeThrowMade:65,freeThrowMissed:65,freeThrowAttempt:50,shot:54,miss:54,out:50,substitution:50,rebound:45,feint:45,pass:10,inbound:10};
// Seconds since the last conversation before this play may start another.
const TALK_GAPS={score:3,fulltime:0,quarter:0,timeout:2,block:3,charge:3,foul:7,steal:7,freeThrowMade:9,feint:10,rebound:10,miss:9};
const CHAT_GAP=6;
const TITLES={dunk:'DUNK ATTEMPT',fulltime:'FULL TIME',foul:'PERSONAL FOUL',freeThrowStart:'FREE THROWS',
  freeThrowAttempt:'AT THE LINE',freeThrowMade:'FREE THROW GOOD',freeThrowMissed:'FREE THROW MISSED',violation:'SHOT CLOCK',
  block:'BLOCKED!',charge:'OFFENSIVE FOUL',out:'OUT OF BOUNDS',timeout:'TIMEOUT',substitution:'SUBSTITUTION',
  steal:'STEAL!',rebound:'REBOUND',shot:'SHOT ATTEMPT',feint:'CROSSOVER!',pass:'PASS'};
const FEINT_TITLES={cross:'CROSSOVER!',legs:'BETWEEN THE LEGS!',behind:'BEHIND THE BACK!',hesi:'HESITATION!',spin:'SPIN MOVE!',stepback:'STEP BACK!'};
function displayEvent(type, info) {
  const major = ['score','quarter','fulltime','violation','foul','freeThrowStart','freeThrowMade','freeThrowMissed','block','charge','timeout'].includes(type);
  // Keep a decisive caption readable even when the simulation immediately
  // awards an inbound. A new major decision can still take precedence.
  if(!major && performance.now()<holdCallUntil){
    arenaAudio.react(type);
    return;
  }
  if(major)holdCallUntil=performance.now()+2200;
  const title=type==='score'?(info.oop?'ALLEY-OOP!':info.dunk?'SLAM DUNK!':info.andOne?'AND ONE!':info.points===3?'THREE POINTS!':'TWO POINTS!')
    : type==='quarter' ? (info.overtime?'OVERTIME':'END OF Q'+info.completed) : type==='violation'&&info.kind==='travel' ? 'TRAVELING' : type==='feint' ? FEINT_TITLES[info.style] ?? TITLES.feint : TITLES[type] ?? 'PLAY ON';
  const narration=describePlay(type,info,match,squads);
  let description=narration;
  if (type === 'score') {
    const player = match.players[info.player];
    description = squads[info.team].code + ' · #' + player.number + ' ' + playerDisplayName(squads[info.team],player) +
      '  /  ' + match.score.join(' : ');
  }
  if (type === 'foul') {
    const defender = match.players[info.player];
    description = squads[info.team].code + ' · #' + defender.number + ' ' + playerDisplayName(squads[info.team],defender) +
      ' / ' + info.playerFouls + ' PF · ' + info.teamFouls + ' TEAM FOULS' +
      (info.shooting ? ' · SHOOTING FOUL' : info.bonus ? ' · BONUS' : '');
  }
  if (type === 'freeThrowStart') description = playerDisplayName(squads[info.team],match.players[info.player]) +
    ' · ' + info.attempts + ' FREE THROW' + (info.attempts > 1 ? 'S' : '');
  if (type === 'substitution') description = squads[info.team].code + ' · #' + match.players[info.player].number + ' ' +
    playerDisplayName(squads[info.team],match.players[info.player]) + ' / #' + info.out.number + ' は5ファウルで退場';
  if (type === 'timeout') description = squads[info.team].name + ' · 残り' + info.left + '回';
  if (type === 'freeThrowMade' || type === 'freeThrowMissed') {
    description = squads[info.team].code + ' · ' + info.attempt + '/' + info.total +
      ' · ' + match.score.join(' : ');
  }
  // A pass is a moment to chat about the game instead of calling it.
  if(type==='pass'&&booth.now-booth.lastTalk>CHAT_GAP&&Math.random()<.6)
    booth.chat(describePlay.talk(type,{...info,chat:true},match,squads));
  const talks=booth.now-booth.lastTalk>=(TALK_GAPS[type]??Infinity)&&booth.takes(RANKS[type]??50);
  const called=booth.call({type,info,text:narration,rank:RANKS[type]??50},
    talks?describePlay.talk(type,info,match,squads):null);
  if(!called||!arenaAudio.commentaryEnabled||!playing)arenaAudio.react(type);
  if (type === 'pass' || type === 'shot' || type === 'rebound' || type === 'miss' || type === 'inbound') return;
  $('event-title').textContent = title;
  $('event-subtitle').textContent = description;
  const toast = $('event-toast');
  toast.classList.toggle('major',major);
  toast.classList.toggle('score-event',type==='score'||type==='freeThrowMade');
  const large=$('event-big-score');
  large.hidden=!(type==='score'||type==='freeThrowMade');
  if(!large.hidden)large.textContent=match.score.join('  :  ');
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>toast.classList.remove('visible'),type==='score'?2800:major?2000:1100);
}
match = displayMatch = new BasketballMatch((type, info) => {
  scene?.sideline.call(type, info, match);
  highlights.event(type, info, match);
  displayEvent(type, info);
});

function setPlaying(value) {
  playing = value;
  arenaAudio.setPlaying(value);
  setPlayButton(value);
  $('live-label').textContent = highlights.running && !highlights.running.instant ? 'HIGHLIGHTS' : match.ended ? 'FINAL SCORE' : value ? 'LIVE GAME' : 'PAUSED';
}
function showBadge(text) {
  const badge = $('replay-badge');
  badge.hidden = !text;
  if (text && badge.textContent !== text) badge.textContent = text;
}
$('replay-badge').addEventListener('click', () => highlights.skip());
function restart() {
  booth.clear();
  holdCallUntil=0;
  arenaAudio.stopSpeech();
  highlights.reset();
  showBadge('');
  match.reset();
  displayMatch = match;
  match.settings.style = $('style-select').value;
  setPlaying(true);
  clearTimeout(toastTimer);
  $('event-toast').classList.remove('visible');
  showCaption('play', 'ティップオフ！ ボールがコートを動き始める。');
  updateUI();
}
bindTeamSelects(SQUADS, squads, item => item.name, () => {
  updateSquadLabels();
  restart();
  scene?.setSquads(squads);
});
function updateSquadLabels() {
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 'home' : 'away';
    $(side + '-code').textContent = squads[i].code;
    $(side + '-name').textContent = squads[i].name;
    document.querySelector('.' + side + '-marker').style.background =
      '#' + squads[i].color.toString(16).padStart(6,'0');
  }
}
$('style-select').addEventListener('change', e => match.settings.style = e.target.value);
bindPlayback(() => {
  if (match.ended && (highlights.finished || !playing)) restart();
  else setPlaying(!playing);
}, restart);
const cameraHints = {
  broadcast: ['BROADCAST CAMERA','コート全体を捉えた中継アングル。'],
  follow: ['BALL FOLLOW','ボールの動きに合わせてカメラが追従。'],
  tactical: ['TACTICAL OVERHEAD','選手配置を上空から確認。'],
  free: ['FREE CAMERA','ドラッグで回転、ホイールでズーム。'],
};
setupViewControls({
  camera: mode => {
    scene?.setCamera(mode);
    $('camera-label').textContent = cameraHints[mode][0];
    $('camera-help').textContent = cameraHints[mode][1];
  },
  speed: value => {
    speed = Number(value);
    arenaAudio.setSpeed(speed);
  },
});
bindFullscreen();
bindToggle('commentary-toggle');
bindToggle('player-overlays');
bindAudioButtons(arenaAudio, () => playing, {
  onEnabled(supported, crowdReady) {
    if(!crowdReady && supported) {
      $('audio-status').textContent='実況音声を有効にしました。観客音はブラウザの音声設定を確認してください。';
    } else if(!supported && crowdReady) {
      $('audio-status').textContent='観客音を有効にしました。実況には端末の日本語読み上げ機能が必要です。';
    }
  },
});


function updateUI() {
  $('period').textContent = match.ended ? 'FT' : match.quarter > 4 ? 'OT' : 'Q' + match.quarter;
  $('match-time').textContent = formatClock(Math.max(0, Math.ceil(match.clock)));
  $('shot-clock').textContent = match.freeThrows ? 'FT' : String(Math.ceil(match.shotClock)).padStart(2,'0');
  $('shot-clock').classList.toggle('urgent', match.shotClock <= 5);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? 'home' : 'away';
    $(side + '-score').textContent = match.score[i];
    $(side + '-fg').textContent = match.makes[i] + '/' + match.shots[i];
    $(side + '-rebounds').textContent = match.rebounds[i];
    $(side + '-blocks').textContent = match.blocks[i];
    $(side + '-turnovers').textContent = match.turnovers[i];
    $(side + '-fouls').textContent = match.teamFouls[i];
    $(side + '-ft').textContent = match.ftMakes[i] + '/' + match.ftAttempts[i];
  }
  const total = match.possessionTime[0] + match.possessionTime[1];
  const pct = total > 0 ? Math.round(100 * match.possessionTime[0] / total) : 50;
  $('home-possession').textContent = pct + '%';
  $('away-possession').textContent = 100 - pct + '%';
  $('possession-fill').style.width = pct + '%';
  const p = match.freeThrows ? match.players[match.freeThrows.shooter] : match.owner;
  document.querySelector('.mini-label').textContent = match.freeThrows ? 'AT THE LINE' : 'ON THE BALL';
  $('player-card').hidden = !p || !!highlights.running;
  if (p) {
    $('player-number').textContent = p.number;
    $('player-number').style.background = '#' + squads[p.team].color.toString(16).padStart(6,'0');
    $('player-number').style.color = '#' + squads[p.team].trim.toString(16).padStart(6,'0');
    $('player-name').textContent = playerDisplayName(squads[p.team],p);
    $('player-team').textContent = squads[p.team].name + ' · ' + Math.round(p.height * 100) + ' cm';
  }
  if (match.ended && !highlights.running) $('live-label').textContent = 'FINAL SCORE';
}
const map = $('minimap');
const ctx = map.getContext('2d');
function drawMap() {
  ctx.clearRect(0,0,map.width,map.height);
  ctx.strokeStyle = 'rgba(255,239,210,.5)';
  ctx.lineWidth = 1;
  ctx.strokeRect(12,10,208,112);
  ctx.beginPath();ctx.moveTo(116,10);ctx.lineTo(116,122);ctx.stroke();
  ctx.beginPath();ctx.arc(116,66,15,0,Math.PI*2);ctx.stroke();
  for (const side of [-1,1]) {
    const x = 116 + side * 91;
    ctx.beginPath();ctx.arc(x,66,26,Math.PI*.5,Math.PI*1.5,side < 0);ctx.stroke();
  }
  const view = displayMatch;
  for (const p of view.players) {
    ctx.fillStyle = '#' + squads[p.team].color.toString(16).padStart(6,'0');
    ctx.beginPath();ctx.arc(116 + p.x / COURT.length * 208,66 + p.z / COURT.width * 112,3.8,0,Math.PI*2);ctx.fill();
    if (p === view.owner) {
      ctx.strokeStyle = '#fff';
      ctx.beginPath();ctx.arc(116+p.x/COURT.length*208,66+p.z/COURT.width*112,6.3,0,Math.PI*2);ctx.stroke();
    }
  }
  ctx.fillStyle='#fff3d2';
  ctx.beginPath();ctx.arc(116+view.ball.x/COURT.length*208,66+view.ball.z/COURT.width*112,2.1,0,Math.PI*2);ctx.fill();
}
try {
  scene = new ArenaScene($('viewport'), match, squads);
  mountGpuPicker(scene);
  $('loading').remove();
} catch (error) {
  $('loading').textContent = '3D表示を開始できませんでした。WebGL対応ブラウザで開いてください。';
  console.error(error);
}
function animate(now) {
  const dt = Math.min(Math.max(0,(now - last) / 1000), .07);
  last = now;
  // While a play is shown again, the live game waits at its dead ball.
  if (playing && !match.ended && !highlights.running) {
    const gameSeconds = dt * speed * 1.3;
    const steps = Math.ceil(gameSeconds / .06);
    for (let i = 0; i < steps && !highlights.running; i++) {
      match.update(gameSeconds / steps);
      highlights.capture(gameSeconds / steps, match);
      highlights.startInstant(match);
    }
  } else if (playing && match.ended && !highlights.running && !highlights.finished) {
    // The winners celebrate, then the best plays of the night.
    match.updateAftermath(dt * 1.15);
    if ((match.after?.t ?? 0) > 11) {
      if (highlights.startDigest()) $('live-label').textContent = 'HIGHLIGHTS';
      else highlights.finished = true;
    }
  }
  displayMatch = match;
  if (highlights.running) {
    displayMatch = highlights.update(playing ? dt : 0, match) ?? match;
    const r = displayMatch.replay;
    showBadge(!r ? '' : r.instant ? `REPLAY ${r.cut + 1} / ${r.total} · 別角度　スキップ ▸` : `TOP PLAYS ${r.index + 1} / ${r.clips}　次へ ▸`);
    if (highlights.finished) { setPlaying(false); $('live-label').textContent = 'FINAL SCORE'; }
  } else if (match.ended && playing && highlights.finished) setPlaying(false);
  if(playing){booth.update(dt);arenaAudio.update(dt,match,'basketball');}
  scene?.update(dt, playing && !match.ended ? dt * speed * 1.3 * (displayMatch.replay ? .4 : 1) : 0, displayMatch);
  $('viewport').classList.toggle('on-air', !!scene?.onAir);
  $('viewport').classList.toggle('replaying', !!displayMatch.replay);
  statsElapsed += dt;
  if (statsElapsed >= .1) {
    statsElapsed = 0;
    updateUI();
    drawMap();
  }
  requestAnimationFrame(animate);
}
updateSquadLabels();
updateUI();
drawMap();
requestAnimationFrame(animate);
window.courtside = {snapshot: () => match.snapshot()};
