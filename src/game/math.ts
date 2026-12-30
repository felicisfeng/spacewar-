export interface Vec {
  x: number;
  y: number;
}

export type RandomSource = () => number;

export function clamp(value: number, min: number, max: number): number {
  if (min > max) throw new RangeError("min must be less than or equal to max");
  return Math.min(max, Math.max(min, value));
}

/** Deterministic Mulberry32 pseudo-random generator yielding values in [0, 1). */
export function createSeededRng(seed: number): RandomSource {
  if (!Number.isFinite(seed)) throw new RangeError("seed must be a finite number");
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}
