import test from 'node:test';
import assert from 'node:assert/strict';
import {Vector3} from 'three';
import {BasketballMatch,SQUADS,COURT} from '../basketball/simulation.js';
import {createAthlete} from '../basketball/athlete.js';
import {poseAthlete} from '../basketball/athlete-pose.js';
import {jumpHeight,startFall,fallSeconds} from '../basketball/athletic-motion.js';
import {crossoverPoint,CROSSOVERS} from '../basketball/ball-motion.js';
import {lcg} from '../src/seeded.js';

const gap=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const palms=model=>{
  model.g.updateMatrixWorld(true);
  return model.arms.map(a=>a.palmPoint.getWorldPosition(new Vector3()));
};
const DT=1/60;

test('a whole stretch of play never teleports a player or the ball',()=>{
  const game=new BasketballMatch(()=>{},lcg(11));
  let ball={...game.ball}, before=game.players.map(p=>({x:p.x,z:p.z})), restarts=0;
  for(let i=0;i<60*240;i++){
    game.update(DT);
    assert.ok(gap(ball,game.ball)<.45,'ball at '+i+' moved '+gap(ball,game.ball));
    game.players.forEach((p,j)=>{
      const step=Math.hypot(p.x-before[j].x,p.z-before[j].z);
      assert.ok(step<.3,'player '+j+' at '+i+' moved '+step);
    });
    if(game.ballReturn||game.scoredInbound||game.freeThrows)restarts++;
    ball={...game.ball};before=game.players.map(p=>({x:p.x,z:p.z}));
  }
  assert.ok(restarts>0);
});

test('the jump shot sinks, rises and releases near the apex from the hands',()=>{
  const game=new BasketballMatch(()=>{},()=>.5), shooter=game.owner;
  shooter.x=game.basket(0).x-6;
  game.syncHeldBall();
  const model=createAthlete(shooter,SQUADS[0]);
  poseAthlete(model,shooter,game,DT);
  game.shoot();
  let hips=Infinity,height=0;
  while(game.flight.stage==='gather'){
    game.update(DT);
    poseAthlete(model,shooter,game,DT);
    if(game.flight.stage!=='gather')break;
    hips=Math.min(hips,model.pelvis.position.y);
    height=jumpHeight(shooter);
    const progress=game.flight.t*game.flight.duration/game.flight.gather;
    if(progress>.5)assert.ok(Math.min(...palms(model).map(h=>gap(h,game.ball)))<.24);
  }
  assert.ok(hips<.86,'no crouch before the jump: '+hips);
  assert.ok(height>.38,'released too low in the jump: '+height);
});

test('dunks carry the ball over the rim and hang on it, layups finish off one hand',()=>{
  const dunker=new BasketballMatch(()=>{},()=>.05), p=dunker.players[4];
  dunker.owner=p;
  const hoop=dunker.basket(0);
  Object.assign(p,{x:hoop.x-2,z:.4});
  dunker.shoot();
  assert.equal(dunker.flight.style,'dunk');
  assert.ok(dunker.flight.release.y>COURT.rimHeight+.12);
  while(dunker.flight)dunker.update(DT);
  assert.ok(p.jump.hang>0);
  assert.ok(Math.hypot(p.x-hoop.x,p.z)<.9);
  const model=createAthlete(p,SQUADS[0]);
  poseAthlete(model,p,dunker);
  assert.ok(Math.min(...palms(model).map(h=>gap(h,p.jump.grip)))<.3);
  for(let i=0;i<90;i++)dunker.update(DT);
  assert.equal(p.jump,null);

  const layup=new BasketballMatch(()=>{},()=>.9);
  Object.assign(layup.owner,{x:hoop.x-2.2,z:1});
  layup.shoot();
  assert.equal(layup.flight.style,'layup');
});

test('a fouled player goes down, gets up and play restarts on the spot',()=>{
  const events=[];
  const game=new BasketballMatch(type=>events.push(type),()=>.3), victim=game.owner;
  const spot={x:victim.x,z:victim.z};
  game.callFoul(5,victim.id);
  assert.ok(victim.fall);
  const model=createAthlete(victim,SQUADS[0]);
  let lowest=Infinity,seconds=0;
  while(game.pause>0&&seconds<12){
    game.update(DT);seconds+=DT;
    poseAthlete(model,victim,game,DT);
    model.g.updateMatrixWorld(true);
    lowest=Math.min(lowest,model.head.getWorldPosition(new Vector3()).y);
  }
  assert.ok(lowest<.6,'never went to the floor: '+lowest);
  assert.ok(seconds>fallSeconds('barge')*.8);
  assert.equal(victim.fall,null);
  assert.ok(events.includes('inbound'));
  assert.equal(game.owner.team,victim.team);
  assert.ok(Math.hypot(victim.x-spot.x,victim.z-spot.z)<3);
});

test('every crossover meets the floor and ends in the other hand',()=>{
  const p={x:0,z:0,heading:0};
  const from={x:.4,y:.9,z:.3};
  for(const style of Object.keys(CROSSOVERS)){
    const at=t=>crossoverPoint(p,{style,hand:-1,t,duration:1,from});
    assert.ok(gap(at(0),from)<1e-9);
    assert.ok(Math.abs(at(.5).y-.125)<1e-6);
    assert.ok(Math.abs(at(.5).z-CROSSOVERS[style])<1e-6);
    assert.ok(at(1).x<-.3 && at(1).y>1);
  }
});

test('dribbling is low under pressure and high in the open',()=>{
  const heights=[1.3,7].map(distance=>{
    const game=new BasketballMatch(()=>{},()=>.5);
    game.players.filter(p=>p.team===1).forEach((p,i)=>{p.x=game.owner.x+distance;p.z=i*1.5;});
    let top=0;
    for(let i=0;i<150;i++){game.syncHeldBall(DT);if(i>90)top=Math.max(top,game.ball.y);}
    return top;
  });
  assert.ok(heights[0]<heights[1]-.2,heights.join());
});

test('poses stay finite with both feet above the floor through live play',()=>{
  const game=new BasketballMatch(()=>{},lcg(4));
  const models=game.players.map(p=>createAthlete(p,SQUADS[p.team])), v=new Vector3();
  let below=0,frames=0;
  for(let i=0;i<1800;i++){
    game.update(DT);
    game.players.forEach((p,j)=>{
      poseAthlete(models[j],p,game,DT);
      models[j].g.updateMatrixWorld(true);
      for(const leg of models[j].legs){
        leg.ankle.getWorldPosition(v);
        assert.ok(Number.isFinite(v.x+v.y+v.z));
        frames++;
        if(v.y<.05)below++;
      }
    });
  }
  assert.ok(below/frames<.005,below+' of '+frames);
});

test('a foul startled into a fall cancels the jump and any scripted run',()=>{
  const p={jump:{elapsed:.1,duration:.5,height:.4},glide:{},act:{},emote:'fists'};
  startFall(p,'trip');
  assert.ok(!p.jump&&!p.glide&&!p.act&&!p.emote);
});
