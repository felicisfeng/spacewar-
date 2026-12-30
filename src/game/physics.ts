import type { Vec } from "./math";
import type { PlayerId } from "./types";

export interface ProjectileStep {
  position: Vec;
  velocity: Vec;
}

export type GroundContactKind = "out" | "own-side" | "first-bounce" | "second-bounce";

export interface GroundContact {
  kind: GroundContactKind;
  side: PlayerId;
}

export function stepProjectile(
  position: Vec,
  velocity: Vec,
  delta: number,
  gravity: number,
): ProjectileStep {
  return {
    position: {
      x: position.x + velocity.x * delta,
      y: position.y + velocity.y * delta + 0.5 * gravity * delta * delta,
    },
    velocity: {
      x: velocity.x,
      y: velocity.y + gravity * delta,
    },
  };
}

export function velocityFromAngle(
  player: PlayerId,
  angleDegrees: number,
  speed: number,
): Vec {
  const radians = (angleDegrees * Math.PI) / 180;
  const direction = player === 0 ? 1 : -1;
  return {
    x: Math.cos(radians) * speed * direction,
    y: -Math.sin(radians) * speed,
  };
}

export function distanceSquared(a: Vec, b: Vec): number {
  const x = b.x - a.x;
  const y = b.y - a.y;
  return x * x + y * y;
}

export function isWithinHitZone(ball: Vec, anchor: Vec, radius: number): boolean {
  return distanceSquared(ball, anchor) <= radius * radius;
}

export function verticalCrossingFraction(
  previousX: number,
  nextX: number,
  verticalX: number,
): number | null {
  const delta = nextX - previousX;
  if (delta === 0) return null;
  const fraction = (verticalX - previousX) / delta;
  return fraction >= 0 && fraction <= 1 ? fraction : null;
}

export function interpolate(a: number, b: number, fraction: number): number {
  return a + (b - a) * fraction;
}

/** Returns the first segment fraction where a moving circle enters the net's expanded box. */
export function sweptBallAgainstNet(
  previous: Vec,
  next: Vec,
  netX: number,
  netTop: number,
  netBottom: number,
  netWidth: number,
  ballRadius: number,
): number | null {
  const halfWidth = netWidth / 2 + ballRadius;
  const minX = netX - halfWidth;
  const maxX = netX + halfWidth;
  const minY = netTop - ballRadius;
  const maxY = netBottom + ballRadius;
  const deltaX = next.x - previous.x;
  const deltaY = next.y - previous.y;
  let entry = 0;
  let exit = 1;

  const updateAxis = (start: number, delta: number, min: number, max: number): boolean => {
    if (Math.abs(delta) < 1e-9) return start >= min && start <= max;
    let first = (min - start) / delta;
    let second = (max - start) / delta;
    if (first > second) [first, second] = [second, first];
    entry = Math.max(entry, first);
    exit = Math.min(exit, second);
    return entry <= exit;
  };

  if (!updateAxis(previous.x, deltaX, minX, maxX)) return null;
  if (!updateAxis(previous.y, deltaY, minY, maxY)) return null;
  return entry >= 0 && entry <= 1 ? entry : null;
}

export function bounceVelocity(
  velocity: Vec,
  restitution: number,
  friction: number,
): Vec {
  return {
    x: velocity.x * friction,
    y: -Math.abs(velocity.y) * restitution,
  };
}

export function predictLandingX(
  position: Vec,
  velocity: Vec,
  groundY: number,
  gravity: number,
): number | null {
  if (gravity <= 0) return null;
  const a = 0.5 * gravity;
  const b = velocity.y;
  const c = position.y - groundY;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return null;
  const root = Math.sqrt(discriminant);
  const times = [(-b - root) / (2 * a), (-b + root) / (2 * a)].filter(
    (time) => time > 0.0001,
  );
  if (times.length === 0) return null;
  const time = Math.min(...times);
  return position.x + velocity.x * time;
}

export function classifyGroundContact(
  landingX: number,
  courtLeft: number,
  courtRight: number,
  netX: number,
  lastHitter: PlayerId,
  previousBounces: number,
): GroundContact {
  const side: PlayerId = landingX < netX ? 0 : 1;
  // After a legal first bounce, the receiver must return the ball before it lands anywhere.
  if (previousBounces >= 1) return { kind: "second-bounce", side };
  if (landingX < courtLeft || landingX > courtRight) return { kind: "out", side };
  if (side === lastHitter) return { kind: "own-side", side };
  return { kind: "first-bounce", side };
}

export function getMatchWinner(
  scores: readonly [number, number],
  targetScore: number,
  winBy: number,
): PlayerId | null {
  if (Math.max(scores[0], scores[1]) < targetScore) return null;
  if (Math.abs(scores[0] - scores[1]) < winBy) return null;
  return scores[0] > scores[1] ? 0 : 1;
}
