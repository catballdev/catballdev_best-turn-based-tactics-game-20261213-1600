// Deterministic Mulberry32 PRNG — never uses the unseeded global RNG.

export function createRng(seed = 1) {
  let state = (Number(seed) || 1) >>> 0;
  if (state === 0) state = 0x6d2b79f5;

  function next() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  return {
    next,
    int(min, max) {
      return min + Math.floor(next() * (max - min + 1));
    },
    rollPct(percent) {
      return next() * 100 < percent;
    },
    getState() {
      return state >>> 0;
    },
  };
}
