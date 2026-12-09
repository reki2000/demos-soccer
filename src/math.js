// Small numeric helpers shared by both sports.
export const clamp = (value, lo, hi) => Math.max(lo, Math.min(hi, value));
// Clamped smoothstep on [0, 1].
export const smoothstep = n => { const t = clamp(n, 0, 1); return t * t * (3 - 2 * t); };
// Signed shortest rotation from angle `from` to angle `to`, in (-PI, PI].
export const angleDelta = (to, from) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
// Frame-rate independent share of the remaining gap covered this step.
export const damp = (dt, rate) => 1 - Math.exp(-dt * rate);
// New speed plus smoothed acceleration; the renderers lean the body with it.
export function trackSpeed(p, speed, dt) {
  const raw = dt > 0 ? (speed - (p.speed || 0)) / dt : 0;
  p.accel = (p.accel || 0) + (clamp(raw, -9, 9) - (p.accel || 0)) * damp(dt, 6);
  p.speed = speed;
}
export const lerp = (a, b, t) => a + (b - a) * t;
export const mixPoint = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });
// Straight-line travel plus a parabolic rise of `height` at the midpoint.
export function arcPoint(from, to, t, height) {
  const p = mixPoint(from, to, t), u = clamp(t, 0, 1);
  p.y += 4 * u * (1 - u) * height;
  return p;
}
