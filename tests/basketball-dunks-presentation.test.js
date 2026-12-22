import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {BasketballMatch,SQUADS,COURT} from '../basketball/simulation.js';
import {defenseAnimationState} from '../basketball/defensive-motion.js';
import {shadowAppearance} from '../basketball/shadows.js';
import {createBasketballCommentary,commentaryVariants} from '../basketball/commentary.js';
import {ArenaAudio} from '../basketball/audio.js';

const d=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);

test('defenders run with free arms; nearby contests still raise hands',()=>{
  const match=new BasketballMatch(()=>{},()=>.5);
  const guard=match.players[5];
  guard.vx=3;guard.vz=0;guard.speed=3;
  const pose={role:'contain',arms:[{shoulderX:-2},{shoulderX:-2}]};
  assert.equal(defenseAnimationState(match,guard,pose).guard,null);
  assert.equal(defenseAnimationState(match,guard,pose).runFacing,true);
  guard.speed=.5;guard.vx=.5;
  assert.equal(defenseAnimationState(match,guard,pose).guard,pose);
  guard.speed=2.5;guard.vx=2.5;guard.jump={type:'contest',elapsed:.12,duration:.6};
  assert.equal(defenseAnimationState(match,guard,{role:'contest'}).guard.role,'contest');
});

test('a defender stays squared up for sideways slides and turns to chase forward',()=>{
  const match=new BasketballMatch(()=>{},()=>.5);
  const player=match.players[5];
  const pose={role:'contain',faceAngle:Math.PI/2};
  for(const direction of [-1,1]){
    Object.assign(player,{vx:0,vz:direction*2.1,speed:2.1});
    assert.equal(defenseAnimationState(match,player,pose).guard,pose);
  }
  player.jump={type:'rebound',elapsed:.2,duration:.6};
  assert.equal(defenseAnimationState(match,player,pose).guard,null);
  Object.assign(player,{vx:2.1,vz:0,jump:null});
  assert.equal(defenseAnimationState(match,player,pose).runFacing,true);
});

test('passes and shots face their receiver or rim and stay oriented during gather',()=>{
  const match=new BasketballMatch(()=>{},()=>.5);
  const sender=match.owner;
  match.pass();
  let receiver=match.players[match.flight.to];
  let expected=Math.atan2(receiver.x-sender.x,receiver.z-sender.z);
  assert.ok(Math.abs(sender.heading-expected)<1e-8);
  match.movePlayers(.04);
  assert.ok(Math.abs(sender.heading-expected)<1e-8);
  match.updateFlight(match.flight.duration);
  const shooter=match.owner;
  match.shoot();
  const hoop=match.basket(shooter.team);
  expected=Math.atan2(hoop.x-shooter.x,hoop.z-shooter.z);
  assert.ok(Math.abs(shooter.heading-expected)<1e-8);
  match.movePlayers(.03);
  assert.ok(Math.abs(shooter.heading-expected)<1e-8);
});

test('a tall player beneath the basket can finish with an airborne dunk',()=>{
  const events=[];
  const match=new BasketballMatch((type,details)=>events.push({type,details}),()=>.05);
  const shooter=match.players[3];
  match.owner=shooter;
  shooter.x=match.basket(0).x-1.10;
  shooter.z=0;
  match.ball={x:shooter.x,y:1.16,z:0};
  match.shoot();
  assert.equal(match.flight.dunk,true);
  assert.equal(shooter.jump.type,'dunk');
  assert.equal(match.flight.points,2);
  match.updateFlight(match.flight.duration);
  assert.equal(match.score[0],2);
  assert.ok(events.some(e=>e.type==='dunk'));
  assert.ok(events.some(e=>e.type==='score'&&e.details.dunk));
  assert.ok(match.scoredInbound);
});

test('scored ball actually falls to the floor before the defender picks it up',()=>{
  const match=new BasketballMatch(()=>{},()=>0);
  match.shoot();
  match.updateFlight(match.flight.duration);
  const ring={...match.ball};
  assert.ok(Math.abs(ring.y-COURT.rimHeight)<.02);
  let minHeight=Infinity,sawRun=false,sawPickup=false;
  let last={...match.ball},maxStep=0;
  for(let i=0;i<80&&match.scoredInbound;i++){
    const phase=match.scoredInbound.phase;
    sawRun ||= phase==='approach';
    sawPickup ||= phase==='pickup';
    match.update(.075);
    minHeight=Math.min(minHeight,match.ball.y);
    maxStep=Math.max(maxStep,d(last,match.ball));
    last={...match.ball};
  }
  assert.ok(minHeight<.15);
  assert.ok(sawRun&&sawPickup);
  assert.equal(match.scoredInbound,null);
  assert.equal(match.possession,1);
  assert.ok(maxStep<.6, 'discontinuity '+maxStep);
});

test('every foul sequence produces exactly one animated free throw',()=>{
  const events=[];
  const match=new BasketballMatch((type,data)=>events.push({type,data}),()=>0);
  match.beginFreeThrows(0,3);
  assert.equal(match.freeThrows.total,1);
  for(let i=0;i<300 && match.freeThrows;i++)match.updateFreeThrows(.05);
  assert.equal(match.ftAttempts[0],1);
  assert.equal(events.filter(e=>e.type==='freeThrowAttempt').length,1);
  assert.equal(match.freeThrows,null);
});

test('ball and player shadows soften and spread as height increases',()=>{
  const low=shadowAppearance(.12,.5),high=shadowAppearance(3.2,.5);
  assert.ok(low.opacity>high.opacity);
  assert.ok(high.radius>low.radius);
  assert.ok(low.opacity<=.32&&high.opacity>=.055);
  const scene=readFileSync(new URL('../basketball/scene.js',import.meta.url),'utf8');
  assert.match(scene,/this\.ballShadow\.position\.set\(b\.x/);
  assert.match(scene,/this\.shadows\[p\.id\]/);
  const athlete=readFileSync(new URL('../basketball/athlete.js',import.meta.url),'utf8');
  assert.match(athlete,/number\.rotation\.y=Math\.PI/);
  assert.match(athlete,/\.scale\.set\(1\.12,1,\.84\)/);
});

test('basketball commentary varies on repeated events with real-world-style fictional rosters',()=>{
  const match=new BasketballMatch(()=>{},()=>.5);
  const speak=createBasketballCommentary(()=>0);
  const lines=new Set();
  for(let i=0;i<12;i++)lines.add(speak('score',{team:0,player:0,points:2},match,SQUADS));
  assert.ok(lines.size>=2);
  assert.ok(commentaryVariants.pass.length>=6);
  assert.ok(commentaryVariants.shot.length>=6);
  assert.ok(commentaryVariants.dunk.length>=4);
  for(const team of SQUADS){
    assert.ok(team.name.split(' ').length>=3);
    assert.equal(team.names.length,5);
    assert.ok(team.names.every(name=>name.includes(' ')));
  }
});

test('soccer requests Japanese male voice and 1.5x faster speed',()=>{
  const source=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
  assert.match(source,/speechRate=2\.14/);
  assert.match(source,/voicePreference='male'/);
  let utterance;
  class Utterance {constructor(text){this.text=text;utterance=this;}}
  let spoken=null;
  const voices=[{lang:'ja-JP',name:'Kyoko'},{lang:'ja-JP',name:'Takumi Male'}];
  const env={
    SpeechSynthesisUtterance:Utterance,
    speechSynthesis:{getVoices(){return voices},speak(v){spoken=v},cancel(){},resume(){}}
  };
  const audio=new ArenaAudio(env);
  audio.speechRate=2.14;audio.voicePreference='male';
  audio.setCommentary(true);
  assert.equal(audio.speak('ゴールです',true),true);
  assert.equal(spoken.voice,voices[1]);
  assert.equal(spoken.rate,2.14);
});

test('large basketball score flash uses centered score typography',()=>{
  const html=readFileSync(new URL('../basketball/index.html',import.meta.url),'utf8');
  const script=readFileSync(new URL('../basketball/main.js',import.meta.url),'utf8');
  const style=readFileSync(new URL('../basketball/style.css',import.meta.url),'utf8');
  assert.match(html,/id="event-big-score"/);
  assert.match(script,/toast\.classList\.toggle\('score-event'/);
  assert.match(style,/\.event-toast\.score-event/);
});

test('play-by-play and analyst use two different male voices',()=>{
  const voices=[{lang:'ja-JP',name:'Kyoko'},{lang:'ja-JP',name:'Takumi Male'},{lang:'ja-JP',name:'Ichiro Male'}];
  class U{constructor(text){this.text=text}}
  const spoken=[];
  const audio=new ArenaAudio({SpeechSynthesisUtterance:U,speechSynthesis:{getVoices(){return voices},speak(v){spoken.push(v)},cancel(){},resume(){}}});
  audio.setCommentary(true);audio.speechRate=2.14;audio.voicePreference='male';
  assert.equal(audio.speak('実況です',true),true);
  assert.equal(audio.speak('解説です',true,'analysis'),true);
  assert.equal(spoken[0].voice,voices[1]);assert.equal(spoken[0].pitch,.88);
  assert.equal(spoken[1].voice,voices[2]);assert.equal(spoken[1].pitch,.74);
  assert.ok(spoken[1].rate<spoken[0].rate);
});

test('basketball analyst adds meaning and player background',()=>{
  const describe=createBasketballCommentary(()=>0);
  const match={players:[{team:0,slot:4,height:2.05,number:34}],score:[20,18]};
  const teams=[{name:'TOKYO BAY HAWKS',namesJa:['田中 健（タナカ・ケン）'],names:['Ken Tanaka']}];
  const line=describe.analysis('score',{player:0,team:0,points:2},match,teams);
  assert.match(line,/センター/);assert.match(line,/205センチ/);assert.doesNotMatch(line,/[{}]/);
});

test('arena calls use local surnames, score swings and the live shot clock',()=>{
  const describe=createBasketballCommentary(()=>0);
  for(const [team,surname] of [[0,'高村'],[1,'井上'],[2,'パク'],[3,'ヘンダーソン']]){
    const match={players:[{team,slot:0}],score:[0,0],shotClock:3.1};
    const fresh=createBasketballCommentary(()=>0);
    const line=fresh('shot',{team,player:0},match,SQUADS);
    assert.ok(line.includes('4秒') && line.includes(surname),line);
  }
  const match={players:[{team:0,slot:0}],score:[69,68],clock:18,quarter:4};
  assert.match(describe('score',{team:0,player:0,points:3},match,SQUADS),/逆転/);
  assert.match(describe.analysis('score',{team:0,player:0,points:3},match,SQUADS),/残り18秒で1点差/);
  for(let i=0;i<3;i++)assert.ok(describe.analysis('freeThrowMade',{player:0,team:0},match,SQUADS));
});

test('decisive calls lift the voice while a free throw slows the delivery',()=>{
  const heard=[];
  const env={SpeechSynthesisUtterance:class {},speechSynthesis:{
    getVoices:()=>[],speak:u=>heard.push(u),cancel(){},resume(){},
  }};
  const audio=new ArenaAudio(env);
  audio.setCommentary(true);
  for(const moment of ['pass','goalLead','score','freeThrowAttempt']){
    assert.ok(audio.speak('実況',true,'play',moment));
  }
  const [neutral,soccer,basket,quiet]=heard.slice(-4);
  for(const call of [soccer,basket]){
    assert.ok(call.pitch>neutral.pitch);
    assert.ok(call.rate>neutral.rate);
  }
  assert.ok(quiet.pitch<neutral.pitch && quiet.rate<neutral.rate);
});
