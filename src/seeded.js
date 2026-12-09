// Deterministic pseudo-random helpers. Every consumer creates its own stream,
// so adding draws in one place never shifts another's sequence.
export function lcg(seed) {
  return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
}
// FNV-1a over UTF-16 code units of each character (32-bit).
export function fnv1a(text) {
  let hash = 2166136261;
  for (const ch of text) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619) >>> 0;
  return hash;
}
