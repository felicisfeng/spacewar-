export type Player = 1 | 2;

export type PlayerAction = "left" | "right" | "thrust" | "fire" | "hyperspace";

type ActionKey = `${Player}:${PlayerAction}`;

interface ActionBinding {
  player: Player;
  action: PlayerAction;
}

const KEY_BINDINGS: Readonly<Record<string, ActionBinding>> = {
  KeyA: { player: 1, action: "left" },
  KeyD: { player: 1, action: "right" },
  KeyW: { player: 1, action: "thrust" },
  Space: { player: 1, action: "fire" },
  ShiftLeft: { player: 1, action: "hyperspace" },
  ArrowLeft: { player: 2, action: "left" },
  ArrowRight: { player: 2, action: "right" },
  ArrowUp: { player: 2, action: "thrust" },
  Enter: { player: 2, action: "fire" },
  ShiftRight: { player: 2, action: "hyperspace" },
};

const PAUSE_CODES = new Set(["Escape", "KeyP"]);
const EDGE_ACTIONS = new Set<PlayerAction>(["fire", "hyperspace"]);
const VALID_ACTIONS = new Set<PlayerAction>([
  "left",
  "right",
  "thrust",
  "fire",
  "hyperspace",
]);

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
  }

  isDown(player: Player, action: PlayerAction): boolean {
    return this.actionSources.has(actionKey(player, action));
  }

  /** Alias useful at call sites that read like `input.action(1, "thrust")`. */
  action(player: Player, action: PlayerAction): boolean {
    return this.isDown(player, action);
  }

  /**
   * Consumes a press edge. Only fire and hyperspace are edge-triggered;
   * movement actions should be queried with isDown().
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

  private readonly handleBlur = (): void => {
    this.clear();
  };

  private readonly handleVisibilityChange = (): void => {
    if (this.document.visibilityState === "hidden") {
      this.clear();
    }
  };
}
