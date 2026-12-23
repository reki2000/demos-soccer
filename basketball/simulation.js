import { clamp, damp, arcPoint, mixPoint } from '../src/math.js';
import { updateMovement, resetIntent, chooseReceiver, laneClearance, setShape, steer } from './tactics.js';

import { COURT } from './court.js';
import {startJump,advanceJumps,jumpHeight,airTime,startFall,gesture,startAct,advanceActions,startGlide} from './athletic-motion.js';
import {dribblePoint,dribblePeriod,releasePoint,receivePoint,holdPoint,setPoint,gatherPoint,bouncePoint,crossoverPoint,
  worldToLocal,dropBall,bounceBall,blend,controllingHand,
  PASS_GATHER,PASS_CATCH,SHOT_LOAD,SHOT_GATHER,passFlightDuration} from './ball-motion.js';
import {lobTarget,throwLob,timeLobJump,finishLob,stepBack,callCharge,wantsTimeout,beginTimeout,beginSubstitution,
  updateDeadBall,showForInbound,planBump,updateBump,updateAftermath} from './plays.js';
export { COURT } from './court.js';
// Use the same sample to decide the result and where on the rim the ball hits.
function shotTarget(origin, hoop, sample, probability) {
  if (sample < probability) return {x:hoop.x,y:COURT.rimHeight,z:0};
  const approach = Math.atan2(origin.z, origin.x-hoop.x);
  const angle = approach + ((sample-probability)/(1-probability)-.5)*Math.PI*1.5;
  return {x:hoop.x+.234*Math.cos(angle),y:COURT.rimHeight+.119,z:.234*Math.sin(angle)};
}

export const SQUADS = [
  { id: 'tokyo', name: 'TOKYO BAY HAWKS', code: 'TKY', color: 0x85d6ed, trim: 0x172c43, city: 'TOKYO', pattern: 'waves', accent: 0x4aa6cc,
    bench: [['Haruto Kitagawa', '北川 陽斗'], ['Sota Iwasaki', '岩崎 颯太'], ['Ren Kurokawa', '黒川 蓮']], names: ['Shota Takamura', 'Ryosuke Fujii', 'Kenta Mizuno', 'Yuki Morishita', 'Daichi Nagasawa'],
    namesJa: ['高村 翔太', '藤井 涼介', '水野 健太', '森下 優樹', '長澤 大地'] },
  { id: 'osaka', name: 'OSAKA CENTRAL BULLS', code: 'OSK', color: 0xefb969, trim: 0x4d2c22, city: 'OSAKA', pattern: 'pinstripes', accent: 0x8a4a2a,
    bench: [['Kaito Hamada', '浜田 海斗'], ['Yamato Okuno', '奥野 大和'], ['Riku Tsutsumi', '堤 陸']], names: ['Takuma Inoue', 'Keisuke Nishida', 'Masato Fujimoto', 'Hiroki Uemura', 'Naoya Ishibashi'],
    namesJa: ['井上 拓真', '西田 圭介', '藤本 正人', '上村 裕樹', '石橋 直也'] },
  { id: 'seoul', name: 'SEOUL RIVER LIONS', code: 'SEL', color: 0xeaa8ab, trim: 0x522d44, city: 'SEOUL', pattern: 'sides', accent: 0x9c3f5f,
    bench: [['Hyun-woo Jung', 'チョン・ヒョヌ'], ['Tae-yang Shin', 'シン・テヤン'], ['Joon-ho Han', 'ハン・ジュノ']], names: ['Min-jun Park', 'Jae-hyun Kim', 'Ji-hoon Lee', 'Seung-woo Choi', 'Do-yun Kang'],
    namesJa: ['パク・ミンジュン', 'キム・ジェヒョン', 'イ・ジフン', 'チェ・スンウ', 'カン・ドユン'] },
  { id: 'sydney', name: 'SYDNEY HARBOUR COMETS', code: 'SYD', color: 0xa6ddaf, trim: 0x244c3c, city: 'SYDNEY', pattern: 'band', accent: 0x3f8f63, accent2: 0xd8f0c8,
    bench: [['Lucas Bennett', 'ルーカス・ベネット'], ['Cooper Walsh', 'クーパー・ウォルシュ'], ['Harry Doyle', 'ハリー・ドイル']], names: ['Liam Henderson', 'Oliver Mitchell', 'Ethan McKenzie', 'Jack Thompson', 'Noah Campbell'],
    namesJa: ['リアム・ヘンダーソン', 'オリバー・ミッチェル', 'イーサン・マッケンジー', 'ジャック・トンプソン', 'ノア・キャンベル'] },
];
// Name with its Japanese annotation (kanji/kana) alongside the Roman form.
export function playerNames(squad, player) {
  const sub = player?.bench == null ? null : squad?.bench?.[(player.bench + player.slot) % squad.bench.length];
  return sub ?? [squad?.names?.[player?.slot] ?? '', squad?.namesJa?.[player?.slot]];
}
export function playerDisplayName(squad, who) {
  if (!squad) return '';
  const [roman, ja] = playerNames(squad, typeof who === 'object' ? who : {slot: who});
  return ja ? `${ja} / ${roman}` : roman;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// Sorts candidates by XZ distance to a point (stable: ties keep array order).
const byDistance = (players, point) => players.sort((a, b) => dist(a, point) - dist(b, point));
const FT_ARC = 1.35;
const FT_FLIGHT_SECONDS = Math.sqrt(8 * FT_ARC / 9.8);
const FT_STEP = .05;
// Ritual at the line, counted down to the release.
const FT_BOUNCES = 1.9, FT_RAISE = .75;
const FEINTS = ['cross', 'legs', 'behind', 'hesi', 'spin', 'cross'];
const SCORER = {dunk: ['flex', 'fists', 'pound'], three: ['three', 'archer', 'three', 'ice', 'airplane'], two: ['fists', 'pound', 'point']};
const TEAMMATE = ['clap', 'fists', 'cheer', 'point'], BEATEN = ['headDown', 'handsOnHips', 'handsOnHead', null];

export class BasketballMatch {
  constructor(onEvent = () => {}, random = Math.random) {
    this.onEvent = onEvent;
    this.random = random;
    this.settings = { style: 'balanced' };
    this.reset();
  }
  direction(team) { return (team === 0 ? 1 : -1) * (this.quarter > 2 ? -1 : 1); }
  basket(team) { return {x: this.direction(team) * COURT.basketX, z: 0}; }
  reset() {
    this.quarter = 1;
    this.clock = 600;
    this.shotClock = 24;
    this.score = [0, 0];
    this.shots = [0, 0];
    this.makes = [0, 0];
    this.threes = [0, 0];
    this.passes = [0, 0];
    this.rebounds = [0, 0];
    this.steals = [0, 0];
    this.blocks = [0, 0];
    this.points = Array(10).fill(0);
    this.timeouts = [3, 3];
    this.lastTimeout = -99;
    this.run = {team: 0, points: 0};
    this.moment = this.bump = this.after = null;
    this.bigShots = 0;
    this.turnovers = [0, 0];
    this.teamFouls = [0, 0];
    this.playerFouls = Array(10).fill(0);
    this.ftAttempts = [0, 0];
    this.ftMakes = [0, 0];
    this.freeThrows = null;
    this.possessionTime = [0, 0];
    this.possession = 0;
    this.elapsed = 0;
    this.possessionAge = 0;
    this.pause = 0;
    this.ballReturn = null;
    this.scoredInbound=null;
    this.ended = false;
    this.flight = null;
    this.owner = null;
    this.players = Array.from({length: 10}, (_, id) => {
      const team = Math.floor(id / 5), slot = id % 5;
      return {id, team, slot, number: [7, 11, 23, 34, 55][slot],
        x: 0, z: 0, vx: 0, vz: 0, speed: 0, heading: 0, phase: id * .7,
        action: 'idle', actionTime: 0, shootHand: id % 7 === 3 ? -1 : 1, height: [1.89, 1.94, 1.97, 2.05, 2.11][slot]};
    });
    this.startPossession(0, true);
  }
  emit(type, details = {}) { this.onEvent(type, {...details, score: [...this.score], quarter: this.quarter}); }
  startPossession(team, resetPositions = false) {
    this.possession = team;
    this.owner = this.players[team * 5];
    this.shotClock = 24;
    this.possessionAge = 0;
    this.decision = 1.7;
    this.flight = null;
    this.ballControl = {mode:'dribble',hand:1,phase:0,cooldown:.8};
    this.ball = dribblePoint(this.owner,1,0);
    if (resetPositions) {
      for (const p of this.players) {
        const sign = this.direction(p.team);
        p.x = -sign * (8.4 - (p.slot > 2 ? 1.2 : 0));
        p.z = [0, -3.7, 3.7, -1.8, 1.8][p.slot];
        p.vx = p.vz = p.speed = 0;
        p.heading = this.direction(p.team)>0 ? Math.PI/2 : -Math.PI/2;
        p.action = 'idle';
        p.fall = p.jump = p.glide = p.act = p.emote = p.knock = null;
        p.landing = p.low = p.push = p.lift = 0;
        p.bump = p.roam = p.cheerIn = null;
        p.sure = p.pumped = false;
      }
    }
    resetIntent(this);
    this.syncHeldBall();
  }
  syncHeldBall(dt=0) {
    if (!this.owner) return;
    const control=this.ballControl;
    const owner=this.owner;
    // Crouch over the dribble under pressure, push it ahead in the open.
    const gap=dist(owner,this.nearestDefender(owner));
    const pressure=owner.feint ? 1 : clamp((3-gap)/1.7,0,1);
    const ease=damp(dt,5);
    for(const p of this.players) {
      const low=p===owner ? .16+.72*pressure : 0;
      const push=p===owner ? clamp(((p.speed||0)-1.5)/1.1,0,1)*(1-.7*pressure) : 0;
      p.low=(p.low||0)+(low-(p.low||0))*ease;
      p.push=(p.push||0)+(push-(p.push||0))*ease;
    }
    if(control?.mode==='secure') {
      control.elapsed+=dt;
      const {elapsed,duration}=control;
      const down=dribblePoint(owner,control.hand,0);
      if(duration<.6) this.ball=mixPoint(control.from,down,blend(Math.min(1,elapsed/duration)));
      else {
        // Pull a rebound or a loose ball in to the chest before dribbling.
        const hold=holdPoint(owner);
        hold.y+=jumpHeight(owner);
        this.ball=mixPoint(mixPoint(control.from,hold,blend(elapsed/.34)),down,blend((elapsed-duration+.24)/.24));
      }
      if(elapsed<duration)return;
      control.mode='dribble';
      control.phase=0;
      control.cooldown=.55;
    }
    if(control?.mode==='pump') {
      // Show the shot up to the eyes, then bring it back down.
      control.elapsed+=dt;
      const u=control.elapsed/control.duration;
      const lift=blend(u/.45)*(1-blend((u-.6)/.4));
      this.ball=mixPoint(mixPoint(control.from,holdPoint(owner),blend(u/.22)),setPoint(owner),lift);
      if(u<1)return;
      this.ballControl={mode:'secure',from:{...this.ball},hand:control.hand,phase:0,elapsed:0,duration:.18};
      return;
    }
    if(control?.mode!=='dribble') {
      this.ballControl={mode:'dribble',hand:1,phase:0,cooldown:.75};
    }
    const c=this.ballControl;
    if(c.sweep) {
      c.sweep.t+=dt;
      this.ball=crossoverPoint(owner,c.sweep);
      if(c.sweep.t>=c.sweep.duration) {c.sweep=null;c.phase=0;}
      owner.action='dribble';
      return;
    }
    const old=c.phase;
    c.phase=(c.phase+dt/dribblePeriod(owner))%1;
    c.cooldown-=dt;
    // Switch only when the ball is near the floor at the centre of the body.
    // Both left- and right-hand trajectories meet there.
    if(dt>0 && old < .5 && c.phase >= .5 && c.cooldown<=0) {
      const preferred=controllingHand(this,this.owner);
      if(preferred!==c.hand || this.random()<.3) {
        c.hand=-c.hand;
        c.cooldown=.8+this.random()*.8;
      }
    }
    this.ball=dribblePoint(this.owner,c.hand,c.phase);
    this.owner.action='dribble';
  }
  collectBall(player,from=this.ball,duration=.20) {
    this.owner=player;
    player.act=player.act?.name==='rebound' ? player.act : null;
    player.emote=null;
    const hand=controllingHand(this,player);
    this.ballControl={mode:'secure',from:{...from},hand,phase:0,elapsed:0,duration};
    this.ball={...from};
  }
  // Dead ball: it bounces loose, the nearest player of `team` walks over to
  // pick it up and everybody else finds a position on foot.
  startRestart(kind,team,{velocity={},exclude=-1,picker,seconds=0,reset=false}={}) {
    const from={...this.ball};
    const near=picker ?? this.closestOf(team,from,exclude);
    const state={kind,team,picker:near.id,phase:'fall',time:0,from,seconds,
      loose:dropBall(from,velocity.x,velocity.y,velocity.z)};
    this.pause=1;
    this.flight=null;
    this.owner=null;
    this.nextTeam=team;
    for(const p of this.players){p.feint=null;p.roam=null;p.sure=false;}
    setShape(this,team,{walk:kind==='foul',reset});
    beginSubstitution(this,state);
    if(kind==='out'){near.roam=1.8;state.loose.wide=true;}
    return state;
  }
  // The ball drops *through* the net, bounces on the floor and is
  // collected by the receiving team before its next possession starts.
  startScoredInbound(team) {
    this.scoredInbound=this.startRestart('score',team,{velocity:{x:this.direction(1-team)*.25,y:-.6,z:0},seconds:this.moment?.big && this.moment.t<.1 ? 3.6 : 0});
    if(wantsTimeout(this,team))beginTimeout(this,this.scoredInbound,team);
    this.ballReturn=null;
    this.ballControl={mode:'scoredInbound',phase:'fall'};
  }
  prepareInbound(team,kind,options) {
    this.scoredInbound=null;
    this.ballReturn=this.startRestart(kind,team,options);
    this.ballControl={mode:'inbound'};
  }
  updateRestart(state,dt) {
    const player=this.players[state.picker];
    state.time+=dt;
    updateDeadBall(this,state);
    if(state.phase==='fall'||state.phase==='approach') {
      this.ball=bounceBall(state.loose,dt);
      // Come to the ball, not onto it.
      const gap=dist(player,this.ball), stop=Math.max(0,1-.34/Math.max(gap,.01));
      player.targetX=player.x+(this.ball.x-player.x)*stop;
      player.targetZ=player.z+(this.ball.z-player.z)*stop;
      const reachable=gap<.62&&this.ball.y<1.5&&!player.fall&&!player.jump;
      if(state.phase==='approach'&&(reachable||state.time>9)) {
        state.phase='pickup';
        state.lifted=0;
        state.grab={...this.ball};
        player.action='catch';
        player.actionTime=.45;
      } else if(state.loose.landed)state.phase='approach';
    } else {
      state.lifted+=dt;
      this.ball=mixPoint(state.grab,holdPoint(player),blend(state.lifted/.42));
      if(state.phase==='pickup') {
        player.targetX=player.x;player.targetZ=player.z;
        if(state.lifted>=.42){state.phase='held';state.heldAt=state.time;}
      }
    }
    if(this.ballControl)this.ballControl.phase=state.phase;
    steer(this,dt,state.kind==='foul' ? 1.7 : 3.3);
    if(state.phase!=='held')return;
    const patience=Math.max(9,state.seconds+3);
    const waiting=state.time<patience && (state.time<state.seconds-1.2 || this.players.some(p=>p.fall));
    if(waiting)return;
    // After a basket or a ball out of play it is thrown in from behind the line.
    let mate=null;
    if(state.kind==='score'||state.kind==='out') {
      state.line??=state.kind==='score' ? {x:-this.direction(state.team)*14.45,z:clamp(player.z+(player.z<0?-1:1)*1.1,-3.2,3.2)}
        : {x:Math.abs(player.x)>13.6?player.x:clamp(player.x,-13,13),z:Math.abs(player.x)>13.6?player.z:(player.z<0?-1:1)*7.75};
      state.lineAt??=state.time;
      player.roam=1.8;
      player.targetX=state.line.x;player.targetZ=state.line.z;
      mate=showForInbound(this,state,state.line);
      state.mate=mate?.id;
      const ready=dist(player,state.line)<.4 && dist(player,mate)<8.5;
      if(!ready && state.time-state.lineAt<4.5)return;
    }
    if(state.time<state.seconds && state.time<patience)return;
    const held={...this.ball}, clock=this.shotClock;
    this.scoredInbound=this.ballReturn=null;
    this.startPossession(state.team);
    if(state.kind==='foul'||state.kind==='out')this.shotClock=clock;
    this.pause=0;
    for(const p of this.players)p.roam=null;
    this.collectBall(player,held,.22);
    this.emit('inbound',{team:state.team,player:player.id,
      afterScore:state.kind==='score',afterFoul:state.kind==='foul'});
    if(mate)this.pass(mate);
  }
  nearestDefender(player) {
    return this.closestOf(1 - player.team, player);
  }
  movePlayers(dt) {
    updateMovement(this, dt);
  }
  // Eyes first: the dribble goes on while the passer finds his man.
  lookToPass(from) {
    const finisher = lobTarget(this, from), lob = !!finisher && this.random() < .22;
    const to = lob ? finisher : chooseReceiver(this, from);
    this.passing = { from: from.id, to: to.id, lob, time: dist(from, this.nearestDefender(from)) < 1.3 ? .18 : .36 };
  }
  pass(target = null) {
    if (!this.owner || this.flight) return;
    const from = this.owner;
    this.passing = null;
    const finisher = target ? null : lobTarget(this, from);
    if (finisher && this.random() < .22) { throwLob(this, from, finisher); return; }
    const recipient = target ?? chooseReceiver(this, from);
    const range=dist(from,recipient);
    const duration=PASS_GATHER+passFlightDuration(range)+PASS_CATCH;
    from.heading=Math.atan2(recipient.x-from.x,recipient.z-from.z);
    from.throwHeading=from.heading;
    from.throwTime=PASS_GATHER+.3;
    const across=(from.x-recipient.x)*Math.cos(recipient.heading)-(from.z-recipient.z)*Math.sin(recipient.heading);
    const hand=Math.sign(across)||1;
    // Over the top to the far side, off the floor past a defender's hands.
    const style=range>8 ? 'overhead' : range>2.2 && range<7 && laneClearance(this,from,recipient)<1.1 ? 'bounce' : 'pass';
    this.flight={kind:'pass',style,team:from.team,from:from.id,to:recipient.id,
      hand,start:{...this.ball},local:worldToLocal(from,this.ball),release:releasePoint(from,style),
      end:receivePoint(recipient,hand),t:0,duration,stage:'gather'};
    startAct(from,'pass',PASS_GATHER+.42,{style,gather:PASS_GATHER,still:PASS_GATHER+.12});
    recipient.emote=null;
    from.action='pass';from.actionTime=duration;
    recipient.action='catch';recipient.actionTime=duration;
    this.owner=null;
    this.ballControl={mode:'pass',hand,from:from.id,to:recipient.id};
    this.emit('pass', {team: from.team, player: from.id, target: recipient.id});
  }
  shoot() {
    if (!this.owner || this.flight) return;
    const from = this.owner;
    from.feint = null;
    from.spin = 0;
    const hoop = this.basket(from.team);
    const distance = dist(from, hoop);
    const behindArc=(from.x-hoop.x)*this.direction(from.team)<0 && distance>COURT.threeRadius;
    const points=behindArc || Math.abs(from.z)>COURT.cornerZ ? 3 : 2;
    const defenderDistance=dist(from,this.nearestDefender(from));
    const isDunk=points===2&&distance<2.4&&Math.abs(from.z)<1.65&&
      (from.height>=1.95||defenderDistance>2)&&this.random()<(defenderDistance>2.2 ? .30 : .09);
    from.heading=Math.atan2(hoop.x-from.x,hoop.z-from.z);
    from.throwHeading=from.heading;
    const probability=isDunk?clamp(.93-(defenderDistance<1.5?.2:0),.52,.96):
      clamp((points===3?.43:.60)-Math.max(0,distance-3)*.018
        -(defenderDistance<1.6?.15:0),.15,.83);
    const defender = this.nearestDefender(from);
    const shootingFoul = defenderDistance < 1.65 && this.random() < .13
      && this.callFoul(defender.id, from.id, true, points);
    const sample=this.random();
    const style=isDunk ? 'dunk' : points===2&&distance<2.75 ? 'layup' : 'jumper';
    const hand=style==='layup' ? (this.ballControl?.hand ?? 1) : from.shootHand;
    // The unluckiest misses against a tight defender never reach the rim.
    const blocked=!isDunk&&!shootingFoul&&defenderDistance<1.55&&!defender.fall&&!defender.jump
      &&sample>=probability&&sample-probability<.17;
    const inbound=this.direction(from.team);
    // A dunk needs the rim at wrist height; everyone else jumps to shoot over.
    const reach=2.29*from.height/1.99;
    const jump=isDunk ? clamp(COURT.rimHeight+.30-reach,.6,1.22) : style==='layup' ? .60 : .46;
    const air=airTime(jump), load=isDunk||style==='layup' ? .24 : SHOT_LOAD;
    const gather=isDunk ? load+air*.5 : style==='layup' ? load+air*.42 : SHOT_GATHER;
    const arcHeight=isDunk ? 0 : style==='layup' ? .42 : clamp(.82+distance*.14,.9,2.9);
    const duration=gather+(isDunk ? .12 : Math.sqrt(8*arcHeight/9.8));
    const shotFlight={kind:'shot',style,dunk:isDunk,hand,gather,team:from.team,from:from.id,points,made:sample<probability,arcHeight,shootingFoul,
      start:{...this.ball},local:worldToLocal(from,this.ball),
      end:shotTarget(from,hoop,sample,probability),t:0,duration,stage:'gather'};
    if(isDunk)shotFlight.rim={x:hoop.x-inbound*.12,y:COURT.rimHeight+.16,z:clamp(from.z,-.1,.1)};
    shotFlight.release=this.shotRelease(shotFlight);
    this.flight=shotFlight;
    from.action='shoot';from.actionTime=duration;
    startJump(from,isDunk?'dunk':style==='layup'?'layup':'shot',jump,air,load);
    startAct(from,isDunk?'dunk':style==='layup'?'layup':'shot',load+air+.45,
      {style,hand,gather,load,air,still:style==='jumper' ? load+air : 0});
    from.throwTime=load+air+.1;
    if(style!=='jumper') {
      // Carry the drive through the air and finish beside or below the rim.
      const beside=isDunk ? 0 : (Math.sign(from.z)||hand)*.42;
      startGlide(from,{x:hoop.x-inbound*(isDunk ? .52 : .50),z:beside},isDunk ? gather : load+air);
    }
    from.knock=shootingFoul&&(style!=='jumper'||from.id%2===0) ? (style==='jumper' ? 'barge' : 'trip') : null;
    const defenders=byDistance(this.players.filter(p=>p.team!==from.team)
      .filter(p=>dist(p,from)<3.4),from);
    if(defenders.length)startJump(defenders[0],'contest',blocked ? .56 : .38,undefined,Math.max(.12,gather-.32));
    if(blocked){shotFlight.blocker=defender.id;startAct(defender,'block',gather+.55,{arm:null});}
    this.owner=null;
    this.ballControl={mode:'shot',from:from.id};
    this.shots[from.team]++;
    this.emit(isDunk?'dunk':'shot',{team:from.team,player:from.id,points,distance});
  }
  shotRelease(f) {
    const shooter=this.players[f.from];
    if(f.dunk)return {...f.rim};
    const point=releasePoint(shooter,f.style==='layup' ? 'layup' : 'shot',f.hand);
    point.y+=jumpHeight(shooter);
    return point;
  }
  updateFlight(dt) {
    const f = this.flight;
    f.t += dt / f.duration;
    const t=clamp(f.t,0,1);
    const elapsed=t*f.duration;
    // Track the actual jumping shooter's hands during gathering. Once the
    // ball has left the hands, freeze the release point for a stable arc.
    if(f.stage==='gather')f.release=f.kind==='shot' ? this.shotRelease(f) : releasePoint(this.players[f.from],f.style);
    if(f.kind==='rebound') {
      const [winner,rival]=[this.players[f.winner],this.players[f.rival]];
      if(!f.jumpTriggered && elapsed>=f.duration-.50) {
        f.jumpTriggered=true;
        if(f.high) {
          startJump(winner,'rebound',.50,undefined,.18);
          startAct(winner,'rebound',.95);
        }
        startJump(rival,'rebound',.34,undefined,.20);
        startAct(rival,'rebound',.8);
      }
      this.ball=f.high ? arcPoint(f.start,f.end,t,f.arc)
        : bouncePoint(f.start,f.end,t,f.bounceAt,f.arc,f.hop);
    } else {
      const gather=f.kind==='pass'?PASS_GATHER:f.gather;
      const catchTime=f.kind==='pass'&&f.style!=='lob'?PASS_CATCH:0;
      if(f.leap)timeLobJump(this,f,elapsed);
      const air=f.duration-gather-catchTime;
      if(elapsed<gather) {
        f.stage='gather';
        const via=f.oop ? {x:f.hand*.16,y:3.18,z:.05} : f.dunk ? {x:f.hand*.30,y:2.35,z:-.10} : f.style==='layup' ? {x:f.hand*.34,y:.95,z:.34}
          : f.kind==='shot' ? {x:.06,y:.95,z:.36} : {x:0,y:f.style==='overhead'||f.style==='lob'?1.9:1.2,z:.12};
        this.ball=gatherPoint(this.players[f.from],f.local,via,f.release,elapsed/gather);
      } else if(elapsed<gather+air) {
        f.stage='air';
        const u=(elapsed-gather)/air;
        if(f.kind==='pass'&&!f.leap)f.end=receivePoint(this.players[f.to],f.hand);
        this.ball=f.style==='bounce' ? bouncePoint(f.release,f.end,u,.62,.10,.22)
          : arcPoint(f.release,f.end,u,f.kind==='shot'?f.arcHeight:1.225*air*air);
        if(f.blocker!=null&&(u*dist(f.release,f.end)>.55||elapsed-gather>.2)){this.blockShot(f);return;}
      } else if(f.leap)this.ball={...f.end};
      else if(f.kind==='pass') {
        f.stage='catch';
        f.end=receivePoint(this.players[f.to],f.hand);
        this.ball=mixPoint(f.end,dribblePoint(this.players[f.to],f.hand,0),
          blend((elapsed-gather-air)/catchTime));
      } else {
        f.stage='air';
        this.ball={...f.end};
      }
    }
    if (f.t < 1) return;
    this.flight = null;
    if (f.leap) finishLob(this, f, shotTarget);
    else if (f.kind === 'pass') {
      const recipient = this.players[f.to];
      const closest = this.nearestDefender(recipient);
      if (dist(recipient, closest) < 1.3 && this.random() < .04) {
        this.steal(closest.team, closest.id);
      } else {
        this.owner=recipient;
        this.ballControl={mode:'dribble',hand:f.hand,phase:0,cooldown:.8};
        this.passes[f.team]++;
        this.decision=.65+this.random()*.75;
        resetIntent(this);
        this.ball=dribblePoint(recipient,f.hand,0);
      }
    } else if (f.kind === 'shot') {
      if (f.made) {
        this.score[f.team] += f.points;
        this.makes[f.team]++;
        if (f.points === 3) this.threes[f.team]++;
        this.ball = {...f.end};
        this.points[f.from] += f.points;
        const lead = this.score[f.team]-this.score[1-f.team];
        this.run = this.run.team===f.team ? {team:f.team,points:this.run.points+f.points} : {team:f.team,points:f.points};
        const clutch = this.quarter>=4 && this.clock<60 && Math.abs(lead)<=4;
        const big = !!f.dunk || f.shootingFoul || clutch || f.points===3 && this.bigShots++%3===0;
        this.moment = {kind:f.oop?'oop':f.dunk?'dunk':f.points===3?'three':'two',player:f.from,team:f.team,t:0,big,clutch};
        this.emit('score',{team:f.team,player:f.from,points:f.points,dunk:!!f.dunk,oop:!!f.oop,big,clutch,andOne:!!f.shootingFoul});
        this.owner=null;
        this.celebrate(f);
        if(big)planBump(this,this.players[f.from]);
        if(f.shootingFoul)this.beginFreeThrows(f.from);
        else this.startScoredInbound(1-f.team);
      } else {
        this.emit('miss', {team: f.team, player: f.from, points: f.points});
        if (f.shootingFoul) {
          this.beginFreeThrows(f.from);
          return;
        }
        this.startRebound(f.team,f.end,f.from);
      }
    } else {
      this.awardRebound(f.team,f.details,f);
    }
  }
  // Swatted away: into the open floor, or out of play.
  blockShot(f) {
    const blocker=this.players[f.blocker], shooter=this.players[f.from], ball={...this.ball};
    this.flight=null;
    this.blocks[blocker.team]++;
    this.moment={kind:'block',player:blocker.id,team:blocker.team,t:0,big:true};
    this.emit('block',{team:blocker.team,player:blocker.id,victim:shooter.id});
    blocker.cheerIn={in:.75,name:['fists','flex','pound'][blocker.id%3],seconds:1.6};
    gesture(shooter,'handsOnHead',1.3);
    this.ball=ball;
    if(this.random()<.3) {
      const away=Math.atan2(shooter.x-blocker.x,shooter.z-blocker.z), clock=this.shotClock;
      const side=ball.z<0?-1:1;
      this.possession=f.team;
      this.prepareInbound(f.team,'out',{seconds:3,velocity:{x:Math.sin(away)*1.5,y:1,z:side*(3.4+Math.abs(7.5-Math.abs(ball.z))*.45)}});
      this.shotClock=clock;
      this.emit('out',{team:f.team});
    } else this.startRebound(f.team,ball,f.from,{afterBlock:true});
  }
  // Ball and hands decide the mood: scorers celebrate on the way back.
  celebrate(f) {
    const pick=(list,id)=>list[(this.score[f.team]+id)%list.length];
    const scorer=this.players[f.from];
    if(f.dunk&&scorer.jump) {
      scorer.jump.hang=.45;
      scorer.jump.grip={x:this.basket(f.team).x-this.direction(f.team)*.234,y:COURT.rimHeight,z:0};
    }
    for(const p of this.players) {
      if(p===scorer)p.cheerIn={in:f.dunk ? .95 : .45,name:pick(f.dunk?SCORER.dunk:f.points===3?SCORER.three:SCORER.two,p.id),seconds:2.1};
      else if(p.team===f.team)p.cheerIn={in:.3+p.slot*.12,name:pick(TEAMMATE,p.id),seconds:1.3};
      else if(dist(p,scorer)<4)p.cheerIn={in:.5+p.slot*.1,name:pick(BEATEN,p.id),seconds:1.6};
    }
  }
  // Player of `team` nearest to `point` (stable sort keeps the lower id on ties).
  closestOf(team, point, exclude = -1) {
    const squad = this.players.filter(p => p.team === team && p.id !== exclude);
    const upright = squad.filter(p => !p.fall && !p.knock);
    return byDistance(upright.length ? upright : squad, point)[0];
  }
  // A missed shot goes to the defence 70% of the time. Its nearest player
  // times a jump to the ball, or chases it down after a bounce.
  startRebound(shootingTeam, from, shooterId, details) {
    const drift=(this.random()-.5)*1.4;
    const team=this.random() < .7 ? 1 - shootingTeam : shootingTeam;
    const winner=this.closestOf(team,from), rival=this.closestOf(1-team,from,winner.id===shooterId?-1:shooterId);
    const inbound=this.direction(shootingTeam);
    // Off the rim towards the court, never behind the backboard.
    const bearing=Math.atan2(winner.z-from.z+drift,Math.min(-.7,(winner.x-from.x)*inbound));
    const depth=clamp(dist(winner,from)-.2,1,3.2);
    const spot={x:clamp(from.x+Math.cos(bearing)*depth*inbound,-13.2,13.2),z:clamp(from.z+Math.sin(bearing)*depth,-6.4,6.4)};
    const travel=dist(winner,spot), high=travel<2.7&&!details?.afterBlock;
    const duration=high ? clamp(travel/2.7+.3,.85,1.3) : clamp(travel/2.9+.35,1.3,2.6);
    const fall=Math.min(duration*.68,1);
    const end={...spot,y:high ? 2.30*winner.height/1.99+.42 : .95};
    this.flight={kind:'rebound',team:shootingTeam,from:shooterId,start:{...from},end,t:0,duration,details,
      winner:winner.id,rival:rival.id,high,winnerTeam:team,
      arc:1.225*(high?duration:fall)**2*(high?1:.55),hop:1.225*(duration-fall)**2,bounceAt:fall/duration};
    // Stand a forearm short of the ball, on the side the player comes from.
    const back=Math.min(.32,travel)/Math.max(travel,.01);
    startGlide(winner,{x:spot.x+(winner.x-spot.x)*back,z:spot.z+(winner.z-spot.z)*back},duration-(high ? .32 : .05),
      winner.jump ? .2 : 0);
    rival.targetX=clamp(spot.x+(rival.x>spot.x ? 1.2 : -1.2),-13.3,13.3);rival.targetZ=spot.z+.3;
    this.ballControl={mode:'rebound'};
  }
  awardRebound(shootingTeam, details = {}, {winnerTeam:reboundTeam, winner, high}) {
    this.rebounds[reboundTeam]++;
    const rebounder = this.players[winner];
    const caught={...this.ball};
    this.startPossession(reboundTeam);
    this.collectBall(rebounder,caught,high ? .95 : .62);
    this.shotClock=reboundTeam===shootingTeam?14:24;
    this.emit('rebound', {team: reboundTeam, player: rebounder.id, ...details});
  }

  // Simplified FIBA-style bonus: team fouls 1–4 give an inbound;
  // starting with the fifth team foul in the quarter, two free throws.
  callFoul(defenderId, attackerId = this.owner?.id, shooting = false, points = 2) {
    const defender = this.players[defenderId];
    const attacker = this.players[attackerId];
    if (!defender || !attacker || defender.team === attacker.team || this.ended || this.freeThrows) return false;
    this.teamFouls[defender.team]++;
    this.playerFouls[defenderId]++;
    this.emit('foul', {
      team: defender.team, player: defenderId, victim: attackerId, shooting,
      teamFouls: this.teamFouls[defender.team], playerFouls: this.playerFouls[defenderId],
      bonus: this.teamFouls[defender.team] >= 5,
    });
    if (shooting) return true; // Shot outcome decides the attempts (and-one vs two/three).
    const offense = attacker.team;
    this.moment = {kind:'foul',player:defenderId,victim:attackerId,team:defender.team,t:0};
    if (this.teamFouls[defender.team] >= 5) {
      this.beginFreeThrows(attackerId);
    } else {
      // Contact sends the ball loose and often the attacker to the floor.
      const retainedClock = Math.max(14, this.shotClock), spilled = {...this.ball};
      const push = Math.atan2(attacker.x-defender.x,attacker.z-defender.z);
      const falls = this.random() < .6;
      if (falls) {
        attacker.vx+=Math.sin(push)*.8;attacker.vz+=Math.cos(push)*.8;
        startFall(attacker, attacker.speed>1.7 ? 'trip' : 'barge', this.random() < .5 ? -1 : 1);
      } else gesture(attacker,'protest',1.5);
      gesture(defender,['appeal','handsOnHead','handsOnHips'][defenderId%3],2.2);
      this.startPossession(offense);
      this.ball=spilled;
      this.shotClock=retainedClock;
      this.prepareInbound(offense,'foul',{exclude:attackerId,seconds:1.8,
        velocity:{x:Math.sin(push)*1.3,y:.6,z:Math.cos(push)*1.3}});
    }
    return true;
  }
  // One visible attempt per foul in this simulator. Everyone walks to the
  // lane while somebody fetches the ball and bounces it to the shooter.
  beginFreeThrows(shooterId) {
    const shooter = this.players[shooterId];
    const sign = this.direction(shooter.team);
    this.possession = shooter.team;
    this.flight = null;
    this.owner = null;
    this.pause = 0;
    this.scoredInbound=this.ballReturn=null;
    for (const p of this.players) {
      p.action = 'idle';
      p.actionTime = 0;
      p.feint = null;
      p.spin = 0;
      if (p.id === shooterId) {p.targetX = sign * 8.0; p.targetZ = 0;}
      else {
        const slot = p.slot, offset = p.team === shooter.team ? 1 : 0;
        p.targetX = sign * (COURT.basketX - 1.9 - .9 * (slot % 3));
        p.targetZ = (slot % 2 ? -1 : 1) * (2.4 + offset + Math.floor(slot / 2) * .8);
      }
    }
    const helper=byDistance(this.players.filter(p=>p!==shooter&&!p.fall&&!p.jump),this.ball)[0] ?? this.players[(shooterId+1)%10];
    this.freeThrows = {shooter: shooterId, team: shooter.team, total: 1, state:'setup',phase:'loose',time:0,
      helper:helper.id,home:{x:helper.targetX,z:helper.targetZ},loose:dropBall(this.ball,0,-.4,0)};
    this.ballControl={mode:'freeThrow',from:shooterId};
    this.emit('freeThrowStart', {team: shooter.team, player: shooterId, attempts: 1});
  }
  updateFreeThrows(dt) {
    // Fixed short steps: bounces and footwork must not depend on the caller.
    for (let left = dt; left > 1e-9 && this.freeThrows; left -= FT_STEP) this.stepFreeThrows(Math.min(left, FT_STEP));
  }
  stepFreeThrows(dt) {
    const ft = this.freeThrows, shooter = this.players[ft.shooter], helper = this.players[ft.helper];
    const line = {x: this.direction(ft.team) * 8, z: 0};
    ft.time += dt;
    if (ft.state === 'rebound') {
      steer(this, dt, 3);
      this.updateFlight(dt);
      if (!this.flight) this.freeThrows = null;
      return;
    }
    if (ft.state === 'setup') {
      if (ft.phase === 'loose') {
        this.ball = bounceBall(ft.loose, dt);
        helper.targetX = this.ball.x; helper.targetZ = this.ball.z;
        if ((dist(helper, this.ball) < .62 && this.ball.y < 1.5 && !helper.fall) || ft.time > 5) {
          Object.assign(ft, {phase: 'pickup', at: 0, grab: {...this.ball}});
          helper.targetX = helper.x; helper.targetZ = helper.z;
        }
      } else if (ft.phase === 'pickup') {
        ft.at += dt;
        this.ball = mixPoint(ft.grab, holdPoint(helper), blend(ft.at / .42));
        if (ft.at > .42) { helper.targetX = ft.home.x; helper.targetZ = ft.home.z; }
        const ready = dist(shooter, line) < .16 && !shooter.fall;
        if (ft.at > .5 && (ready || ft.time > 7.5)) {
          Object.assign(ft, {phase: 'toss', at: 0, grab: {...this.ball}, tossTime: .35 + dist(helper, shooter) / 9});
          startAct(helper, 'pass', .4, {style: 'bounce', gather: 0, still: .3});
        }
      } else if (ft.phase === 'toss') {
        ft.at += dt;
        this.ball = bouncePoint(ft.grab, holdPoint(shooter), clamp(ft.at / ft.tossTime, 0, 1), .6, .08, .25);
        if (ft.at >= ft.tossTime) Object.assign(ft, {phase: 'ritual', at: 0, grab: {...this.ball}});
      } else {
        // Two hard bounces, a pause at the chest, then up in one motion.
        ft.at += dt;
        const bounce = ft.at - .3, hand = shooter.shootHand;
        if (ft.at < .3) this.ball = mixPoint(ft.grab, dribblePoint(shooter, hand, 0), blend(ft.at / .3));
        else if (bounce < 1.04) this.ball = dribblePoint(shooter, hand, bounce / .52);
        else {
          const hold = mixPoint(dribblePoint(shooter, hand, 0), holdPoint(shooter), blend((bounce - 1.04) / .28));
          this.ball = mixPoint(hold, releasePoint(shooter, 'shot', hand), blend((ft.at - FT_BOUNCES) / FT_RAISE));
        }
        ft.raise = clamp((ft.at - FT_BOUNCES) / FT_RAISE, 0, 1);
        if (ft.raise >= 1) this.releaseFreeThrow(ft, shooter);
      }
      steer(this, dt, 3.2);
      return;
    }
    ft.timer -= dt;
    const t = clamp(1 - ft.timer / FT_FLIGHT_SECONDS, 0, 1);
    shooter.actionTime = Math.max(0, ft.timer);
    this.ball = arcPoint(ft.start,ft.end,t,FT_ARC);
    steer(this, dt, 1);
    if (ft.timer > 0) return;
    shooter.action = 'idle';
    shooter.actionTime = 0;
    if (ft.willMake) {
      this.score[ft.team]++;
      this.points[ft.shooter]++;
      this.ftMakes[ft.team]++;
      gesture(shooter,'pound',1.2);
      // The nearest two come over with a hand out.
      byDistance(this.players.filter(p=>p.team===ft.team&&p!==shooter),shooter).slice(0,2).forEach((p,i)=>p.cheerIn={in:.3+i*.25,name:'highfive',seconds:1.3});
    }
    this.emit(ft.willMake ? 'freeThrowMade' : 'freeThrowMissed', {
      team: ft.team, player: ft.shooter, attempt: 1, total: 1, remaining: 0, made: ft.willMake ? 1 : 0,
    });
    if (ft.willMake) {
      this.freeThrows = null;
      this.startScoredInbound(1-ft.team);
    } else {
      ft.state = 'rebound';
      this.startRebound(ft.team, ft.end, ft.shooter, {afterFreeThrow: true});
    }
  }
  releaseFreeThrow(ft, shooter) {
    const sample = this.random();
    Object.assign(ft, {state: 'flight', timer: FT_FLIGHT_SECONDS, willMake: sample < .76, start: {...this.ball},
      end: shotTarget(shooter, {x: this.direction(ft.team) * COURT.basketX}, sample, .76)});
    shooter.action = 'shoot';
    shooter.actionTime = FT_FLIGHT_SECONDS;
    startAct(shooter, 'freeThrow', FT_FLIGHT_SECONDS + .1, {style: 'jumper', hand: shooter.shootHand, gather: 0, still: FT_FLIGHT_SECONDS});
    this.ftAttempts[ft.team]++;
    this.emit('freeThrowAttempt', {team: ft.team, player: ft.shooter, attempt: 1, total: 1});
  }
  steal(team, playerId = team * 5) {
    const losingTeam = 1 - team;
    this.turnovers[losingTeam]++;
    this.steals[team]++;
    const caught={...this.ball};
    this.startPossession(team);
    this.collectBall(this.players[playerId],caught,.34);
    this.emit('steal', {team, player: playerId});
  }
  violation(kind = 'clock') {
    const loser = this.possession;
    this.turnovers[loser]++;
    const previous={...this.ball};
    this.startPossession(1-loser);
    this.ball=previous;
    this.prepareInbound(1-loser,'violation',{velocity:{x:0,y:0,z:0},seconds:1.2});
    this.emit('violation',{team:loser,kind});
  }
  endQuarter() {
    this.scoredInbound = null;
    this.clock = 0;
    this.flight = null;
    this.owner = null;
    this.freeThrows = null;
    this.bump = null;
    if (this.quarter >= 4 && this.score[0] !== this.score[1]) {
      this.ended = true;
      const winner=Math.sign(this.score[0]-this.score[1]);
      for(const p of this.players) {
        const won=winner===(p.team===0?1:-1);
        gesture(p,won ? ['cheer','fists','pound','cheer','clap'][p.slot] : ['handsOnHips','bentOver','headDown','handsOnHead','headDown'][p.slot],Infinity);
      }
      this.emit('fulltime');
      return;
    }
    // Level after four quarters: five minutes more, until somebody wins.
    const overtime=this.quarter>=4;
    this.emit('quarter', {completed: this.quarter, overtime});
    this.quarter++;
    if(!overtime)this.teamFouls = [0, 0];
    this.clock=overtime ? 300 : 600;
    this.timeouts=this.timeouts.map(n=>Math.max(n,1));
    this.run={team:0,points:0};
    const team=this.quarter%2===0?1:0;
    this.shotClock=24;
    this.possession=team;
    this.prepareInbound(team,'quarter',{picker:this.players[team*5],reset:true,seconds:4});
    for(const p of this.players)gesture(p,['handsOnHips','clap','headDown','bentOver'][(p.id+this.quarter)%4],2.4);
  }
  update(dt) {
    if (this.ended || !Number.isFinite(dt) || dt <= 0) return;
    this.advance(Math.min(dt, .15));
    this.updateGaze();
  }
  // Whom the man with the ball is looking at, by id: his receiver until the
  // pass is on its way, or a team-mate now and then while he dribbles.
  updateGaze() {
    for (const p of this.players) p.eyeOn = null;
    const f = this.flight, restart = this.scoredInbound ?? this.ballReturn, p = this.owner;
    if (f?.kind === 'pass') {
      const from = this.players[f.from];
      if (from.act?.name === 'pass' && from.act.t < PASS_GATHER + .2) from.eyeOn = f.to;
    } else if (restart) {
      if (restart.phase === 'held') this.players[restart.picker].eyeOn = restart.mate ?? null;
    } else if (p && !this.pause && !this.freeThrows && !p.fall) {
      const beat = p.animTime * .4 + p.id * .37;
      if (this.passing?.from === p.id) p.eyeOn = this.passing.to;
      else if (!p.feint && !['drive', 'break', 'finish'].includes(p.plan) && beat % 1 < .4) {
        p.eyeOn = p.team * 5 + (p.slot + 1 + Math.floor(beat) % 4) % 5;
      }
    }
  }
  advance(dt) {
    this.elapsed += dt;
    if (this.moment) this.moment.t += dt;
    updateBump(this,dt);
    advanceJumps(this.players,dt);
    advanceActions(this.players,dt);
    for(const p of this.players) {
      if(!p.cheerIn || (p.cheerIn.in-=dt)>0 || p.jump)continue;
      if(p!==this.owner && p.cheerIn.name)gesture(p,p.cheerIn.name,p.cheerIn.seconds);
      p.cheerIn=null;
    }
    if (this.freeThrows) {
      this.updateFreeThrows(dt);
      if(this.clock===0 && !this.freeThrows)this.endQuarter();
      return;
    }
    if(this.pause>0) {
      const restart=this.scoredInbound ?? this.ballReturn;
      if(restart)this.updateRestart(restart,dt);
      else this.pause=Math.max(0,this.pause-dt);
      return;
    }
    // A horn during the gather cancels the attempt; after release the ball
    // remains live until it reaches the rim. Compare the within-tick times.
    const shot=this.flight?.kind==='shot' ? this.flight : null;
    const releaseIn=shot ? Math.max(0,shot.gather-shot.t*shot.duration) : Infinity;
    const beforeHorn=shot && (shot.stage==='air' || releaseIn<Math.min(this.clock,this.shotClock));
    this.clock = Math.max(0, this.clock - dt);
    this.shotClock = Math.max(0, this.shotClock - dt);
    this.possessionTime[this.possession] += dt;
    this.possessionAge += dt;
    if (this.clock <= 0) {
      if(beforeHorn){
        this.updateFlight(dt);
        if(this.flight===shot || this.freeThrows)return;
      }
      this.endQuarter();
      return;
    }
    if (this.shotClock <= 0 && !beforeHorn && this.flight?.kind!=='rebound') { this.violation(); return; }
    this.movePlayers(dt);
    if (this.flight) { this.updateFlight(dt); return; }
    this.syncHeldBall(dt);
    if (!this.owner) return;
    const defender = this.nearestDefender(this.owner);
    if(this.ballControl?.mode!=='dribble')return;
    const carrierNow = this.owner;
    if (carrierNow.sure) { carrierNow.sure = false; this.shoot(); return; }
    const rangeNow = dist(carrierNow, this.basket(this.possession));
    // Arriving under the basket means finishing now — not after the next
    // decision tick, by which time the carrier used to probe back out or pass.
    if (rangeNow < 2.35) { this.shoot(); return; }
    // Feint trigger: close defender, room to drive, enough clock to use it.
    carrierNow.feintCooldown = Math.max(0, (carrierNow.feintCooldown || 0) - dt);
    const gapNow = dist(carrierNow, defender);
    if (!carrierNow.feint && carrierNow.plan !== 'break' && carrierNow.feintCooldown <= 0 && !carrierNow.jump
        && rangeNow > 2.8 && rangeNow < 9.5 && gapNow > 1.0 && gapNow < 3.4
        && this.shotClock > 6 && this.random() < dt * .5) {
      const style = FEINTS[Math.floor(this.random() * FEINTS.length)];
      carrierNow.feint = {t: 0, dur: style === 'spin' ? .92 : .78, style, side: this.random() < .5 ? -1 : 1, defender: defender.id, crossed: false};
      carrierNow.feintCooldown = 3.2 + this.random() * 3;
    }
    if (dist(defender, this.owner) < 1.55 && this.random() < dt * .045) {
      this.callFoul(defender.id, this.owner.id);
      return;
    }
    // Running over a set defender is the attacker's foul.
    if (gapNow < 1.35 && carrierNow.speed > 1.6 && defender.speed < .8 && !defender.jump && !defender.beaten
        && dist(defender, this.basket(this.possession)) < rangeNow && this.random() < dt * .10) {
      callCharge(this, carrierNow, defender);
      return;
    }
    // A swipe gets one chance, at full stretch, to knock the dribble away.
    const swipe = defender.act?.name === 'swipe' ? defender.act : null;
    if (swipe && !swipe.tried && swipe.t > .16 && (swipe.tried = true)
        && dist(defender, this.owner) < 1.45 && this.random() < .04) {
      this.steal(defender.team, defender.id);
      return;
    }
    if (this.passing) {
      const { from, to, lob } = this.passing;
      if (from !== carrierNow.id) this.passing = null;
      else {
        if ((this.passing.time -= dt) > 0 && this.shotClock > .6) return;
        const finisher = lob ? lobTarget(this, carrierNow) : null;
        if (finisher?.id === to) { this.passing = null; throwLob(this, carrierNow, finisher); }
        else this.pass(this.players[to]);
        return;
      }
    }
    this.decision -= dt;
    // See a feint and its first strides through before picking up the ball.
    if (carrierNow.feint && this.shotClock > 2) this.decision = Math.max(this.decision, .35);
    if (carrierNow.plan === 'break' && rangeNow > 2.35) this.decision = Math.max(this.decision, .1);
    if (this.decision > 0) return;
    const carrier = this.owner;
    const range = dist(carrier, this.basket(this.possession));
    const gap = dist(carrier, this.nearestDefender(carrier));
    const urgency = this.shotClock < 5.5;
    const openLook = range < 8.5 && gap > 1.75;
    const inclination = this.settings.style === 'perimeter' ? .59 : .47;
    const mature = this.possessionAge > 4.0;
    // A clean look from behind the arc is taken more often than not.
    const spotUp = range > COURT.threeRadius && range < 8.6 && gap > 1.7 && this.possessionAge > 2.6;
    const keepDriving=carrier.plan==='drive'&&range>=2.35&&range<3.5&&gap>1.45&&!urgency;
    const shouldShoot = urgency || range < 2.35
      || (spotUp && this.random() < (this.settings.style === 'perimeter' ? .75 : .58))
      || (mature && range < 9 && this.random() <
        (openLook ? inclination + .25 : inclination * .6));
    if (shouldShoot && !urgency && range > 5 && range < 8.4 && gap < 2.1 && !carrier.pumped && this.random() < .3) {
      stepBack(this, carrier, this.nearestDefender(carrier));
    } else if (carrier.pumped && this.random() < .05) {
      carrier.pumped = false;
      this.violation('travel');
    } else if (shouldShoot && !urgency && range > 2.75 && gap < 2.3 && !carrier.pumped && this.random() < .35) {
      // Pump fake: the closest defender leaves the floor, then it is decided anew.
      carrier.pumped = true;
      const hoop = this.basket(carrier.team);
      carrier.throwHeading = Math.atan2(hoop.x-carrier.x,hoop.z-carrier.z);
      carrier.throwTime = .62;
      this.ballControl = {mode:'pump',from:{...this.ball},hand:this.ballControl.hand,phase:0,elapsed:0,duration:.62};
      startAct(carrier,'pump',.62);
      startJump(this.nearestDefender(carrier),'contest',.24,undefined,.24);
      this.decision = .15;
    } else if (shouldShoot) {
      carrier.pumped = false;
      this.shoot();
    } else if (keepDriving) {
      // Keep dribbling toward the rim. This branch previously fell through
      // to a pass, so drivers under the basket gave the ball up instead.
      this.decision = .45;
    } else if (range > 4.0 && gap > 1.5 && this.shotClock > 8
        && this.random() < .43) {
      // Keep dribbling for a short, individual drive rather than passing on
      // every decision. Steering will follow the holder's current intention.
      carrier.plan = 'drive';
      carrier.intent = 'drive';
      const sign = this.direction(carrier.team);
      carrier.targetX = sign * (COURT.basketX - Math.max(.78,range-3.5));
      carrier.targetZ = clamp(carrier.z*.45+carrier.variation*.65,-1.5,1.5);
      carrier.thinkIn = 1.5;
      this.decision = 1.1 + this.random() * .75;
    } else {
      this.lookToPass(carrier);
    }
  }
  // Once the game is over only the celebrations go on.
  updateAftermath(dt) {
    if (!this.ended) return;
    advanceJumps(this.players, dt);
    advanceActions(this.players, dt);
    updateAftermath(this, dt);
    steer(this, dt, 3.3);
  }
  snapshot() {
    return {quarter: this.quarter, clock: this.clock, shotClock: this.shotClock, score: [...this.score],
      possession: this.possession, owner: this.owner?.id ?? null, flight: this.flight?.kind ?? null,
      ended: this.ended, shots: [...this.shots], makes: [...this.makes], threes: [...this.threes],
      passes: [...this.passes], rebounds: [...this.rebounds], steals: [...this.steals], turnovers: [...this.turnovers],
      blocks: [...this.blocks], timeouts: [...this.timeouts],
      teamFouls: [...this.teamFouls], playerFouls: [...this.playerFouls],
      ftAttempts: [...this.ftAttempts], ftMakes: [...this.ftMakes],
      freeThrows:this.freeThrows?{...this.freeThrows}:null,
      scoredInbound:this.scoredInbound?{phase:this.scoredInbound.phase,picker:this.scoredInbound.picker}:null,
      jumps:this.players.map(p=>p.jump?{...p.jump}:null),
      restart:this.ballReturn?{kind:this.ballReturn.kind,phase:this.ballReturn.phase}:null,
      ball:{...this.ball},ballControl:this.ballControl?{...this.ballControl}:null,
      players: this.players.map(p => ({id: p.id, team: p.team, x: p.x, z: p.z,
        speed: p.speed, action: p.action, act: p.act?.name ?? null, emote: p.emote ?? null, down: !!p.fall, intent: p.intent, targetX: p.targetX, targetZ: p.targetZ,
        feint: p.feint ? {t: p.feint.t, side: p.feint.side, crossed: p.feint.crossed} : null, beaten: p.beaten || 0}))};
  }
}
