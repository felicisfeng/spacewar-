export const GAME_CONFIG = {
  world: {
    width: 1600,
    height: 900,
  },
  timing: {
    fixedStep: 1 / 120,
    maxFrameDelta: 0.1,
    maxCatchUpSteps: 12,
    countdown: 3.2,
    roundDuration: 90,
    roundEndDelay: 1.65,
    mutualKillWindow: 0.28,
  },
  match: {
    winningScore: 5,
  },
  star: {
    radius: 44,
    gravityStrength: 14_000_000,
    gravityMinRadius: 55,
    maxAcceleration: 1_200,
  },
  ship: {
    radius: 18,
    spawnDistance: 400,
    rotationSpeed: 3.5,
    thrustAcceleration: 240,
    maxSpeed: 520,
    fuel: 100,
    fuelBurnPerSecond: 9,
    ammo: 12,
    fireCooldown: 0.28,
  },
  projectile: {
    radius: 4,
    speed: 680,
    lifetime: 2.2,
    ownerSafetyTime: 0.12,
  },
  hyperspace: {
    transitionTime: 0.18,
    cooldown: 1.5,
    baseRisk: 0.08,
    riskStep: 0.12,
    maxRisk: 0.68,
    minStarDistance: 150,
    minShipDistance: 100,
  },
} as const;

export const PLAYER_META = [
  {
    callsign: "VECTOR-01",
    shortName: "P1",
    color: "#62f4ff",
    glow: "rgba(98, 244, 255, 0.55)",
    shape: "needle" as const,
  },
  {
    callsign: "ORBIT-02",
    shortName: "P2",
    color: "#ff9b54",
    glow: "rgba(255, 155, 84, 0.55)",
    shape: "wedge" as const,
  },
] as const;
