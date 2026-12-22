import { clamp } from '../src/math.js';
import { clipLength } from '../src/motion-clips.js';
// Renderer-independent athletic state of a player: jumps, falls, scripted
// ball actions and gestures. Every clock advances in game time.
const GRAVITY=9.8;
export const airTime=height=>Math.sqrt(8*height/GRAVITY);

// A jump's clock starts at -load (sinking into the knees), is zero at
// take-off and reaches `duration` at touchdown.
export function jumpHeight(player) {
  const jump=player.jump;
  if(!jump || jump.elapsed>=jump.duration || jump.elapsed<0)return 0;
  const u=jump.elapsed/jump.duration;
  return Math.max(0,jump.height*4*u*(1-u));
}
export function startJump(player,type='shot',height=.46,duration=airTime(height),load=0) {
  if(player.fall || (player.jump && player.jump.elapsed<player.jump.duration*.85))return false;
  player.jump={type,height,duration,load,elapsed:-load};
  return true;
}
export const LANDING=.34;
export function advanceJumps(players,dt) {
  dt=Math.max(0,dt);
  for(const player of players) {
    if(player.landing>0)player.landing=Math.max(0,player.landing-dt);
    const jump=player.jump;
    if(!jump)continue;
    // Hands on the rim: the body swings beneath them before letting go.
    const hanging=Math.min(dt,jump.hang||0);
    if(hanging)jump.hang-=hanging;
    jump.elapsed=Math.min(jump.duration,jump.elapsed+dt-hanging);
    if(jump.elapsed<jump.duration)continue;
    player.jump=null;
    player.landing=LANDING;
    if(player.knock) {
      startFall(player,player.knock,player.id%2?1:-1);
      player.knock=null;
    }
  }
}

// `trip` pitches forward onto the hands, `barge` goes down on the back.
const FALL_TEMPO=1.2;
export const fallSeconds=style=>clipLength(style)/FALL_TEMPO;
export function startFall(player,style,side=1) {
  player.fall={style,side,at:0};
  player.jump=player.glide=player.act=player.emote=null;
}
export function gesture(player,name,seconds) {
  if(player.fall)return;
  player.emote=name;player.emoteTime=0;player.emoteFor=seconds;
}
// One ball action at a time: shot, layup, dunk, pass, rebound, swipe.
export function startAct(player,name,duration,details={}) {
  player.act={name,t:0,duration,...details};
  player.emote=null;
}
export function advanceActions(players,dt) {
  for(const player of players) {
    player.animTime=(player.animTime||0)+dt;
    if(player.act && (player.act.t+=dt)>=player.act.duration)player.act=null;
    if(player.fall && (player.fall.at+=dt*FALL_TEMPO)>=clipLength(player.fall.style))player.fall=null;
    if(player.emote && (player.emoteTime+=dt)>=player.emoteFor)player.emote=null;
  }
}
// Neither foot may travel: airborne, down, or setting up a shot or pass.
export function isPlanted(player) {
  return !!player.fall || !!player.act?.still && player.act.t<player.act.still || player.landing>LANDING*.5;
}
// Scripted run-up and flight towards the rim or under a rebound.
export function startGlide(player,to,duration,delay=0) {
  player.glide={from:null,to:{x:to.x,z:to.z},t:-delay,duration:Math.max(.05,duration)};
}
export function advanceGlide(player,dt) {
  const g=player.glide;
  g.t+=dt;
  if(g.t<0)return false;
  g.from??={x:player.x,z:player.z,vx:player.vx,vz:player.vz};
  // Hermite: leaves with the current velocity and arrives braking.
  const u=clamp(g.t/g.duration,0,1), v=u-1;
  const point=axis=>{
    const a=g.from[axis],b=g.to[axis],speed=g.from['v'+axis]*g.duration;
    const end=(b-a)*.45;
    return (1+2*u)*v*v*a+u*v*v*speed+u*u*(3-2*u)*b+u*u*v*end;
  };
  const next={x:point('x'),z:point('z')};
  if(u>=1)player.glide=null;
  return next;
}
