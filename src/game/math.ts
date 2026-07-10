export interface Vec {
  x: number;
  y: number;
}

export type RandomSource = () => number;

function assertPositiveSize(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive finite number`);
  }
}

function assertNonNegative(value: number, name: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative finite number`);
  }
}

export function clamp(value: number, min: number, max: number): number {
  if (min > max) {
    throw new RangeError("min must be less than or equal to max");
  }

  return Math.min(max, Math.max(min, value));
}

/** Wraps a value into [0, size), or into [min, max) when max is supplied. */
export function wrapValue(value: number, size: number): number;
export function wrapValue(value: number, min: number, max: number): number;
export function wrapValue(value: number, minOrSize: number, max?: number): number {
  const min = max === undefined ? 0 : minOrSize;
  const upper = max === undefined ? minOrSize : max;
  const span = upper - min;

  assertPositiveSize(span, "wrap range");

  return ((((value - min) % span) + span) % span) + min;
}

export function wrapPosition(position: Vec, width: number, height: number): Vec {
  assertPositiveSize(width, "width");
  assertPositiveSize(height, "height");

  return {
    x: wrapValue(position.x, width),
    y: wrapValue(position.y, height),
  };
}

function shortestAxisDelta(from: number, to: number, size: number): number {
  return wrapValue(to - from + size / 2, size) - size / 2;
}

/** Returns the shortest displacement from `from` to `to` in a wrapping world. */
export function toroidalDelta(from: Vec, to: Vec, width: number, height: number): Vec {
  assertPositiveSize(width, "width");
  assertPositiveSize(height, "height");

  return {
    x: shortestAxisDelta(from.x, to.x, width),
    y: shortestAxisDelta(from.y, to.y, height),
  };
}

export function distanceSquaredToroidal(
  a: Vec,
  b: Vec,
  width: number,
  height: number,
): number {
  const delta = toroidalDelta(a, b, width, height);
  return delta.x * delta.x + delta.y * delta.y;
}

/**
 * Calculates inverse-square acceleration toward a center point.
 * `minRadius` softens the singularity while `maxAcceleration` provides a hard cap.
 */
export function centralGravity(
  position: Vec,
  center: Vec,
  strength: number,
  minRadius: number,
  maxAcceleration: number,
): Vec {
  assertNonNegative(strength, "strength");
  assertNonNegative(minRadius, "minRadius");
  assertNonNegative(maxAcceleration, "maxAcceleration");

  const x = center.x - position.x;
  const y = center.y - position.y;
  const distanceSquared = x * x + y * y;

  if (distanceSquared === 0 || strength === 0 || maxAcceleration === 0) {
    return { x: 0, y: 0 };
  }

  const distance = Math.sqrt(distanceSquared);
  const softenedDistance = Math.max(distance, minRadius);
  const magnitude = Math.min(
    strength / (softenedDistance * softenedDistance),
    maxAcceleration,
  );

  return {
    x: (x / distance) * magnitude,
    y: (y / distance) * magnitude,
  };
}

export function circlesCollideToroidal(
  a: Vec,
  radiusA: number,
  b: Vec,
  radiusB: number,
  width: number,
  height: number,
): boolean {
  assertNonNegative(radiusA, "radiusA");
  assertNonNegative(radiusB, "radiusB");

  const combinedRadius = radiusA + radiusB;
  return distanceSquaredToroidal(a, b, width, height) <= combinedRadius * combinedRadius;
}

/** Deterministic Mulberry32 pseudo-random generator yielding values in [0, 1). */
export function createSeededRng(seed: number): RandomSource {
  if (!Number.isFinite(seed)) {
    throw new RangeError("seed must be a finite number");
  }

  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x1_0000_0000;
  };
}

export const seededRng = createSeededRng;
