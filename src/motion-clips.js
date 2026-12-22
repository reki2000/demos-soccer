import { clamp, smoothstep, lerp } from './math.js';

// Full-body key poses for everything that is not locomotion: falls, slides,
// get-ups and celebrations. Channels, in radians:
//   body, chest, head  [pitch, twist about the long axis, roll]
//   lL, rL             [hip pitch, hip outward, knee flexion, ankle, hip twist]
//   lA, rA             [shoulder pitch, outward, elbow, twist]
//   lH, rH             [x, y, z, weight] hand target in chest space
// Negative shoulder/hip pitch lifts the limb forward. A key only lists what
// changes; everything else carries over. Heights are never authored: the
// renderer rests the lowest body part on the turf.
const REST = {
  body: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0],
  lL: [0, .05, 0, 0, 0], rL: [0, .05, 0, 0, 0],
  lA: [0, .1, -.2, 0], rA: [0, .1, -.2, 0],
  lH: [0, 0, 0, 0], rH: [0, 0, 0, 0],
};
const CHANNELS = Object.keys(REST);

function clip(...keys) {
  let pose = REST;
  return keys.map(([at, changes]) => ({ at, pose: pose = { ...pose, ...changes } }));
}

const LYING_SHIN = { // on the right side, both hands on the bent upper shin
  body: [1.42, 1.35, 0], chest: [.62, 0, 0], head: [.3, 0, 0],
  lL: [-1.35, .1, 1.75, .3, 0], rL: [-.55, .05, .95, .3, 0],
  lA: [-1.1, .2, -.5, 0], rA: [-1.1, 0, -.5, 0],
  lH: [-.10, .02, .40, 1], rH: [.10, .02, .40, 1],
};
const KNEELING_UP = { // right foot planted, left knee still on the grass
  body: [.42, 0, 0], chest: [.22, 0, 0], head: [-.3, 0, 0],
  rL: [-1.72, .1, 1.45, -.15, 0], lL: [-.32, .1, 1.62, .8, 0],
  rA: [-.75, .12, -.75, 0], lA: [-.1, .25, -.5, 0],
  lH: [-.10, .02, .40, 0], rH: [.10, .02, .40, 0],
};
const NEARLY_UP = {
  body: [.4, 0, 0], chest: [.25, 0, 0], head: [-.35, 0, 0],
  rL: [-.95, .1, 1.05, -.5, 0], lL: [-.25, .12, .75, -.2, 0],
  rA: [-.4, .16, -.6, 0], lA: [-.2, .2, -.5, 0],
};
const ALL_FOURS = {
  body: [1.12, 0, 0], chest: [.12, 0, 0], head: [-.55, 0, 0],
  lL: [-1.12, .1, 1.58, .8, 0], rL: [-1.3, .1, 1.5, .8, 0],
  lA: [-1.25, .15, -.12, 0], rA: [-1.25, .15, -.12, 0],
};
const STANDING = { body: [0, 0, 0], chest: [.05, 0, 0], head: [0, 0, 0], lL: REST.lL, rL: REST.rL, lA: REST.lA, rA: REST.rA };

const SLIDING = { // right leg reaches for the ball, left leg folded beneath
  body: [-.98, -.25, .32], chest: [.62, .3, .1], head: [.25, 0, -.2],
  rL: [-.62, .05, .12, .25, 0], lL: [-.42, .12, 1.95, .6, 1.35],
  lA: [.75, .75, -.25, 0], rA: [-.55, 1.15, -.55, 0],
};

export const CLIPS = {
  // Seconds. Tripped: the caught foot stays behind, the hands break the fall,
  // the body skids, rolls over holding the shin, then rises through a knee.
  trip: clip(
    [0, { body: [.12, 0, 0] }],
    [.14, { body: [.5, 0, .05], chest: [.2, 0, 0], head: [-.3, 0, 0], lL: [.55, .05, 1.25, .5, 0], rL: [-.5, .08, .7, -.1, 0],
      lA: [-.9, .4, -.7, 0], rA: [-1.1, .4, -.7, 0] }],
    [.38, { body: [1.18, .05, 0], chest: [-.05, 0, 0], head: [-.6, 0, 0], lL: [.1, .1, .8, .7, 0], rL: [-.25, .12, .75, .6, 0],
      lA: [-1.65, .3, -.45, 0], rA: [-1.75, .3, -.45, 0] }],
    [.58, { body: [1.5, .12, 0], chest: [-.08, 0, 0], head: [-.35, .3, 0], lL: [.08, .12, .55, .9, 0], rL: [.02, .12, .3, .9, 0],
      lA: [-2.1, .55, -1.35, 0], rA: [-2.2, .5, -1.2, 0] }],
    [.95, { body: [1.46, .8, 0], chest: [.25, 0, 0], head: [.1, 0, 0], lL: [-.8, .1, 1.4, .5, 0], rL: [-.3, .1, .7, .5, 0],
      lA: [-1.0, .2, -1.7, 0], rA: [-2.7, .2, -1.0, 0] }],
    [1.25, LYING_SHIN],
    [1.5, { body: [1.42, 1.62, 0], chest: [.7, 0, 0], head: [-.1, 0, 0] }],
    [1.8, { body: [1.42, 1.3, 0], chest: [.6, 0, 0], head: [.3, 0, 0] }],
    [2.2, { ...ALL_FOURS, lH: [-.10, .02, .40, 0], rH: [.10, .02, .40, 0] }],
    [2.4, ALL_FOURS], [2.72, KNEELING_UP], [2.98, NEARLY_UP], [3.2, STANDING]),
  // Seconds. Barged over: goes down on the hip and rolls once across the back.
  barge: clip(
    [0, { body: [0, 0, -.1] }],
    [.16, { body: [-.2, 0, -.5], chest: [.2, 0, -.2], head: [.2, 0, .3], lL: [-.45, .45, .5, 0, 0], rL: [-.2, -.05, .8, .2, 0],
      lA: [-.6, 1.25, -.5, 0], rA: [.2, .8, -.4, 0] }],
    [.38, { body: [-.95, 0, -.62], chest: [.45, 0, -.1], head: [.4, 0, .3], lL: [-.9, .35, .7, .2, 0], rL: [-.7, .1, 1.1, .3, 0],
      lA: [-.9, 1.1, -.6, 0], rA: [.35, .85, -.5, 0] }],
    [.6, { body: [-1.42, .2, -.2], chest: [.3, 0, 0], head: [.45, 0, 0], lL: [-1.1, .3, .9, .3, 0], rL: [-.8, .2, 1.0, .3, 0],
      lA: [-.7, 1.2, -.5, 0], rA: [-.5, 1.1, -.5, 0] }],
    [.95, { body: [-1.5, .85, 0], chest: [.45, 0, 0], head: [.4, 0, 0], lL: [-1.3, .1, 1.6, .3, 0], rL: [-.6, .1, .9, .3, 0],
      lA: [-1.1, .2, -.9, 0], rA: [-1.2, .2, -1.6, 0] }],
    [1.2, { body: [-1.5, 1.2, 0], chest: [.65, 0, 0], head: [.3, .2, 0], lL: [-1.5, .1, 1.8, .3, 0],
      lA: [-1.1, .2, -.5, 0], rA: [-1.6, .2, -2.1, 0], lH: [-.08, .0, .40, 1] }],
    [1.5, { body: [-1.5, 1.35, 0], chest: [.72, 0, 0], head: [.05, -.25, 0] }],
    [1.75, { body: [-1.5, 1.1, 0], chest: [.6, 0, 0], head: [.35, 0, 0] }],
    // Sit up on the turf, pushing off the hands, then tip onto a knee.
    [2.15, { body: [-.55, .1, 0], chest: [.5, 0, 0], head: [-.05, 0, 0], lL: [-1.95, .22, 1.9, 0, 0], rL: [-1.65, .3, 1.35, 0, 0],
      lA: [.75, .35, -.15, 0], rA: [.7, .4, -.15, 0], lH: [-.08, .0, .40, 0] }],
    [2.62, KNEELING_UP], [2.94, NEARLY_UP], [3.2, STANDING]),
  // Normalised over the duel, then over the recovery.
  slide: clip(
    [0, { body: [-.1, 0, 0], rL: [-.4, .05, .5, 0, 0], lL: [.1, .05, .7, 0, 0], lA: [-.4, .5, -.9, 0], rA: [.3, .5, -.9, 0] }],
    [.3, SLIDING],
    [.55, { ...SLIDING, rL: [-.78, .05, .02, .45, 0] }],
    [1, { ...SLIDING, chest: [.75, .2, .1] }]),
  slideup: clip(
    [0, { ...SLIDING, chest: [.75, .2, .1] }],
    [.32, { body: [-.3, 0, .28], chest: [.55, .2, 0], head: [-.1, 0, 0], rL: [-1.35, .1, 1.6, -.1, 0], lL: [-.75, .2, 2.1, .7, .8],
      lA: [.5, .7, -.15, 0], rA: [-.8, .4, -.7, 0] }],
    [.58, KNEELING_UP], [.8, NEARLY_UP], [1, STANDING]),
  // Normalised, from the keeper's landing on the right-hand side.
  keeperUp: clip(
    [0, { body: [.1, 0, -1.5], chest: [.1, 0, 0], head: [0, 0, .25], lL: [-.25, .3, .5, .5, 0], rL: [-.5, .05, .9, .5, 0],
      lA: [-2.7, .05, -.2, 0], rA: [-2.9, .1, -.1, 0] }],
    [.22, { body: [.2, .15, -1.5], chest: [.4, 0, 0], head: [.1, 0, .1], lL: [-.8, .15, 1.3, .5, 0], rL: [-.9, .05, 1.4, .5, 0],
      lA: [-1.2, .1, -1.6, 0], rA: [-1.3, .1, -1.6, 0] }],
    [.45, { body: [1.0, .3, -.45], chest: [.25, 0, 0], head: [-.5, 0, 0], lL: [-1.35, .15, 1.8, .7, 0], rL: [-1.1, .15, 1.75, .8, 0],
      lA: [-1.0, .15, -1.3, 0], rA: [-1.1, .15, -1.2, 0] }],
    [.68, KNEELING_UP], [.86, NEARLY_UP],
    [1, { ...STANDING, body: [.08, 0, 0], lL: [-.32, .17, .55, -.23, 0], rL: [-.32, .17, .55, -.23, 0], lA: [-.35, .32, -.55, 0], rA: [-.35, .32, -.55, 0] }]),
  // Seconds from the moment the knees touch down.
  kneeSlide: clip(
    [0, { body: [.05, 0, 0], lL: [-.5, .1, .9, .2, 0], rL: [-.5, .1, .9, .2, 0], lA: [-.4, .6, -.6, 0], rA: [-.4, .6, -.6, 0] }],
    [.28, { body: [-.22, 0, 0], chest: [-.22, 0, 0], head: [-.25, 0, 0], lL: [-.38, .2, 2.02, 1.1, 0], rL: [-.38, .2, 2.02, 1.1, 0],
      lA: [-.35, 1.5, -.25, 0], rA: [-.35, 1.5, -.25, 0] }],
    [1.5, { body: [-.3, 0, 0], chest: [-.28, 0, 0], head: [-.4, 0, 0], lL: [-.32, .22, 2.05, 1.1, 0], rL: [-.32, .22, 2.05, 1.1, 0],
      lA: [-.5, 1.65, -.35, 0], rA: [-.5, 1.65, -.35, 0] }],
    [1.95, { body: [.05, 0, 0], chest: [.35, 0, 0], head: [.1, 0, 0], lL: [-.5, .18, 1.7, 1.1, 0], rL: [-.5, .18, 1.7, 1.1, 0],
      lA: [-.85, .35, -1.9, 0], rA: [-.85, .35, -1.9, 0] }],
    [2.4, { body: [-.05, 0, 0], chest: [-.2, 0, 0], head: [-.4, 0, 0], lL: [-.4, .18, 1.7, 1.1, 0], rL: [-.4, .18, 1.7, 1.1, 0],
      lA: [-2.5, .3, -.5, 0], rA: [-2.5, .3, -.5, 0] }],
    [3.2, { lA: [-2.35, .45, -.6, 0], rA: [-2.35, .45, -.6, 0] }],
    [3.8, KNEELING_UP], [4.15, NEARLY_UP], [4.4, STANDING]),
  // Seconds. The beaten goalkeeper sinks to his knees and beats the turf.
  despair: clip(
    [0, STANDING],
    [.5, { body: [.1, 0, 0], chest: [.35, 0, 0], head: [.35, 0, 0], lL: [-.25, .15, 1.65, 1.1, 0], rL: [-.25, .15, 1.65, 1.1, 0], lA: [-.2, .2, -.4, 0], rA: [-.2, .2, -.4, 0] }],
    [1.3, { body: [.12, 0, 0], chest: [.5, 0, 0], head: [.5, 0, 0] }],
    [1.7, { body: [.35, 0, 0], chest: [.5, 0, 0], lL: [-.65, .15, 1.9, 1.1, 0], rL: [-.65, .15, 1.9, 1.1, 0], rA: [-2.0, .1, -1.0, 0], lA: [-.9, .2, -.4, 0] }],
    [1.86, { rA: [-.95, .1, -.35, 0] }],
    [2.5, { body: [.4, 0, 0], head: [.6, 0, 0] }],
    [3.6, { body: [.3, 0, 0] }],
    [4.2, KNEELING_UP], [4.6, NEARLY_UP], [5, STANDING]),
};

const mixed = {};
for (const channel of CHANNELS) mixed[channel] = [...REST[channel]];

// Shared scratch pose: valid until the next call.
export function sampleClip(name, at, mirror = false) {
  const keys = CLIPS[name];
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1].at <= at) i++;
  const a = keys[i], b = keys[i + 1];
  const t = smoothstep(clamp((at - a.at) / (b.at - a.at), 0, 1));
  for (const channel of CHANNELS) {
    let from = channel;
    if (mirror && /^[lr]/.test(channel)) from = (channel[0] === 'l' ? 'r' : 'l') + channel[1];
    const out = mixed[channel], p = a.pose[from], q = b.pose[from];
    for (let n = 0; n < out.length; n++) out[n] = lerp(p[n], q[n], t);
    if (!mirror) continue;
    if (channel[1] === 'H') out[0] *= -1;
    else if (!/^[lr]/.test(channel)) { out[1] *= -1; out[2] *= -1; }
  }
  return mixed;
}

export const clipLength = name => CLIPS[name].at(-1).at;
