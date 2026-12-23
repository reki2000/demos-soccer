import {createReferees} from './referees.js';
import {fuseModel,fuseStill} from '../src/fuse.js';
import {createAthlete} from './athlete.js';
import {poseAthlete} from './athlete-pose.js';
import {startJump,advanceJumps,advanceActions,gesture} from './athletic-motion.js';
import {huddleSpot} from './plays.js';
import {disposeObject} from '../src/scene-kit.js';
import {toward,poseArm} from '../src/pose-kit.js';
import {strideFrequency} from '../src/gait.js';
import {angleDelta,clamp,damp,smoothstep} from '../src/math.js';
// Additional arena personnel: the officials' crew, two coaches and
// substitute players seated on twelve individual courtside chairs.
export function sidelineLayout() {
  const seats=[];
  for(let team=0;team<2;team++)for(let i=0;i<6;i++)
    seats.push({team,slot:i,x:(team===0?-10.3:3.1)+i*1.15,z:9.35});
  const coaches=[
    {team:0,x:-2.45,z:8.75},
    {team:1,x:2.45,z:8.75}
  ];
  return {seats,coaches};
}

const JOY=['cheer','archer','fists','flex','clap'];
function person(id,team,spot,kit,extra={}) {
  const state={id,team,slot:id%5,number:0,height:1.9+.05*(id%5),x:spot.x,z:spot.z,vx:0,vz:0,speed:0,accel:0,turnRate:0,
    heading:Math.PI,phase:id,stride:id,action:'idle',actionTime:0,shootHand:1,animTime:id*1.7,...extra};
  const model=fuseModel(createAthlete(state,kit));
  model.g.traverse(o=>{o.castShadow=false;});
  return {state,model,spot,up:0};
}
// Walks or runs to a target, then turns to face something.
function move(p,target,face,dt,top=3.6) {
  const dx=target.x-p.x, dz=target.z-p.z, far=Math.hypot(dx,dz), pace=far<.08 ? 0 : Math.min(top,far*2.2), k=damp(dt,6);
  const planted=p.jump ? 0 : 1;
  p.vx+=((far>.01 ? dx/far : 0)*pace*planted-p.vx)*k;
  p.vz+=((far>.01 ? dz/far : 0)*pace*planted-p.vz)*k;
  p.x+=p.vx*dt;p.z+=p.vz*dt;
  p.speed=Math.hypot(p.vx,p.vz);
  const bearing=p.speed>1 ? Math.atan2(p.vx,p.vz) : Math.atan2(face.x-p.x,face.z-p.z);
  p.heading+=angleDelta(bearing,p.heading)*damp(dt,7);
  p.stride+=dt*Math.PI*2*strideFrequency(p.speed);
  p.phase=p.stride;
}
// Onto the chair: hips down and back, thighs level, forearms on them.
function sit(model,p,amount) {
  if(amount<=0)return;
  const lean=.20+.10*Math.sin(p.id*2.1), size=model.heightScale;
  model.pelvis.position.y+=(.60/size-model.pelvis.position.y)*amount;
  toward(model.pelvis,'x',.02,amount);
  toward(model.torso,'x',lean,amount);
  for(let i=0;i<2;i++) {
    const leg=model.legs[i], side=model.arms[i].side;
    toward(leg.hip,'x',-1.46,amount);toward(leg.hip,'z',side*.14,amount);
    toward(leg.knee,'x',1.42,amount);toward(leg.ankle,'x',.02,amount);
    poseArm(model.arms[i],-.72-lean*.4,.12,-.75,amount*(p.emote ? .2 : 1));
  }
}

export function makeSidelines(world,THREE,squads) {
  const group=new THREE.Group();
  world.add(group);
  const layout=sidelineLayout();
  const steel=new THREE.MeshStandardMaterial({color:0x71818c,roughness:.6});
  const seat=new THREE.MeshStandardMaterial({color:0x354a58,roughness:.8});
  const cotton=new THREE.MeshStandardMaterial({color:0xf4f5f0,roughness:.9,side:THREE.DoubleSide});
  function box(w,h,d,mat,x,y,z) {
    const result=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
    result.position.set(x,y,z);result.castShadow=true;
    group.add(result);return result;
  }
  const crew=createReferees(group);
  const reserves=[];
  for(const s of layout.seats) {
    // Seat bases, backs and leg posts are visible behind the near sideline.
    box(.67,.09,.57,seat,s.x,.47,s.z);
    box(.67,.67,.09,seat,s.x,.76,s.z+.28);
    for(const sign of [-1,1])box(.07,.49,.07,steel,s.x+sign*.26,.24,s.z);
    if(s.slot===5)continue;
    // Warm-up tops in the trim colour over the club's shorts.
    const squad=squads[s.team];
    const one=person(40+s.team*5+s.slot,s.team,{x:s.x,z:s.z-.02},{...squad,color:squad.trim,trim:squad.color},{warmup:true});
    one.model.g.name=`控え ${s.team+1}-${s.slot+1}`;
    if(s.slot%2) {
      // Every other man has a towel to wave.
      const towel=new THREE.Mesh(new THREE.PlaneGeometry(.30,.52,1,5),cotton);
      towel.geometry.translate(0,-.26,0);
      towel.position.set(0,-.14,0);
      towel.visible=false;
      one.model.arms[1].wrist.add(towel);
      one.towel=towel;
    }
    group.add(one.model.g);reserves.push(one);
  }
  // Chairs only so far: twelve of them in one draw.
  fuseStill(group);
  const coaches=layout.coaches.map((c,i)=>{
    const one=person(61+i*3,c.team,c,{id:squads[c.team].id,color:i?0x2c2f3c:0x27343f,trim:i?0x20222c:0x1d2830,suit:true},{height:1.86});
    one.model.g.name=`監督 ${i+1}`;
    group.add(one.model.g);
    return one;
  });
  let prior=[0,0], cheer=[0,0], big=[false,false], tick=0;
  const stage=match=>({ball:match.ball,players:match.players,flight:null,ballControl:null,freeThrows:null,owner:null,pause:1,possession:0,elapsed:match.elapsed,ended:match.ended});

  function updateReserve(one,match,scene,dt) {
    const {state:p,model,spot}=one, won=match.after&&!match.after.tie&&match.after.team===p.team;
    const joy=won || cheer[p.team]>p.slot*.06;
    const wild=won || joy && big[p.team];
    let target=spot, face={x:spot.x,z:0};
    if(won && match.after.t>.6+p.slot*.15) {
      // Over the line and into the pile.
      const hero=match.players[match.after.hero], a=p.slot*1.25+.6;
      target={x:hero.x+Math.sin(a)*2.55,z:hero.z+Math.cos(a)*2.55};face=hero;
    } else if(wild)target={x:spot.x,z:8.45-p.slot%2*.3};
    const away=Math.hypot(p.x-spot.x,p.z-spot.z), seated=!joy&&away<.5;
    one.up=clamp(one.up+dt*(seated ? -2.4 : 3.2),0,1);
    if(one.up>.5||away>.05)move(p,target,face,dt,won ? 4.2 : 2.4);
    if(joy&&!p.emote&&one.up>.6)gesture(p,wild ? JOY[(p.id+Math.floor(match.elapsed))%JOY.length] : 'clap',1.6);
    if(wild&&one.up===1&&!p.jump&&!p.landing&&p.speed<.8&&(match.elapsed+(match.after?.t??0)+p.id*.31)%.9<dt*1.5)startJump(p,'cheer',.2+.05*(p.slot%3),undefined,.1);
    poseAthlete(model,p,scene,dt);
    sit(model,p,1-smoothstep(one.up));
    if(one.towel) {
      one.towel.visible=wild&&one.up>.8;
      if(one.towel.visible)poseArm(model.arms[1],-2.7+.35*Math.sin(p.animTime*11),.25+.35*Math.cos(p.animTime*11),-.3);
    }
  }
  function updateCoach(one,match,scene,dt) {
    const {state:p,model,spot}=one, other=1-p.team, t=p.animTime;
    const timeout=(match.scoredInbound??match.ballReturn), huddling=timeout?.timeout&&timeout.time<timeout.seconds-3;
    const c=huddleSpot(p.team);
    // Up and down in front of the bench, level with the ball.
    const target=huddling ? {x:c.x,z:c.z+1.15} : {x:spot.x+clamp(match.ball.x*.12,-1.2,1.2)*(match.ended ? 0 : 1),z:spot.z-.25};
    if(!p.emote&&!match.ended) {
      const mood=huddling ? 'appeal' : cheer[p.team]>0 ? big[p.team] ? 'fists' : 'clap' : cheer[other]>0&&big[other] ? 'handsOnHead'
        : match.possession===p.team ? Math.sin(t*.37+p.id)>.55 ? 'point' : 'handsOnHips' : Math.sin(t*.29+p.id)>.6 ? 'protest' : null;
      if(mood)gesture(p,mood,mood==='handsOnHips' ? 4 : 1.8);
    } else if(match.after&&!p.emote)gesture(p,match.after.team===p.team&&!match.after.tie ? 'fists' : 'handsOnHips',3);
    move(p,target,huddling ? {x:c.x,z:c.z-1} : match.ball,dt,1.9);
    poseAthlete(model,p,scene,dt);
  }
  function update(match,dt) {
    match.score.forEach((points,team)=>{
      if(points>prior[team]){big[team]=!!match.moment?.big&&match.moment.t<1;cheer[team]=big[team] ? 4.6 : 2;}
      cheer[team]=Math.max(0,cheer[team]-dt);
    });
    if(match.moment?.kind==='block'&&match.moment.t<.2){big[match.moment.team]=true;cheer[match.moment.team]=2.6;}
    prior=[...match.score];
    crew.update(match,dt);
    if(dt<=0)return;
    const scene=stage(match), everyone=[...reserves,...coaches].map(one=>one.state);
    advanceJumps(everyone,dt);
    advanceActions(everyone,dt);
    // Men who just sit there are posed every third frame, in turns.
    reserves.forEach((one,i)=>{
      one.due=(one.due??0)+dt;
      if(one.up===0&&!cheer[one.state.team]&&!match.after&&(tick+i)%3)return;
      updateReserve(one,match,scene,one.due);
      one.due=0;
    });
    tick++;
    for(const one of coaches)updateCoach(one,match,scene,dt);
  }
  const people=[...reserves,...coaches];
  function dispose() {disposeObject(group,true);}
  return {group,layout,update,dispose,reserves,coaches,people,officials:crew.officials,call:crew.call};
}
