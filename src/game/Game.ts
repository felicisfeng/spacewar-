import { GAME_CONFIG, PLAYER_META } from "./config";
import {
  centralGravity,
  circlesCollideToroidal,
  createSeededRng,
  distanceSquaredToroidal,
  wrapPosition,
  type Vec,
} from "./math";
import type {
  GameCallbacks,
  GamePhase,
  GameSnapshot,
  Particle,
  PlayerId,
  Projectile,
  Ship,
} from "./types";

type InputPlayer = 1 | 2;
type InputAction = "left" | "right" | "thrust" | "fire" | "hyperspace";

interface GameInput {
  isDown(player: InputPlayer, action: InputAction): boolean;
  consume(player: InputPlayer, action: "fire" | "hyperspace"): boolean;
  consumePause(): boolean;
  clear(): void;
}

interface GameAudio {
  unlock(): Promise<void>;
  shot(player: InputPlayer, xNorm: number): void;
  explosion(xNorm: number): void;
  hyperspace(player: InputPlayer, xNorm: number): void;
  countdown(final?: boolean): void;
  setThrust(player: InputPlayer, active: boolean, xNorm: number): void;
}

interface StarPoint {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  phase: number;
  layer: number;
}

const { world, timing, star, ship: shipConfig, projectile: projectileConfig } = GAME_CONFIG;
const CENTER = { x: world.width / 2, y: world.height / 2 } as const;
const TAU = Math.PI * 2;

function inputPlayerFor(playerId: PlayerId): InputPlayer {
  return (playerId + 1) as InputPlayer;
}

export class Game {
  private readonly context: CanvasRenderingContext2D;
  private readonly stars: StarPoint[];
  private readonly reducedMotion: boolean;
  private ships: [Ship, Ship];
  private projectiles: Projectile[] = [];
  private particles: Particle[] = [];
  private scores: [number, number] = [0, 0];
  private phase: GamePhase = "intro";
  private round = 1;
  private roundTime: number = timing.roundDuration;
  private countdown: number = timing.countdown;
  private roundEndTimer = 0;
  private deathWindow = -1;
  private transientMessageTimer = 0;
  private lastCountdownNumber = -1;
  private nextProjectileId = 1;
  private winner: PlayerId | null = null;
  private message = "MODERN RE-ENTRY";
  private eyebrow = "1962 // RECOMPILED";
  private paused = false;
  private shake = 0;
  private lastFrame = 0;
  private accumulator = 0;
  private visualTime = 0;
  private snapshotAccumulator = 0;
  private animationFrame = 0;
  private destroyed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly input: GameInput,
    private readonly audio: GameAudio,
    private readonly callbacks: GameCallbacks,
  ) {
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) {
      throw new Error("Canvas 2D is not available in this browser.");
    }

    this.context = context;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.stars = this.createStarfield();
    this.ships = this.createShips();

    window.addEventListener("resize", this.resize);
    window.addEventListener("blur", this.handleWindowBlur);
    document.addEventListener("visibilitychange", this.handleVisibilityChange);
    this.resize();
    this.publishSnapshot();
    this.animationFrame = requestAnimationFrame(this.frame);
  }

  beginMatch(): void {
    void this.audio.unlock();
    this.scores = [0, 0];
    this.round = 1;
    this.winner = null;
    this.paused = false;
    this.resetRound();
    this.publishSnapshot();
  }

  togglePause(): void {
    if (this.phase === "intro" || this.phase === "match-end") {
      return;
    }

    this.paused = !this.paused;
    if (this.paused) {
      this.shake = 0;
    }
    this.input.clear();
    this.stopThrustAudio();
    this.callbacks.onAnnouncement(this.paused ? "游戏已暂停" : "游戏继续");
    this.publishSnapshot();
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    cancelAnimationFrame(this.animationFrame);
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("blur", this.handleWindowBlur);
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    this.stopThrustAudio();
  }

  private readonly frame = (timestamp: number): void => {
    if (this.destroyed) {
      return;
    }

    if (this.lastFrame === 0) {
      this.lastFrame = timestamp;
    }

    const frameDelta = Math.min((timestamp - this.lastFrame) / 1000, timing.maxFrameDelta);
    this.lastFrame = timestamp;
    this.visualTime += frameDelta;

    if (this.input.consumePause()) {
      this.togglePause();
    }

    if (!this.paused) {
      this.accumulator += frameDelta;
      let stepCount = 0;

      while (this.accumulator >= timing.fixedStep && stepCount < timing.maxCatchUpSteps) {
        this.step(timing.fixedStep);
        this.accumulator -= timing.fixedStep;
        stepCount += 1;
      }

      if (stepCount === timing.maxCatchUpSteps) {
        this.accumulator = 0;
      }
    }

    this.render();
    this.snapshotAccumulator += frameDelta;
    if (this.snapshotAccumulator >= 0.08) {
      this.snapshotAccumulator = 0;
      this.publishSnapshot();
    }

    this.animationFrame = requestAnimationFrame(this.frame);
  };

  private step(delta: number): void {
    this.updateParticles(delta);
    this.shake = Math.max(0, this.shake - delta * 34);

    if (this.phase === "intro" || this.phase === "match-end") {
      return;
    }

    if (this.phase === "countdown") {
      this.countdown -= delta;
      this.updateShips(delta, false);
      const countdownNumber = Math.max(0, Math.ceil(this.countdown));

      if (countdownNumber !== this.lastCountdownNumber) {
        this.lastCountdownNumber = countdownNumber;
        if (countdownNumber > 0 && countdownNumber <= 3) {
          this.message = String(countdownNumber).padStart(2, "0");
          this.eyebrow = `ROUND ${String(this.round).padStart(2, "0")} // SYNCING ORBITS`;
          this.audio.countdown(false);
          this.callbacks.onAnnouncement(`${countdownNumber}`);
        }
      }

      if (this.countdown <= 0) {
        this.phase = "playing";
        this.input.clear();
        this.message = "ENGAGE";
        this.eyebrow = `ROUND ${String(this.round).padStart(2, "0")} // LIVE`;
        this.transientMessageTimer = 0.7;
        this.audio.countdown(true);
        this.callbacks.onAnnouncement("开始交战");
      }

      return;
    }

    if (this.phase === "round-end") {
      this.updateProjectiles(delta, false);
      this.roundEndTimer -= delta;

      if (this.roundEndTimer <= 0) {
        const matchWinner = this.getMatchWinner();
        if (matchWinner !== null) {
          this.winner = matchWinner;
          this.phase = "match-end";
          this.message = `${PLAYER_META[matchWinner].callsign} 控制轨道`;
          this.eyebrow = "MATCH COMPLETE // ORBIT SECURED";
          this.callbacks.onAnnouncement(`${PLAYER_META[matchWinner].shortName} 赢得比赛`);
        } else {
          this.round += 1;
          this.resetRound();
        }
      }

      return;
    }

    this.roundTime = Math.max(0, this.roundTime - delta);
    this.updateShips(delta, true);
    this.updateProjectiles(delta, true);
    this.resolveCollisions();

    if (this.transientMessageTimer > 0) {
      this.transientMessageTimer -= delta;
      if (this.transientMessageTimer <= 0) {
        this.message = "";
      }
    }

    if (this.deathWindow >= 0) {
      this.deathWindow -= delta;
      if (this.deathWindow <= 0) {
        this.finishRound(false);
      }
    } else if (this.roundTime <= 0) {
      this.finishRound(true);
    }
  }

  private updateShips(delta: number, allowInput: boolean): void {
    for (const currentShip of this.ships) {
      currentShip.fireCooldown = Math.max(0, currentShip.fireCooldown - delta);
      currentShip.warpCooldown = Math.max(0, currentShip.warpCooldown - delta);

      if (!currentShip.alive) {
        currentShip.thrusting = false;
        this.audio.setThrust(inputPlayerFor(currentShip.id), false, this.getXNorm(currentShip.position.x));
        continue;
      }

      if (currentShip.warpPhase !== "idle") {
        this.updateHyperspace(currentShip, delta);
        currentShip.thrusting = false;
        this.audio.setThrust(inputPlayerFor(currentShip.id), false, this.getXNorm(currentShip.position.x));
        continue;
      }

      const inputPlayer = inputPlayerFor(currentShip.id);
      const controlsEnabled = allowInput && this.deathWindow < 0;

      if (controlsEnabled) {
        const turnDirection =
          Number(this.input.isDown(inputPlayer, "right")) -
          Number(this.input.isDown(inputPlayer, "left"));
        currentShip.angle += turnDirection * shipConfig.rotationSpeed * delta;

        currentShip.thrusting =
          this.input.isDown(inputPlayer, "thrust") && currentShip.fuel > 0;

        if (currentShip.thrusting) {
          currentShip.velocity.x +=
            Math.cos(currentShip.angle) * shipConfig.thrustAcceleration * delta;
          currentShip.velocity.y +=
            Math.sin(currentShip.angle) * shipConfig.thrustAcceleration * delta;
          currentShip.fuel = Math.max(
            0,
            currentShip.fuel - shipConfig.fuelBurnPerSecond * delta,
          );
          this.emitThruster(currentShip);
        }

        if (this.input.consume(inputPlayer, "fire")) {
          this.fire(currentShip);
        }

        if (this.input.consume(inputPlayer, "hyperspace")) {
          this.enterHyperspace(currentShip);
        }
      } else {
        currentShip.thrusting = false;
      }

      this.audio.setThrust(
        inputPlayerFor(currentShip.id),
        currentShip.thrusting,
        this.getXNorm(currentShip.position.x),
      );

      const gravity = centralGravity(
        currentShip.position,
        CENTER,
        star.gravityStrength,
        star.gravityMinRadius,
        star.maxAcceleration,
      );
      currentShip.velocity.x += gravity.x * delta;
      currentShip.velocity.y += gravity.y * delta;
      this.applySpeedLimit(currentShip.velocity);
      currentShip.position = wrapPosition(
        {
          x: currentShip.position.x + currentShip.velocity.x * delta,
          y: currentShip.position.y + currentShip.velocity.y * delta,
        },
        world.width,
        world.height,
      );
    }
  }

  private updateProjectiles(delta: number, resolveHits: boolean): void {
    const activeProjectiles: Projectile[] = [];

    for (const projectile of this.projectiles) {
      projectile.age += delta;
      projectile.ttl -= delta;
      projectile.previousPosition = { ...projectile.position };
      projectile.position = wrapPosition(
        {
          x: projectile.position.x + projectile.velocity.x * delta,
          y: projectile.position.y + projectile.velocity.y * delta,
        },
        world.width,
        world.height,
      );

      const starDistanceSquared =
        (projectile.position.x - CENTER.x) ** 2 +
        (projectile.position.y - CENTER.y) ** 2;

      if (projectile.ttl <= 0 || starDistanceSquared <= star.radius ** 2) {
        this.emitProjectilePop(projectile);
        continue;
      }

      if (resolveHits) {
        let hit = false;
        for (const target of this.ships) {
          if (
            !target.alive ||
            target.warpPhase !== "idle" ||
            (target.id === projectile.owner && projectile.age < projectileConfig.ownerSafetyTime)
          ) {
            continue;
          }

          if (
            circlesCollideToroidal(
              projectile.position,
              projectileConfig.radius,
              target.position,
              shipConfig.radius,
              world.width,
              world.height,
            )
          ) {
            this.destroyShip(target);
            hit = true;
            break;
          }
        }

        if (hit) {
          continue;
        }
      }

      activeProjectiles.push(projectile);
    }

    this.projectiles = activeProjectiles;
  }

  private updateParticles(delta: number): void {
    const activeParticles: Particle[] = [];

    for (const particle of this.particles) {
      particle.age += delta;
      if (particle.age >= particle.ttl) {
        continue;
      }

      const drag = particle.kind === "smoke" ? Math.pow(0.2, delta) : Math.pow(0.68, delta);
      particle.velocity.x *= drag;
      particle.velocity.y *= drag;
      particle.position = wrapPosition(
        {
          x: particle.position.x + particle.velocity.x * delta,
          y: particle.position.y + particle.velocity.y * delta,
        },
        world.width,
        world.height,
      );
      activeParticles.push(particle);
    }

    this.particles = activeParticles;
  }

  private fire(currentShip: Ship): void {
    if (
      currentShip.fireCooldown > 0 ||
      currentShip.ammo <= 0 ||
      currentShip.warpPhase !== "idle" ||
      this.deathWindow >= 0
    ) {
      return;
    }

    const direction = {
      x: Math.cos(currentShip.angle),
      y: Math.sin(currentShip.angle),
    };
    const noseDistance = 29;

    this.projectiles.push({
      id: this.nextProjectileId,
      owner: currentShip.id,
      position: wrapPosition(
        {
          x: currentShip.position.x + direction.x * noseDistance,
          y: currentShip.position.y + direction.y * noseDistance,
        },
        world.width,
        world.height,
      ),
      previousPosition: { ...currentShip.position },
      velocity: {
        x: currentShip.velocity.x + direction.x * projectileConfig.speed,
        y: currentShip.velocity.y + direction.y * projectileConfig.speed,
      },
      age: 0,
      ttl: projectileConfig.lifetime,
    });

    this.nextProjectileId += 1;
    currentShip.ammo -= 1;
    currentShip.fireCooldown = shipConfig.fireCooldown;
    currentShip.velocity.x -= direction.x * 7;
    currentShip.velocity.y -= direction.y * 7;
    this.audio.shot(inputPlayerFor(currentShip.id), this.getXNorm(currentShip.position.x));

    for (let index = 0; index < 4; index += 1) {
      this.particles.push({
        position: {
          x: currentShip.position.x + direction.x * 26,
          y: currentShip.position.y + direction.y * 26,
        },
        velocity: {
          x: direction.x * (90 + Math.random() * 90) + (Math.random() - 0.5) * 50,
          y: direction.y * (90 + Math.random() * 90) + (Math.random() - 0.5) * 50,
        },
        age: 0,
        ttl: 0.16 + Math.random() * 0.12,
        size: 1.2 + Math.random() * 1.8,
        color: PLAYER_META[currentShip.id].color,
        kind: "spark",
      });
    }
  }

  private enterHyperspace(currentShip: Ship): void {
    if (currentShip.warpCooldown > 0 || currentShip.warpPhase !== "idle") {
      return;
    }

    currentShip.warpPhase = "out";
    currentShip.warpTimer = GAME_CONFIG.hyperspace.transitionTime;
    currentShip.warpCooldown = GAME_CONFIG.hyperspace.cooldown;
    currentShip.thrusting = false;
    this.emitWarp(currentShip.position, currentShip.id);
    this.audio.hyperspace(
      inputPlayerFor(currentShip.id),
      this.getXNorm(currentShip.position.x),
    );
  }

  private updateHyperspace(currentShip: Ship, delta: number): void {
    currentShip.warpTimer -= delta;
    if (currentShip.warpTimer > 0) {
      return;
    }

    if (currentShip.warpPhase === "out") {
      currentShip.position = this.findWarpDestination(currentShip.id);
      currentShip.velocity.x *= 0.72;
      currentShip.velocity.y *= 0.72;
      currentShip.angle += (Math.random() - 0.5) * 0.75;
      const risk = this.getHyperspaceRisk(currentShip);
      currentShip.warpUses += 1;
      this.emitWarp(currentShip.position, currentShip.id);

      if (Math.random() < risk) {
        currentShip.warpPhase = "idle";
        this.destroyShip(currentShip);
        return;
      }

      currentShip.warpPhase = "in";
      currentShip.warpTimer = GAME_CONFIG.hyperspace.transitionTime;
      return;
    }

    currentShip.warpPhase = "idle";
    currentShip.warpTimer = 0;
  }

  private findWarpDestination(playerId: PlayerId): Vec {
    const otherShip = this.ships[playerId === 0 ? 1 : 0];

    for (let attempt = 0; attempt < 40; attempt += 1) {
      const candidate = {
        x: 100 + Math.random() * (world.width - 200),
        y: 90 + Math.random() * (world.height - 180),
      };
      const starDistance = Math.hypot(candidate.x - CENTER.x, candidate.y - CENTER.y);
      const opponentDistanceSquared = distanceSquaredToroidal(
        candidate,
        otherShip.position,
        world.width,
        world.height,
      );

      if (
        starDistance >= GAME_CONFIG.hyperspace.minStarDistance &&
        opponentDistanceSquared >= GAME_CONFIG.hyperspace.minShipDistance ** 2
      ) {
        return candidate;
      }
    }

    return playerId === 0
      ? { x: 180, y: 180 }
      : { x: world.width - 180, y: world.height - 180 };
  }

  private resolveCollisions(): void {
    for (const currentShip of this.ships) {
      if (!currentShip.alive || currentShip.warpPhase !== "idle") {
        continue;
      }

      const starDistance = Math.hypot(
        currentShip.position.x - CENTER.x,
        currentShip.position.y - CENTER.y,
      );
      if (starDistance <= star.radius + shipConfig.radius) {
        this.destroyShip(currentShip);
      }
    }

    const [first, second] = this.ships;
    if (
      first.alive &&
      second.alive &&
      first.warpPhase === "idle" &&
      second.warpPhase === "idle" &&
      circlesCollideToroidal(
        first.position,
        shipConfig.radius,
        second.position,
        shipConfig.radius,
        world.width,
        world.height,
      )
    ) {
      this.destroyShip(first);
      this.destroyShip(second);
    }
  }

  private destroyShip(currentShip: Ship): void {
    if (!currentShip.alive) {
      return;
    }

    currentShip.alive = false;
    currentShip.thrusting = false;
    currentShip.warpPhase = "idle";
    this.audio.setThrust(
      inputPlayerFor(currentShip.id),
      false,
      this.getXNorm(currentShip.position.x),
    );
    this.audio.explosion(this.getXNorm(currentShip.position.x));
    this.emitExplosion(currentShip);
    this.shake = this.reducedMotion ? 0 : Math.min(18, this.shake + 10);

    if (this.phase === "playing" && this.deathWindow < 0) {
      this.deathWindow = timing.mutualKillWindow;
    }
  }

  private finishRound(timedOut: boolean): void {
    if (this.phase !== "playing") {
      return;
    }

    this.stopThrustAudio();
    const [first, second] = this.ships;
    let pointWinner: PlayerId | null = null;

    if (!timedOut) {
      if (first.alive && !second.alive) {
        pointWinner = 0;
      } else if (!first.alive && second.alive) {
        pointWinner = 1;
      }
    }

    if (pointWinner !== null) {
      this.scores[pointWinner] += 1;
      this.message = `${PLAYER_META[pointWinner].shortName} // 取得轨道优势`;
      this.eyebrow = `POINT CONFIRMED // ${this.scores[0]}—${this.scores[1]}`;
      this.callbacks.onAnnouncement(`${PLAYER_META[pointWinner].shortName} 得一分`);
    } else {
      this.message = timedOut ? "轨道僵局" : "双舰湮灭";
      this.eyebrow = timedOut ? "ROUND TIME EXPIRED" : "MUTUAL DESTRUCTION // NO POINT";
      this.callbacks.onAnnouncement(timedOut ? "本回合超时，平局" : "双方同时被摧毁，平局");
    }

    this.phase = "round-end";
    this.roundEndTimer = timing.roundEndDelay;
    this.deathWindow = -1;
    this.publishSnapshot();
  }

  private resetRound(): void {
    this.ships = this.createShips();
    this.projectiles = [];
    this.particles = [];
    this.roundTime = timing.roundDuration;
    this.countdown = timing.countdown;
    this.lastCountdownNumber = -1;
    this.deathWindow = -1;
    this.transientMessageTimer = 0;
    this.phase = "countdown";
    this.message = "03";
    this.eyebrow = `ROUND ${String(this.round).padStart(2, "0")} // SYNCING ORBITS`;
    this.input.clear();
    this.stopThrustAudio();
  }

  private createShips(): [Ship, Ship] {
    const orbitalSpeed =
      Math.sqrt(star.gravityStrength / shipConfig.spawnDistance) * 0.82;

    return [
      {
        id: 0,
        position: { x: CENTER.x - shipConfig.spawnDistance, y: CENTER.y },
        velocity: { x: 0, y: -orbitalSpeed },
        angle: 0,
        alive: true,
        fuel: shipConfig.fuel,
        ammo: shipConfig.ammo,
        fireCooldown: 0,
        warpCooldown: 0,
        warpUses: 0,
        warpPhase: "idle",
        warpTimer: 0,
        thrusting: false,
      },
      {
        id: 1,
        position: { x: CENTER.x + shipConfig.spawnDistance, y: CENTER.y },
        velocity: { x: 0, y: orbitalSpeed },
        angle: Math.PI,
        alive: true,
        fuel: shipConfig.fuel,
        ammo: shipConfig.ammo,
        fireCooldown: 0,
        warpCooldown: 0,
        warpUses: 0,
        warpPhase: "idle",
        warpTimer: 0,
        thrusting: false,
      },
    ];
  }

  private applySpeedLimit(velocity: Vec): void {
    const speed = Math.hypot(velocity.x, velocity.y);
    if (speed <= shipConfig.maxSpeed) {
      return;
    }

    const excess = speed - shipConfig.maxSpeed;
    const easedSpeed = shipConfig.maxSpeed + excess * 0.92;
    const scale = easedSpeed / speed;
    velocity.x *= scale;
    velocity.y *= scale;
  }

  private getHyperspaceRisk(currentShip: Ship): number {
    return Math.min(
      GAME_CONFIG.hyperspace.baseRisk +
        GAME_CONFIG.hyperspace.riskStep * currentShip.warpUses,
      GAME_CONFIG.hyperspace.maxRisk,
    );
  }

  private getMatchWinner(): PlayerId | null {
    if (this.scores[0] >= GAME_CONFIG.match.winningScore) {
      return 0;
    }
    if (this.scores[1] >= GAME_CONFIG.match.winningScore) {
      return 1;
    }
    return null;
  }

  private getXNorm(x: number): number {
    return Math.max(0, Math.min(1, x / world.width));
  }

  private emitThruster(currentShip: Ship): void {
    if (Math.random() > 0.36) {
      return;
    }

    const direction = { x: Math.cos(currentShip.angle), y: Math.sin(currentShip.angle) };
    this.particles.push({
      position: {
        x: currentShip.position.x - direction.x * 19,
        y: currentShip.position.y - direction.y * 19,
      },
      velocity: {
        x: currentShip.velocity.x - direction.x * (140 + Math.random() * 120),
        y: currentShip.velocity.y - direction.y * (140 + Math.random() * 120),
      },
      age: 0,
      ttl: 0.18 + Math.random() * 0.16,
      size: 1.4 + Math.random() * 2.6,
      color: PLAYER_META[currentShip.id].color,
      kind: "spark",
    });
  }

  private emitExplosion(currentShip: Ship): void {
    for (let index = 0; index < 42; index += 1) {
      const angle = Math.random() * TAU;
      const speed = 80 + Math.random() * 430;
      this.particles.push({
        position: { ...currentShip.position },
        velocity: {
          x: currentShip.velocity.x * 0.35 + Math.cos(angle) * speed,
          y: currentShip.velocity.y * 0.35 + Math.sin(angle) * speed,
        },
        age: 0,
        ttl: 0.34 + Math.random() * 0.55,
        size: 1.5 + Math.random() * 4.2,
        color: index % 4 === 0 ? "#fff7ce" : PLAYER_META[currentShip.id].color,
        kind: index % 5 === 0 ? "smoke" : "spark",
      });
    }
  }

  private emitWarp(position: Vec, playerId: PlayerId): void {
    for (let index = 0; index < 24; index += 1) {
      const angle = (index / 24) * TAU + Math.random() * 0.1;
      const speed = 35 + Math.random() * 105;
      this.particles.push({
        position: { ...position },
        velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
        age: 0,
        ttl: 0.28 + Math.random() * 0.22,
        size: 1.2 + Math.random() * 2.4,
        color: PLAYER_META[playerId].color,
        kind: "warp",
      });
    }
  }

  private emitProjectilePop(projectile: Projectile): void {
    for (let index = 0; index < 3; index += 1) {
      this.particles.push({
        position: { ...projectile.position },
        velocity: {
          x: (Math.random() - 0.5) * 100,
          y: (Math.random() - 0.5) * 100,
        },
        age: 0,
        ttl: 0.12 + Math.random() * 0.12,
        size: 1 + Math.random(),
        color: PLAYER_META[projectile.owner].color,
        kind: "spark",
      });
    }
  }

  private createStarfield(): StarPoint[] {
    const random = createSeededRng(1962);
    return Array.from({ length: 190 }, (_, index) => ({
      x: random() * world.width,
      y: random() * world.height,
      radius: index % 17 === 0 ? 1.8 : 0.45 + random() * 1.05,
      alpha: 0.18 + random() * 0.68,
      phase: random() * TAU,
      layer: 0.3 + random() * 0.7,
    }));
  }

  private render(): void {
    const { width: pixelWidth, height: pixelHeight } = this.canvas;
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssWidth = Math.max(1, rect.width);
    const cssHeight = Math.max(1, rect.height);
    const scale = Math.min(cssWidth / world.width, cssHeight / world.height) * dpr;
    const offsetX = ((cssWidth - world.width * (scale / dpr)) / 2) * dpr;
    const offsetY = ((cssHeight - world.height * (scale / dpr)) / 2) * dpr;
    const shakeX = this.shake > 0 ? (Math.random() - 0.5) * this.shake * scale : 0;
    const shakeY = this.shake > 0 ? (Math.random() - 0.5) * this.shake * scale : 0;

    this.context.setTransform(1, 0, 0, 1, 0, 0);
    this.context.fillStyle = "#010207";
    this.context.fillRect(0, 0, pixelWidth, pixelHeight);
    this.context.setTransform(scale, 0, 0, scale, offsetX + shakeX, offsetY + shakeY);
    this.context.save();
    this.context.beginPath();
    this.context.rect(0, 0, world.width, world.height);
    this.context.clip();

    this.drawBackdrop();
    this.drawSun();
    this.drawProjectiles();
    this.drawParticles();
    this.drawShips();
    this.drawWorldFrame();

    this.context.restore();
  }

  private drawBackdrop(): void {
    const background = this.context.createRadialGradient(
      CENTER.x,
      CENTER.y,
      0,
      CENTER.x,
      CENTER.y,
      world.width * 0.72,
    );
    background.addColorStop(0, "#07101c");
    background.addColorStop(0.42, "#030812");
    background.addColorStop(1, "#010207");
    this.context.fillStyle = background;
    this.context.fillRect(0, 0, world.width, world.height);

    for (const point of this.stars) {
      const twinkle = this.reducedMotion
        ? 1
        : 0.82 + Math.sin(this.visualTime * (0.45 + point.layer) + point.phase) * 0.18;
      this.context.globalAlpha = point.alpha * twinkle;
      this.context.fillStyle = point.radius > 1.5 ? "#d6fbff" : "#8aa1b2";
      this.context.beginPath();
      this.context.arc(point.x, point.y, point.radius, 0, TAU);
      this.context.fill();
    }
    this.context.globalAlpha = 1;

    this.context.save();
    this.context.translate(CENTER.x, CENTER.y);
    this.context.strokeStyle = "rgba(112, 181, 211, 0.09)";
    this.context.lineWidth = 1;
    this.context.setLineDash([5, 15]);
    for (const radius of [205, 400, 610]) {
      this.context.beginPath();
      this.context.arc(0, 0, radius, 0, TAU);
      this.context.stroke();
    }
    this.context.setLineDash([]);
    this.context.restore();
  }

  private drawSun(): void {
    this.context.save();
    this.context.translate(CENTER.x, CENTER.y);
    this.context.rotate(this.visualTime * 0.045);

    const glow = this.context.createRadialGradient(0, 0, 4, 0, 0, 126);
    glow.addColorStop(0, "rgba(255, 253, 220, 0.96)");
    glow.addColorStop(0.16, "rgba(255, 220, 107, 0.82)");
    glow.addColorStop(0.43, "rgba(255, 126, 49, 0.21)");
    glow.addColorStop(1, "rgba(255, 92, 31, 0)");
    this.context.fillStyle = glow;
    this.context.beginPath();
    this.context.arc(0, 0, 126, 0, TAU);
    this.context.fill();

    this.context.strokeStyle = "rgba(255, 194, 91, 0.52)";
    this.context.lineWidth = 1;
    for (let index = 0; index < 18; index += 1) {
      const angle = (index / 18) * TAU;
      const inner = star.radius + 9 + (index % 3) * 3;
      const outer = inner + 18 + (index % 5) * 5;
      this.context.beginPath();
      this.context.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
      this.context.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
      this.context.stroke();
    }

    this.context.shadowColor = "#ffd56a";
    this.context.shadowBlur = 24;
    this.context.fillStyle = "#fff4bd";
    this.context.beginPath();
    this.context.arc(0, 0, star.radius, 0, TAU);
    this.context.fill();
    this.context.shadowBlur = 0;
    this.context.strokeStyle = "#fffef0";
    this.context.lineWidth = 2;
    this.context.beginPath();
    this.context.arc(0, 0, star.radius - 5, 0, TAU);
    this.context.stroke();
    this.context.restore();
  }

  private drawProjectiles(): void {
    this.context.lineCap = "round";
    for (const projectile of this.projectiles) {
      const meta = PLAYER_META[projectile.owner];
      const tail = {
        x: projectile.position.x - projectile.velocity.x * 0.025,
        y: projectile.position.y - projectile.velocity.y * 0.025,
      };

      for (const position of this.getWrappedDrawPositions(projectile.position, 24)) {
        const dx = position.x - projectile.position.x;
        const dy = position.y - projectile.position.y;
        this.context.strokeStyle = meta.color;
        this.context.globalAlpha = 0.5;
        this.context.lineWidth = 1.4;
        this.context.beginPath();
        this.context.moveTo(tail.x + dx, tail.y + dy);
        this.context.lineTo(position.x, position.y);
        this.context.stroke();
        this.context.globalAlpha = 1;
        this.context.shadowColor = meta.color;
        this.context.shadowBlur = 12;
        this.context.fillStyle = "#ffffff";
        this.context.beginPath();
        this.context.arc(position.x, position.y, projectileConfig.radius, 0, TAU);
        this.context.fill();
        this.context.shadowBlur = 0;
      }
    }
    this.context.globalAlpha = 1;
  }

  private drawParticles(): void {
    for (const particle of this.particles) {
      const progress = particle.age / particle.ttl;
      const alpha = particle.kind === "warp" ? Math.sin(progress * Math.PI) : 1 - progress;
      this.context.globalAlpha = Math.max(0, alpha);
      this.context.fillStyle = particle.color;

      if (particle.kind === "warp") {
        this.context.strokeStyle = particle.color;
        this.context.lineWidth = 1;
        this.context.beginPath();
        this.context.arc(
          particle.position.x,
          particle.position.y,
          particle.size + progress * 7,
          0,
          TAU,
        );
        this.context.stroke();
      } else {
        this.context.beginPath();
        this.context.arc(
          particle.position.x,
          particle.position.y,
          particle.size * (1 - progress * 0.45),
          0,
          TAU,
        );
        this.context.fill();
      }
    }
    this.context.globalAlpha = 1;
  }

  private drawShips(): void {
    for (const currentShip of this.ships) {
      if (!currentShip.alive) {
        continue;
      }

      let alpha = 1;
      if (currentShip.warpPhase === "out") {
        alpha = Math.max(0, currentShip.warpTimer / GAME_CONFIG.hyperspace.transitionTime);
      } else if (currentShip.warpPhase === "in") {
        alpha = Math.max(
          0,
          1 - currentShip.warpTimer / GAME_CONFIG.hyperspace.transitionTime,
        );
      }

      for (const position of this.getWrappedDrawPositions(currentShip.position, 45)) {
        this.drawShip(currentShip, position, alpha);
      }
    }
  }

  private drawShip(currentShip: Ship, position: Vec, alpha: number): void {
    const meta = PLAYER_META[currentShip.id];
    this.context.save();
    this.context.translate(position.x, position.y);
    this.context.rotate(currentShip.angle);
    this.context.globalAlpha = alpha;
    this.context.strokeStyle = meta.color;
    this.context.fillStyle = "rgba(3, 8, 15, 0.74)";
    this.context.lineWidth = 2.2;
    this.context.lineJoin = "round";
    this.context.shadowColor = meta.glow;
    this.context.shadowBlur = 13;

    this.context.beginPath();
    if (meta.shape === "needle") {
      this.context.moveTo(27, 0);
      this.context.lineTo(-14, -11);
      this.context.lineTo(-7, 0);
      this.context.lineTo(-14, 11);
    } else {
      this.context.moveTo(25, 0);
      this.context.lineTo(-17, -16);
      this.context.lineTo(-8, 0);
      this.context.lineTo(-17, 16);
    }
    this.context.closePath();
    this.context.fill();
    this.context.stroke();

    this.context.shadowBlur = 0;
    this.context.globalAlpha = alpha * 0.65;
    this.context.beginPath();
    this.context.moveTo(-7, 0);
    this.context.lineTo(11, 0);
    this.context.stroke();

    if (currentShip.thrusting) {
      const flameLength = 17 + Math.sin(this.visualTime * 42 + currentShip.id) * 6;
      this.context.globalAlpha = alpha;
      this.context.strokeStyle = "#fff4c2";
      this.context.lineWidth = 1.5;
      this.context.beginPath();
      this.context.moveTo(-13, -5);
      this.context.lineTo(-13 - flameLength, 0);
      this.context.lineTo(-13, 5);
      this.context.stroke();
    }

    this.context.restore();

    this.context.save();
    this.context.globalAlpha = alpha * 0.72;
    this.context.font = "500 12px ui-monospace, SFMono-Regular, Menlo, monospace";
    this.context.letterSpacing = "1px";
    this.context.fillStyle = meta.color;
    this.context.textAlign = "center";
    this.context.fillText(meta.shortName, position.x, position.y - 31);
    this.context.restore();
  }

  private drawWorldFrame(): void {
    const vignette = this.context.createRadialGradient(
      CENTER.x,
      CENTER.y,
      world.height * 0.18,
      CENTER.x,
      CENTER.y,
      world.width * 0.68,
    );
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(0.72, "rgba(0, 0, 0, 0.06)");
    vignette.addColorStop(1, "rgba(0, 0, 0, 0.58)");
    this.context.fillStyle = vignette;
    this.context.fillRect(0, 0, world.width, world.height);

    this.context.strokeStyle = "rgba(145, 220, 238, 0.16)";
    this.context.lineWidth = 1;
    this.context.strokeRect(0.5, 0.5, world.width - 1, world.height - 1);
  }

  private getWrappedDrawPositions(position: Vec, margin: number): Vec[] {
    const xOffsets = [0];
    const yOffsets = [0];
    if (position.x < margin) xOffsets.push(world.width);
    if (position.x > world.width - margin) xOffsets.push(-world.width);
    if (position.y < margin) yOffsets.push(world.height);
    if (position.y > world.height - margin) yOffsets.push(-world.height);

    const positions: Vec[] = [];
    for (const xOffset of xOffsets) {
      for (const yOffset of yOffsets) {
        positions.push({ x: position.x + xOffset, y: position.y + yOffset });
      }
    }
    return positions;
  }

  private publishSnapshot(): void {
    const snapshot: GameSnapshot = {
      phase: this.phase,
      paused: this.paused,
      round: this.round,
      roundTime: this.roundTime,
      scores: [this.scores[0], this.scores[1]],
      players: [
        {
          alive: this.ships[0].alive,
          fuel: this.ships[0].fuel,
          ammo: this.ships[0].ammo,
          hyperspaceRisk: this.getHyperspaceRisk(this.ships[0]),
        },
        {
          alive: this.ships[1].alive,
          fuel: this.ships[1].fuel,
          ammo: this.ships[1].ammo,
          hyperspaceRisk: this.getHyperspaceRisk(this.ships[1]),
        },
      ],
      message: this.message,
      eyebrow: this.eyebrow,
      winner: this.winner,
    };

    this.callbacks.onSnapshot(snapshot);
  }

  private stopThrustAudio(): void {
    this.audio.setThrust(1, false, 0.25);
    this.audio.setThrust(2, false, 0.75);
  }

  private readonly resize = (): void => {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round(rect.width * dpr));
    const height = Math.max(1, Math.round(rect.height * dpr));

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  };

  private readonly handleVisibilityChange = (): void => {
    if (
      document.visibilityState === "hidden" &&
      !this.paused &&
      this.phase !== "intro" &&
      this.phase !== "match-end"
    ) {
      this.togglePause();
    }
  };

  private readonly handleWindowBlur = (): void => {
    if (!this.paused && this.phase !== "intro" && this.phase !== "match-end") {
      this.togglePause();
    }
  };
}
