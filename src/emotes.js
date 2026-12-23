import { smoothstep } from './math.js';
import { toward, hump, poseArm, placeHand } from './pose-kit.js';

// Celebration, dejection and protest gestures laid over standing or running.
export function poseEmote(model, p, run) {
  const { torso, head, arms } = model;
  const t = p.emoteTime || 0, on = smoothstep(t / .25);
  const beat = Math.sin(t * 7.5);
  switch (p.emote) {
    case 'airplane': // arms out like wings, banking from side to side
      for (const arm of arms) poseArm(arm, -.12, 1.42 + arm.side * Math.sin(t * 2.6) * .22, -.16, on);
      torso.rotation.z += Math.sin(t * 2.6) * .20 * on;
      toward(head, 'x', -.22, on);
      break;
    case 'sky': // one, then both arms thanking the sky
      for (const arm of arms) {
        const up = on * (arm.side === 1 ? 1 : smoothstep((t - 2.6) / .5));
        poseArm(arm, -2.75 + beat * .06, .16, -.12, up);
      }
      toward(torso, 'x', -.12, on * (1 - run));
      toward(head, 'x', -.62, on * smoothstep((t - 1.6) / .8));
      break;
    case 'fists': { // alternate pumps, roaring
      const pump = smoothstep(.5 + beat * .8);
      for (const arm of arms) poseArm(arm, arm.side === 1 ? -1.0 - pump * 1.1 : -.55, .28, -1.75 + pump * .35, on);
      torso.rotation.x += (.10 - pump * .22) * on;
      toward(head, 'x', -.25, on);
      break;
    }
    case 'leap': { // spinning jump that lands wide with the arms thrown down
      const landed = smoothstep((t - 3.05) / .2) * (1 - smoothstep((t - 4.9) / .5));
      const flight = hump((t - 2.3) / .85);
      for (const arm of arms) {
        poseArm(arm, -1.5, .5, -1.6, on * (1 - landed) * (1 - flight) * .7);
        poseArm(arm, -2.7, .35, -.35, flight);
        poseArm(arm, .42, .62, -.12, landed);
      }
      toward(torso, 'x', -.24, landed);
      toward(head, 'x', -.35, landed);
      break;
    }
    case 'cheer': // both arms up, bouncing
      for (const arm of arms) poseArm(arm, -2.55 + beat * .2, .32, -.35 + beat * .12, on);
      toward(head, 'x', -.15, on);
      break;
    case 'highfive':
      poseArm(arms[0], -2.0 + Math.sin(t * 9) * .3, .2, -.45, on);
      poseArm(arms[1], -.9, .35, -1.5, on * .8);
      break;
    case 'hug':
      for (const arm of arms) {
        poseArm(arm, -1.42 - arm.side * .22, -.12, -.62, on);
      }
      torso.rotation.x += .20 * on;
      toward(head, 'y', .55, on);
      break;
    case 'piggyback': { // on a team-mate's back: arms round the neck, legs round the waist
      for (let i = 0; i < 2; i++) {
        poseArm(arms[i], -1.35, -.10, i ? -.75 : -.55, on);
        toward(model.legs[i].hip, 'x', -1.15, on);
        toward(model.legs[i].hip, 'z', arms[i].side * .42, on);
        toward(model.legs[i].knee, 'x', 1.25, on);
        toward(model.legs[i].ankle, 'x', .35, on);
      }
      toward(torso, 'x', .22, on);
      toward(head, 'x', -.30 + beat * .05, on);
      head.rotation.y += .25 * on;
      break;
    }
    case 'heart': { // a heart made of both hands, held out to the crowd
      const sway = Math.sin(t * 2.2) * .03;
      for (const arm of arms) placeHand(model, arm, arm.side * .045 + sway, .62, .34, on);
      toward(head, 'x', -.12, on);
      break;
    }
    case 'badge': { // tugs at the badge, the other fist in the air
      const tug = .03 * smoothstep(Math.sin(t * 6));
      placeHand(model, arms[0], .06, .36, .17 + tug, on);
      poseArm(arms[1], -2.55 + beat * .16, .25, -.35, on);
      toward(head, 'x', -.22, on);
      break;
    }
    case 'handsOnHead':
      torso.rotation.x += .06 * on;
      toward(head, 'x', .18, on);
      for (const arm of arms) placeHand(model, arm, arm.side * .085, .90, .0, on);
      break;
    case 'handsOnHips':
      torso.rotation.x += .10 * on;
      toward(head, 'x', .42, on);
      for (const arm of arms) placeHand(model, arm, arm.side * .19, .06, .035, on);
      break;
    case 'headDown':
      torso.rotation.x += .20 * on;
      toward(head, 'x', .55, on);
      toward(head, 'y', Math.sin(t * 1.6) * .22, on);
      for (const arm of arms) poseArm(arm, -.05, .06, -.12, on * .8);
      break;
    case 'bentOver': // hands on knees, getting the breath back
      torso.rotation.x += .72 * on;
      toward(head, 'x', -.1, on);
      for (const arm of arms) poseArm(arm, -.98, .10, -.10, on);
      break;
    case 'appeal': { // "I got the ball": palms out, shaking the head
      for (const arm of arms) poseArm(arm, -.72 + beat * .07, .58, -.95, on, -.5);
      torso.rotation.x -= .06 * on;
      toward(head, 'y', Math.sin(t * 6) * .32, on);
      break;
    }
    case 'protest': // one arm thrown up towards the referee
      poseArm(arms[1], -2.35 + beat * .14, .22, -.3, on);
      poseArm(arms[0], -.5, .5, -.8, on);
      torso.rotation.x += .08 * on;
      break;
    case 'three': { // three fingers to the crowd, the other arm still cocked
      poseArm(arms[1], -2.75 + beat * .05, .18, -.15, on);
      poseArm(arms[0], -.35, .3, -.9, on * .7);
      toward(head, 'x', -.22, on);
      break;
    }
    case 'flex': { // after a dunk: both arms curled, roaring
      const squeeze = .5 + .5 * Math.sin(t * 5);
      for (const arm of arms) poseArm(arm, -.55 - squeeze * .12, .95, -1.95 - squeeze * .15, on);
      torso.rotation.x += (.12 - squeeze * .10) * on;
      toward(head, 'x', -.18, on);
      break;
    }
    case 'pound': { // fist thumped twice against the chest
      const thump = smoothstep(.5 + Math.sin(t * 9) * .9);
      placeHand(model, arms[1], .05, .40, .16 + .13 * thump, on);
      poseArm(arms[0], -.25, .25, -.7, on * .7);
      torso.rotation.x -= .05 * on;
      break;
    }
    case 'archer': { // draws the bow, lets the arrow go
      const draw = smoothstep((t - .25) / .4) * (1 - smoothstep((t - .95) / .08));
      placeHand(model, arms[0], -.42, .50, .42, on);
      placeHand(model, arms[1], -.20 + .34 * draw, .50, .36 - .22 * draw, on);
      toward(torso, 'y', -.35, on);
      toward(head, 'y', -.45, on);
      break;
    }
    case 'ice': // taps the veins of the forearm: ice cold
      poseArm(arms[0], -1.25, -.10, -.95, on);
      placeHand(model, arms[1], -.10, .28 + .03 * Math.sin(t * 11), .36, on);
      toward(head, 'x', .22, on);
      break;
    case 'bump': // chest to chest in mid-air
      for (const arm of arms) poseArm(arm, .35, 1.0, -.5, on);
      toward(torso, 'x', -.26, on);
      toward(head, 'x', -.15, on);
      break;
    case 'clap':
      for (const arm of arms) placeHand(model, arm, arm.side * (.05 + .10 * (.5 + .5 * Math.sin(t * 15))), .38, .38, on);
      break;
    case 'point': // the keeper organises the line
      poseArm(arms[p.id % 2], -1.5 + beat * .08, .35, -.15, on);
      break;
  }
}
