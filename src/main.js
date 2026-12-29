import {createPortrait} from './portrait.js';
import {setupViewControls,bindChoice,bindToggle,bindPlayback,bindFullscreen,bindAudioButtons,bindTeamSelects,setPlayButton,sharpContext,formatClock} from './view-controls.js';
import {Highlights} from './highlights.js';
import {Commentary} from './commentary.js';
import {assignProfiles,playerPosition} from './roster.js';
import {Match,countries} from './simulation.js';
import {StadiumScene} from './scene.js';
import {mountGpuPicker} from './gpu.js';
import {ArenaAudio} from '../basketball/audio.js';
const $=id=>document.getElementById(id);
const teams=[countries[0],countries[1]];let activeTeam=0,playing=true,speed=1,toastTimer;
const arenaAudio=new ArenaAudio();
arenaAudio.speechRate=2.14; // 1.5x the previous 1.43 Japanese play-by-play rate.
arenaAudio.splitVoices=true;
arenaAudio.voicePreference='male'; // Prefer installed Japanese male voices.
function toast(title,subtitle){
  const el=$('event-toast');
  const central=['KICK OFF','GOAL!','GOAL KICK','CORNER KICK','THROW IN','FOUL','HALF TIME','SECOND HALF','FULL TIME','OFFSIDE','YELLOW CARD','RED CARD','PENALTY','VAR CHECK','NO GOAL'].includes(title);
  const scoreEvent=title==='GOAL!'||title==='FULL TIME';
  el.classList.toggle('center-event',central);el.classList.toggle('score-event',scoreEvent);
  el.classList.toggle('card-yellow',title==='YELLOW CARD');el.classList.toggle('card-red',title==='RED CARD');
  el.replaceChildren(document.createTextNode(title));
  if(scoreEvent){
    const score=document.createElement('b');score.className='event-score';score.textContent=match.score.join(' : ');el.appendChild(score);
    const names=document.createElement('small');names.className='event-teams';names.textContent=teams[0].name+'  —  '+teams[1].name;el.appendChild(names);
  }
  const sub=document.createElement('span');sub.textContent=subtitle;el.appendChild(sub);el.classList.add('visible');
  if(title==='GOAL!')arenaAudio.react('score');
  if(['FOUL','OFFSIDE','PENALTY','NO GOAL'].includes(title))arenaAudio.react('foul');
  if(['HALF TIME','FULL TIME','SECOND HALF'].includes(title))arenaAudio.react('quarter');
  if(['SHOT','SAVED','BLOCKED','GOAL KICK','CORNER KICK'].includes(title))arenaAudio.react('shot');
  if(['GOAL KICK','CORNER KICK'].includes(title))arenaAudio.effect('kick');
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('visible'),scoreEvent?(title==='FULL TIME'?3500:2300):central?1600:2300);
}
const highlights=new Highlights((clip,index,total)=>{
  showBadge(`REPLAY ${index+1} / ${total} · SLOW MOTION`);
});
function showBadge(text,skippable=false){const el=$('replay-badge');el.hidden=!text;el.disabled=!skippable;if(text&&el.textContent!==text)el.textContent=text}
$('replay-badge').addEventListener('click',()=>highlights.skipInstant());

const commentary=new Commentary(caption=>{
  if(!caption)return false;
  const log=$('commentary'), line=document.createElement('p');
  const analyst=caption.role==='analysis';
  line.className=analyst?'analyst':'play';
  const label=document.createElement('span');
  label.textContent=caption.clock+' '+(analyst?'解説・大沢':'実況・桜井');
  line.append(label,document.createTextNode(caption.text));
  log.append(line);
  const limit=matchMedia('(max-width: 600px), (max-height: 480px)').matches?3:4;
  while(log.childElementCount>limit)log.firstElementChild.remove();
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const shift=line.offsetHeight;
    for(const row of log.children)row.animate(
      [{transform:'translateY('+shift+'px)'},{transform:'translateY(0)'}],
      {duration:250,easing:'ease-out'});
  }
  return playing&&arenaAudio.speak(caption.text,true,caption.role,caption.category);
},Math.random,()=>!!arenaAudio.speech);
new ResizeObserver(entries=>{const height=entries[0].contentRect.height;$('viewport').style.setProperty('--caption-offset',Math.ceil(height+40)+'px')}).observe($('commentary'));
const match=new Match((title,subtitle)=>{toast(title,subtitle);commentary.event(title,match,teams);highlights.event(title,match)});assignProfiles(match,teams);let displayMatch=match;let scene;
try{scene=new StadiumScene($('viewport'),match,teams);mountGpuPicker(scene);$('loading').remove()}catch(error){$('loading').textContent='3D表示を開始できませんでした。WebGL対応ブラウザで開いてください。';console.error(error)}
bindTeamSelects(countries,teams,c=>`${c.name} / ${c.code}`,()=>{refreshTeams();restart()});
function refreshTeams(){assignProfiles(match,teams);for(let i=0;i<2;i++){const side=i===0?'home':'away',c=teams[i];$(side+'-flag').textContent=c.flag;$(side+'-select-flag').textContent=c.flag;$(side+'-code').textContent=c.code;$('stat-'+side).textContent=c.english;document.querySelector('.'+side+'-color').style.background='#'+c.shirt.toString(16).padStart(6,'0')}scene?.makePlayers()}
function setPlaying(value){playing=value;arenaAudio.setPlaying(value);setPlayButton(value);$('live-label').textContent=highlights.active?(value?'HIGHLIGHTS':'REPLAY PAUSED'):match.ended?'FULL TIME':value?'LIVE MATCH':'PAUSED'}
function restart(){$("commentary").replaceChildren();arenaAudio.stopSpeech();highlights.reset();$('replay-badge').hidden=true;match.reset();displayMatch=match;assignProfiles(match,teams);setPlaying(true);commentary.reset(match,teams);toast('KICK OFF',`${teams[0].name} vs ${teams[1].name}`);updateStats()}
bindToggle('commentary-toggle',on=>{$('commentary').replaceChildren();commentary.setEnabled(on);$('commentary').hidden=!on;$('viewport').classList.toggle('captions-on',on)});
bindToggle('player-overlays');
bindPlayback(()=>{if(match.ended&&!highlights.active)restart();else setPlaying(!playing)},restart);
const venues={tokyo:['TOKYO NATIONAL','TOKYO, JAPAN','68,000 SEATS · DAYLIGHT','☀'],london:['LONDON PARK','LONDON, ENGLAND','90,000 SEATS · OVERCAST','☁'],rio:['RIO ARENA','RIO DE JANEIRO, BRAZIL','78,000 SEATS · SUNSHINE','☀']};
$('stadium-select').addEventListener('change',e=>{const id=e.target.value,v=venues[id];scene?.setStadium(id);$('venue-label').textContent=v[0];$('stadium-city').textContent=v[1];$('stadium-info').textContent=v[2];updateWeatherLabel();$('stadium-preview').style.background=id==='london'?'linear-gradient(115deg,#64414b,#29343a)':id==='rio'?'linear-gradient(115deg,#727745,#304b38)':''});
function updateWeatherLabel(){
  const weather=$('weather-select').value;
  $('weather').textContent={sunny:'☀',cloudy:'☁',rain:'☂',dusk:'◒'}[weather];
  $('stadium-info').textContent=venues[$('stadium-select').value][2].split('·')[0]+'· '+{sunny:'SUNSHINE',cloudy:'OVERCAST',rain:'RAIN',dusk:'SUNSET'}[weather];
}
$('weather-select').addEventListener('change',e=>{scene?.setWeather(e.target.value);updateWeatherLabel()});

const descriptions={balanced:'攻守のバランスを保ち、空いたスペースへ展開。',possession:'近い味方へのパスを増やし、ボールを保持。',counter:'奪った瞬間に前進し、素早くゴールを狙う。',press:'複数の選手がボールに寄せ、高い位置で奪う。'};
function refreshTactics(){$('formation').value=match.settings[activeTeam].formation;$('tactic').value=match.settings[activeTeam].tactic;$('tactic-description').textContent=descriptions[$('tactic').value]}
bindChoice('team',team=>{activeTeam=Number(team);refreshTactics()},false);
$('formation').addEventListener('change',e=>match.settings[activeTeam].formation=e.target.value);$('tactic').addEventListener('change',e=>{match.settings[activeTeam].tactic=e.target.value;refreshTactics()});
const cameras={broadcast:['BROADCAST CAMERA','ボールを追う、テレビ中継スタイル。'],tactical:['TACTICAL CAMERA','ピッチ全体を俯瞰して、選手の配置を確認。'],follow:['PLAYER FOLLOW','ボールの近くを、低い位置から追従。'],free:['FREE CAMERA','ドラッグで回転・スクロールでズーム。']};
setupViewControls({
  camera:mode=>{scene?.setCamera(mode);$('camera-label').textContent=cameras[mode][0];$('camera-help').textContent=cameras[mode][1]},
  speed:value=>{speed=Number(value);arenaAudio.setSpeed(speed)},
});
bindFullscreen();
bindAudioButtons(arenaAudio,()=>playing);
function updateStats(){updatePlayerCard();const t=match.time;$('match-time').textContent=formatClock(Math.floor(t));$('period').textContent=match.ended?'FT':match.restart?.type==='halftime'?'HT':match.half===1?'1ST':'2ND';for(let i=0;i<2;i++){const side=i===0?'home':'away';$(side+'-score').textContent=match.score[i];$(side+'-shots').textContent=match.shots[i];$(side+'-passes').textContent=match.passes[i];$(side+'-corners').textContent=match.corners[i];$(side+'-offsides').textContent=match.offsides[i];const {yellow,red}=match.cards[i];$(side+'-cards').textContent=red?`${yellow}+${red}`:yellow;$(side+'-cards').title=`警告 ${yellow} · 退場 ${red}`;const reds=$(side+'-reds');if(reds.childElementCount!==red)reds.replaceChildren(...Array.from({length:red},()=>document.createElement('b')))}const possession=Math.round(match.possession[0]/(match.possession[0]+match.possession[1])*100);$('home-possession').innerHTML=possession+'<span>%</span>';$('away-possession').innerHTML=(100-possession)+'<span>%</span>';$('possession-fill').style.width=possession+'%'}
new ResizeObserver(([entry])=>{
  $('viewport').style.setProperty('--profile-height',entry.target.offsetHeight+'px');
}).observe($('player-card'));
const showPortrait=createPortrait($('player-face'));
function updatePlayerCard(){
  const view=displayMatch;const player=view.celebration?view.players[view.celebration.scorer]:view.owner??(view.flight?view.players[view.flight.passer]:null);
  const card=$('player-card');
  card.hidden=!player;
  if(!player)return;
  const profile=player.profile;
  $('player-status').textContent=match.celebration?'GOAL SCORER':match.flight?'LAST TOUCH':'ON THE BALL';
  $('viewport').classList.toggle('goal-view',match.celebration?.phase==='celebrate');
  $('player-name').textContent=profile.displayName ?? profile.name;
  const position=playerPosition(player.slot,match.settings[player.team].formation);
  $('player-role').textContent=`${teams[player.team].flag} ${teams[player.team].code} · ${position} · ${profile.age}歳`;
  showPortrait(scene?.models.find(model=>model.profile.name===profile.name));
  $('player-bio').textContent=profile.origin+'出身 · '+profile.weight+' kg';
  $('player-career').textContent=profile.career;
  $('player-story').textContent=profile.story;
  $('player-shirt').textContent=profile.number;
  $('player-shirt').style.background='#'+(player.slot===0?0xef8050:teams[player.team].shirt).toString(16).padStart(6,'0');
  $('player-height').textContent=profile.height+' cm';
  $('player-foot').textContent=profile.foot;
  $('player-speed').textContent=((player.speed||0)*3.6).toFixed(1)+' km/h';
}
function drawMap(){const view=displayMatch,map=sharpContext($('minimap'),240,150);map.clearRect(0,0,240,150);map.strokeStyle='#becdb366';map.lineWidth=1;map.strokeRect(10,8,220,134);map.beginPath();map.moveTo(120,8);map.lineTo(120,142);map.stroke();map.beginPath();map.arc(120,75,18,0,Math.PI*2);map.stroke();map.strokeRect(10,40,34,70);map.strokeRect(196,40,34,70);for(const p of view.players){if(p.sentOff)continue;map.fillStyle=p.team===0?'#a6bfff':'#efe088';map.beginPath();map.arc(120+p.x*2.07,75+p.z*1.95,3.1,0,Math.PI*2);map.fill()}map.fillStyle='#fff';map.beginPath();map.arc(120+view.ball.x*2.07,75+view.ball.z*1.95,2.5,0,Math.PI*2);map.fill()}
let last=performance.now(),statElapsed=.15;
function animate(now){
  const dt=Math.min((now-last)/1000,.08);last=now;
  // While a goal is shown again the players may walk back, but nothing else happens.
  if(playing&&!match.ended&&(!highlights.instant||match.celebration?.phase==='return')){
    const celebrating=match.celebration?.phase==='celebrate';
    const simulated=dt*(match.celebration?1:speed),steps=Math.ceil(simulated/(1/60));
    for(let i=0;i<steps;i++){match.update(simulated/steps);highlights.capture(simulated/steps,match);
      if(celebrating&&match.celebration?.phase!=='celebrate')break}
    if(celebrating&&match.celebration?.phase!=='celebrate')highlights.startInstant();
    if(match.ended){highlights.start();setPlaying(highlights.active);updateStats()}
  }
  if(highlights.instant){
    if(playing)displayMatch=highlights.updateInstant(dt,match)??match;
    showBadge(highlights.instant?`REPLAY ${highlights.instant.cut+1} / ${highlights.instant.cuts.length} · 別角度　スキップ ▸`:'',true);
  }else if(highlights.active&&playing){
    displayMatch=highlights.update(dt,match)??match;
    if(!highlights.active){displayMatch=match;$('replay-badge').hidden=true;setPlaying(false);toast('FULL TIME','ダイジェスト終了')}
  }else if(!highlights.active)displayMatch=match;
  commentary.update(dt,match,teams,playing);
  if(playing)arenaAudio.update(dt,match,'soccer');
  scene?.update(dt,playing,displayMatch);
  $('viewport').classList.toggle('on-air',!!scene?.onAir&&!highlights.active);
  statElapsed+=dt;if(statElapsed>.15){updateStats();drawMap();statElapsed=0}
  requestAnimationFrame(animate);
}
refreshTeams();drawMap();commentary.reset(match,teams);requestAnimationFrame(animate);setTimeout(()=>toast('KICK OFF','ピッチに、可能性を。'),600);
// Read-only snapshots for diagnostics without exposing mutable simulation state.
window.touchline={snapshot:()=>({time:match.time,celebration:match.celebration?structuredClone(match.celebration):null,half:match.half,duels:[...match.duels],aerials:[...match.aerials],fouls:[...match.fouls],miscontrols:[...match.miscontrols],throwIns:[...match.throwIns],loose:!!match.loose,restart:match.restart?.type??null,score:[...match.score],players:match.players.map(p=>({x:p.x,z:p.z,team:p.team,role:p.intent?.role,action:p.action,running:p.running})),shots:[...match.shots],passes:[...match.passes],camera:scene?.mode,playing,settings:structuredClone(match.settings)})};
