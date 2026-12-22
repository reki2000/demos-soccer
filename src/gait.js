import { clamp, smoothstep } from './math.js';

// Full left/right stride cycles per second, not steps per second.
export function strideFrequency(speed) {
  return speed < .08 ? 0 : .7 + Math.min(speed, 6.5) * .19;
}

// Torso pitch/roll from locomotion state: accelerating leans the body
// forward, braking lets it sit back, and turning banks it into the turn
// (more strongly at speed). Pure and unit-testable; posePlayer applies it.
export function bodyLean(speed, turnRate = 0, accel = 0) {
  const run = smoothstep(speed / .8);
  return {
    pitch: clamp(accel, -7, 7) * .026 * run,
    roll: -clamp(turnRate, -3, 3) * (.015 + Math.min(speed, 6.5) * .011) * run,
  };
}

export function strideTempo(p) {
  const stature=p.profile?.height??180;
  // Side-steps and backpedalling use shorter, quicker steps than a run; so
  // does close control, where every other step has to meet the ball.
  const quick=1+.45*(p.sidestep||0)+.16*(p.closeControl||0);
  return clamp(1+(180-stature)*.0035+clamp(p.accel||0,-4,6)*.016,.86,1.18)*quick;
}

export function gaitPose(phase, speed, scale = 1, tempo = 1) {
  const moving = smoothstep(speed / .8);
  const sprint = smoothstep((speed - 1.1) / 3.4);
  const duty = .62 - sprint * .29;
  const frequency = strideFrequency(speed)*tempo;
  // Match the backward travel of the planted foot to the body's forward travel.
  const reach = frequency > 0 ? speed / scale * duty / (2 * frequency) : 0;
  const cycle = ((phase / (Math.PI * 2)) % 1 + 1) % 1;
  const halfCycle = cycle % .5;
  const contact = Math.min(duty, .5);
  const flight = halfCycle > contact ? (halfCycle - contact) / (.5 - contact) : 0;
  const compression = halfCycle < contact ? Math.sin(halfCycle / contact * Math.PI) : 0;
  const hipOffset = moving * (-.07 - .1 * sprint - .022 * compression + .05 * Math.sin(flight * Math.PI));
  const feet = [0, .5].map(offset => {
    const footCycle = (cycle + offset) % 1;
    const stance = footCycle < duty;
    const t = stance ? footCycle / duty : (footCycle - duty) / (1 - duty);
    let z, y, pitch;
    if (stance) {
      z = reach * (1 - 2 * t);
      const toeOff = smoothstep((t - .72) / .28);
      pitch = (-.12 * (1 - smoothstep(t / .2)) + .52 * toeOff) * moving;
      // The ankle rises as the heel lifts, leaving the forefoot on the turf.
      y = .095 + Math.max(0, Math.sin(pitch)) * .19 + Math.max(0, -Math.sin(pitch)) * .065;
    } else {
      const u = 1 - t;
      // Heel folds behind the knee, swings through, then retracts before touchdown.
      z = u * u * u * -reach + 3 * u * u * t * (-reach - .1 * moving)
        + 3 * u * t * t * (reach + .18 * moving) + t * t * t * reach;
      pitch = (.52 * (1 - smoothstep(t)) - .12 * smoothstep(t) + .32 * Math.sin(t * Math.PI)) * moving;
      const clearance = Math.sin(t * Math.PI) * (.10 + .33 * sprint) * moving;
      y = .095 + clearance + Math.max(0, Math.sin(pitch)) * .19 + Math.max(0, -Math.sin(pitch)) * .065;
    }
    return { z, y, pitch, stance, progress: t };
  });
  return { feet, hipOffset, sprint, moving, duty };
}

// Two-bone leg in the forward (Z) / vertical (Y) plane, foot relative to the
// hip (y < 0 below it). Positive knee flexion folds the shin backward; the
// ankle angle counter-rotates so the foot keeps the thigh's original pitch.
export function solveLeg(z, y, upper = .47, lower = .46) {
  const d = clamp(Math.hypot(z, y), .15, upper + lower - .002);
  const kneeX = Math.acos(clamp((d * d - upper * upper - lower * lower) / (2 * upper * lower), -1, 1));
  const hipX = Math.atan2(-z, -y) - Math.acos(clamp((upper * upper + d * d - lower * lower) / (2 * upper * d), -1, 1));
  return { hipX, kneeX, ankleX: -hipX - kneeX };
}
