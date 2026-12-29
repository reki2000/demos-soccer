import {GoalNet} from './goal-net.js';
import { createMatchBall } from './match-ball.js';
import { createPitchMarkings } from './pitch-markings.js';
import {createStandShell} from './stand-shell.js';
import {createSurfaceTextures, StadiumEnvironment, WEATHER} from './environment.js';
import * as THREE from 'three';
import {createSidelines, updateSidelines, disposeSidelines} from './sidelines.js';
import {animateCrowd, easeCrowd} from './crowd.js';
import {Adverts, GOAL_ROW, TEAM_ROW} from './adverts.js';
import {Director} from './director.js';
import {FocusBlur} from './focus-blur.js';
import {createPhotographers} from './photographers.js';
import {ScoreScreen} from './score-screen.js';
import {createSupporters, createSeats, createBoards, createScreens, createMasts} from './venue.js';
import {formatClock} from './view-controls.js';
import {updateHands} from './hands.js';
import {fuseModel} from './fuse.js';
import {FarPeople} from './far-people.js';
import {lcg} from './seeded.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {createPlayer, posePlayer, disposePlayer} from './player.js';
import {addMesh,setCameraMode,initView,placeHalo,frameCamera,fitShot,disposeObject,easeResolution} from './scene-kit.js';
import {damp, smoothstep} from './math.js';
const mat=(c)=>new THREE.MeshStandardMaterial({color:c,roughness:.85,flatShading:true});
const THEMES={
 tokyo:{seat:0x2f5d8c,concrete:0xb0b4ae,facade:0xdfe2de},
 london:{seat:0x8c2f38,concrete:0xa39c92,facade:0xa9705a},
 rio:{seat:0xd9b440,concrete:0xb8b3a6,facade:0xe9e6da},
};
// Five looked-up points soften every shadow edge; two are hardly different in
// a map this fine, and they are needed for nearly every pixel.
THREE.ShaderChunk.shadowmap_pars_fragment=THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  /float phi = interleavedGradientNoise\( gl_FragCoord\.xy \) \* PI2;\s*shadow = \([\s\S]*?\) \* 0\.2;/,
  `float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;
  vec2 aside = vec2( cos( phi ), sin( phi ) ) * radius * .7;
  shadow = .5 * ( texture( shadowMap, vec3( shadowCoord.xy + aside, shadowCoord.z ) ) + texture( shadowMap, vec3( shadowCoord.xy - aside, shadowCoord.z ) ) );`);
// People farther away than this, seen through a 90° lens, are drawn plainly.
const PLAIN=15;
export class StadiumScene{
 constructor(container,match,teams){this.match=match;this.liveMatch=match;this.teams=teams;initView(this,container,{sky:0xafc3c1,fog:[150,650],pixelRatio:1.5,exposure:1.25,stencil:true,fov:47,near:.2,far:1800,position:[-7,6,10],orbit:{minDistance:14,maxDistance:180,maxPolarAngle:Math.PI/2-.06},halo:[.8,1,32,0xdafa88]});this.director=new Director();this.lens=new FocusBlur();this.ambient=new THREE.HemisphereLight(0xdceff5,0x526742,2.6);this.scene.add(this.ambient);this.sun=new THREE.DirectionalLight(0xffeed4,3.3);this.sun.position.set(-45,90,30);this.sun.castShadow=true;this.sun.shadow.mapSize.set(2048,2048);Object.assign(this.sun.shadow.camera,{left:-90,right:90,top:90,bottom:-90,far:230});this.sun.shadow.bias=-.001;this.scene.add(this.sun);
  // Only what stands still is in the shadow map, so it is drawn once per
  // change; FarPeople lays down the shadows of everybody who moves.
  this.renderer.shadowMap.autoUpdate=false;this.scene.onBeforeRender=(renderer,scene,camera)=>this.easeDetail(camera);
  this.world=new THREE.Group();this.scene.add(this.world);this.textures=createSurfaceTextures(this.renderer);this.environment=new StadiumEnvironment(this.scene,this.textures);this.weather='sunny';this.makeField();this.makeDressing();this.stands=new THREE.Group();this.world.add(this.stands);this.setStadium('tokyo');this.ball=createMatchBall();this.ball.castShadow=false;this.scene.add(this.ball);this.playerGroup=new THREE.Group();this.scene.add(this.playerGroup);this.makePlayers();this.rollAxis=new THREE.Vector3()}
 mesh(geo,material,parent,x,y,z){return addMesh(parent,geo,material,x,y,z)}
 box(w,h,d,c,parent,x,y,z){return this.mesh(new THREE.BoxGeometry(w,h,d),typeof c==='number'?mat(c):c,parent,x,y,z)}
 makeField(){// The turf covers most of the picture: drawn before the ground beneath it.
  this.box(126,.8,90,0x596c59,this.world,0,-.65,0).renderOrder=2;this.box(124,.18,85,0x477e45,this.world,0,-.1,0).renderOrder=1;
  // Keep sharp mowing boundaries, but vary the grass within each pass.
  const random=lcg(10568), soil=new THREE.Color(0xb09a60);
  const stripes=Array.from({length:20},(_,i)=>{
    const stripe=new THREE.BoxGeometry(5.25,.08,68,10,1,128).translate(-49.875+i*5.25,0,0);
    const pos=stripe.attributes.position, colors=[], tone=new THREE.Color(i%2?0x549249:0x639f4e);
    for(let j=0;j<pos.count;j++){
      const x=Math.abs(pos.getX(j)), z=pos.getZ(j);
      const wear=Math.exp(-(((51.5-x)/2.2)**2+(z/4.6)**2))
        +.48*Math.exp(-((41.5-x)**2+z*z))+.32*Math.exp(-(x*x+z*z)/4);
      const cross=Math.floor((z+34)/5.25)%2;
      const color=tone.clone().lerp(soil,wear*(.32+.48*random()));
      colors.push(...color.multiplyScalar(.91+.1*random()+.08*cross).toArray());
    }
    stripe.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    return stripe;
  });
  this.turf=this.mesh(mergeGeometries(stripes),new THREE.MeshLambertMaterial({vertexColors:true,map:this.textures.grass,emissive:new THREE.Color(.022,.018,.016)}),this.world,0,0,0);
  // Dry turf is matt; only the wet one shines and needs the dearer material.
  this.turf.userData={dry:this.turf.material,wet:new THREE.MeshStandardMaterial({vertexColors:true,map:this.textures.grass,bumpMap:this.textures.grass,bumpScale:.025,roughness:.48})};
  stripes.forEach(s=>s.dispose());
  this.world.add(createPitchMarkings());this.nets=[-1,1].map(dir=>new GoalNet(dir));for(const net of this.nets)this.world.add(net.group);for(const dir of [-1,1]){for(const z of [-34,34]){this.mesh(new THREE.CylinderGeometry(.04,.04,1.7,5),mat(0xffffff),this.world,dir*52.5,.85,z);this.box(.7,.45,.025,0xecd777,this.world,dir*52.5+.35,1.45,z)}}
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
   const people=this.people=[...this.models,...this.sidelines.actors.map(a=>a.model)];
   for(const model of people)model.g.traverse(o=>{o.castShadow=false});
   const patterns=[...new Set(this.models.map(m=>m.look.pattern).filter(Boolean))];
   this.farPeople?.dispose();
   this.farPeople=new FarPeople(people,patterns,people.flatMap((m,i)=>(m.extra??[]).map(part=>[i,...part])),this.ball);
   this.scene.add(this.farPeople.group);
   this.setWeather(this.weather);
 }
 // Just before a picture is drawn: who and what is close enough for detail.
 easeDetail(camera){
   easeCrowd(this.supporters.crowd,camera);
   this.environment.hideBehindStands(camera);
   const lens=Math.tan(THREE.MathUtils.degToRad(camera.fov)/2),{x,y,z}=camera.position,{shown,present}=this.farPeople;
   this.people.forEach((model,i)=>{
     const gone=i<this.models.length&&!!this.match.players[i].gone,at=model.g.position;
     const size=Math.hypot(at.x-x,at.y+1-y,at.z-z)*lens;
     // A little slack, so that nobody flickers between the two.
     const near=!gone&&(size<PLAIN*(model.g.visible?1.06:1)||model===this.people[this.models.length]&&this.sidelines.refs[0].card.visible);
     model.g.visible=near;
     shown[i]=near||gone?0:1;
     present[i]=gone?0:1;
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
     // Twelve seconds pass in one: the big screen shows every third.
     clock:formatClock(Math.floor(live.time/3)*3),period:live.ended?'FT':live.half===1?'1ST':'2ND',flash:live.celebration?.phase==='review'?(live.celebration.overturned?'NO GOAL':'VAR'):party>=0?'GOAL!':''});
   if(playing){animateCrowd(this.supporters.crowd,dt,{score:live.score,celebrating:party,ball:this.match.ball,
     // A side pressing near goal brings its supporters to the edge of their seats.
     tension:[0,1].map(t=>(live.owner?.team??live.flight?.from)===t?.5*smoothstep((live.ball.x*live.direction(t)-30)/14):0)});this.supporters.flags.update(dt)}
   for(let i=0;i<this.models.length;i++) {
     if(this.match.players[i].gone)continue;
     posePlayer(this.models[i],this.match.players[i],this.match.ball,this.match.flight,playing?dt:0);
     if(this.models[i].g.visible)updateHands(this.models[i],this.match.players[i],this.match.ball,this.camera,playing?dt:0);
   }
   for(const o of [...this.sidelines.refs,...this.sidelines.reserves.filter(r=>r.up)]) if(o.model.g.visible)updateHands(o.model,o.state,null,this.camera,playing?dt:0);
   const b=this.match.ball;
   this.rollAxis.set(b.z-this.ball.position.z,0,this.ball.position.x-b.x);
   const travel=this.rollAxis.length();
   if(travel>0 && travel<3){
     const spin=travel*(b.y>.25 ? 2.5 : 1/.11);
     this.ball.rotateOnWorldAxis(this.rollAxis.normalize(),spin);
   }
   this.ball.position.set(b.x,b.y,b.z);
   if(playing)for(const net of this.nets)net.update(dt,b);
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
   this.turf.material=this.turf.userData[id==='rain'?'wet':'dry'];
   // The faint sheen that matt grass has in sunlight.
   this.turf.userData.dry.emissiveIntensity=w.sun/WEATHER.sunny.sun*(id==='dusk'?.5:1);
   this.renderer.shadowMap.needsUpdate=true;
   this.farPeople?.setSun(this.sun.position,w.ambient,w.sun);
 }
 setCamera(mode){setCameraMode(this,mode)}
}
