import "./styles.css";

import { AudioEngine } from "./game/AudioEngine";
import { Game } from "./game/Game";
import { InputManager } from "./game/InputManager";
import type { GameSnapshot } from "./game/types";

const app = document.querySelector<HTMLElement>("#app");
if (!app) {
  throw new Error("App root was not found.");
}

app.innerHTML = `
  <div class="app-shell" data-phase="intro">
    <header class="topbar">
      <a class="brand" href="#" aria-label="Spacewar! 首页">
        <span class="brand-mark" aria-hidden="true">
          <span></span><span></span><span></span>
        </span>
        <span class="brand-copy">
          <strong>SPACEWAR!</strong>
          <small>MODERN RE-ENTRY</small>
        </span>
      </a>

      <div class="score-cluster" aria-label="比分">
        <span class="score-pilot score-pilot--one">P1</span>
        <strong id="score-one">0</strong>
        <span class="score-divider"><i></i><span>VS</span><i></i></span>
        <strong id="score-two">0</strong>
        <span class="score-pilot score-pilot--two">P2</span>
      </div>

      <nav class="system-actions" aria-label="系统操作">
        <button class="icon-button" id="help-button" type="button" aria-label="查看操控说明">
          <span aria-hidden="true">?</span>
        </button>
        <button class="icon-button" id="sound-button" type="button" aria-label="静音" aria-pressed="false">
          <svg class="sound-on" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9v6h4l5 4V5L9 9H5Zm12.2-.7a5 5 0 0 1 0 7.4M19.7 5a9 9 0 0 1 0 14"/></svg>
          <svg class="sound-off" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9v6h4l5 4V5L9 9H5Zm12 1 5 5m0-5-5 5"/></svg>
        </button>
        <button class="icon-button" id="fullscreen-button" type="button" aria-label="进入全屏">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5m13 5h5v-5"/></svg>
        </button>
      </nav>
    </header>

    <section class="game-stage" aria-label="Spacewar 游戏区域">
      <canvas id="space-canvas" tabindex="0" aria-label="双人太空对战画面">
        你的浏览器需要支持 Canvas 2D 才能运行游戏。
      </canvas>
      <div class="screen-grain" aria-hidden="true"></div>
      <div class="screen-vignette" aria-hidden="true"></div>

      <div class="stage-meta stage-meta--left" aria-hidden="true">
        <span>SIM / 120 HZ</span>
        <span>GRAVITY / ON</span>
      </div>
      <div class="stage-meta stage-meta--right" aria-hidden="true">
        <span>TOROIDAL SPACE</span>
        <span id="round-label">ROUND 01</span>
      </div>

      <div class="round-clock" aria-label="回合剩余时间">
        <span>ORBIT WINDOW</span>
        <strong id="round-time">01:30</strong>
      </div>

      <section class="intro-panel" id="intro-panel" aria-labelledby="game-title">
        <div class="intro-kicker"><i></i><span>1962 / 重新编译</span><i></i></div>
        <h1 id="game-title"><span>SPACE</span><em>WAR!</em></h1>
        <p class="intro-lede">两艘飞船，一颗致命恒星，一条无法逃离的轨道。</p>

        <div class="pilot-briefing">
          <article class="pilot-card pilot-card--one">
            <header><span class="pilot-index">01</span><strong>VECTOR</strong><small>P1 / NEEDLE</small></header>
            <div class="ship-glyph ship-glyph--needle" aria-hidden="true"><i></i></div>
            <dl>
              <div><dt>转向</dt><dd><kbd>A</kbd><kbd>D</kbd></dd></div>
              <div><dt>推进</dt><dd><kbd>W</kbd></dd></div>
              <div><dt>开火</dt><dd><kbd>SPACE</kbd></dd></div>
              <div><dt>超空间</dt><dd><kbd>⇧ L</kbd></dd></div>
            </dl>
          </article>

          <div class="briefing-star" aria-hidden="true">
            <span></span><span></span><span></span>
          </div>

          <article class="pilot-card pilot-card--two">
            <header><span class="pilot-index">02</span><strong>ORBIT</strong><small>P2 / WEDGE</small></header>
            <div class="ship-glyph ship-glyph--wedge" aria-hidden="true"><i></i></div>
            <dl>
              <div><dt>转向</dt><dd><kbd>←</kbd><kbd>→</kbd></dd></div>
              <div><dt>推进</dt><dd><kbd>↑</kbd></dd></div>
              <div><dt>开火</dt><dd><kbd>ENTER</kbd></dd></div>
              <div><dt>超空间</dt><dd><kbd>⇧ R</kbd></dd></div>
            </dl>
          </article>
        </div>

        <button class="launch-button" id="start-button" type="button">
          <span>进入轨道</span>
          <small>START DUEL</small>
          <i aria-hidden="true">→</i>
        </button>
        <p class="intro-note"><span>P / ESC</span> 暂停 · 穿越边缘会从另一侧返回 · 先得 5 分获胜</p>
      </section>

      <div class="announcement" id="announcement" aria-hidden="true">
        <span id="announcement-eyebrow">ROUND 01</span>
        <strong id="announcement-message">03</strong>
        <div class="announcement-rule"><i></i><b></b><i></i></div>
        <button class="rematch-button" id="rematch-button" type="button">重新接入 / REMATCH</button>
      </div>

      <div class="touch-controls" aria-label="触控操作">
        <div class="touch-player touch-player--one">
          <div class="touch-steer">
            <button data-player="1" data-action="left" type="button" aria-label="玩家一左转">↶</button>
            <button data-player="1" data-action="thrust" type="button" aria-label="玩家一推进">△</button>
            <button data-player="1" data-action="right" type="button" aria-label="玩家一右转">↷</button>
          </div>
          <div class="touch-combat">
            <button data-player="1" data-action="hyperspace" type="button" aria-label="玩家一超空间">H</button>
            <button class="touch-fire" data-player="1" data-action="fire" type="button" aria-label="玩家一开火">FIRE</button>
          </div>
        </div>
        <div class="touch-player touch-player--two">
          <div class="touch-steer">
            <button data-player="2" data-action="left" type="button" aria-label="玩家二左转">↶</button>
            <button data-player="2" data-action="thrust" type="button" aria-label="玩家二推进">△</button>
            <button data-player="2" data-action="right" type="button" aria-label="玩家二右转">↷</button>
          </div>
          <div class="touch-combat">
            <button data-player="2" data-action="hyperspace" type="button" aria-label="玩家二超空间">H</button>
            <button class="touch-fire" data-player="2" data-action="fire" type="button" aria-label="玩家二开火">FIRE</button>
          </div>
        </div>
        <button
          class="touch-pause"
          data-player="1"
          data-action="pause"
          type="button"
          aria-label="暂停或继续"
        ></button>
      </div>

      <div class="orientation-hint" role="status">横屏体验更佳 · 建议使用平板或键盘</div>
    </section>

    <footer class="telemetry-bar">
      <article class="player-telemetry player-telemetry--one" id="telemetry-one">
        <div class="player-ident">
          <span class="player-symbol">01</span>
          <div><strong>VECTOR-01</strong><small>NEEDLE CLASS · P1</small></div>
        </div>
        <div class="resource resource--fuel">
          <span><b>推进燃料</b><i id="fuel-one-text">100%</i></span>
          <div class="meter"><i id="fuel-one-bar"></i></div>
        </div>
        <div class="resource resource--ammo">
          <span><b>鱼雷</b><i id="ammo-one">12 / 12</i></span>
          <div class="ammo-dots" id="ammo-dots-one" aria-hidden="true"></div>
        </div>
        <div class="risk-readout"><span>HYPER RISK</span><strong id="risk-one">08%</strong></div>
      </article>

      <div class="telemetry-center" aria-hidden="true"><i></i><span>LIVE TELEMETRY</span><i></i></div>

      <article class="player-telemetry player-telemetry--two" id="telemetry-two">
        <div class="player-ident">
          <span class="player-symbol">02</span>
          <div><strong>ORBIT-02</strong><small>WEDGE CLASS · P2</small></div>
        </div>
        <div class="resource resource--fuel">
          <span><b>推进燃料</b><i id="fuel-two-text">100%</i></span>
          <div class="meter"><i id="fuel-two-bar"></i></div>
        </div>
        <div class="resource resource--ammo">
          <span><b>鱼雷</b><i id="ammo-two">12 / 12</i></span>
          <div class="ammo-dots" id="ammo-dots-two" aria-hidden="true"></div>
        </div>
        <div class="risk-readout"><span>HYPER RISK</span><strong id="risk-two">08%</strong></div>
      </article>
    </footer>
  </div>

  <dialog class="help-dialog" id="help-dialog" aria-labelledby="help-title">
    <div class="dialog-frame">
      <button class="dialog-close" id="dialog-close" type="button" aria-label="关闭说明">×</button>
      <span class="dialog-kicker">FLIGHT MANUAL // 01</span>
      <h2 id="help-title">飞行员简报</h2>
      <p>推进会改变速度，但松开后惯性仍会保留。中央恒星持续施加引力，利用它完成甩尾，也要避免坠毁。</p>
      <div class="manual-grid">
        <article><span>01</span><h3>摧毁对手</h3><p>鱼雷一击致命。弹药每回合仅 12 发，射击还会产生轻微后坐。</p></article>
        <article><span>02</span><h3>环绕空间</h3><p>飞出任意边缘会从相对边缘返回，鱼雷和飞船都遵循相同规则。</p></article>
        <article><span>03</span><h3>危险跃迁</h3><p>超空间会随机传送飞船。第一次故障风险为 8%，之后每次增加 12%。</p></article>
      </div>
      <div class="key-table">
        <span>玩家</span><span>左 / 右</span><span>推进</span><span>开火</span><span>超空间</span>
        <strong>P1</strong><kbd>A / D</kbd><kbd>W</kbd><kbd>SPACE</kbd><kbd>SHIFT L</kbd>
        <strong>P2</strong><kbd>← / →</kbd><kbd>↑</kbd><kbd>ENTER</kbd><kbd>SHIFT R</kbd>
      </div>
      <p class="manual-foot">P 或 ESC 可随时冻结轨道。浏览器失去焦点时也会自动暂停。</p>
    </div>
  </dialog>

  <p class="sr-only" id="live-region" aria-live="polite"></p>
`;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing UI element: ${id}`);
  return element as T;
}

const shell = app.querySelector<HTMLElement>(".app-shell")!;
const brand = app.querySelector<HTMLAnchorElement>(".brand")!;
const canvas = byId<HTMLCanvasElement>("space-canvas");
const introPanel = byId<HTMLElement>("intro-panel");
const announcement = byId<HTMLElement>("announcement");
const announcementMessage = byId<HTMLElement>("announcement-message");
const announcementEyebrow = byId<HTMLElement>("announcement-eyebrow");
const rematchButton = byId<HTMLButtonElement>("rematch-button");
const roundTime = byId<HTMLElement>("round-time");
const roundLabel = byId<HTMLElement>("round-label");
const scoreOne = byId<HTMLElement>("score-one");
const scoreTwo = byId<HTMLElement>("score-two");
const telemetryOne = byId<HTMLElement>("telemetry-one");
const telemetryTwo = byId<HTMLElement>("telemetry-two");
const fuelOneBar = byId<HTMLElement>("fuel-one-bar");
const fuelTwoBar = byId<HTMLElement>("fuel-two-bar");
const fuelOneText = byId<HTMLElement>("fuel-one-text");
const fuelTwoText = byId<HTMLElement>("fuel-two-text");
const ammoOne = byId<HTMLElement>("ammo-one");
const ammoTwo = byId<HTMLElement>("ammo-two");
const ammoDotsOne = byId<HTMLElement>("ammo-dots-one");
const ammoDotsTwo = byId<HTMLElement>("ammo-dots-two");
const riskOne = byId<HTMLElement>("risk-one");
const riskTwo = byId<HTMLElement>("risk-two");
const liveRegion = byId<HTMLElement>("live-region");
const startButton = byId<HTMLButtonElement>("start-button");
const soundButton = byId<HTMLButtonElement>("sound-button");
const fullscreenButton = byId<HTMLButtonElement>("fullscreen-button");
const helpButton = byId<HTMLButtonElement>("help-button");
const helpDialog = byId<HTMLDialogElement>("help-dialog");
const dialogClose = byId<HTMLButtonElement>("dialog-close");

ammoDotsOne.innerHTML = Array.from({ length: 12 }, () => "<i></i>").join("");
ammoDotsTwo.innerHTML = Array.from({ length: 12 }, () => "<i></i>").join("");

const audio = new AudioEngine({ masterVolume: 0.48 });
const input = new InputManager();
let latestSnapshot: GameSnapshot | null = null;
let helpPausedGame = false;

const game = new Game(canvas, input, audio, {
  onSnapshot: updateInterface,
  onAnnouncement: (text) => {
    liveRegion.textContent = text;
  },
});

function updateInterface(snapshot: GameSnapshot): void {
  latestSnapshot = snapshot;
  shell.dataset.phase = snapshot.phase;
  shell.classList.toggle("is-paused", snapshot.paused);
  introPanel.hidden = snapshot.phase !== "intro";
  scoreOne.textContent = String(snapshot.scores[0]);
  scoreTwo.textContent = String(snapshot.scores[1]);
  roundLabel.textContent = `ROUND ${String(snapshot.round).padStart(2, "0")}`;

  const totalSeconds = Math.max(0, Math.ceil(snapshot.roundTime));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  roundTime.textContent = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  roundTime.classList.toggle("is-critical", snapshot.roundTime <= 15);

  const [playerOne, playerTwo] = snapshot.players;
  updatePlayerTelemetry(
    telemetryOne,
    fuelOneBar,
    fuelOneText,
    ammoOne,
    ammoDotsOne,
    riskOne,
    playerOne.alive,
    playerOne.fuel,
    playerOne.ammo,
    playerOne.hyperspaceRisk,
  );
  updatePlayerTelemetry(
    telemetryTwo,
    fuelTwoBar,
    fuelTwoText,
    ammoTwo,
    ammoDotsTwo,
    riskTwo,
    playerTwo.alive,
    playerTwo.fuel,
    playerTwo.ammo,
    playerTwo.hyperspaceRisk,
  );

  const showAnnouncement =
    snapshot.paused ||
    snapshot.phase === "countdown" ||
    snapshot.phase === "round-end" ||
    snapshot.phase === "match-end" ||
    (snapshot.phase === "playing" && Boolean(snapshot.message));
  announcement.classList.toggle("is-visible", showAnnouncement && snapshot.phase !== "intro");
  announcement.setAttribute("aria-hidden", String(!showAnnouncement));
  announcementEyebrow.textContent = snapshot.paused
    ? "SIMULATION SUSPENDED // P OR ESC"
    : snapshot.eyebrow;
  announcementMessage.textContent = snapshot.paused ? "PAUSED" : snapshot.message;
  rematchButton.hidden = snapshot.phase !== "match-end";
}

function updatePlayerTelemetry(
  container: HTMLElement,
  fuelBar: HTMLElement,
  fuelText: HTMLElement,
  ammoText: HTMLElement,
  ammoDots: HTMLElement,
  riskText: HTMLElement,
  alive: boolean,
  fuel: number,
  ammo: number,
  risk: number,
): void {
  const roundedFuel = Math.max(0, Math.round(fuel));
  container.classList.toggle("is-destroyed", !alive);
  fuelBar.style.width = `${roundedFuel}%`;
  fuelText.textContent = `${String(roundedFuel).padStart(3, "0")}%`;
  ammoText.textContent = `${String(ammo).padStart(2, "0")} / 12`;
  riskText.textContent = `${String(Math.round(risk * 100)).padStart(2, "0")}%`;
  [...ammoDots.children].forEach((dot, index) => {
    dot.classList.toggle("is-spent", index >= ammo);
  });
}

function beginMatch(): void {
  void audio.unlock();
  game.beginMatch();
  canvas.focus({ preventScroll: true });
}

function restoreInteractionFocus(): void {
  if (latestSnapshot?.phase === "intro") {
    startButton.focus({ preventScroll: true });
  } else if (latestSnapshot?.phase === "match-end") {
    rematchButton.focus({ preventScroll: true });
  } else {
    canvas.focus({ preventScroll: true });
  }
}

startButton.addEventListener("click", beginMatch);
rematchButton.addEventListener("click", beginMatch);

soundButton.addEventListener("click", () => {
  void audio.unlock();
  const muted = audio.toggleMuted();
  soundButton.classList.toggle("is-muted", muted);
  soundButton.setAttribute("aria-pressed", String(muted));
  soundButton.setAttribute("aria-label", muted ? "开启声音" : "静音");
  restoreInteractionFocus();
});

fullscreenButton.hidden =
  !document.fullscreenEnabled || typeof document.documentElement.requestFullscreen !== "function";

fullscreenButton.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  } catch {
    liveRegion.textContent = "浏览器未允许进入全屏";
  } finally {
    restoreInteractionFocus();
  }
});

document.addEventListener("fullscreenchange", () => {
  fullscreenButton.classList.toggle("is-active", Boolean(document.fullscreenElement));
  fullscreenButton.setAttribute(
    "aria-label",
    document.fullscreenElement ? "退出全屏" : "进入全屏",
  );
});

helpButton.addEventListener("click", () => {
  if (
    latestSnapshot &&
    !latestSnapshot.paused &&
    latestSnapshot.phase !== "intro" &&
    latestSnapshot.phase !== "match-end"
  ) {
    game.togglePause();
    helpPausedGame = true;
  }
  helpDialog.showModal();
});

function closeHelp(): void {
  helpDialog.close();
  if (helpPausedGame) {
    helpPausedGame = false;
    game.togglePause();
  }
  restoreInteractionFocus();
}

brand.addEventListener("click", (event) => {
  event.preventDefault();
  restoreInteractionFocus();
});

dialogClose.addEventListener("click", closeHelp);
helpDialog.addEventListener("click", (event) => {
  if (event.target === helpDialog) closeHelp();
});
helpDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeHelp();
});

window.addEventListener("pagehide", (event) => {
  if (event.persisted) {
    return;
  }
  game.destroy();
  input.destroy();
  audio.dispose();
});
