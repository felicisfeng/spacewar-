export type Player = 1 | 2;

export type PlayerAction = "aimUp" | "aimDown" | "hit";

type ActionKey = `${Player}:${PlayerAction}`;

interface ActionBinding {
  player: Player;
  action: PlayerAction;
}

const KEY_BINDINGS: Readonly<Record<string, ActionBinding>> = {
  KeyW: { player: 1, action: "aimUp" },
  KeyS: { player: 1, action: "aimDown" },
  Space: { player: 1, action: "hit" },
  ArrowUp: { player: 2, action: "aimUp" },
  ArrowDown: { player: 2, action: "aimDown" },
  Enter: { player: 2, action: "hit" },
};

const PAUSE_CODES = new Set(["Escape", "KeyP"]);
const EDGE_ACTIONS = new Set<PlayerAction>(["hit"]);
const VALID_ACTIONS = new Set<PlayerAction>(["aimUp", "aimDown", "hit"]);

function actionKey(player: Player, action: PlayerAction): ActionKey {
  return `${player}:${action}`;
}

function parsePlayer(value: string | null): Player | null {
  const normalized = value?.toLowerCase().replace(/[-_\s]/g, "");

  if (normalized === "1" || normalized === "p1" || normalized === "player1") {
    return 1;
  }

  if (normalized === "2" || normalized === "p2" || normalized === "player2") {
    return 2;
  }

  return null;
}

function parseAction(value: string | null): PlayerAction | null {
  return value && VALID_ACTIONS.has(value as PlayerAction) ? (value as PlayerAction) : null;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }

  return Boolean(
    target.closest(
      "input, textarea, select, [contenteditable]:not([contenteditable='false'])",
    ),
  );
}

function isActivationTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("button, a[href], summary, [role='button']"));
}

/** Unifies keyboard and multi-pointer touch controls into player action state. */
export class InputManager {
  private readonly document: Document;
  private readonly window: Window;
  private readonly sourceActions = new Map<string, ActionKey>();
  private readonly actionSources = new Map<ActionKey, Set<string>>();
  private readonly pendingEdges = new Set<ActionKey>();
  private readonly heldPauseCodes = new Set<string>();
  private readonly activePointers = new Set<number>();
  private pausePending = false;
  private destroyed = false;

  constructor(doc: Document = document, win: Window = window) {
    this.document = doc;
    this.window = win;

    this.window.addEventListener("keydown", this.handleKeyDown);
    this.window.addEventListener("keyup", this.handleKeyUp);
    this.window.addEventListener("blur", this.handleBlur);
    this.document.addEventListener("visibilitychange", this.handleVisibilityChange);
    this.document.addEventListener("pointerdown", this.handlePointerDown, { passive: false });
    this.document.addEventListener("pointerup", this.handlePointerEnd);
    this.document.addEventListener("pointercancel", this.handlePointerEnd);
    this.document.addEventListener("lostpointercapture", this.handlePointerEnd, true);
    this.document.addEventListener("click", this.handleSyntheticClick);
  }

  isDown(player: Player, action: PlayerAction): boolean {
    return this.actionSources.has(actionKey(player, action));
  }

  /** Alias useful at call sites that read like `input.action(1, "aimUp")`. */
  action(player: Player, action: PlayerAction): boolean {
    return this.isDown(player, action);
  }

  /**
   * Consumes a press edge. Only hit is edge-triggered;
   * aim actions should be queried with isDown().
   */
  consume(player: Player, action: PlayerAction): boolean {
    if (!EDGE_ACTIONS.has(action)) {
      return false;
    }

    const key = actionKey(player, action);
    if (!this.pendingEdges.has(key)) {
      return false;
    }

    this.pendingEdges.delete(key);
    return true;
  }

  consumePause(): boolean {
    if (!this.pausePending) {
      return false;
    }

    this.pausePending = false;
    return true;
  }

  clear(): void {
    this.sourceActions.clear();
    this.actionSources.clear();
    this.pendingEdges.clear();
    this.heldPauseCodes.clear();
    this.activePointers.clear();
    this.pausePending = false;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.window.removeEventListener("keydown", this.handleKeyDown);
    this.window.removeEventListener("keyup", this.handleKeyUp);
    this.window.removeEventListener("blur", this.handleBlur);
    this.document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    this.document.removeEventListener("pointerdown", this.handlePointerDown);
    this.document.removeEventListener("pointerup", this.handlePointerEnd);
    this.document.removeEventListener("pointercancel", this.handlePointerEnd);
    this.document.removeEventListener("lostpointercapture", this.handlePointerEnd, true);
    this.document.removeEventListener("click", this.handleSyntheticClick);
    this.clear();
  }

  private activateSource(source: string, player: Player, action: PlayerAction): void {
    const key = actionKey(player, action);
    const previousKey = this.sourceActions.get(source);

    if (previousKey === key) {
      return;
    }

    if (previousKey) {
      this.deactivateSource(source);
    }

    let sources = this.actionSources.get(key);
    const wasDown = Boolean(sources?.size);

    if (!sources) {
      sources = new Set<string>();
      this.actionSources.set(key, sources);
    }

    sources.add(source);
    this.sourceActions.set(source, key);

    if (!wasDown && EDGE_ACTIONS.has(action)) {
      this.pendingEdges.add(key);
    }
  }

  private deactivateSource(source: string): void {
    const key = this.sourceActions.get(source);
    if (!key) {
      return;
    }

    this.sourceActions.delete(source);
    const sources = this.actionSources.get(key);
    sources?.delete(source);

    if (!sources?.size) {
      this.actionSources.delete(key);
    }
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || isEditableTarget(event.target)) {
      return;
    }

    if (this.document.querySelector("dialog[open]")) {
      return;
    }

    if (
      isActivationTarget(event.target) &&
      (event.code === "Space" || event.code === "Enter")
    ) {
      return;
    }

    if (PAUSE_CODES.has(event.code)) {
      event.preventDefault();

      if (!event.repeat && !this.heldPauseCodes.has(event.code)) {
        this.heldPauseCodes.add(event.code);
        this.pausePending = true;
      }

      return;
    }

    const binding = KEY_BINDINGS[event.code];
    if (!binding) {
      return;
    }

    event.preventDefault();
    // A point reset clears held sources while the OS may still be repeating a hit key.
    if (event.repeat && EDGE_ACTIONS.has(binding.action)) return;
    this.activateSource(`keyboard:${event.code}`, binding.player, binding.action);
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (PAUSE_CODES.has(event.code)) {
      this.heldPauseCodes.delete(event.code);
      return;
    }

    if (KEY_BINDINGS[event.code]) {
      this.deactivateSource(`keyboard:${event.code}`);
    }
  };

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !(event.target instanceof Element)) {
      return;
    }

    const control = event.target.closest<HTMLElement>("[data-player][data-action]");
    if (!control) {
      return;
    }

    const actionValue = control.getAttribute("data-action");

    // A touch pause control may use any data-player marker because pause is global.
    if (actionValue === "pause") {
      event.preventDefault();
      this.pausePending = true;
      return;
    }

    const player = parsePlayer(control.getAttribute("data-player"));
    const action = parseAction(actionValue);
    if (!player || !action) {
      return;
    }

    event.preventDefault();
    const source = `pointer:${event.pointerId}`;
    this.activePointers.add(event.pointerId);
    this.activateSource(source, player, action);

    try {
      control.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture can fail when a pointer has already ended; document listeners still release it.
    }
  };

  private readonly handlePointerEnd = (event: PointerEvent): void => {
    if (!this.activePointers.delete(event.pointerId)) {
      return;
    }

    this.deactivateSource(`pointer:${event.pointerId}`);
  };

  /** Supports keyboard, switch-control, and assistive-technology activation of touch buttons. */
  private readonly handleSyntheticClick = (event: MouseEvent): void => {
    if (event.detail !== 0 || !(event.target instanceof Element)) return;
    const control = event.target.closest<HTMLElement>("[data-player][data-action]");
    if (!control || control.matches(":disabled")) return;

    const actionValue = control.getAttribute("data-action");
    if (actionValue === "pause") {
      this.pausePending = true;
      return;
    }

    const player = parsePlayer(control.getAttribute("data-player"));
    const action = parseAction(actionValue);
    if (!player || !action) return;

    const source = `activation:${player}:${action}`;
    this.activateSource(source, player, action);
    this.window.setTimeout(() => this.deactivateSource(source), 110);
  };

  private readonly handleBlur = (): void => {
    this.clear();
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.document.visibilityState === "hidden") {
      this.clear();
    }
  };
}
