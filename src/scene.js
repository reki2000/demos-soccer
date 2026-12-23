import {createGoalNet} from './goal-net.js';
import { createMatchBall } from './match-ball.js';
import { createPitchMarkings } from './pitch-markings.js';
import {createStandShell} from './stand-shell.js';
import {createSurfaceTextures, StadiumEnvironment, WEATHER} from './environment.js';
import * as THREE from 'three';
import {createSidelines, updateSidelines, disposeSidelines} from './sidelines.js';
import {animateCrowd} from './crowd.js';
import {Adverts, GOAL_ROW, TEAM_ROW} from './adverts.js';
import {Director} from './director.js';
import {FocusBlur} from './focus-blur.js';
import {createPhotographers} from './photographers.js';
import {ScoreScreen} from './score-screen.js';
import {createSupporters, createSeats, createBoards, createScreens, createMasts} from './venue.js';
import {formatClock} from './view-controls.js';
import {updateHands} from './hands.js';
import {fuseModel} from './fuse.js';
import {createPlayer, posePlayer, disposePlayer} from './player.js';
import {addMesh,setCameraMode,initView,placeHalo,frameCamera,fitShot,disposeObject,easeResolution} from './scene-kit.js';
import {damp, smoothstep} from './math.js';
const mat=(c)=>new THREE.MeshStandardMaterial({color:c,roughness:.85,flatShading:true});
const THEMES={
 tokyo:{seat:0x2f5d8c,concrete:0xb0b4ae,facade:0xdfe2de},
 london:{seat:0x8c2f38,concrete:0xa39c92,facade:0xa9705a},
 rio:{seat:0xd9b440,concrete:0xb8b3a6,facade:0xe9e6da},
};
export class StadiumScene{
 constructor(container,match,teams){this.match=match;this.liveMatch=match;this.teams=teams;initView(this,container,{sky:0xafc3c1,fog:[150,650],pixelRatio:1.75,exposure:1.25,fov:47,near:.2,far:1800,position:[-7,6,10],orbit:{minDistance:14,maxDistance:180,maxPolarAngle:Math.PI/2-.06},halo:[.8,1,32,0xdafa88]});this.director=new Director();this.lens=new FocusBlur();this.ambient=new THREE.HemisphereLight(0xdceff5,0x526742,2.6);this.scene.add(this.ambient);this.sun=new THREE.DirectionalLight(0xffeed4,3.3);this.sun.position.set(-45,90,30);this.sun.castShadow=true;this.sun.shadow.mapSize.set(2048,2048);Object.assign(this.sun.shadow.camera,{left:-90,right:90,top:90,bottom:-90,far:230});this.sun.shadow.bias=-.001;this.scene.add(this.sun);this.world=new THREE.Group();this.scene.add(this.world);this.textures=createSurfaceTextures(this.renderer);this.environment=new StadiumEnvironment(this.scene,this.textures);this.weather='sunny';this.makeField();this.makeDressing();this.stands=new THREE.Group();this.world.add(this.stands);this.setStadium('tokyo');this.playerGroup=new THREE.Group();this.scene.add(this.playerGroup);this.makePlayers();this.ball=createMatchBall();this.scene.add(this.ball);this.rollAxis=new THREE.Vector3()}
 mesh(geo,material,parent,x,y,z){return addMesh(parent,geo,material,x,y,z)}
 box(w,h,d,c,parent,x,y,z){return this.mesh(new THREE.BoxGeometry(w,h,d),typeof c==='number'?mat(c):c,parent,x,y,z)}
 makeField(){this.box(126,.8,90,0x596c59,this.world,0,-.65,0);this.box(124,.18,85,0x477e45,this.world,0,-.1,0);for(let i=0;i<20;i++)this.box(5.25,.08,68,new THREE.MeshStandardMaterial({color:i%2?0x568b4c:0x63994f,map:this.textures.grass,bumpMap:this.textures.grass,bumpScale:.025,roughness:.94}),this.world,-49.875+i*5.25,0,0);this.world.add(createPitchMarkings());for(const dir of [-1,1]){const goal=new THREE.Group();this.world.add(goal);for(const z of [-3.66,3.66]){this.mesh(new THREE.CylinderGeometry(.06,.06,2.44,16),mat(0xfafaf1),goal,dir*52.5,1.22,z)}const bar=this.mesh(new THREE.CylinderGeometry(.06,.06,7.44,16),mat(0xfafaf1),goal,dir*52.5,2.44,0);bar.rotation.x=Math.PI/2;goal.add(createGoalNet(dir));for(const z of [-34,34]){this.mesh(new THREE.CylinderGeometry(.04,.04,1.7,5),mat(0xffffff),this.world,dir*52.5,.85,z);this.box(.7,.45,.025,0xecd777,this.world,dir*52.5+.35,1.45,z)}}
 }
 // Boards and screens outlive a change of ground, so they sit in the world.
 makeDressing(){
   this.adverts=new Adverts(this.renderer.capabilities.getMaxAnisotropy());
   this.screen=new ScoreScreen();
   this.photographers=createPhotographers();
   this.world.add(createBoards(this.adverts),createScreens(this.screen),this.photographers.group);
 }
 setStadium(id){
   this.venue=id;this.environment.setVenue(id);
   for(const obj of [...this.stands.children])disposeObject(obj);
   const theme=THEMES[id]??THEMES.tokyo;
   this.stands.add(createStandShell(this.textures,theme),createSeats(theme.seat),createMasts());
   this.supporters=createSupporters(this.teams.map(t=>t.shirt));
   this.stands.add(this.supporters.crowd.group);
   this.setWeather(this.weather);
 }
 makePlayers(){
   this.match=this.liveMatch;
   this.adverts.setTeams(this.teams);
   if(this.sidelines) disposeSidelines(this.sidelines);
   this.sidelines=createSidelines(this.teams);this.scene.add(this.sidelines.group);
   for(const model of this.models ?? []) disposePlayer(model);
   this.models = this.match.players.map(p => {
     const model = fuseModel(createPlayer(p, this.teams[p.team]));
     this.playerGroup.add(model.g);
     return model;
   });
 }
 update(dt,playing=true,view=null){
   this.match=view??this.liveMatch;
   easeResolution(this,dt);
   this.environment.update(dt);
   updateSidelines(this.sidelines,this.match,dt,playing);
   const live=this.liveMatch, party=live.celebration?.phase==='celebrate'?live.celebration.team:-1;
   // The boards shout first, then turn into the scorers' colours.
   this.adverts.update(dt,party<0?null:live.celebration.elapsed<1.6?GOAL_ROW:TEAM_ROW+party);
   if(playing)this.photographers.update(dt,party>=0?1:live.flight?.shot||live.setPiece?.shoot?.5:0);
   this.screen.update({teams:this.teams.map(t=>({code:t.code,color:t.shirt})),score:live.score,
     clock:formatClock(Math.floor(live.time)),period:live.ended?'FT':live.half===1?'1ST':'2ND',flash:live.celebration?.phase==='review'?(live.celebration.overturned?'NO GOAL':'VAR'):party>=0?'GOAL!':''});
   if(playing){animateCrowd(this.supporters.crowd,dt,{score:live.score,celebrating:party,ball:this.match.ball,
     // A side pressing near goal brings its supporters to the edge of their seats.
     tension:[0,1].map(t=>(live.owner?.team??live.flight?.from)===t?.5*smoothstep((live.ball.x*live.direction(t)-30)/14):0)});this.supporters.flags.update(dt)}
   for(let i=0;i<this.models.length;i++) {
     this.models[i].g.visible=!this.match.players[i].gone;
     if(this.match.players[i].gone)continue;
     posePlayer(this.models[i],this.match.players[i],this.match.ball,this.match.flight,playing?dt:0);
     updateHands(this.models[i],this.match.players[i],this.match.ball,this.camera,playing?dt:0);
   }
   for(const o of [...this.sidelines.refs,...this.sidelines.reserves.filter(r=>r.up)]) updateHands(o.model,o.state,null,this.camera,playing?dt:0);
   const b=this.match.ball;
   this.rollAxis.set(b.z-this.ball.position.z,0,this.ball.position.x-b.x);
   const travel=this.rollAxis.length();
   if(travel>0 && travel<3){
     const spin=travel*(b.y>.25 ? 2.5 : 1/.11);
     this.ball.rotateOnWorldAxis(this.rollAxis.normalize(),spin);
   }
   this.ball.position.set(b.x,b.y,b.z);
   placeHalo(this,this.match.owner,.08);
 const m=this.match,camera=this.camera;
 const plan=this.director.choose(m,this.mode,this.sidelines.refs[0].state);
 if(plan){
   const shot=plan.fit?fitShot(plan.shot,camera.aspect,plan.fit):plan.shot;
   frameCamera(this,shot,plan.cut?1:damp(dt,6),plan.cut?1:damp(dt,12),plan.focus??null);
   this.onAir=true;
   // Too slow with the soft background: do without it from now on.
   if(this.lens?.amount>.02&&(this.slow=dt>.055?(this.slow??0)+1:0)>15)this.lens=null;
   return;
 }
 let shot=null;const back=this.onAir;this.onAir=false;
 if(this.mode==='tactical')shot=[[.01,118,12],[0,0,0],57];
 else if(this.mode==='follow'){const dir=m.direction(m.owner?.team??m.flight?.from??m.setPiece?.team??m.restart?.team??0);shot=[[b.x-7*dir,6+Math.max(0,b.y-1)*.35,b.z+10],[b.x+dir*.7,b.y+.25,b.z],58]}
 else if(this.mode==='broadcast'){const y=Math.abs(b.x)>33?26:30,ty=Math.max(.65,b.y*.55);shot=[[b.x+5,y,44],[b.x,ty,b.z],THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2*Math.atan(19/Math.hypot(5,y-ty,44-b.z))),27,55)]}
 // Coming back from a close-up is a cut as well.
 frameCamera(this,shot,back?1:damp(dt,2.8),back?1:damp(dt,5))}
 setWeather(id){
   this.weather=id;const w=WEATHER[id];this.environment.setWeather(id);
   this.scene.background.set(w.sky);this.scene.fog.color.set(w.fog);this.scene.fog.far=w.far;
   this.sun.intensity=w.sun;this.ambient.intensity=w.ambient;this.renderer.toneMappingExposure=w.exposure;
   this.sun.color.set(id==='dusk'?0xffb474:0xffeed4);this.sun.position.set(-45,id==='dusk'?28:90,30);
   this.world.traverse(o=>{if(o.material?.map===this.textures.grass)o.material.roughness=id==='rain'?.48:.94});
 }
 setCamera(mode){setCameraMode(this,mode)}
}
