import "./styles.css";

import { AudioEngine } from "./game/AudioEngine";
import { Game } from "./game/Game";
import { InputManager } from "./game/InputManager";
import type { GameSnapshot, PlayerState } from "./game/types";

const app = document.querySelector<HTMLElement>("#app");
if (!app) throw new Error("App root was not found.");

app.innerHTML = `
  <div class="app-shell" data-phase="intro">
    <header class="topbar">
      <a class="brand" href="#" aria-label="Tennis for Two 首页">
        <span class="brand-signal" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="brand-copy">
          <strong>TENNIS FOR TWO</strong>
          <small>BROOKHAVEN · 1958</small>
        </span>
      </a>

      <div class="scoreboard" aria-label="当前比分">
        <span class="score-side score-side--one"><i id="serve-one"></i>P1</span>
        <strong id="score-one">0</strong>
        <span class="score-center"><i></i><b>SET / 01</b><i></i></span>
        <strong id="score-two">0</strong>
        <span class="score-side score-side--two">P2<i id="serve-two"></i></span>
      </div>

      <nav class="system-actions" aria-label="系统操作">
        <button class="icon-button" id="help-button" type="button" aria-label="查看操控说明">?</button>
        <button class="icon-button" id="sound-button" type="button" aria-label="静音" aria-pressed="false">
          <svg class="sound-on" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9v6h4l5 4V5L9 9H5Zm12.2-.7a5 5 0 0 1 0 7.4M19.7 5a9 9 0 0 1 0 14"/></svg>
          <svg class="sound-off" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9v6h4l5 4V5L9 9H5Zm12 1 5 5m0-5-5 5"/></svg>
        </button>
        <button class="icon-button" id="fullscreen-button" type="button" aria-label="进入全屏">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5m13 5h5v-5"/></svg>
        </button>
      </nav>
    </header>

    <section class="game-stage" aria-label="Tennis for Two 游戏区域">
      <canvas
        id="game-canvas"
        tabindex="0"
        aria-label="侧视双人网球画面。两名玩家调节击球角度，让球越过中央球网。"
      >你的浏览器需要支持 Canvas 2D 才能运行游戏。</canvas>
      <div class="crt-scanlines" aria-hidden="true"></div>
      <div class="crt-glass" aria-hidden="true"></div>

      <div class="stage-readout stage-readout--left" aria-hidden="true">
        <span>FIXED STEP / 120 HZ</span>
        <span>GRAVITY / 560 U·S⁻²</span>
      </div>
      <div class="stage-readout stage-readout--right" aria-hidden="true">
        <span>ANALOG BALLISTICS</span>
        <span>PHOSPHOR CHANNEL / A</span>
      </div>

      <div class="rally-counter" aria-label="当前回合击球数">
        <span>RALLY</span><strong id="rally-count">00</strong>
      </div>

      <section class="intro-panel" id="intro-panel" aria-labelledby="game-title">
        <div class="intro-kicker"><i></i><span>1958 / 信号重现</span><i></i></div>
        <h1 id="game-title"><span>TENNIS</span><em>FOR TWO</em></h1>
        <p class="intro-lede">一条轨迹，一张球网，两只控制器。早期电子游戏的抛物线重新亮起。</p>

        <div class="control-briefing">
          <article class="control-card control-card--one">
            <header><span>01</span><div><strong>LEFT CHANNEL</strong><small>PLAYER ONE</small></div></header>
            <div class="angle-diagram angle-diagram--one" aria-hidden="true"><i></i><b>43°</b></div>
            <dl>
              <div><dt>升高角度</dt><dd><kbd>W</kbd></dd></div>
              <div><dt>降低角度</dt><dd><kbd>S</kbd></dd></div>
              <div><dt>击球 / 发球</dt><dd><kbd>SPACE</kbd></dd></div>
            </dl>
          </article>

          <div class="intro-net" aria-hidden="true"><i></i><span></span><b></b></div>

          <article class="control-card control-card--two">
            <header><span>02</span><div><strong>RIGHT CHANNEL</strong><small>PLAYER TWO</small></div></header>
            <div class="angle-diagram angle-diagram--two" aria-hidden="true"><i></i><b>43°</b></div>
            <dl>
              <div><dt>升高角度</dt><dd><kbd>↑</kbd></dd></div>
              <div><dt>降低角度</dt><dd><kbd>↓</kbd></dd></div>
              <div><dt>击球 / 发球</dt><dd><kbd>ENTER</kbd></dd></div>
            </dl>
          </article>
        </div>

        <button class="launch-button" id="start-button" type="button">
          <span>接通信号</span><small>START MATCH</small><i aria-hidden="true">→</i>
        </button>
        <p class="intro-note"><span>P / ESC</span> 暂停 · 允许一次落地 · 先得 7 分且领先 2 分获胜</p>
      </section>

      <div class="announcement" id="announcement" aria-hidden="true">
        <span id="announcement-eyebrow">SERVICE CHANNEL</span>
        <strong id="announcement-message">P1 发球</strong>
        <div class="announcement-rule"><i></i><b></b><i></i></div>
        <p id="serve-prompt">按下击球键开始</p>
        <button class="rematch-button" id="rematch-button" type="button">再次接通 / REMATCH</button>
      </div>

      <div class="touch-controls" aria-label="触控操作">
        <div class="touch-player touch-player--one">
          <button data-player="1" data-action="aimDown" type="button" aria-label="玩家一降低角度">−</button>
          <button data-player="1" data-action="aimUp" type="button" aria-label="玩家一升高角度">＋</button>
          <button class="touch-hit" data-player="1" data-action="hit" type="button" aria-label="玩家一击球">HIT</button>
        </div>
        <button class="touch-pause" data-player="1" data-action="pause" type="button" aria-label="暂停或继续"></button>
        <div class="touch-player touch-player--two">
          <button data-player="2" data-action="aimDown" type="button" aria-label="玩家二降低角度">−</button>
          <button data-player="2" data-action="aimUp" type="button" aria-label="玩家二升高角度">＋</button>
          <button class="touch-hit" data-player="2" data-action="hit" type="button" aria-label="玩家二击球">HIT</button>
        </div>
      </div>
      <div class="orientation-hint" role="status">横屏与双人同屏体验更佳</div>
    </section>

    <footer class="telemetry-bar">
      <article class="player-telemetry player-telemetry--one" id="telemetry-one">
        <div class="player-ident"><span>01</span><div><strong>LEFT CHANNEL</strong><small>P1 / W · S · SPACE</small></div></div>
        <div class="angle-readout" id="angle-meter-one" role="meter" aria-label="玩家一击球角度" aria-valuemin="18" aria-valuemax="72" aria-valuenow="43">
          <span><b>LAUNCH ANGLE</b><i id="angle-one">43°</i></span>
          <div class="angle-scale"><i id="angle-bar-one"></i></div>
        </div>
        <div class="timing-readout"><span>CONTACT</span><strong id="timing-one" role="status" aria-live="polite">STANDBY</strong></div>
      </article>

      <div class="telemetry-center" aria-hidden="true"><i></i><span>OSCILLOSCOPE ONLINE</span><i></i></div>

      <article class="player-telemetry player-telemetry--two" id="telemetry-two">
        <div class="player-ident"><span>02</span><div><strong>RIGHT CHANNEL</strong><small>P2 / ↑ · ↓ · ENTER</small></div></div>
        <div class="angle-readout" id="angle-meter-two" role="meter" aria-label="玩家二击球角度" aria-valuemin="18" aria-valuemax="72" aria-valuenow="43">
          <span><b>LAUNCH ANGLE</b><i id="angle-two">43°</i></span>
          <div class="angle-scale"><i id="angle-bar-two"></i></div>
        </div>
        <div class="timing-readout"><span>CONTACT</span><strong id="timing-two" role="status" aria-live="polite">STANDBY</strong></div>
      </article>
    </footer>
  </div>

  <dialog class="help-dialog" id="help-dialog" aria-labelledby="help-title">
    <div class="dialog-frame">
      <button class="dialog-close" id="dialog-close" type="button" aria-label="关闭说明">×</button>
      <span class="dialog-kicker">OPERATING NOTES // 1958</span>
      <h2 id="help-title">示波器球场说明</h2>
      <p>这里没有可移动的球员。每一侧只有一个固定击球端：调节发射角，在球进入你的击球圈时按下 HIT，把它送回球网另一侧。</p>
      <div class="manual-grid">
        <article><span>01</span><h3>越过球网</h3><p>低角度速度快，但可能触网；高角度安全，却可能落回自己的半场。</p></article>
        <article><span>02</span><h3>一次反弹</h3><p>球在接球方可以落地一次。第二次触地前没有回击，对方得分。</p></article>
        <article><span>03</span><h3>精确接触</h3><p>球下降到击球端中心附近时命中可触发 PERFECT，获得更高的回球速度。</p></article>
      </div>
      <div class="key-table">
        <span>玩家</span><span>角度＋</span><span>角度−</span><span>击球</span>
        <strong>P1</strong><kbd>W</kbd><kbd>S</kbd><kbd>SPACE</kbd>
        <strong>P2</strong><kbd>↑</kbd><kbd>↓</kbd><kbd>ENTER</kbd>
      </div>
      <p class="manual-foot">P / ESC 暂停，M 切换声音。窗口失焦或切到后台时会自动暂停。</p>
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
const canvas = byId<HTMLCanvasElement>("game-canvas");
const introPanel = byId<HTMLElement>("intro-panel");
const announcement = byId<HTMLElement>("announcement");
const announcementMessage = byId<HTMLElement>("announcement-message");
const announcementEyebrow = byId<HTMLElement>("announcement-eyebrow");
const servePrompt = byId<HTMLElement>("serve-prompt");
const rematchButton = byId<HTMLButtonElement>("rematch-button");
const scoreOne = byId<HTMLElement>("score-one");
const scoreTwo = byId<HTMLElement>("score-two");
const serveOne = byId<HTMLElement>("serve-one");
const serveTwo = byId<HTMLElement>("serve-two");
const rallyCount = byId<HTMLElement>("rally-count");
const telemetryOne = byId<HTMLElement>("telemetry-one");
const telemetryTwo = byId<HTMLElement>("telemetry-two");
const angleOne = byId<HTMLElement>("angle-one");
const angleTwo = byId<HTMLElement>("angle-two");
const angleMeterOne = byId<HTMLElement>("angle-meter-one");
const angleMeterTwo = byId<HTMLElement>("angle-meter-two");
const angleBarOne = byId<HTMLElement>("angle-bar-one");
const angleBarTwo = byId<HTMLElement>("angle-bar-two");
const timingOne = byId<HTMLElement>("timing-one");
const timingTwo = byId<HTMLElement>("timing-two");
const liveRegion = byId<HTMLElement>("live-region");
const startButton = byId<HTMLButtonElement>("start-button");
const soundButton = byId<HTMLButtonElement>("sound-button");
const fullscreenButton = byId<HTMLButtonElement>("fullscreen-button");
const helpButton = byId<HTMLButtonElement>("help-button");
const helpDialog = byId<HTMLDialogElement>("help-dialog");
const dialogClose = byId<HTMLButtonElement>("dialog-close");
const touchControls = app.querySelector<HTMLElement>(".touch-controls")!;
const touchPause = app.querySelector<HTMLButtonElement>(".touch-pause")!;
const touchPlayerButtons = [
  ...app.querySelectorAll<HTMLButtonElement>(".touch-player button"),
];

const timingLabels: Record<PlayerState["lastTiming"], string> = {
  idle: "STANDBY",
  early: "EARLY",
  good: "GOOD",
  perfect: "PERFECT",
  late: "LATE",
};

const audio = new AudioEngine({ masterVolume: 0.5 });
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
  serveOne.classList.toggle("is-active", snapshot.server === 0 && snapshot.phase !== "match-end");
  serveTwo.classList.toggle("is-active", snapshot.server === 1 && snapshot.phase !== "match-end");
  rallyCount.textContent = String(snapshot.rallyHits).padStart(2, "0");

  updatePlayerTelemetry(
    telemetryOne,
    angleOne,
    angleMeterOne,
    angleBarOne,
    timingOne,
    snapshot.players[0].angle,
    snapshot.players[0].canHit,
    snapshot.players[0].timing,
  );
  updatePlayerTelemetry(
    telemetryTwo,
    angleTwo,
    angleMeterTwo,
    angleBarTwo,
    timingTwo,
    snapshot.players[1].angle,
    snapshot.players[1].canHit,
    snapshot.players[1].timing,
  );

  const gameplayActive =
    !snapshot.paused && (snapshot.phase === "serve" || snapshot.phase === "rally");
  const pauseAvailable =
    snapshot.paused || snapshot.phase === "serve" || snapshot.phase === "rally";
  touchPlayerButtons.forEach((button) => {
    button.disabled = !gameplayActive;
  });
  touchPause.disabled = !pauseAvailable;
  touchControls.inert = !pauseAvailable;
  touchControls.setAttribute("aria-hidden", String(!pauseAvailable));

  const showAnnouncement =
    snapshot.paused ||
    snapshot.phase === "serve" ||
    snapshot.phase === "point-end" ||
    snapshot.phase === "match-end";
  announcement.classList.toggle("is-visible", showAnnouncement && snapshot.phase !== "intro");
  announcement.setAttribute("aria-hidden", String(!showAnnouncement));
  announcementEyebrow.textContent = snapshot.paused
    ? "SIGNAL HOLD // P OR ESC"
    : snapshot.eyebrow;
  announcementMessage.textContent = snapshot.paused ? "PAUSED" : snapshot.message;
  servePrompt.hidden = snapshot.phase !== "serve" || snapshot.paused;
  rematchButton.hidden = snapshot.phase !== "match-end";
}

function updatePlayerTelemetry(
  container: HTMLElement,
  angleText: HTMLElement,
  angleMeter: HTMLElement,
  angleBar: HTMLElement,
  timingText: HTMLElement,
  angle: number,
  canHit: boolean,
  timing: PlayerState["lastTiming"],
): void {
  const normalized = ((angle - 18) / (72 - 18)) * 100;
  container.classList.toggle("is-ready", canHit);
  angleText.textContent = `${Math.round(angle)}°`;
  angleMeter.setAttribute("aria-valuenow", String(Math.round(angle)));
  angleMeter.setAttribute("aria-valuetext", `${Math.round(angle)}度`);
  angleBar.style.width = `${normalized}%`;
  timingText.textContent = canHit ? "HIT WINDOW" : timingLabels[timing];
  timingText.dataset.timing = canHit ? "ready" : timing;
}

function beginMatch(): void {
  void audio.unlock();
  game.beginMatch();
  canvas.focus({ preventScroll: true });
}

// Space and Enter activate focused buttons, so return them to the players after a toolbar action.
function restoreInteractionFocus(): void {
  if (helpDialog.open) return;
  const target = latestSnapshot?.phase === "intro"
    ? startButton
    : latestSnapshot?.phase === "match-end"
      ? rematchButton
      : canvas;
  target.focus({ preventScroll: true });
}

function toggleSound(): void {
  void audio.unlock();
  const muted = audio.toggleMuted();
  soundButton.classList.toggle("is-muted", muted);
  soundButton.setAttribute("aria-pressed", String(muted));
  soundButton.setAttribute("aria-label", muted ? "开启声音" : "静音");
  liveRegion.textContent = muted ? "声音已关闭" : "声音已开启";
}

startButton.addEventListener("click", beginMatch);
rematchButton.addEventListener("click", beginMatch);
brand.addEventListener("click", (event) => {
  event.preventDefault();
  restoreInteractionFocus();
});
soundButton.addEventListener("click", () => {
  toggleSound();
  restoreInteractionFocus();
});

window.addEventListener("keydown", (event) => {
  if (event.code === "KeyM" && !event.repeat && !(event.target instanceof HTMLInputElement)) {
    event.preventDefault();
    toggleSound();
  }
});

fullscreenButton.hidden =
  !document.fullscreenEnabled || typeof document.documentElement.requestFullscreen !== "function";
fullscreenButton.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    liveRegion.textContent = "浏览器未允许进入全屏";
  } finally {
    restoreInteractionFocus();
  }
});
document.addEventListener("fullscreenchange", () => {
  fullscreenButton.classList.toggle("is-active", Boolean(document.fullscreenElement));
  fullscreenButton.setAttribute("aria-label", document.fullscreenElement ? "退出全屏" : "进入全屏");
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

dialogClose.addEventListener("click", closeHelp);
helpDialog.addEventListener("click", (event) => {
  if (event.target === helpDialog) closeHelp();
});
helpDialog.addEventListener("cancel", (event) => {
  event.preventDefault();
  closeHelp();
});

window.addEventListener("pagehide", (event) => {
  if (event.persisted) return;
  game.destroy();
  input.destroy();
  audio.dispose();
});
