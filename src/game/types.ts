import type { Vec } from "./math";

export type PlayerId = 0 | 1;
export type GamePhase = "intro" | "countdown" | "playing" | "round-end" | "match-end";
export type WarpPhase = "idle" | "out" | "in";

export interface Ship {
  id: PlayerId;
  position: Vec;
  velocity: Vec;
  angle: number;
  alive: boolean;
  fuel: number;
  ammo: number;
  fireCooldown: number;
  warpCooldown: number;
  warpUses: number;
  warpPhase: WarpPhase;
  warpTimer: number;
  thrusting: boolean;
}

export interface Projectile {
  id: number;
  owner: PlayerId;
  position: Vec;
  previousPosition: Vec;
  velocity: Vec;
  age: number;
  ttl: number;
}

export interface Particle {
  position: Vec;
  velocity: Vec;
  age: number;
  ttl: number;
  size: number;
  color: string;
  kind: "spark" | "smoke" | "warp";
}

export interface PlayerHud {
  alive: boolean;
  fuel: number;
  ammo: number;
  hyperspaceRisk: number;
}

export interface GameSnapshot {
  phase: GamePhase;
  paused: boolean;
  round: number;
  roundTime: number;
  scores: readonly [number, number];
  players: readonly [PlayerHud, PlayerHud];
  message: string;
  eyebrow: string;
  winner: PlayerId | null;
}

export interface GameCallbacks {
  onSnapshot: (snapshot: GameSnapshot) => void;
  onAnnouncement: (text: string) => void;
}
