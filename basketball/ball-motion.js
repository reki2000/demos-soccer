import { clamp, smoothstep, lerp, arcPoint } from '../src/math.js';
// Renderer-independent ball and hand coordinates. Three.js and simulation
// consume the same trajectory, so the visible palm follows the actual ball.
export const BALL_RADIUS = .119;
export const FLOOR_BALL = .125;
export const DRIBBLE_PERIOD = .56;
export const PASS_GATHER = .17;
export const PASS_CATCH = .18;
// Jump shot: sink into the knees, rise, let go just before the apex.
export const SHOT_LOAD = .20;
export const SHOT_GATHER = .46;
export function passFlightDuration(distance) {
  // Quick, decisive passes; gathering and receiving remain distinct phases.
  return .32 + Math.max(0,distance)/12;
}
export const blend = smoothstep;
const facing=player=>(player.heading ?? 0)+(player.spin ?? 0);
export function localToWorld(player,x,y,z) {
  const heading=facing(player), c=Math.cos(heading), s=Math.sin(heading);
  return {x:player.x+c*x+s*z,y,z:player.z-s*x+c*z};
}
export function worldToLocal(player,point) {
  const heading=facing(player), c=Math.cos(heading), s=Math.sin(heading);
  const x=point.x-player.x, z=point.z-player.z;
  return {x:c*x-s*z,y:point.y,z:s*x+c*z};
}
// `low` crouches over a protected dribble, `push` throws the ball ahead of
// a run. Both are smoothed player state; zero is the upright reference.
export function dribblePoint(player, hand, phase) {
  const low=player.low ?? 0, push=player.push ?? 0;
  const u=((phase%1)+1)%1;
  // Gravity accelerates the descent and the floor reverses the velocity.
  const drop = 1 - Math.abs(2 * u - 1);
  const vertical = 1 - drop * drop;
  // Both hands bring the ball towards the middle at the floor bounce.
  // Crossing hands at the floor therefore never causes a sideways teleport.
  return localToWorld(player,hand*(.43+.05*low)*vertical*vertical,
    FLOOR_BALL+(1.035-.40*low-.08*push)*vertical,.32+push*(.10+.24*drop)-.06*low);
}
export const dribblePeriod=player=>DRIBBLE_PERIOD*(1-.24*(player.low ?? 0)+.10*(player.push ?? 0));

// Crossover, between the legs and behind the back differ in where the ball
// meets the floor on its way to the other hand.
export const CROSSOVERS={cross:.42,legs:.02,behind:-.30,spin:.36};
export function crossoverPoint(player,sweep) {
  const u=clamp(sweep.t/sweep.duration,0,1), half=.5;
  const end=worldToLocal(player,dribblePoint(player,sweep.hand,0));
  const deep=CROSSOVERS[sweep.style] ?? .42;
  const fall=Math.min(1,u/half), rise=Math.max(0,(u-half)/half);
  const y=u<half ? lerp(sweep.from.y,FLOOR_BALL,fall*fall) : lerp(FLOOR_BALL,end.y,1-(1-rise)**2);
  const x=lerp(sweep.from.x,end.x,u);
  const z=u<half ? lerp(sweep.from.z,deep,smoothstep(fall)) : lerp(deep,end.z,smoothstep(rise));
  return localToWorld(player,x,y,z);
}
const bodyScale=player=>(player.height??1.99)/1.99;
export function releasePoint(player,kind,hand=1) {
  const s=bodyScale(player);
  switch(kind) {
    case 'shot': return localToWorld(player,hand*.10*s,2.12*s,.30*s);
    case 'layup': return localToWorld(player,hand*.20*s,2.16*s,.30*s);
    case 'overhead': return localToWorld(player,0,1.98*s,.28*s);
    case 'bounce': return localToWorld(player,0,1.05*s,.50*s);
    default: return localToWorld(player,0,1.38*s,.50*s);
  }
}
// Both hands on the ball in front of the chest.
export const holdPoint=player=>localToWorld(player,0,1.22*bodyScale(player),.29);
export const setPoint=player=>localToWorld(player,.05,1.72*bodyScale(player),.27);
export function receivePoint(player,hand) {
  const moving=clamp((player.speed??0)/3,0,1);
  const scale=bodyScale(player);
  return localToWorld(player,hand*(.18+.12*moving)*scale,1.28*scale,(.34+.11*moving)*scale);
}
// Swing the ball from its local start through `via` (local) to a world point.
export function gatherPoint(player,start,via,release,t) {
  const u=blend(t), a=(1-u)*(1-u), b=2*u*(1-u), c=u*u;
  const p=localToWorld(player,start.x,start.y,start.z), q=localToWorld(player,via.x,via.y,via.z);
  return {x:a*p.x+b*q.x+c*release.x,y:a*p.y+b*q.y+c*release.y,z:a*p.z+b*q.z+c*release.z};
}
// Down to the floor at `at` (0..1), then up into the target's hands.
export function bouncePoint(from,to,t,at,riseA,riseB) {
  const mid={x:lerp(from.x,to.x,at),y:FLOOR_BALL,z:lerp(from.z,to.z,at)};
  return t<at ? arcPoint(from,mid,t/at,riseA) : arcPoint(mid,to,(t-at)/(1-at),riseB);
}
// Loose ball: gravity, damped bounces, then rolling to rest.
export function dropBall(from,vx=0,vy=0,vz=0) {
  return {x:from.x,y:from.y,z:from.z,vx,vy,vz};
}
export function bounceBall(b,dt) {
  b.vy-=8.8*dt;
  b.y+=b.vy*dt;b.x+=b.vx*dt;b.z+=b.vz*dt;
  const drag=Math.exp(-dt*.7);
  b.vx*=drag;b.vz*=drag;
  const beyond=b.wide ? 1.3 : 0; // out of play it rolls on to the front row
  b.x=clamp(b.x,-13.6-beyond,13.6+beyond);b.z=clamp(b.z,-7.1-beyond,7.1+beyond);
  if(b.y<=FLOOR_BALL) {
    b.y=FLOOR_BALL;
    b.vy=b.vy<-.9 ? -b.vy*.6 : 0;
    b.landed=true;
  }
  return {x:b.x,y:b.y,z:b.z};
}
export function controllingHand(match, player) {
  // The shoulder on the side away from the closest defender keeps the ball
  // sheltered. The comparison is in the player's local coordinate system.
  const foe=match.nearestDefender(player);
  const h=player.heading??0;
  const across=Math.cos(h)*(foe.x-player.x)-Math.sin(h)*(foe.z-player.z);
  return across>0?-1:1;
}
