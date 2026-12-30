import type { Vec } from "./math";

export type PlayerId = 0 | 1;
export type GamePhase = "intro" | "serve" | "rally" | "point-end" | "match-end";

export interface Ball {
  position: Vec;
  previousPosition: Vec;
  velocity: Vec;
  radius: number;
  active: boolean;
  lastHitter: PlayerId | null;
  bounceSide: PlayerId | null;
  bounceCount: number;
  trail: Vec[];
}

export interface PlayerState {
  id: PlayerId;
  aimAngle: number;
  hitCooldown: number;
  lastTiming: "idle" | "early" | "good" | "perfect" | "late";
}

export interface Particle {
  position: Vec;
  velocity: Vec;
  age: number;
  ttl: number;
  size: number;
  color: string;
}

export interface PlayerHud {
  angle: number;
  canHit: boolean;
  timing: PlayerState["lastTiming"];
}

export interface GameSnapshot {
  phase: GamePhase;
  paused: boolean;
  scores: readonly [number, number];
  server: PlayerId;
  rallyHits: number;
  players: readonly [PlayerHud, PlayerHud];
  message: string;
  eyebrow: string;
  winner: PlayerId | null;
}

export interface GameCallbacks {
  onSnapshot: (snapshot: GameSnapshot) => void;
  onAnnouncement: (text: string) => void;
}
