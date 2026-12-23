import { damp } from '../src/math.js';
import {arenaSeats} from './stands.js';
import {createCrowd, animateCrowd} from '../src/crowd.js';
import {CourtDirector} from './director.js';
import {createConfetti} from './confetti.js';
import {FocusBlur} from '../src/focus-blur.js';
import {createPhotographers} from '../src/photographers.js';
import {Adverts, ROAR_ROW, TEAM_ROW} from '../src/adverts.js';
import {ScoreScreen} from '../src/score-screen.js';
import {formatClock} from '../src/view-controls.js';
import {updateHands} from '../src/hands.js';
import {createArena} from './arena.js';
import * as THREE from 'three';
import {addMesh as mesh, setCameraMode, initView, placeHalo, frameCamera, fitShot, easeResolution, disposeObject} from '../src/scene-kit.js';
import {createBasketball, createHoopNet} from './equipment.js';
import { COURT } from './simulation.js';
import {shadowAppearance} from './shadows.js';
import {fuseModel} from '../src/fuse.js';
import {createAthlete} from './athlete.js';
import {poseAthlete} from './athlete-pose.js';
import {makeSidelines} from './sideline.js';
import {paintLines} from '../src/pitch-markings.js';
import {lcg} from '../src/seeded.js';

const material = (color, roughness = .8) => new THREE.MeshStandardMaterial({color, roughness, flatShading: true});
function cuboid(parent, dimensions, color, position) {
  return mesh(parent, new THREE.BoxGeometry(...dimensions), material(color), ...position);
}
function woodTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#bf8c58';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const rand = lcg(1249);
  for (let y = 0; y < 512; y += 5) {
    for (let x = -75; x < 1024; x += 75) {
      const left = x + (Math.floor(y / 5) % 3) * 25;
      ctx.fillStyle = 'rgba(255,235,179,' + (0.025 + rand() * .08) + ')';
      ctx.fillRect(left, y, 75, 5);
      ctx.strokeStyle = 'rgba(69,45,29,.18)';
      ctx.strokeRect(left + .5, y + .5, 75, 5);
      ctx.strokeStyle = 'rgba(93,65,35,.07)';
      for (let s = 0; s < 2; s++) {
        ctx.beginPath();
        ctx.moveTo(left + 6, y + 1 + s * 2);
        ctx.lineTo(left + 72, y + 1 + s * 2 + rand());
        ctx.stroke();
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
// Alpha-textured discs give soft visible contact shadows even on GPUs with
// limited real-time shadow resolution. Geometry is shared across ten players.
function shadowTexture() {
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
  const ctx=canvas.getContext('2d');
  const gradient=ctx.createRadialGradient(64,64,3,64,64,63);
  gradient.addColorStop(0,'rgba(9,18,25,.78)');
  gradient.addColorStop(.28,'rgba(9,18,25,.60)');
  gradient.addColorStop(.67,'rgba(9,18,25,.25)');
  gradient.addColorStop(1,'rgba(9,18,25,0)');
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
  return new THREE.CanvasTexture(canvas);
}
function contactShadow(parent,texture,size) {
  const material=new THREE.MeshBasicMaterial({
    map:texture,transparent:true,opacity:.32,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-1,side:THREE.DoubleSide
  });
  const circle=new THREE.Mesh(new THREE.PlaneGeometry(1,1),material);
  circle.rotation.x=-Math.PI/2;
  circle.position.y=.010;
  circle.scale.set(size,size,1);
  circle.renderOrder=2;
  parent.add(circle);
  return circle;
}

export class ArenaScene {
  constructor(container, match, squads) {
    this.container = container;
    this.match = match;
    this.squads = squads;
    initView(this, container, {sky: 0x141c29, fog: [48, 95], pixelRatio: 1.8, exposure: 1.35, fov: 43, near: .15, far: 240,
      position: [0, 18, 25], orbit: {minDistance: 8, maxDistance: 58, maxPolarAngle: Math.PI * .49}, halo: [.36, .47, 36, 0xbdf7d8]});
    this.director=new CourtDirector();
    this.lens=new FocusBlur();
    this.scene.add(new THREE.HemisphereLight(0xeaf5ff, 0x483326, 2.2));
    for (const x of [-11, 11]) for (const z of [-9, 9]) {
      const light = new THREE.SpotLight(0xffffff, 180, 75, Math.PI / 3.5, .65);
      light.position.set(x, 20, z);
      light.target.position.set(0, 0, 0);
      light.castShadow = x === -11 && z === -9;
      light.shadow.mapSize.set(1024, 1024);
      this.scene.add(light, light.target);
    }
    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.nets = [];
    this.makeCourt();
    this.makeArena();
    this.sideline=makeSidelines(this.world,THREE,this.squads);
    this.shadowTexture=shadowTexture();
    this.shadows=[];
    this.ballShadow=contactShadow(this.scene,this.shadowTexture,.49);
    this.playersGroup = new THREE.Group();
    this.scene.add(this.playersGroup);
    this.models = [];
    this.makePlayers();
    this.ball = createBasketball();
    this.scene.add(this.ball);
    this.spinAxis = new THREE.Vector3();
    this.hips = new THREE.Vector3();
  }
  makeCourt() {
    cuboid(this.world,[62,.5,50],0x1f2a35,[0,-.29,0]);
    // Painted apron frames the boards.
    cuboid(this.world,[31.6,.02,17.4],0x24435c,[0,-.032,0]);
    mesh(this.world,new THREE.PlaneGeometry(COURT.length,COURT.width),
      new THREE.MeshStandardMaterial({map:woodTexture(),roughness:.49,metalness:.04}),0,-.014,0).rotation.x = -Math.PI/2;
    // The painted areas take the home club's colour.
    for (const side of [-1,1]) {
      mesh(this.world,new THREE.PlaneGeometry(5.8,4.9),new THREE.MeshStandardMaterial({color:0x2c5a7c,transparent:true,opacity:.82,roughness:.5}),
        side*11.1,-.008,0).rotation.x=-Math.PI/2;
    }
    const w=.06;
    this.world.add(paintLines(w,0xfff0d3,-.002,({stripe,arc})=>{
      for(const z of [-7.5,7.5])stripe(0,z,28+w,w);
      for(const x of [-14,0,14])stripe(x,0,w,15);
      arc(0,0,1.8);
      const corner=Math.asin(COURT.cornerZ/COURT.threeRadius), cornerX=COURT.basketX-COURT.threeRadius*Math.cos(corner);
      for(const dir of [-1,1]){
        const inward=dir>0?Math.PI:0;
        stripe(dir*8.2,0,w,4.9+w);
        for(const z of [-2.45,2.45])stripe(dir*11.1,z,5.8,w);
        arc(dir*8.2,0,1.8);
        for(const z of [-COURT.cornerZ,COURT.cornerZ])stripe(dir*(cornerX+14)/2,z,14-cornerX,w);
        arc(dir*COURT.basketX,0,COURT.threeRadius,inward-corner,inward+corner);
      }
    }));
    for (const dir of [-1,1]) {
      cuboid(this.world,[.16,3.35,.18],0x677987,[dir*14.4,1.55,0]);
      const boardX = dir * (COURT.basketX + .38);
      cuboid(this.world,[14.4-Math.abs(boardX),.12,.15],0x667681,[(dir*14.4+boardX)/2,3.30,0]);
      const board = cuboid(this.world,[.055,1.05,1.8],0xdceaf0,[boardX,3.425,0]);
      board.material.transparent=true;board.material.opacity=.30;board.material.roughness=.12;
      traceBoard(this.world,boardX-dir*.032);
      cuboid(this.world,[.15,.065,.13],0xce5226,[dir*(COURT.basketX+.30),COURT.rimHeight,0]);
      const ring = mesh(this.world,new THREE.TorusGeometry(.234,.01,12,48),material(0xec6d37,.36),dir*COURT.basketX,COURT.rimHeight,0);
      ring.rotation.x = -Math.PI/2;
      const net = createHoopNet();
      net.position.copy(ring.position);
      this.world.add(net);
      this.nets.push(net);
    }
    function traceBoard(group,x) {
      const pts = [[x,3.12,-.32],[x,3.55,-.32],[x,3.55,.32],[x,3.12,.32],[x,3.12,-.32]];
      const geometry=new THREE.BufferGeometry().setFromPoints(pts.map(p=>new THREE.Vector3(...p)));
      group.add(new THREE.Line(geometry,new THREE.LineBasicMaterial({color:0xd96b39})));
    }
  }
  makeArena() {
    this.adverts=new Adverts(this.renderer.capabilities.getMaxAnisotropy());
    this.screen=new ScoreScreen();
    this.dressArena();
    this.makeCrowd();
    // Two rows of lenses on each baseline, clear of the stanchion.
    const places=[];
    for(const end of [-1,1])for(const side of [-1,1])for(let i=0;i<3;i++)places.push({x:end*(15.55+i%2*.12),z:side*(2.9+i*1.5),end});
    this.photographers=createPhotographers(83,places);
    this.confetti=createConfetti();
    this.world.add(this.photographers.group,this.confetti.mesh);
  }
  // Club colours hang from the roof and cover the lanes.
  dressArena() {
    if(this.arena)disposeObject(this.arena.group);
    this.adverts.boards.length=0;
    this.adverts.setTeams(this.squads.map(s=>({shirt:s.color,shorts:s.trim,cheer:`${s.city}!! ${s.code}`})));
    this.arena=createArena(this.adverts,this.screen,this.squads);
    this.world.add(this.arena.group);
  }
  makePlayers() {
    for (const model of this.models) disposeObject(model.g,true);
    this.shadows.forEach(shadow=>disposeObject(shadow));
    this.shadows=this.match.players.map(()=>contactShadow(this.scene,this.shadowTexture,.78));
    this.models = this.match.players.map(p => {
      const model = fuseModel(createAthlete(p,this.squads[p.team]));
      this.playersGroup.add(model.g);
      return model;
    });
  }
  makeCrowd() {
    if(this.crowd)disposeObject(this.crowd.group);
    this.crowd=createCrowd(this.squads.map(s=>s.color),arenaSeats(lcg(795)),795);
    this.world.add(this.crowd.group);
  }
  setSquads(squads) {
    this.squads=squads;this.makePlayers();this.dressArena();this.makeCrowd();
    this.sideline.dispose();
    this.confetti.stop();
    this.sideline=makeSidelines(this.world,THREE,this.squads);
  }
  setCamera(mode) {
    setCameraMode(this,mode);
  }
  // A substitute has come on: a new face in the same jersey.
  refreshLooks() {
    this.match.players.forEach((p,i)=>{
      const old=this.models[i];
      if(old.look===p.look)return;
      const model=fuseModel(createAthlete(p,this.squads[p.team]));
      model.look=p.look;
      disposeObject(old.g,true);
      this.playersGroup.add(model.g);
      this.models[i]=model;
    });
  }
  // `view` is what the cameras see: the live match, or a recording of it.
  update(dt, gameDt = dt, view = this.match) {
    easeResolution(this,dt);
    const live=this.match, replay=view!==live;
    if(replay!==this.wasReplay || this.shownCut!==view.replay?.cut) {
      // A cut in time: nobody turns or straightens up from where he was.
      for(const model of this.models)model.yaw=undefined;
      this.wasReplay=replay;this.shownCut=view.replay?.cut;
    }
    this.refreshLooks();
    for (const model of this.models) {
      const p = view.players[model.playerId];
      poseAthlete(model,p,view,dt);
      updateHands(model,p,view.ball,this.camera,dt,{radius:.12,reach:6.4});
      const shadow=shadowAppearance(Math.max(0,model.pelvis.getWorldPosition(this.hips).y-.95*model.heightScale),.84);
      const floorShadow=this.shadows[p.id];
      floorShadow.position.set(this.hips.x,.012,this.hips.z);
      floorShadow.scale.set(shadow.radius,shadow.radius,1);
      floorShadow.material.opacity=shadow.opacity;
    }
    if(!replay)this.sideline.update(live,live.ended ? dt : gameDt);
    for(const o of [...this.sideline.officials,...this.sideline.people])updateHands(o.model,o.state,null,this.camera,dt,{reach:6.4});
    const {score,clock,quarter,ended}=this.match;
    if(this.lastScore && (score[0]>this.lastScore[0] || score[1]>this.lastScore[1])){
      this.roar=live.moment?.big ? 5 : 2.6;
      this.roarTeam=Number(score[1]>this.lastScore[1]);
    }
    this.lastScore=[...score];
    this.roar=Math.max(0,(this.roar??0)-dt);
    const champion=live.after&&!live.after.tie ? live.after.team : -1;
    this.adverts.update(dt,champion>=0 ? TEAM_ROW+champion : this.roar>3.6||this.roar>0&&!live.moment?.big ? ROAR_ROW : this.roar>0 ? TEAM_ROW+this.roarTeam : null);
    if(gameDt>0||ended)this.photographers.update(dt,champion>=0&&live.after.t<12 ? 1 : live.moment?.big&&live.moment.t<2.5 ? .8 : live.flight?.kind==='shot' ? .25 : 0);
    if(champion>=0&&!this.confetti.mesh.visible)this.confetti.start([this.squads[champion].color,this.squads[champion].trim,0xf5efe0]);
    else if(!ended)this.confetti.stop();
    this.confetti.update(dt);
    this.screen.update({teams:this.squads,score,clock:formatClock(Math.max(0,Math.ceil(clock))),period:ended ? 'FINAL' : quarter>4 ? 'OT'+(quarter>5 ? quarter-4 : '') : 'Q'+quarter});
    if(gameDt>0 || ended)animateCrowd(this.crowd,dt,{score,strength:.8,ball:this.match.ball,
      tension:[0,1].map(t=>this.match.flight?.team===t && this.match.flight.kind==='shot' ? .5 : 0),
      celebrating:ended && score[0]!==score[1] ? Number(score[1]>score[0]) : live.moment?.big&&live.moment.t<4 ? live.moment.team : -1});
    // From the rafters the rig would hide the court.
    this.arena.rig.visible=this.camera.position.y<13.5;
    const b=view.ball;
    this.ball.position.set(b.x,b.y,b.z);
    const ballShade=shadowAppearance(b.y,.54);
    this.ballShadow.position.set(b.x,.014,b.z);
    this.ballShadow.material.opacity=ballShade.opacity;
    this.ballShadow.scale.set(ballShade.radius,ballShade.radius,1);
    const shot=view.flight, ft=view.freeThrows;
    const release=shot?.stage==='air' ? shot.release : ft?.state==='flight' ? ft.start : null;
    if(release){
      const end=shot?.end ?? ft.end;
      this.spinAxis.set(end.z-release.z,0,release.x-end.x).normalize();
      const backspin=shot?.kind==='pass' ? 5 : 12;
      this.ball.rotateOnWorldAxis(this.spinAxis,-gameDt*backspin);
    } else if(view.owner && view.ballControl?.mode==='dribble'){
      this.ball.rotateZ(gameDt*2*view.ballControl.hand);
    }
    for(const net of this.nets){
      const fall=view.scoredInbound;
      const t=fall?.from && Math.abs(net.position.x-fall.from.x)<.3 ? fall.time : 0;
      const pull=t<.65 ? Math.sin(Math.PI*t/.65)**2 : 0;
      net.morphTargetInfluences[0]=pull;
    }
    placeHalo(this,replay ? null : live.owner,.06);
    const crew=this.sideline.officials;
    const plan=this.director.choose(view,this.mode,{referee:crew.find(o=>o.step&&!o.step.at)??crew[0],coaches:this.sideline.coaches.map(o=>o.state)});
    // An official in front of the replay camera was not there at the time.
    const lens=replay&&plan ? plan.shot[0] : null;
    for(const o of crew)o.model.g.visible=!lens||Math.hypot(o.state.x-lens[0],o.state.z-lens[2])>4;
    const back=this.onAir;
    this.onAir=!!plan;
    if(plan) {
      const shot=plan.fit ? fitShot(plan.shot,this.camera.aspect,plan.fit) : plan.shot;
      frameCamera(this,shot,plan.cut ? 1 : damp(dt,7),plan.cut ? 1 : damp(dt,12),plan.focus??null);
      if(this.lens?.amount>.02&&(this.slow=dt>.055 ? (this.slow??0)+1 : 0)>15)this.lens=null;
      return;
    }
    const ball=this.match.ball, dir=this.match.direction(this.match.possession);
    const framing=this.mode==='free' ? null : this.mode==='tactical' ? [[.01,37,.01],[0,0,0],46]
      : this.mode==='follow' ? [[ball.x-dir*5,8,ball.z+12],[ball.x,.8,ball.z],48]
      : [[ball.x*.27,17.2,24],[ball.x*.27,.3,ball.z*.20],44];
    // On a narrow screen the follow camera backs off and keeps up more closely.
    const narrow=this.mode==='follow' && this.camera.aspect<1.2;
    // Coming back from a close-up is a cut as well.
    frameCamera(this,narrow?fitShot(framing,this.camera.aspect,{wanted:1.15,limit:1.8}):framing,back&&framing ? 1 : damp(Math.min(dt,.08),narrow?3:1.55));
  }
  dispose() {
    this.resize.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
