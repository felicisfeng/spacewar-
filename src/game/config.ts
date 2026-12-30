export const GAME_CONFIG = {
  world: {
    width: 1600,
    height: 900,
  },
  timing: {
    fixedStep: 1 / 120,
    maxFrameDelta: 0.1,
    maxCatchUpSteps: 12,
    serveDelay: 0.65,
    pointEndDelay: 1.55,
  },
  court: {
    left: 100,
    right: 1500,
    groundY: 680,
    netX: 800,
    netHeight: 158,
    netWidth: 12,
  },
  match: {
    targetScore: 7,
    winBy: 2,
  },
  ball: {
    radius: 12,
    gravity: 560,
    // Keep high serves within reach of the fixed racket after the first bounce.
    groundRestitution: 0.58,
    groundFriction: 0.94,
    trailLength: 26,
  },
  shot: {
    speed: 820,
    afterBounceSpeedFactor: 0.94,
    perfectBonus: 110,
    minAngle: 18,
    maxAngle: 72,
    aimSpeed: 52,
    hitRadius: 178,
    hitCooldown: 0.2,
    perfectRadius: 54,
  },
  players: {
    leftAnchor: { x: 190, y: 642 },
    rightAnchor: { x: 1410, y: 642 },
  },
} as const;

export const PLAYER_META = [
  {
    name: "LEFT CHANNEL",
    shortName: "P1",
    color: "#9effb4",
    glow: "rgba(123, 255, 155, 0.58)",
  },
  {
    name: "RIGHT CHANNEL",
    shortName: "P2",
    color: "#ffd36e",
    glow: "rgba(255, 211, 110, 0.56)",
  },
] as const;
