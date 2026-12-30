import { describe, expect, it } from "vitest";

import { GAME_CONFIG } from "./config";
import {
  bounceVelocity,
  classifyGroundContact,
  getMatchWinner,
  isWithinHitZone,
  predictLandingX,
  stepProjectile,
  sweptBallAgainstNet,
  velocityFromAngle,
  verticalCrossingFraction,
} from "./physics";

describe("Tennis for Two projectile physics", () => {
  it("uses frame-rate independent ballistic integration", () => {
    const single = stepProjectile({ x: 0, y: 0 }, { x: 100, y: -200 }, 1, 400);
    const half = stepProjectile({ x: 0, y: 0 }, { x: 100, y: -200 }, 0.5, 400);
    const twice = stepProjectile(half.position, half.velocity, 0.5, 400);

    expect(single.position.x).toBeCloseTo(twice.position.x);
    expect(single.position.y).toBeCloseTo(twice.position.y);
    expect(single.velocity.y).toBeCloseTo(twice.velocity.y);
  });

  it("mirrors shot velocity for the two players", () => {
    const left = velocityFromAngle(0, 45, 100);
    const right = velocityFromAngle(1, 45, 100);
    expect(left.x).toBeCloseTo(-right.x);
    expect(left.y).toBeCloseTo(right.y);
    expect(left.y).toBeLessThan(0);
  });

  it("detects a ball inside and outside a racket zone", () => {
    expect(isWithinHitZone({ x: 10, y: 10 }, { x: 0, y: 0 }, 15)).toBe(true);
    expect(isWithinHitZone({ x: 20, y: 20 }, { x: 0, y: 0 }, 15)).toBe(false);
  });

  it("finds a net crossing only along the traversed segment", () => {
    expect(verticalCrossingFraction(700, 900, 800)).toBeCloseTo(0.5);
    expect(verticalCrossingFraction(700, 750, 800)).toBeNull();
    expect(verticalCrossingFraction(800, 800, 800)).toBeNull();
  });

  it("reflects vertical speed and damps horizontal speed on a bounce", () => {
    expect(bounceVelocity({ x: 100, y: 200 }, 0.7, 0.9)).toEqual({ x: 90, y: -140 });
  });

  it("predicts the ground landing coordinate", () => {
    const landing = predictLandingX({ x: 0, y: 100 }, { x: 100, y: -100 }, 200, 200);
    expect(landing).not.toBeNull();
    expect(landing!).toBeGreaterThan(100);
  });

  it("keeps the default serve clear of the net and inside the far court", () => {
    const start = {
      x: GAME_CONFIG.players.leftAnchor.x,
      y: GAME_CONFIG.players.leftAnchor.y - 58,
    };
    const velocity = velocityFromAngle(0, 43, GAME_CONFIG.shot.speed);
    const landing = predictLandingX(
      start,
      velocity,
      GAME_CONFIG.court.groundY - GAME_CONFIG.ball.radius,
      GAME_CONFIG.ball.gravity,
    );
    const netTime = (GAME_CONFIG.court.netX - start.x) / velocity.x;
    const netY =
      start.y +
      velocity.y * netTime +
      0.5 * GAME_CONFIG.ball.gravity * netTime * netTime;

    expect(netY + GAME_CONFIG.ball.radius).toBeLessThan(
      GAME_CONFIG.court.groundY - GAME_CONFIG.court.netHeight,
    );
    expect(landing).toBeGreaterThan(GAME_CONFIG.court.netX);
    expect(landing).toBeLessThan(GAME_CONFIG.court.right);
  });

  it("detects entry through the top of the net as well as its side", () => {
    const topHit = sweptBallAgainstNet(
      { x: 782, y: 503 },
      { x: 818, y: 512 },
      800,
      522,
      680,
      12,
      12,
    );
    const sideHit = sweptBallAgainstNet(
      { x: 770, y: 550 },
      { x: 790, y: 550 },
      800,
      522,
      680,
      12,
      12,
    );
    const clear = sweptBallAgainstNet(
      { x: 782, y: 488 },
      { x: 818, y: 499 },
      800,
      522,
      680,
      12,
      12,
    );

    expect(topHit).not.toBeNull();
    expect(sideHit).not.toBeNull();
    expect(clear).toBeNull();
  });

  it("classifies out, own-side, first-bounce, and second-bounce contacts", () => {
    expect(classifyGroundContact(80, 100, 1500, 800, 0, 0).kind).toBe("out");
    expect(classifyGroundContact(500, 100, 1500, 800, 0, 0).kind).toBe("own-side");
    expect(classifyGroundContact(1200, 100, 1500, 800, 0, 0).kind).toBe("first-bounce");
    expect(classifyGroundContact(1200, 100, 1500, 800, 0, 1).kind).toBe("second-bounce");
  });

  it.each([
    { hitter: 0, side: 1, baseline: 1500, outside: 1537.88 },
    { hitter: 1, side: 0, baseline: 100, outside: 62.12 },
  ] as const)("checks the baseline at x=$baseline only on the first bounce", ({
    hitter, side, baseline, outside,
  }) => {
    const contact = (x: number, bounces: number) =>
      classifyGroundContact(x, 100, 1500, 800, hitter, bounces);

    expect(contact(baseline, 0)).toEqual({ kind: "first-bounce", side });
    expect(contact(outside, 0)).toEqual({ kind: "out", side });
    expect(contact(baseline, 1)).toEqual({ kind: "second-bounce", side });
    expect(contact(outside, 1)).toEqual({ kind: "second-bounce", side });
  });

  it("requires the target score and a two-point lead", () => {
    expect(getMatchWinner([6, 5], 7, 2)).toBeNull();
    expect(getMatchWinner([7, 6], 7, 2)).toBeNull();
    expect(getMatchWinner([7, 5], 7, 2)).toBe(0);
    expect(getMatchWinner([9, 7], 7, 2)).toBe(0);
    expect(getMatchWinner([8, 10], 7, 2)).toBe(1);
  });
});
