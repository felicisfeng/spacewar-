import { describe, expect, it } from "vitest";

import { clamp, createSeededRng } from "./math";

describe("clamp", () => {
  it("keeps a value inside the requested interval", () => {
    expect(clamp(-4, 0, 10)).toBe(0);
    expect(clamp(4, 0, 10)).toBe(4);
    expect(clamp(14, 0, 10)).toBe(10);
  });

  it("rejects an inverted interval", () => {
    expect(() => clamp(4, 10, 0)).toThrow(RangeError);
  });
});

describe("createSeededRng", () => {
  it("repeats the same bounded sequence for the same seed", () => {
    const first = createSeededRng(1958);
    const second = createSeededRng(1958);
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
