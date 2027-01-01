// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MobileSheet } from "./mobile-sheet";

vi.mock("../node-editor", () => ({ default: () => null }));
vi.mock("./player-list-content", () => ({ PlayerListContent: () => null }));

let root: Root;
let workspace: HTMLDivElement;
let handle: HTMLButtonElement;
const close = vi.fn();
const backingHeight = () => workspace.style.getPropertyValue("--war-map-drag-height");
const sheetHeight = () => handle.parentElement!.style.getPropertyValue("--sheet-height");

function pointer(type: string, clientY: number, pointerId = 1) {
  const event = new MouseEvent(type, { bubbles: true, clientY });
  Object.assign(event, { pointerId, isPrimary: true });
  act(() => { handle.dispatchEvent(event); });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  close.mockClear();
  workspace = document.body.appendChild(document.createElement("div"));
  Object.defineProperty(workspace, "clientHeight", { value: 700 });
  root = createRoot(workspace);
  const props = { rightPanelState: "editor" } as ComponentProps<typeof MobileSheet>;
  act(() => root.render(<MobileSheet {...props} onClose={close} />));
  handle = workspace.querySelector("button")!;
  handle.setPointerCapture = vi.fn();
  Object.defineProperty(handle.parentElement!, "offsetHeight", { value: 350 });
});
afterEach(() => {
  act(() => root.unmount());
  workspace.remove();
  vi.unstubAllGlobals();
});

it("keeps a single backing height through the drag and releases it without resetting the panel", () => {
  pointer("pointerdown", 500);
  pointer("pointermove", 496);
  expect(backingHeight()).toBe("");
  pointer("pointermove", 430);
  expect(sheetHeight()).toBe("60%");
  expect(backingHeight()).toBe("700px");
  pointer("pointermove", 570);
  expect(sheetHeight()).toBe("40%");
  expect(backingHeight()).toBe("700px");
  pointer("pointerup", 570);
  pointer("lostpointercapture", 570);
  expect(backingHeight()).toBe("");
  expect(sheetHeight()).toBe("40%");
  expect(close).not.toHaveBeenCalled();
});

it.each(["pointercancel", "lostpointercapture"])("cleans up on %s and accepts another drag", type => {
  pointer("pointerdown", 500);
  pointer("pointermove", 430);
  pointer(type, 430, 2);
  expect(backingHeight()).toBe("700px");
  pointer(type, 430);
  expect(backingHeight()).toBe("");
  expect(sheetHeight()).toBe("");
  pointer("pointerdown", 500);
  pointer("pointermove", 820);
  pointer("pointerup", 820);
  expect(backingHeight()).toBe("");
  expect(close).toHaveBeenCalledOnce();
});

it("restores normal map sizing if the sheet disappears mid-drag", () => {
  pointer("pointerdown", 500);
  pointer("pointermove", 430);
  act(() => root.render(null));
  expect(backingHeight()).toBe("");
});
