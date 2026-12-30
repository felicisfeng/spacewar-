import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { InputManager } from "./InputManager";

class Button {
  closest(selector: string): Button | null {
    return selector.includes("button") ? this : null;
  }
}

describe("keyboard input", () => {
  let win: Window;
  let input: InputManager;

  beforeEach(() => {
    vi.stubGlobal("Element", Button);
    const doc = new EventTarget() as Document;
    doc.querySelector = () => null;
    win = new EventTarget() as Window;
    input = new InputManager(doc, win);
  });

  afterEach(() => {
    input.destroy();
    vi.unstubAllGlobals();
  });

  function key(type: "keydown" | "keyup", code: string, repeat = false, target?: Button): Event {
    const event = Object.assign(new Event(type, { cancelable: true }), { code, repeat });
    if (target) Object.defineProperty(event, "target", { value: target });
    win.dispatchEvent(event);
    return event;
  }

  it.each([
    { code: "Space", player: 1 },
    { code: "Enter", player: 2 },
  ] as const)("requires a fresh $code press after a point reset", ({ code, player }) => {
    key("keydown", code);
    expect(input.consume(player, "hit")).toBe(true);
    input.clear();
    expect(key("keydown", code, true).defaultPrevented).toBe(true);
    expect(input.consume(player, "hit")).toBe(false);
    key("keyup", code);
    key("keydown", code);
    expect(input.consume(player, "hit")).toBe(true);
    expect(input.consume(player, "hit")).toBe(false);
  });

  it("keeps held aim controls continuous across a reset", () => {
    key("keydown", "KeyW");
    input.clear();
    key("keydown", "KeyW", true);
    expect(input.isDown(1, "aimUp")).toBe(true);
    key("keyup", "KeyW");
    expect(input.isDown(1, "aimUp")).toBe(false);
  });

  it.each(["Space", "Enter"])("preserves native %s activation on focused buttons", (code) => {
    expect(key("keydown", code, false, new Button()).defaultPrevented).toBe(false);
    expect(input.consume(1, "hit")).toBe(false);
    expect(input.consume(2, "hit")).toBe(false);
  });
});
