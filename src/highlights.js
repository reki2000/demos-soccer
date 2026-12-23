import { angleDelta, mixPoint } from './math.js';
const PLAYER_FIELDS = ['id','team','slot','x','z','vx','vz','speed','angle','phase','running','jump','contest','action','actionTime','actionDuration','fallAmount','fallRecover','strideDirection','turnRate','accel','keeperReach','keeperDive','keeperLow','saveSide','saveX','saveY','saveZ','receiveSide','kickRelease',
  'animTime','jumpPhase','spin','ready','closeControl','sidestep','touchIn','touchAge','touchSide','touchedSide','kickPower','emote','emoteTime','feintStyle','feintSide',
  'fallTime','fallStyle','fallSide','slideTime','tackleSide','holding','keeperStretch','diveStage','diveSide','diveHip','diveRoll','sentOff','gone','look','lookX','lookZ'];
const BLENDED = ['x','z','vx','vz','speed','phase','running','jump','contest','turnRate','accel','animTime','spin','ready','closeControl','sidestep',
  'fallAmount','fallRecover','fallTime','slideTime','keeperReach','keeperDive','keeperLow','keeperStretch','diveHip','diveRoll'];
// Clocks that restart with a new action must not be blended across the reset.
const CLOCKS = ['actionTime','emoteTime','jumpPhase','touchIn','touchAge','diveStage'];
const RISING = new Set(['emoteTime','jumpPhase','touchAge','diveStage']);
function frameOf(match, at) {
  return { at, time: match.time, half: match.half, score: [...match.score], ball: {...match.ball},
    owner: match.owner?.id ?? null, flight: match.flight ? {from:match.flight.from,passer:match.flight.passer,target:match.flight.target,duration:match.flight.duration,progress:match.flight.progress} : null,
    players: match.players.map(p=>Object.fromEntries(PLAYER_FIELDS.map(key=>[key,p[key]]))) };
}

// A clip is shown as one or more cuts: a camera angle, a stretch of the
// recording around its key moments and a playing speed.
const SKIP = 1.15; // never show less than this much run-up
function cutsOf(clip, index = 0, instant = false) {
  const start = clip.frames[0].at, end = clip.frames.at(-1).at;
  const struck = clip.struckAt ?? start + 2.2, result = clip.resultAt ?? end;
  const low = { angle: 'low', from: Math.max(start, struck - .5), to: Math.min(end, struck + 1.1, Math.max(result + .1, struck + .5)), rate: .26 };
  if (instant) return [{ angle: 'behind', from: Math.max(start, struck - SKIP), to: Math.min(end, result + .9), rate: .55 }, low];
  const wide = { angle: index % 3 === 1 ? 'behind' : 'side', from: start, to: end, rate: .65 };
  return clip.outcome === 'goal' ? [wide, low] : [wide];
}

export class Highlights {
  constructor(onClip = () => {}) { this.onClip=onClip;this.reset(); }
  reset(){this.clock=0;this.sinceFrame=0;this.ring=[];this.clips=[];this.pending=null;this.active=false;this.finished=false;this.elapsed=0;this.index=-1;this.delay=0;this.cut=0;this.instant=null;}
  event(title,match){
    if(title==='SHOT'||(title==='HEADER'&&match.flight?.shot)){
      if(this.pending)this.finishClip();
      this.pending={frames:[...this.ring],shooter:match.flight?.passer??match.owner?.id??match.lastTouchPlayer,outcome:'shot',struckAt:this.clock,until:this.clock+3.6};
    }
    // Own goals and scrambles have no shot on record: show the build-up instead.
    if(title==='GOAL!'&&!this.pending)this.pending={frames:[...this.ring],shooter:match.celebration?.scorer??match.lastTouchPlayer,struckAt:this.clock-.6,until:this.clock+3};
    if(title==='NO GOAL'){const last=this.clips.findLast(c=>c.outcome==='goal');if(last)last.outcome='disallowed'}
    if(this.pending&&['GOAL!','SAVED','BLOCKED','GOAL KICK','CORNER KICK'].includes(title)){
      this.pending.outcome=title==='GOAL!'?'goal':title==='SAVED'?'save':title==='BLOCKED'?'block':'miss';
      this.pending.resultAt=this.clock;
      this.pending.until=Math.min(Math.max(this.pending.until,title==='GOAL!'?this.clock+1.2:0),this.clock+1.2);
    }
  }
  capture(dt,match){
    this.clock+=dt;this.sinceFrame+=dt;
    if(this.sinceFrame>=1/30){
      this.sinceFrame%=1/30;
      const frame=frameOf(match,this.clock);this.ring.push(frame);
      while(this.ring.length&&this.ring[0].at<this.clock-2.2)this.ring.shift();
      if(this.pending)this.pending.frames.push(frame);
    }
    if(this.pending&&this.clock>=this.pending.until)this.finishClip();
  }
  finishClip(){
    if(this.pending?.frames.length>=3){
      this.clips.push(this.pending);
      // Bound memory while retaining goals ahead of routine attempts.
      if(this.clips.length>10){const remove=this.clips.findIndex(c=>c.outcome!=='goal');this.clips.splice(remove<0?0:remove,1)}
    }
    this.pending=null;
  }
  // Straight after the celebration: the goal again, from two other angles.
  startInstant(){
    if(this.pending?.outcome==='goal')this.finishClip();
    const clip=this.clips.findLast(c=>c.outcome==='goal');
    if(!clip||clip.shown)return false;
    clip.shown=true;
    this.instant={clip,cuts:cutsOf(clip,0,true),cut:0,elapsed:0};
    return true;
  }
  skipInstant(){this.instant=null;}
  updateInstant(dt,live){
    const now=this.instant;
    if(!now)return null;
    let cut=now.cuts[now.cut];
    now.elapsed+=dt*cut.rate;
    if(cut.from+now.elapsed>=cut.to){
      now.elapsed=0;
      cut=now.cuts[++now.cut];
      if(!cut){this.instant=null;return null}
    }
    return this.view(this.sample(now.clip,cut.from+now.elapsed),live,now.clip,{angle:cut.angle,cut:`instant${now.cut}`,index:now.cut+1,total:now.cuts.length,instant:true});
  }
  start(){
    this.finishClip();this.instant=null;this.active=this.clips.length>0;this.finished=false;this.delay=3.6;this.index=-1;this.cut=0;this.elapsed=0;
    return this.active;
  }
  update(dt,live){
    if(!this.active)return null;
    if(this.delay>0){this.delay-=dt;return null}
    if(this.index<0){this.index=0;this.onClip(this.clips[0],0,this.clips.length)}
    let clip=this.clips[this.index],cuts=cutsOf(clip,this.index),cut=cuts[this.cut];
    this.elapsed+=dt*cut.rate;
    if(cut.from+this.elapsed>=cut.to){
      this.elapsed=0;
      if(++this.cut>=cuts.length){
        this.cut=0;this.index++;
        if(this.index>=this.clips.length){this.active=false;this.finished=true;return null}
        this.onClip(this.clips[this.index],this.index,this.clips.length);
        clip=this.clips[this.index];cuts=cutsOf(clip,this.index);
      }
      cut=cuts[this.cut];
    }
    return this.view(this.sample(clip,cut.from+this.elapsed),live,clip,{angle:cut.angle,cut:`${this.index}.${this.cut}`,index:this.index+1,total:this.clips.length});
  }
  // The recorded state at clock time `at`, blended between two frames.
  sample(clip,at){
    const frames=clip.frames;
    let i=0;while(i<frames.length-2&&frames[i+1].at<at)i++;
    const a=frames[i],b=frames[i+1],t=Math.max(0,Math.min(1,(at-a.at)/Math.max(.001,b.at-a.at)));
    return {...a,ball:mixPoint(a.ball,b.ball,t),since:at-(clip.struckAt??at),players:a.players.map((p,n)=>{
      const next=b.players[n],copy={...p};
      const blend=key=>{if(Number.isFinite(p[key])&&Number.isFinite(next[key]))copy[key]=p[key]+(next[key]-p[key])*t};
      BLENDED.forEach(blend);
      for(const key of CLOCKS)if(RISING.has(key)?next[key]>=p[key]:next[key]<=p[key])blend(key);
      const delta=angleDelta(next.angle, p.angle);copy.angle=p.angle+delta*t;
      return copy;
    })};
  }
  view(frame,live,clip,shown){
    const players=frame.players.map((p,i)=>({...p,profile:live.players[i].profile}));
    return {...live,time:frame.time,half:frame.half,score:[...frame.score],ball:{...frame.ball},players,
      owner:frame.owner==null?null:players[frame.owner],flight:frame.flight,celebration:null,pause:0,restart:null,setPiece:null,
      replay:{shooter:clip.shooter,outcome:clip.outcome,since:frame.since,...shown},
      direction(team){return(team===0?1:-1)*(frame.half===1?1:-1)}};
  }
}
