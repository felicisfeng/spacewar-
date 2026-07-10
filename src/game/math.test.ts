import { describe, expect, it } from "vitest";

import {
  centralGravity,
  circlesCollideToroidal,
  createSeededRng,
  distanceSquaredToroidal,
  toroidalDelta,
  wrapPosition,
  wrapValue,
} from "./math";

describe("world wrapping", () => {
  it("wraps scalar values and positions in either direction", () => {
    expect(wrapValue(101, 100)).toBe(1);
    expect(wrapValue(-1, 100)).toBe(99);
    expect(wrapValue(-11, -10, 10)).toBe(9);
    expect(wrapPosition({ x: -2, y: 102 }, 100, 100)).toEqual({ x: 98, y: 2 });
  });

  it("uses the shortest displacement across a boundary", () => {
    expect(toroidalDelta({ x: 98, y: 3 }, { x: 2, y: 97 }, 100, 100)).toEqual({
      x: 4,
      y: -6,
    });
    expect(distanceSquaredToroidal({ x: 98, y: 50 }, { x: 2, y: 50 }, 100, 100)).toBe(16);
  });
});

describe("toroidal collision", () => {
  it("detects circles touching across the world boundary", () => {
    expect(
      circlesCollideToroidal({ x: 98, y: 40 }, 3, { x: 3, y: 40 }, 2, 100, 80),
    ).toBe(true);
  });

  it("does not report separated circles as colliding", () => {
    expect(
      circlesCollideToroidal({ x: 90, y: 40 }, 2, { x: 10, y: 40 }, 2, 100, 80),
    ).toBe(false);
  });
});

describe("centralGravity", () => {
  it("points toward the center with inverse-square magnitude", () => {
    const acceleration = centralGravity({ x: 10, y: 0 }, { x: 0, y: 0 }, 100, 1, 20);

    expect(acceleration.x).toBeCloseTo(-1);
    expect(acceleration.y).toBeCloseTo(0);
  });

  it("caps acceleration near the center", () => {
    const acceleration = centralGravity({ x: 0.1, y: 0 }, { x: 0, y: 0 }, 100, 0.01, 5);

    expect(acceleration.x).toBeCloseTo(-5);
    expect(acceleration.y).toBeCloseTo(0);
  });
});

describe("createSeededRng", () => {
  it("repeats the same sequence for the same seed", () => {
    const first = createSeededRng(1962);
    const second = createSeededRng(1962);
    const sequenceA = Array.from({ length: 8 }, () => first());
    const sequenceB = Array.from({ length: 8 }, () => second());

    expect(sequenceA).toEqual(sequenceB);
    expect(sequenceA.every((value) => value >= 0 && value < 1)).toBe(true);
  });

  it("produces a different sequence for a different seed", () => {
    const first = createSeededRng(1);
    const second = createSeededRng(2);

    expect(Array.from({ length: 4 }, () => first())).not.toEqual(
      Array.from({ length: 4 }, () => second()),
    );
  });
});
