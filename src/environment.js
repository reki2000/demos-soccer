import * as THREE from 'three';
import { lcg } from './seeded.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { disposeObject } from './scene-kit.js';

export const WEATHER = {
  sunny: { label: '晴れ', sky: 0x99c6df, fog: 0xaac8d4, sun: 3.1, ambient: 2.3, exposure: 1.1, far: 650,
    high: 0x2f78bd, low: 0xc3dfec, glow: 0xfff3d2, cover: .42, lights: 0 },
  cloudy: { label: '曇り', sky: 0x8797a2, fog: 0x9aa6ae, sun: 1.1, ambient: 2.1, exposure: 1, far: 480,
    high: 0x6f8391, low: 0xb3bec4, glow: 0xd9dee0, cover: .86, lights: .12 },
  rain: { label: '雨', sky: 0x536674, fog: 0x71818b, sun: .55, ambient: 1.65, exposure: 1.05, far: 340,
    high: 0x46545f, low: 0x87949b, glow: 0x98a2a6, cover: 1.05, lights: .45 },
  dusk: { label: '夕暮れ', sky: 0xc98c7b, fog: 0xd49a81, sun: 1.7, ambient: 1.6, exposure: 1, far: 620,
    high: 0x3c4a7d, low: 0xf0a878, glow: 0xffc27a, cover: .55, lights: 1.1 },
};
const material = (color, extras = {}) => new THREE.MeshLambertMaterial({ color, ...extras });
const mesh = (group, geometry, mat, x, y, z) => {
  const m = new THREE.Mesh(geometry, mat); m.position.set(x,y,z); group.add(m); return m;
};

export function createSurfaceTextures(renderer) {
  const textures = {};
  for (const kind of ['grass','concrete','roof','windows','lights','water']) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const base = { grass:'#b1c092', concrete:'#bbb9b2', roof:'#b3bbc0', windows:'#a9b3b8', lights:'#000000', water:'#90b6be' }[kind];
    ctx.fillStyle = base; ctx.fillRect(0,0,256,256);
    const random = lcg(701);
    for (let i=0;i<(kind==='grass'?15000:kind==='lights'?0:7000);i++) {
      const light = random() > .5;
      ctx.fillStyle = light ? `rgba(255,255,230,${random()*.18})` : `rgba(15,24,16,${random()*.2})`;
      const x=random()*256,y=random()*256;
      if(kind==='grass'){ctx.fillRect(x,y,.8+random(),2+random()*4)}else ctx.fillRect(x,y,1+random()*2,1+random()*2);
    }
    if(kind==='concrete') {
      ctx.strokeStyle='#7a7a7040';ctx.lineWidth=2;ctx.strokeRect(0,0,256,128);
      for(const x of [8,248]) for(const y of [8,120,136,248]){ctx.fillStyle='#6f746e88';ctx.beginPath();ctx.arc(x,y,1.5,0,Math.PI*2);ctx.fill()}
    }
    if(kind==='roof') for(let x=0;x<256;x+=16){ctx.fillStyle='#ffffff44';ctx.fillRect(x,0,2,256);ctx.fillStyle='#1f2a3433';ctx.fillRect(x+3,0,2,256)}
    if(kind==='windows'||kind==='lights') {
      // Facades and their lit rooms share one grid, 12 bays by 8 storeys.
      const rooms=lcg(77);
      for(let x=0;x<12;x++)for(let y=0;y<8;y++){
        const lit=rooms()<.4, tone=rooms(), left=x*256/12+3, top=y*32+7;
        if(kind==='lights'){if(lit){ctx.fillStyle=tone<.7?'#ffd48c':'#dfe9f2';ctx.globalAlpha=.4+tone*.6;ctx.fillRect(left,top,15.4,19);ctx.globalAlpha=1}continue}
        ctx.fillStyle=tone<.5?'#3a5568':'#4b677a';ctx.fillRect(left,top,15.4,19);
        ctx.fillStyle='#d6e4ea55';ctx.fillRect(left,top,15.4,6);
        ctx.fillStyle='#6d777c';ctx.fillRect(left+7,top,1.4,19);
        ctx.fillStyle='#4f585c66';ctx.fillRect(x*256/12,y*32+29,21.4,2.4);
      }
    }
    if(kind==='water') for(let y=0;y<256;y+=8){ctx.strokeStyle='#e0f8fa40';ctx.beginPath();for(let x=0;x<=256;x+=8){const h=y+Math.sin(x*.06+y)*2;x?ctx.lineTo(x,h):ctx.moveTo(x,h)}ctx.stroke()}
    const texture = new THREE.CanvasTexture(canvas);texture.wrapS=texture.wrapT=THREE.RepeatWrapping;texture.colorSpace=THREE.SRGBColorSpace;
    texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    texture.repeat.set(kind==='grass'?4:kind==='roof'?12:kind==='concrete'?6:1,kind==='grass'?32:kind==='windows'||kind==='lights'?1:2);
    textures[kind]=texture;
  }
  return textures;
}

// Sky dome: horizon haze, sun glow and drifting clouds in one shader.
function createSky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { high: { value: new THREE.Color() }, low: { value: new THREE.Color() }, glow: { value: new THREE.Color() },
      sun: { value: new THREE.Vector3(-.4, .8, .3) }, cover: { value: .4 }, time: { value: 0 } },
    vertexShader: 'varying vec3 ray; void main(){ ray = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `
      varying vec3 ray; uniform vec3 high, low, glow, sun; uniform float cover, time;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
      float cloud(vec2 p){ float v = 0., a = .5; for(int i=0;i<5;i++){ v += a*noise(p); p = p*2.03+vec2(17.); a *= .5; } return v; }
      void main(){
        vec3 d = normalize(ray); float h = max(d.y, 0.);
        vec3 color = mix(low, high, pow(smoothstep(0., .75, h), .62));
        float facing = max(dot(d, normalize(sun)), 0.);
        color += glow * (pow(facing, 6.) * .22 + pow(facing, 900.) * 2.);
        float open = smoothstep(.02, .16, h);
        if (open > 0.) {
        // High wind-stretched cloud layer behind the lower cumulus.
        vec2 cirrus = d.xz / (h + .08) * vec2(1.4, 5.) - time * .0015;
        float veil = smoothstep(.48, .83, cloud(cirrus));
        color = mix(color, mix(low, glow, .35), veil * open * (.18 + .25 * cover));
        vec2 p = d.xz / (h + .16) * 1.5 + time * .004;
        float body = cloud(p), depth = smoothstep(1.02 - cover * .72, 1.18 - cover * .55, body);
        float shade = cloud(p + normalize(sun).xz * .12) - body;
        vec3 puff = mix(mix(low, high, .25), mix(glow, vec3(1.), .55), clamp(.62 - shade * 2.6, 0., 1.));
        color = mix(color, puff, depth * open * .92);
        }
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), material);
  // Last of the solid things: only what is left open needs its clouds.
  sky.renderOrder = 9;
  sky.frustumCulled = false;
  return sky;
}

// Buildings merge into one mesh: a tint per block, windows sized in metres.
function tinted(geometry, color) {
  const count = geometry.attributes.position.count, tint = new THREE.Color(color), list = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) tint.toArray(list, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(list, 3));
  return geometry;
}
function block(w, h, d, x, z, turn, color, base = -1, bare = false) {
  const geometry = new THREE.BoxGeometry(w, h, d), uv = geometry.attributes.uv;
  // Box faces come as ±x, ±y, ±z; roofs sample a plain strip of wall.
  for (let face = 0; face < 6; face++) for (let i = face * 4; i < face * 4 + 4; i++) {
    const roof = bare || face === 2 || face === 3, width = face < 2 ? d : w;
    uv.setXY(i, roof ? .001 : uv.getX(i) * Math.max(1, Math.round(width / 3)) / 12, roof ? .001 : uv.getY(i) * Math.max(1, Math.round(h / 3.4)) / 8);
  }
  return tinted(geometry.rotateY(turn).translate(x, base + h / 2, z), color);
}

// A band of hills at a distance, its crest shaped by a few sine waves.
function ridge(radius, height, seed, color) {
  const random = lcg(seed), waves = Array.from({ length: 7 }, (_, i) => [i * 2 + 2 + Math.floor(random() * 3), random() * 6.28, 1 / (i + 1.6)]);
  const position = [], index = [], n = 180;
  for (let i = 0; i <= n; i++) {
    const a = i / n * Math.PI * 2;
    const crest = waves.reduce((sum, [f, p, k]) => sum + Math.sin(a * f + p) * k, 0);
    const y = height * Math.max(.12, .5 + crest * .3 + random() * .03);
    position.push(Math.cos(a) * radius, -2, Math.sin(a) * radius, Math.cos(a) * (radius + 60), y, Math.sin(a) * (radius + 60));
    if (i < n) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material(color, { side: THREE.DoubleSide }));
}

// Steep granite domes with a green skirt, as around Guanabara Bay.
function sugarloaf(w, h, seed) {
  const random = lcg(seed), geometry = new THREE.SphereGeometry(1, 28, 18, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = geometry.attributes.position, colors = new Float32Array(p.count * 3), c = new THREE.Color(), rock = new THREE.Color(0x857d73);
  const a = random() * 6, b = random() * 6;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), angle = Math.atan2(z, x);
    const rough = 1 + .13 * Math.sin(angle * 3 + a) + .06 * Math.sin(angle * 7 + b + y * 9);
    const flare = 1 + Math.max(0, .35 - y) * 1.9;
    p.setXYZ(i, x * w * rough * flare, y ** .8 * h, z * w * rough * flare * .8);
    c.set(0x4c6b45).lerp(rock, Math.max(0, Math.min(1, (y - .3 + Math.sin(angle * 5 + b) * .14) * 2.4)));
    c.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material(0xffffff, { vertexColors: true }));
}

const CITY = {
  tokyo: { count: 300, inner: 165, spread: 330, tones: [0xd4d8d8, 0xb7bfc3, 0xc9c0b2, 0x93a1aa, 0xe4e2da, 0x8a8f96],
    height: r => 14 + r() * 26 + (r() < .28 ? r() * 105 : 0), foot: r => 13 + r() * 16 },
  london: { count: 330, inner: 160, spread: 280, tones: [0xa9705a, 0x93604d, 0xb98a6c, 0xc9b79c, 0x8d8b84, 0xd8cdb8],
    height: r => 8 + r() * 9 + (r() < .05 ? 25 + r() * 70 : 0), foot: r => 10 + r() * 14 },
  rio: { count: 210, inner: 160, spread: 210, tones: [0xefe8d8, 0xe3d3b6, 0xd8b69a, 0xf4f1e8, 0xb9c9cc, 0xd9a07c],
    height: r => 8 + r() * 14 + (r() < .3 ? r() * 38 : 0), foot: r => 9 + r() * 12 },
};

export class StadiumEnvironment {
  constructor(scene, textures) {
    this.scene=scene;this.textures=textures;this.group=new THREE.Group();this.group.name='スタジアム周辺';scene.add(this.group);
    this.sky=createSky();scene.add(this.sky);
    this.rainGeometry=new THREE.BufferGeometry();this.rainPositions=new Float32Array(900*6);
    for(let i=0;i<900;i++){const k=i*6;this.rainPositions[k]=(Math.random()-.5)*135;this.rainPositions[k+1]=Math.random()*45;this.rainPositions[k+2]=(Math.random()-.5)*95;this.rainPositions[k+3]=this.rainPositions[k]+.2;this.rainPositions[k+4]=this.rainPositions[k+1]+1.6;this.rainPositions[k+5]=this.rainPositions[k+2];}
    this.rainGeometry.setAttribute('position',new THREE.BufferAttribute(this.rainPositions,3));
    this.rain=new THREE.LineSegments(this.rainGeometry,new THREE.LineBasicMaterial({color:0xc4dce9,transparent:true,opacity:.38,depthWrite:false}));this.rain.frustumCulled=false;scene.add(this.rain);
    this.weather='sunny';this.time=0;
  }

  setVenue(id) {
    for(const child of [...this.group.children])disposeObject(child);
    this.water=null;
    const rio=id==='rio', random=lcg(231);
    const ground=mesh(this.group,new THREE.PlaneGeometry(1800,1800),material(rio?0x6f8a5c:0x707a70),0,-1.2,0);ground.rotation.x=-Math.PI/2;
    // Paved forecourt around the ground.
    const plaza=mesh(this.group,new THREE.CircleGeometry(128,64),material(0xa5a69c,{map:this.textures.concrete??null}),0,-1.05,0);plaza.rotation.x=-Math.PI/2;
    // A perimeter road separates the pedestrian plaza from the tree belt.
    const road = mesh(this.group, new THREE.RingGeometry(128, 140, 160), material(0x444c50), 0, -1.04, 0);
    road.rotation.x = -Math.PI/2;
    const markings = [];
    for (const r of [128.3, 139.7]) markings.push(new THREE.RingGeometry(r, r+.18, 160));
    for (let i=0; i<120; i++) markings.push(new THREE.RingGeometry(134,134.18,3,1,i*Math.PI/60,.026));
    const paint = mesh(this.group, mergeGeometries(markings), material(0xe5e2ce), 0, -1.01, 0);
    paint.rotation.x = -Math.PI/2;
    markings.forEach(g=>g.dispose());
    this.makeCity(CITY[id]??CITY.tokyo,id,random);
    if(id==='tokyo')this.makeTower(-190,-230);
    if(rio) {
      const waterMat=new THREE.MeshStandardMaterial({color:0x2b86a4,map:this.textures.water,roughness:.22,metalness:.35});
      this.water=mesh(this.group,new THREE.PlaneGeometry(700,1700),waterMat,520,-1.1,0);this.water.rotation.x=-Math.PI/2;
      const shore=mesh(this.group,new THREE.PlaneGeometry(26,1500),material(0xdac79c),166,-1.0,0);shore.rotation.x=-Math.PI/2;
      [[-330,-190,80,150],[-250,-330,70,95],[-400,-20,95,120],[-350,190,85,170],[-190,350,75,90],[60,-430,80,110],[330,-330,42,135],[395,-265,36,70],[300,390,60,90]]
        .forEach(([x,z,w,h],i)=>{const peak=sugarloaf(w,h,90+i);peak.position.set(x,-2,z);this.group.add(peak)});
    }
    const hills=rio?[[560,120,5,0x7f9a86],[700,170,6,0x9fb4b2]]:id==='london'?[[560,34,7,0x7c8f74],[700,48,8,0x97a79a]]:[[560,85,5,0x71867c],[700,150,6,0x93a6ab]];
    for(const args of hills)this.group.add(ridge(...args));
    this.makeTrees(rio,random);
    this.setWeather(this.weather);
  }

  makeCity(style,id,random) {
    const parts=[];
    for(let i=0;i<style.count;i++){
      const a=random()*Math.PI*2, radius=style.inner+Math.sqrt(random())*style.spread;
      const x=Math.cos(a)*radius,z=Math.sin(a)*radius;
      if(id==='rio'&&x>135)continue;
      const w=style.foot(random),d=style.foot(random),h=style.height(random),turn=(Math.floor(a/(Math.PI/6))*.5)%(Math.PI/2);
      const tone=style.tones[Math.floor(random()*style.tones.length)];
      if(h>42){
        // Towers step back above a podium and carry plant rooms on top.
        parts.push(block(w*1.35,h*.16,d*1.35,x,z,turn,tone),block(w,h*.84,d,x,z,turn,tone,h*.16-1),block(w*.5,4,d*.5,x,z,turn,0x82888a,h-1,true));
      } else {
        parts.push(block(w,h,d,x,z,turn,tone));
        if(id==='london'){
          const roof=new THREE.CylinderGeometry(.02,.71,1,4,1).rotateY(Math.PI/4).scale(w,4+random()*2,d).rotateY(turn).translate(x,h+1.2,z);
          const uv=roof.attributes.uv;for(let k=0;k<uv.count;k++)uv.setXY(k,.001,.001);
          parts.push(tinted(roof,0x59545a));
        } else if(random()<.7)parts.push(block(w*.35,2.4,d*.3,x+w*.15,z,turn,0x8f9492,h-1,true));
      }
    }
    this.facade=material(0xffffff,{map:this.textures.windows??null,emissiveMap:this.textures.lights??null,emissive:0xffffff,emissiveIntensity:0,vertexColors:true});
    const city=new THREE.Mesh(mergeGeometries(parts),this.facade);city.name='街並み';
    for(const piece of parts)piece.dispose();
    this.group.add(city);
  }

  // Lattice tower: four curved legs, two decks and a mast.
  makeTower(x,z) {
    const red=material(0xd8502f),white=material(0xeeeae0),parts=[[],[]];
    const spread=y=>16*Math.exp(-y/42)+1.1;
    for(let k=0;k<14;k++){
      const y=k*9,next=y+9;
      for(let i=0;i<4;i++){
        const at=(j,h)=>{const a=j*Math.PI/2+Math.PI/4;return new THREE.Vector3(Math.cos(a)*spread(h),h,Math.sin(a)*spread(h))};
        for(const [from,to,r] of [[at(i,y),at(i,next),.75],[at(i,y),at(i+1,next),.3],[at(i+1,y),at(i,next),.3]]){
          const span=to.clone().sub(from),beam=new THREE.CylinderGeometry(r,r,span.length(),4);
          beam.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),span.normalize())).translate(...from.add(to).multiplyScalar(.5).toArray());
          parts[k%4===2?1:0].push(beam);
        }
      }
    }
    for(const [y,r,h] of [[52,8.5,5],[93,4.2,4]])parts[1].push(new THREE.CylinderGeometry(r,r*.9,h,16).translate(0,y,0));
    parts[0].push(new THREE.CylinderGeometry(.35,.9,30,6).translate(0,140,0));
    parts.forEach((list,i)=>{const part=new THREE.Mesh(mergeGeometries(list),i?white:red);part.position.set(x,-1,z);this.group.add(part);list.forEach(g=>g.dispose())});
  }

  makeTrees(palms,random) {
    const spots=[];
    for(let i=0;i<260;i++){
      const a=random()*Math.PI*2,r=i<150?114+random()*11:145+random()*120;
      if(palms&&Math.cos(a)*r>150)continue;
      spots.push([Math.cos(a)*r,Math.sin(a)*r,.75+random()*.7,random()*6]);
    }
    const crown=new THREE.IcosahedronGeometry(1,1),p=crown.attributes.position;
    for(let i=0;i<p.count;i++){
      // Lumpy foliage rather than a ball; equal positions move together.
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i),k=1+.2*Math.sin(x*7+y*5)*Math.cos(z*6-y*4);
      p.setXYZ(i,x*k,y*k,z*k);
    }
    crown.computeVertexNormals();
    this.trees=new THREE.Group();this.trees.name='木立';
    const stem=new THREE.CylinderGeometry(.16,.32,1,5,1,true),bark=material(0x63553d),leaves=material(0xffffff,{flatShading:true});
    const o=new THREE.Object3D(),color=new THREE.Color();
    // One group for each eighth of the way round: those out of view are skipped.
    for(let part=0;part<8;part++){
    const near=spots.filter(([x,z])=>Math.min(7,Math.floor((Math.atan2(z,x)/Math.PI+1)*4))===part);
    if(!near.length)continue;
    const trunks=new THREE.InstancedMesh(stem,bark,near.length);
    const crowns=new THREE.InstancedMesh(crown,leaves,near.length*2);
    near.forEach(([x,z,size,turn],i)=>{
      const tall=(palms?8:4)*size;
      o.rotation.set(0,turn,0);o.position.set(x,tall/2-1,z);o.scale.set(size,tall,size);o.updateMatrix();trunks.setMatrixAt(i,o.matrix);
      for(let k=0;k<2;k++){
        const w=(palms?2.6:2.9-k*.8)*size;
        o.position.set(x+(k?Math.cos(turn)*size:0),tall-1+(palms?k*.3:1+k*2)*size,z+(k?Math.sin(turn)*size:0));
        o.rotation.set(0,turn+k*.8,palms?(k?.25:-.25):0);o.scale.set(w,palms?.55*size:w*1.05,w*(palms?.7:1));o.updateMatrix();
        crowns.setMatrixAt(i*2+k,o.matrix);crowns.setColorAt(i*2+k,color.setHSL((palms?.3:.27)+random()*.05,.28+random()*.1,.24+random()*.09));
      }
    });
    this.trees.add(trunks,crowns);
    }
    this.group.add(this.trees);
  }

  setWeather(id) {
    this.weather=id;this.rain.visible=id==='rain';
    const w=WEATHER[id],u=this.sky.material.uniforms;
    u.high.value.set(w.high);u.low.value.set(w.low);u.glow.value.set(w.glow);u.cover.value=w.cover;
    u.sun.value.set(-45,id==='dusk'?28:90,30);
    if(this.facade)this.facade.emissiveIntensity=w.lights;
  }

  // From inside the bowl, below its rim, the lower trees outside are hidden.
  hideBehindStands(camera) {
    const {x,y,z}=camera.position;
    this.trees.visible=!(y<14&&Math.abs(x)<70&&Math.abs(z)<52);
  }

  update(dt) {
    this.time+=dt;
    this.sky.material.uniforms.time.value=this.time;
    if(this.water)this.textures.water.offset.x=this.time*.012;
    if(!this.rain.visible)return;
    for(let i=0;i<this.rainPositions.length;i+=6){
      this.rainPositions[i]-=dt*3;this.rainPositions[i+1]-=dt*25;
      if(this.rainPositions[i+1]<.1){this.rainPositions[i+1]=40+Math.random()*5;this.rainPositions[i]=(Math.random()-.5)*135}
      this.rainPositions[i+3]=this.rainPositions[i]+.2;this.rainPositions[i+4]=this.rainPositions[i+1]+1.6;
    }
    this.rainGeometry.attributes.position.needsUpdate=true;
  }
}
