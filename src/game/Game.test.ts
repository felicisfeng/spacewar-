import { afterEach, describe, expect, it, vi } from "vitest";

import { GAME_CONFIG } from "./config";
import { Game } from "./Game";
import type { Vec } from "./math";
import { isWithinHitZone } from "./physics";
import type { GameSnapshot, PlayerId } from "./types";

const { shot, timing, court, players } = GAME_CONFIG;
const noop = () => {};

// Run the real simulation one fixed step at a time, without a display or audio device.
function createMatch() {
  vi.stubGlobal("window", { addEventListener: noop, matchMedia: () => ({ matches: true }) });
  vi.stubGlobal("document", { addEventListener: noop });
  vi.stubGlobal("requestAnimationFrame", () => 1);
  const path: Vec[] = [];
  const canvas = {
    getBoundingClientRect: () => GAME_CONFIG.world,
    getContext: () => ({
      save: noop, restore: noop, setLineDash: noop, stroke: noop, moveTo: noop,
      beginPath: () => { path.length = 0; },
      lineTo: (x: number, y: number) => path.push({ x, y }),
    }),
  } as unknown as HTMLCanvasElement;

  let pressed: PlayerId | null = null;
  let snapshot: GameSnapshot;
  const game = new Game(
    canvas,
    {
      isDown: () => false,
      consumePause: () => false,
      consume(player) {
        if (pressed === null || player !== pressed + 1) return false;
        pressed = null;
        return true;
      },
      clear() { pressed = null; },
    },
    { unlock: async () => {}, hit: noop, bounce: noop, net: noop, point: noop, serve: noop },
    { onSnapshot: (value) => { snapshot = value; }, onAnnouncement: noop },
  );
  game.beginMatch();

  function tick(count = 1) {
    for (let i = 0; i < count; i++) game["step"](timing.fixedStep);
  }

  function until(condition: () => boolean) {
    for (let i = 0; i < 10 / timing.fixedStep; i++) {
      if (condition()) return;
      tick();
    }
    throw new Error("Simulation timed out in phase " + game["phase"]);
  }

  function hit(id: PlayerId) {
    pressed = id;
    tick();
  }

  function serve(angle: number) {
    const server = game["server"];
    game["players"][server].aimAngle = angle;
    until(() => game["getReadyPlayer"]() === server);
    hit(server);
  }

  function read() {
    game["publishSnapshot"]();
    return snapshot;
  }

  return { game, tick, until, hit, serve, read, path };
}

afterEach(() => vi.unstubAllGlobals());

describe("Tennis for Two match", () => {
  it("allows a continuous return window for legal serves from both ends", () => {
    const { game, until, serve } = createMatch();
    const minFrames = Math.ceil(shot.hitCooldown / timing.fixedStep);
    for (let tenth = shot.minAngle * 10; tenth <= shot.maxAngle * 10; tenth++) {
      const angle = tenth / 10;
      game.beginMatch();
      for (const receiver of [1, 0] as const) {
        serve(angle);
        let consecutive = 0;
        let longest = 0;
        until(() => {
          consecutive = game["getReadyPlayer"]() === receiver ? consecutive + 1 : 0;
          longest = Math.max(longest, consecutive);
          return game["phase"] === "point-end";
        });
        if (game["ball"].bounceCount > 0) {
          expect(longest, `receiver ${receiver}, ${angle}°`).toBeGreaterThanOrEqual(minFrames);
        } else {
          expect(game["scores"][receiver]).toBe(1);
        }
        until(() => game["phase"] === "serve");
      }
    }
  });

  it("awards a legal serve to the hitter when the second bounce is beyond the baseline", () => {
    const { game, serve, until, read } = createMatch();
    serve(68.1);
    until(() => game["ball"].bounceCount === 1);
    expect(game["ball"].position.x).toBeLessThan(court.right);
    until(() => game["phase"] === "point-end");
    expect(game["ball"].position.x).toBeGreaterThan(court.right);
    expect(read().eyebrow).toContain("二次落地");
    expect(read().scores).toEqual([1, 0]);
  });

  it("only advertises a hit when the receiver can act after an early swing", () => {
    const { game, serve, tick, hit, until, read } = createMatch();
    serve(43);
    tick(220);
    hit(1);
    tick(11);
    expect(isWithinHitZone(game["ball"].position, players.rightAnchor, shot.hitRadius)).toBe(true);
    expect(read().players[1]).toMatchObject({ timing: "early", canHit: false });
    hit(1);
    expect(read().rallyHits).toBe(1);
    until(() => read().players[1].canHit);
    game.togglePause();
    expect(read().players[1].canHit).toBe(false);
    game.togglePause();
    hit(1);
    expect(read().rallyHits).toBe(2);
    expect(read().players[1].canHit).toBe(false);
  });

  it("previews the actual net collision on a slower post-bounce return", () => {
    const { game, serve, until, tick, hit, path, read } = createMatch();
    serve(43);
    game["players"][1].aimAngle = 32.17;
    until(() => game["ball"].bounceCount === 1);
    tick();
    game["drawPrediction"](1);
    hit(1);
    const vx = game["ball"].velocity.x;
    const expectedSpeed = shot.speed * shot.afterBounceSpeedFactor;
    expect(vx).toBeCloseTo(-expectedSpeed * Math.cos(32.17 * Math.PI / 180));
    until(() => game["phase"] === "point-end");
    expect(read().eyebrow).toContain("触网");
    expect(path.at(-1)).toEqual(game["ball"].position);
  });

  it("uses the perfect-shot bonus for both the preview and the actual return", () => {
    const { game, serve, until, tick, hit, path, read } = createMatch();
    serve(43);
    until(() => isWithinHitZone(game["ball"].position, players.rightAnchor, shot.perfectRadius));
    game["drawPrediction"](1);
    hit(1);
    expect(read().players[1].timing).toBe("perfect");
    const expectedSpeed = shot.speed + shot.perfectBonus;
    expect(game["ball"].velocity.x).toBeCloseTo(-expectedSpeed * Math.cos(43 * Math.PI / 180));
    tick(3);
    expect(path[0]).toEqual(game["ball"].position);
  });

  it("alternates service, completes a match and resets the score for a rematch", () => {
    const { game, serve, until, read } = createMatch();
    const target = GAME_CONFIG.match.targetScore;
    for (let i = 0; i < target; i++) {
      expect(read().server).toBe(i % 2);
      serve(i % 2 === 0 ? 66.4 : shot.minAngle);
      until(() => game["phase"] === "serve" || game["phase"] === "match-end");
      expect(read().scores).toEqual([i + 1, 0]);
    }
    expect(read()).toMatchObject({ winner: 0, phase: "match-end" });
    game.beginMatch();
    expect(read()).toMatchObject({ winner: null, scores: [0, 0], server: 0, phase: "serve" });
  });
});
