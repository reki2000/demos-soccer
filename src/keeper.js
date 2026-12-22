import { lerp, smoothstep } from './math.js';
import { HIP_HEIGHT } from './limb-ik.js';

export const keeperArmScale = p => 1.02+((p.profile?.height??190)-184)*.004;

// Standing saves lean from the hips (keeperLow / keeperDive). A full dive
// (keeperStretch 0..1) takes over with the simulated flight of the hips and
// lays the whole body out along the line to the ball.
export function keeperShape(p) {
  const low=p.keeperLow||0, lean=p.keeperDive||0, full=p.keeperStretch||0;
  return {
    drop:lerp(.68*low,HIP_HEIGHT-(p.diveHip??HIP_HEIGHT),full),
    shift:.34*lean*(1-full),
    roll:lerp(-.92*lean,-(p.diveRoll||0)*(p.diveSide||0),full),
    pitch:lerp(.14+.58*low,.10,full),
    full,
  };
}

// World position of a ball held by the keeper: at the gloves in the air,
// gathered to the chest on the ground, then carried upright.
export function keeperHold(p) {
  const scale=(p.profile?.height??190)/195.5, shape=keeperShape(p), side=p.diveSide||0;
  let x=shape.shift, y=1.22-shape.drop, z=.36;
  const stage=p.diveStage||0;
  if(stage>0){
    const along=.98, lying={x:side*.42,y:.2,z:.30};
    const reach={x:-Math.sin(shape.roll)*along,y:HIP_HEIGHT-shape.drop+Math.cos(shape.roll)*along,z:.16};
    const gather=smoothstep((stage-1)/.22), rise=smoothstep((stage-1.25)/.6);
    const blend=smoothstep(stage/.3);
    const pick=k=>lerp(lerp(reach[k],lying[k],gather),{x:0,y:1.2,z:.38}[k],rise);
    x=lerp(x,pick('x'),blend);y=lerp(y,pick('y'),blend);z=lerp(z,pick('z'),blend);
  }
  const s=Math.sin(p.angle),c=Math.cos(p.angle);
  return {x:p.x+(c*x+s*z)*scale,y:Math.max(.15,.045+(y+(p.jump||0))*scale),z:p.z+(-s*x+c*z)*scale};
}

// Same local shoulder frame as the rendered keeper: pelvis, shirt pivot,
// then chest roll/pitch. Distances are in metres, including player height.
export function gloveReach(p,ball) {
  const scale=(p.profile?.height??190)/195.5, build=p.profile?.build??1;
  const dx=ball.x-p.x,dz=ball.z-p.z,s=Math.sin(p.angle),c=Math.cos(p.angle);
  const shape=keeperShape(p), pelvisRoll=shape.roll*shape.full;
  const x=(dx*c-dz*s)/scale/lerp(build,1,shape.full), z=(dx*s+dz*c)/scale;
  const y=(ball.y-.045)/scale-(p.jump||0);
  const cs=Math.cos(shape.roll),sn=Math.sin(shape.roll);
  const handDistance=side=>{
    const sx=side*.205, sy=.465;
    const rotatedY=sx*sn+sy*cs;
    return Math.hypot(x-shape.shift/build+.08*Math.sin(pelvisRoll)-sx*cs+sy*sn,
      y-(HIP_HEIGHT+.08*Math.cos(pelvisRoll)-shape.drop+rotatedY*Math.cos(shape.pitch)),
      z-rotatedY*Math.sin(shape.pitch));
  };
  const left=handDistance(-1),right=handDistance(1);
  const reach=keeperArmScale(p);
  return {side:left<right?-1:1,closest:Math.min(left,right)/reach,both:Math.max(left,right)/reach};
}
