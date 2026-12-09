// Small numeric helpers shared by both sports.
export const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
// Clamped smoothstep on [0, 1]. (basketball/leg-gait.js keeps its own unclamped curve.)
export const smoothstep = n => { const t = clamp(n, 0, 1); return t * t * (3 - 2 * t); };
// Signed shortest rotation from angle `from` to angle `to`, in (-PI, PI].
export const angleDelta = (to, from) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
