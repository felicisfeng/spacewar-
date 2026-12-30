import { GAME_CONFIG, PLAYER_META } from "./config";
import { clamp, createSeededRng, type Vec } from "./math";
import {
  bounceVelocity,
  classifyGroundContact,
  getMatchWinner,
  interpolate,
  isWithinHitZone,
  stepProjectile,
  sweptBallAgainstNet,
  velocityFromAngle,
} from "./physics";
import type {
  Ball,
  GameCallbacks,
  GamePhase,
  GameSnapshot,
  Particle,
  PlayerId,
  PlayerState,
} from "./types";

type InputPlayer = 1 | 2;
type InputAction = "aimUp" | "aimDown" | "hit";

interface GameInput {
  isDown(player: InputPlayer, action: InputAction): boolean;
  consume(player: InputPlayer, action: "hit"): boolean;
  consumePause(): boolean;
  clear(): void;
}

interface GameAudio {
  unlock(): Promise<void>;
  hit(player: InputPlayer, xNorm: number, perfect?: boolean): void;
  bounce(xNorm: number): void;
  net(xNorm: number): void;
  point(player: InputPlayer): void;
  serve(): void;
}

interface ScreenPoint {
  x: number;
  y: number;
  alpha: number;
  size: number;
  phase: number;
}

const { world, timing, court, ball: ballConfig, shot, players: playerConfig } = GAME_CONFIG;
const TAU = Math.PI * 2;

function inputPlayerFor(id: PlayerId): InputPlayer {
  return (id + 1) as InputPlayer;
}

function otherPlayer(id: PlayerId): PlayerId {
  return id === 0 ? 1 : 0;
}

function playerForX(x: number): PlayerId {
  return x < court.netX ? 0 : 1;
}

function netContact(before: Vec, after: Vec): Vec | null {
  const crossing = sweptBallAgainstNet(
    before,
    after,
    court.netX,
    court.groundY - court.netHeight,
    court.groundY,
    court.netWidth,
    ballConfig.radius,
  );
  if (crossing === null) return null;
  return {
    x: interpolate(before.x, after.x, crossing),
    y: interpolate(before.y, after.y, crossing),
  };
}

function groundContact(before: Vec, after: Vec): Vec | null {
  const y = court.groundY - ballConfig.radius;
  if (before.y >= y || after.y < y) return null;
  return { x: interpolate(before.x, after.x, (y - before.y) / (after.y - before.y)), y };
}

export class Game {
  private readonly context: CanvasRenderingContext2D;
  private readonly phosphorDust: ScreenPoint[];
  private readonly reducedMotion: boolean;
  private ball: Ball;
  private players: [PlayerState, PlayerState];
  private particles: Particle[] = [];
  private scores: [number, number] = [0, 0];
  private server: PlayerId = 0;
  private phase: GamePhase = "intro";
  private paused = false;
  private rallyHits = 0;
  private pointEndTimer = 0;
  private serveReadyTimer = 0;
  private message = "TENNIS FOR TWO";
  private eyebrow = "1958 // SIGNAL RESTORED";
  private winner: PlayerId | null = null;
  private shake = 0;
  private flash = 0;
  private lastFrame = 0;
  private accumulator = 0;
  private visualTime = 0;
  private snapshotAccumulator = 0;
  private lastReadyPlayer: PlayerId | null = null;
  private animationFrame = 0;
  private destroyed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly input: GameInput,
    private readonly audio: GameAudio,
    private readonly callbacks: GameCallbacks,
  ) {
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Canvas 2D is not available in this browser.");

    this.context = context;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.players = this.createPlayers();
    this.ball = this.createBall(0);
    this.phosphorDust = this.createPhosphorDust();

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
    this.server = 0;
    this.winner = null;
    this.paused = false;
    this.players = this.createPlayers();
    this.resetPoint();
    this.callbacks.onAnnouncement("比赛开始，玩家一发球");
    this.publishSnapshot();
  }

  togglePause(): void {
    if (this.phase === "intro" || this.phase === "match-end") return;
    this.paused = !this.paused;
    this.shake = 0;
    this.input.clear();
    this.callbacks.onAnnouncement(this.paused ? "比赛已暂停" : "比赛继续");
    this.publishSnapshot();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    cancelAnimationFrame(this.animationFrame);
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("blur", this.handleWindowBlur);
    document.removeEventListener("visibilitychange", this.handleVisibilityChange);
  }

  private readonly frame = (timestamp: number): void => {
    if (this.destroyed) return;
    if (this.lastFrame === 0) this.lastFrame = timestamp;

    const frameDelta = Math.min((timestamp - this.lastFrame) / 1000, timing.maxFrameDelta);
    this.lastFrame = timestamp;
    this.visualTime += frameDelta;

    if (this.input.consumePause()) this.togglePause();

    if (!this.paused) {
      this.accumulator += frameDelta;
      let steps = 0;
      while (this.accumulator >= timing.fixedStep && steps < timing.maxCatchUpSteps) {
        this.step(timing.fixedStep);
        this.accumulator -= timing.fixedStep;
        steps += 1;
      }
      if (steps === timing.maxCatchUpSteps) this.accumulator = 0;
    }

    const readyPlayer = this.getReadyPlayer();
    this.render(readyPlayer);
    this.snapshotAccumulator += frameDelta;
    // Publish hit-window transitions immediately, even between regular HUD updates.
    if (this.snapshotAccumulator >= 0.08 || readyPlayer !== this.lastReadyPlayer) {
      this.snapshotAccumulator = 0;
      this.publishSnapshot(readyPlayer);
    }

    this.animationFrame = requestAnimationFrame(this.frame);
  };

  private step(delta: number): void {
    this.updateParticles(delta);
    this.shake = Math.max(0, this.shake - delta * 28);
    this.flash = Math.max(0, this.flash - delta * 3.2);

    if (this.phase === "intro" || this.phase === "match-end") return;

    this.updateAiming(delta);
    for (const player of this.players) {
      player.hitCooldown = Math.max(0, player.hitCooldown - delta);
    }

    if (this.phase === "point-end") {
      this.pointEndTimer -= delta;
      if (this.pointEndTimer <= 0) {
        const winner = getMatchWinner(
          this.scores,
          GAME_CONFIG.match.targetScore,
          GAME_CONFIG.match.winBy,
        );
        if (winner !== null) {
          this.phase = "match-end";
          this.winner = winner;
          this.message = `${PLAYER_META[winner].shortName} WINS`;
          this.eyebrow = `MATCH COMPLETE // ${this.scores[0]} : ${this.scores[1]}`;
          this.callbacks.onAnnouncement(`玩家${winner + 1}赢得比赛`);
        } else {
          this.server = otherPlayer(this.server);
          this.resetPoint();
        }
      }
      return;
    }

    this.serveReadyTimer = Math.max(0, this.serveReadyTimer - delta);
    this.consumeHitInputs();

    if (this.phase === "rally") {
      this.updateBall(delta);
    } else {
      this.ball.position = this.getServePosition(this.server);
      this.ball.previousPosition = { ...this.ball.position };
    }
  }

  private updateAiming(delta: number): void {
    for (const player of this.players) {
      const inputPlayer = inputPlayerFor(player.id);
      const direction =
        Number(this.input.isDown(inputPlayer, "aimUp")) -
        Number(this.input.isDown(inputPlayer, "aimDown"));
      player.aimAngle = clamp(
        player.aimAngle + direction * shot.aimSpeed * delta,
        shot.minAngle,
        shot.maxAngle,
      );
    }
  }

  private consumeHitInputs(): void {
    if (this.serveReadyTimer > 0) return;
    for (const player of this.players) {
      if (!this.input.consume(inputPlayerFor(player.id), "hit")) continue;
      if (this.getReadyPlayer() === player.id) {
        this.strikeBall(player);
      } else if (this.phase === "rally" && player.hitCooldown <= 0) {
        player.lastTiming = this.getMissTiming(player.id);
        player.hitCooldown = shot.hitCooldown;
        this.emitWhiff(this.getAnchor(player.id), player.id);
      }
    }
  }

  private getShot(player: PlayerState) {
    const serving = this.phase === "serve";
    const perfect = !serving && this.ball.velocity.y > -40 &&
      isWithinHitZone(this.ball.position, this.getAnchor(player.id), shot.perfectRadius);
    const emergency = !serving && this.ball.bounceCount > 0;
    const speed = shot.speed * (emergency ? shot.afterBounceSpeedFactor : 1) +
      (perfect ? shot.perfectBonus : 0);
    return { serving, perfect, velocity: velocityFromAngle(player.id, player.aimAngle, speed) };
  }

  private strikeBall(player: PlayerState): void {
    const { serving, perfect, velocity } = this.getShot(player);
    const contactTiming = serving
      ? "good"
      : perfect
        ? "perfect"
        : this.getContactTiming(player.id);
    this.ball.velocity = velocity;
    this.ball.previousPosition = { ...this.ball.position };
    this.ball.lastHitter = player.id;
    this.ball.bounceSide = null;
    this.ball.bounceCount = 0;
    this.ball.active = true;
    this.ball.trail = [{ ...this.ball.position }];
    player.hitCooldown = shot.hitCooldown;
    player.lastTiming = contactTiming;
    this.phase = "rally";
    this.rallyHits += 1;
    this.message = serving ? "SERVE" : perfect ? "PERFECT" : "";
    this.eyebrow = serving
      ? `${PLAYER_META[player.id].shortName} // BALL IN PLAY`
      : `RALLY ${String(this.rallyHits).padStart(2, "0")}`;

    this.audio.hit(inputPlayerFor(player.id), this.getXNorm(this.ball.position.x), perfect);
    if (serving) this.audio.serve();
    this.emitContact(this.ball.position, player.id, perfect);
    if (perfect && !this.reducedMotion) {
      this.shake = 7;
      this.flash = 0.7;
    }
  }

  private updateBall(delta: number): void {
    const before = { ...this.ball.position };
    const stepped = stepProjectile(
      this.ball.position,
      this.ball.velocity,
      delta,
      ballConfig.gravity,
    );
    this.ball.previousPosition = before;
    this.ball.position = stepped.position;
    this.ball.velocity = stepped.velocity;
    this.ball.trail.push({ ...this.ball.position });
    const maxTrail = this.reducedMotion ? 8 : ballConfig.trailLength;
    if (this.ball.trail.length > maxTrail) this.ball.trail.shift();

    if (this.checkNetCollision(before, this.ball.position)) return;
    if (this.checkGroundCollision(before, this.ball.position)) return;
    this.checkPastBaseline();
  }

  private checkNetCollision(before: Vec, after: Vec): boolean {
    const contact = netContact(before, after);
    if (!contact) return false;
    this.ball.position = contact;
    this.audio.net(0.5);
    this.emitNetSpark(this.ball.position);
    const pointWinner = this.ball.lastHitter === null ? otherPlayer(this.server) : otherPlayer(this.ball.lastHitter);
    this.resolvePoint(pointWinner, "触网");
    return true;
  }

  private checkGroundCollision(before: Vec, after: Vec): boolean {
    const landing = groundContact(before, after);
    if (landing) {
      const landingX = landing.x;
      this.ball.position = landing;

      const lastHitter = this.ball.lastHitter ?? this.server;
      const contact = classifyGroundContact(
        landingX,
        court.left,
        court.right,
        court.netX,
        lastHitter,
        this.ball.bounceCount,
      );

      if (contact.kind === "out") {
        const pointWinner =
          this.ball.lastHitter === null ? otherPlayer(this.server) : otherPlayer(this.ball.lastHitter);
        this.resolvePoint(pointWinner, "落点出界");
        return true;
      }

      const landingSide = contact.side;
      if (contact.kind === "own-side") {
        this.resolvePoint(otherPlayer(landingSide), "未越过球网");
        return true;
      }

      if (contact.kind === "second-bounce") {
        const winner = this.ball.lastHitter ?? otherPlayer(landingSide);
        this.resolvePoint(winner, "二次落地");
        return true;
      }

      this.ball.bounceSide = landingSide;
      this.ball.bounceCount = 1;
      this.ball.velocity = bounceVelocity(
        this.ball.velocity,
        ballConfig.groundRestitution,
        ballConfig.groundFriction,
      );
      this.audio.bounce(this.getXNorm(landingX));
      this.emitBounce(this.ball.position, landingSide);
      return false;
    }

    return false;
  }

  private checkPastBaseline(): void {
    if (this.ball.bounceCount <= 0) return;
    const margin = 85;
    if (this.ball.position.x >= court.left - margin && this.ball.position.x <= court.right + margin) {
      return;
    }

    this.resolvePoint(this.ball.lastHitter ?? otherPlayer(this.server), "未能回击");
  }

  private resolvePoint(winner: PlayerId, reason: string): void {
    if (this.phase !== "rally") return;
    this.scores[winner] += 1;
    this.ball.active = false;
    this.phase = "point-end";
    this.pointEndTimer = timing.pointEndDelay;
    this.message = `${PLAYER_META[winner].shortName} +1`;
    this.eyebrow = `${reason} // ${this.scores[0]} : ${this.scores[1]}`;
    this.audio.point(inputPlayerFor(winner));
    this.emitScorePulse(this.ball.position, winner);
    this.callbacks.onAnnouncement(
      `玩家${winner + 1}得分，${reason}，比分${this.scores[0]}比${this.scores[1]}`,
    );
    this.publishSnapshot();
  }

  private resetPoint(): void {
    this.ball = this.createBall(this.server);
    this.phase = "serve";
    this.rallyHits = 0;
    this.serveReadyTimer = timing.serveDelay;
    this.message = `${PLAYER_META[this.server].shortName} 发球`;
    this.eyebrow = `SERVICE CHANNEL // ${this.scores[0]} : ${this.scores[1]}`;
    this.players[0].lastTiming = "idle";
    this.players[1].lastTiming = "idle";
    this.input.clear();
    this.callbacks.onAnnouncement(`玩家${this.server + 1}发球`);
  }

  private createPlayers(): [PlayerState, PlayerState] {
    return [
      { id: 0, aimAngle: 43, hitCooldown: 0, lastTiming: "idle" },
      { id: 1, aimAngle: 43, hitCooldown: 0, lastTiming: "idle" },
    ];
  }

  private createBall(server: PlayerId): Ball {
    const position = this.getServePosition(server);
    return {
      position,
      previousPosition: { ...position },
      velocity: { x: 0, y: 0 },
      radius: ballConfig.radius,
      active: false,
      lastHitter: null,
      bounceSide: null,
      bounceCount: 0,
      trail: [{ ...position }],
    };
  }

  private getAnchor(id: PlayerId): Vec {
    return id === 0 ? { ...playerConfig.leftAnchor } : { ...playerConfig.rightAnchor };
  }

  private getServePosition(id: PlayerId): Vec {
    const anchor = this.getAnchor(id);
    return { x: anchor.x, y: anchor.y - 58 };
  }

  private getReadyPlayer(): PlayerId | null {
    if (this.paused || this.serveReadyTimer > 0) return null;
    if (this.phase === "serve") return this.server;
    if (this.phase !== "rally" || !this.ball.active) return null;
    const id = playerForX(this.ball.position.x);
    if (this.ball.lastHitter === id || this.players[id].hitCooldown > 0) return null;
    if (this.ball.position.y < 310 || this.ball.position.y > court.groundY + 5) return null;
    return isWithinHitZone(this.ball.position, this.getAnchor(id), shot.hitRadius) ? id : null;
  }

  private getContactTiming(id: PlayerId): PlayerState["lastTiming"] {
    const anchor = this.getAnchor(id);
    const distance = Math.abs(this.ball.position.x - anchor.x);
    if (distance <= shot.perfectRadius * 1.45) return "good";
    const beforeAnchor = id === 0
      ? this.ball.position.x > anchor.x
      : this.ball.position.x < anchor.x;
    return beforeAnchor ? "early" : "late";
  }

  private getMissTiming(id: PlayerId): PlayerState["lastTiming"] {
    const onSide = playerForX(this.ball.position.x) === id;
    if (!onSide) return "early";
    const anchor = this.getAnchor(id);
    const beforeAnchor = id === 0
      ? this.ball.position.x > anchor.x
      : this.ball.position.x < anchor.x;
    return beforeAnchor ? "early" : "late";
  }

  private updateParticles(delta: number): void {
    this.particles = this.particles.filter((particle) => {
      particle.age += delta;
      if (particle.age >= particle.ttl) return false;
      particle.position.x += particle.velocity.x * delta;
      particle.position.y += particle.velocity.y * delta;
      particle.velocity.x *= Math.pow(0.3, delta);
      particle.velocity.y *= Math.pow(0.3, delta);
      return true;
    });
  }

  private emitContact(position: Vec, id: PlayerId, perfect: boolean): void {
    const count = perfect ? 30 : 14;
    for (let index = 0; index < count; index += 1) {
      const angle = Math.random() * TAU;
      const speed = 55 + Math.random() * (perfect ? 260 : 150);
      this.particles.push({
        position: { ...position },
        velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
        age: 0,
        ttl: 0.2 + Math.random() * 0.35,
        size: 1 + Math.random() * (perfect ? 3 : 2),
        color: PLAYER_META[id].color,
      });
    }
  }

  private emitBounce(position: Vec, id: PlayerId): void {
    for (let index = 0; index < 12; index += 1) {
      this.particles.push({
        position: { ...position },
        velocity: { x: (Math.random() - 0.5) * 130, y: -30 - Math.random() * 100 },
        age: 0,
        ttl: 0.2 + Math.random() * 0.25,
        size: 1 + Math.random() * 2,
        color: PLAYER_META[id].color,
      });
    }
  }

  private emitNetSpark(position: Vec): void {
    for (let index = 0; index < 18; index += 1) {
      this.particles.push({
        position: { ...position },
        velocity: { x: (Math.random() - 0.5) * 170, y: (Math.random() - 0.5) * 170 },
        age: 0,
        ttl: 0.18 + Math.random() * 0.28,
        size: 1 + Math.random() * 2.5,
        color: "#f3ffcf",
      });
    }
  }

  private emitWhiff(position: Vec, id: PlayerId): void {
    for (let index = 0; index < 5; index += 1) {
      this.particles.push({
        position: { x: position.x, y: position.y - 40 },
        velocity: { x: (id === 0 ? 1 : -1) * (20 + index * 14), y: -20 - index * 6 },
        age: 0,
        ttl: 0.18 + index * 0.025,
        size: 1.2,
        color: PLAYER_META[id].color,
      });
    }
  }

  private emitScorePulse(position: Vec, id: PlayerId): void {
    for (let index = 0; index < 34; index += 1) {
      const angle = (index / 34) * TAU;
      const speed = 80 + Math.random() * 160;
      this.particles.push({
        position: { ...position },
        velocity: { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed },
        age: 0,
        ttl: 0.35 + Math.random() * 0.45,
        size: 1.2 + Math.random() * 2.8,
        color: PLAYER_META[id].color,
      });
    }
  }

  private render(readyPlayer: PlayerId | null): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.min(rect.width / world.width, rect.height / world.height) * dpr;
    const offsetX = ((rect.width - world.width * (scale / dpr)) / 2) * dpr;
    const offsetY = ((rect.height - world.height * (scale / dpr)) / 2) * dpr;
    const shakeX = this.shake > 0 ? (Math.random() - 0.5) * this.shake * scale : 0;
    const shakeY = this.shake > 0 ? (Math.random() - 0.5) * this.shake * scale : 0;

    this.context.setTransform(1, 0, 0, 1, 0, 0);
    this.context.fillStyle = "#010403";
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.context.setTransform(scale, 0, 0, scale, offsetX + shakeX, offsetY + shakeY);
    this.context.save();
    this.context.beginPath();
    this.context.rect(0, 0, world.width, world.height);
    this.context.clip();

    this.drawScreen();
    this.drawCourt();
    if (readyPlayer !== null) this.drawPrediction(readyPlayer);
    this.drawPlayers(readyPlayer);
    this.drawTrail();
    this.drawBall();
    this.drawParticles();
    this.drawFrame();

    if (this.flash > 0) {
      this.context.globalAlpha = this.flash * 0.08;
      this.context.fillStyle = "#d9ffe0";
      this.context.fillRect(0, 0, world.width, world.height);
      this.context.globalAlpha = 1;
    }

    this.context.restore();
  }

  private drawScreen(): void {
    const gradient = this.context.createRadialGradient(800, 440, 40, 800, 440, 900);
    gradient.addColorStop(0, "#07140f");
    gradient.addColorStop(0.58, "#030b08");
    gradient.addColorStop(1, "#010403");
    this.context.fillStyle = gradient;
    this.context.fillRect(0, 0, world.width, world.height);

    this.context.strokeStyle = "rgba(125, 255, 157, 0.055)";
    this.context.lineWidth = 1;
    for (let x = 80; x < world.width; x += 80) {
      this.context.beginPath();
      this.context.moveTo(x, 55);
      this.context.lineTo(x, 845);
      this.context.stroke();
    }
    for (let y = 80; y < world.height; y += 60) {
      this.context.beginPath();
      this.context.moveTo(50, y);
      this.context.lineTo(1550, y);
      this.context.stroke();
    }

    for (const point of this.phosphorDust) {
      const alpha = point.alpha * (0.78 + Math.sin(this.visualTime * 0.8 + point.phase) * 0.22);
      this.context.globalAlpha = alpha;
      this.context.fillStyle = "#a6ffc0";
      this.context.fillRect(point.x, point.y, point.size, point.size);
    }
    this.context.globalAlpha = 1;
  }

  private drawCourt(): void {
    this.context.save();
    this.context.shadowColor = "rgba(124, 255, 154, 0.64)";
    this.context.shadowBlur = 12;
    this.context.strokeStyle = "rgba(156, 255, 180, 0.88)";
    this.context.lineWidth = 2.2;
    this.context.beginPath();
    this.context.moveTo(55, court.groundY);
    this.context.quadraticCurveTo(800, court.groundY + 22, 1545, court.groundY);
    this.context.stroke();

    this.context.strokeStyle = "rgba(156, 255, 180, 0.44)";
    this.context.setLineDash([5, 13]);
    this.context.beginPath();
    this.context.moveTo(court.left, court.groundY + 1);
    this.context.lineTo(court.left, court.groundY + 54);
    this.context.moveTo(court.right, court.groundY + 1);
    this.context.lineTo(court.right, court.groundY + 54);
    this.context.stroke();
    this.context.setLineDash([]);

    const netTop = court.groundY - court.netHeight;
    this.context.strokeStyle = "#d9ffd9";
    this.context.lineWidth = 4;
    this.context.beginPath();
    this.context.moveTo(court.netX, court.groundY);
    this.context.lineTo(court.netX, netTop);
    this.context.stroke();
    this.context.lineWidth = 1;
    this.context.globalAlpha = 0.42;
    for (let y = netTop + 13; y < court.groundY; y += 14) {
      this.context.beginPath();
      this.context.moveTo(court.netX - 22, y);
      this.context.lineTo(court.netX + 22, y);
      this.context.stroke();
    }
    this.context.globalAlpha = 1;
    this.context.shadowBlur = 0;
    this.context.restore();
  }

  private drawPrediction(id: PlayerId): void {
    let position = this.ball.position;
    let { velocity } = this.getShot(this.players[id]);
    this.context.save();
    this.context.strokeStyle = PLAYER_META[id].color;
    this.context.globalAlpha = 0.24;
    this.context.lineWidth = 1.3;
    this.context.setLineDash([3, 10]);
    this.context.beginPath();
    this.context.moveTo(position.x, position.y);

    // Trace the same fixed steps and collision points as the next 1.2s of play.
    const steps = Math.round(1.2 / timing.fixedStep);
    for (let i = 1; i <= steps; i += 1) {
      const next = stepProjectile(position, velocity, timing.fixedStep, ballConfig.gravity);
      const contact = netContact(position, next.position) ?? groundContact(position, next.position);
      if (contact) {
        this.context.lineTo(contact.x, contact.y);
        break;
      }
      position = next.position;
      velocity = next.velocity;
      if (i % 4 === 0 || i === steps) this.context.lineTo(position.x, position.y);
    }

    this.context.stroke();
    this.context.restore();
  }

  private drawPlayers(readyPlayer: PlayerId | null): void {
    for (const player of this.players) {
      const anchor = this.getAnchor(player.id);
      const direction = player.id === 0 ? 1 : -1;
      const radians = (player.aimAngle * Math.PI) / 180;
      const head = {
        x: anchor.x + Math.cos(radians) * 84 * direction,
        y: anchor.y - Math.sin(radians) * 84,
      };
      const meta = PLAYER_META[player.id];
      const ready = readyPlayer === player.id;

      this.context.save();
      this.context.strokeStyle = meta.color;
      this.context.fillStyle = "rgba(2, 8, 5, 0.86)";
      this.context.lineWidth = ready ? 3 : 1.8;
      this.context.globalAlpha = ready ? 1 : 0.48;
      this.context.shadowColor = meta.glow;
      this.context.shadowBlur = ready ? 18 : 8;
      this.context.beginPath();
      this.context.moveTo(anchor.x, anchor.y);
      this.context.lineTo(head.x, head.y);
      this.context.stroke();
      this.context.beginPath();
      this.context.ellipse(head.x, head.y, 16, 25, direction * radians, 0, TAU);
      this.context.fill();
      this.context.stroke();
      this.context.shadowBlur = 0;
      this.context.globalAlpha = 0.7;
      this.context.font = "600 13px ui-monospace, SFMono-Regular, Menlo, monospace";
      this.context.textAlign = "center";
      this.context.fillText(`${meta.shortName}  ${Math.round(player.aimAngle)}°`, anchor.x, court.groundY + 54);
      this.context.restore();
    }
  }

  private drawTrail(): void {
    if (this.ball.trail.length < 2) return;
    this.context.save();
    this.context.lineCap = "round";
    for (let index = 1; index < this.ball.trail.length; index += 1) {
      const progress = index / this.ball.trail.length;
      this.context.strokeStyle = "#c6ffd0";
      this.context.globalAlpha = progress * 0.38;
      this.context.lineWidth = 0.8 + progress * 2;
      this.context.beginPath();
      this.context.moveTo(this.ball.trail[index - 1].x, this.ball.trail[index - 1].y);
      this.context.lineTo(this.ball.trail[index].x, this.ball.trail[index].y);
      this.context.stroke();
    }
    this.context.restore();
  }

  private drawBall(): void {
    if (this.phase === "intro") return;
    this.context.save();
    this.context.shadowColor = "#c9ffd2";
    this.context.shadowBlur = 24;
    this.context.fillStyle = "#efffdc";
    this.context.beginPath();
    this.context.arc(this.ball.position.x, this.ball.position.y, ballConfig.radius, 0, TAU);
    this.context.fill();
    this.context.shadowBlur = 0;
    this.context.strokeStyle = "#ffffff";
    this.context.lineWidth = 1.2;
    this.context.stroke();
    this.context.restore();
  }

  private drawParticles(): void {
    for (const particle of this.particles) {
      const progress = particle.age / particle.ttl;
      this.context.globalAlpha = Math.max(0, 1 - progress);
      this.context.fillStyle = particle.color;
      this.context.beginPath();
      this.context.arc(particle.position.x, particle.position.y, particle.size, 0, TAU);
      this.context.fill();
    }
    this.context.globalAlpha = 1;
  }

  private drawFrame(): void {
    const vignette = this.context.createRadialGradient(800, 440, 220, 800, 440, 960);
    vignette.addColorStop(0, "rgba(0,0,0,0)");
    vignette.addColorStop(0.7, "rgba(0,0,0,0.08)");
    vignette.addColorStop(1, "rgba(0,0,0,0.66)");
    this.context.fillStyle = vignette;
    this.context.fillRect(0, 0, world.width, world.height);
    this.context.strokeStyle = "rgba(154, 255, 177, 0.22)";
    this.context.lineWidth = 1;
    this.context.strokeRect(12, 12, world.width - 24, world.height - 24);
  }

  private createPhosphorDust(): ScreenPoint[] {
    const random = createSeededRng(1958);
    return Array.from({ length: 135 }, (_, index) => ({
      x: 30 + random() * (world.width - 60),
      y: 30 + random() * (world.height - 60),
      alpha: 0.03 + random() * 0.08,
      size: index % 13 === 0 ? 1.5 : 0.7,
      phase: random() * TAU,
    }));
  }

  private getXNorm(x: number): number {
    return clamp(x / world.width, 0, 1);
  }

  private publishSnapshot(readyPlayer = this.getReadyPlayer()): void {
    this.lastReadyPlayer = readyPlayer;
    const snapshot: GameSnapshot = {
      phase: this.phase,
      paused: this.paused,
      scores: [this.scores[0], this.scores[1]],
      server: this.server,
      rallyHits: this.rallyHits,
      players: [
        {
          angle: this.players[0].aimAngle,
          canHit: readyPlayer === 0,
          timing: this.players[0].lastTiming,
        },
        {
          angle: this.players[1].aimAngle,
          canHit: readyPlayer === 1,
          timing: this.players[1].lastTiming,
        },
      ],
      message: this.message,
      eyebrow: this.eyebrow,
      winner: this.winner,
    };
    this.callbacks.onSnapshot(snapshot);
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

  private readonly handleWindowBlur = (): void => {
    if (!this.paused && this.phase !== "intro" && this.phase !== "match-end") this.togglePause();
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
}
