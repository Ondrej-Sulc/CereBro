// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PALETTES, type PlayerPaletteStyle } from "@/lib/player-colors";
import { PlayerColorProvider } from "../player-color-context";
import { PlayerListPanel } from "./player-list-panel";

const checkMasteries = vi.hoisted(() => vi.fn());
vi.mock("../mastery-context", () => ({ useWarMasteries: () => checkMasteries }));

it("skips mastery checks when only visibility changes and still updates colors and callbacks", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const props = {
    players: [{ id: "p", ingameName: "Tester", battlegroup: 1 }],
    currentBattlegroup: 1, currentFights: [], extraChampions: [], champions: [],
    war: { mapType: "STANDARD" }, isDesktop: true, highlightedPlayerId: null,
    onHighlightPlayer: vi.fn(), onToggle: vi.fn(), onSelectPlayer: vi.fn(),
    onAddExtra: vi.fn(), onRemoveExtra: vi.fn(),
  } as unknown as ComponentProps<typeof PlayerListPanel>;
  function render(isOpen: boolean, paletteStyle: PlayerPaletteStyle, onSelectPlayer = props.onSelectPlayer) {
    return act(async () => root.render(
      <PlayerColorProvider players={props.players} paletteStyle={paletteStyle}>
        <PlayerListPanel {...props} isOpen={isOpen} onSelectPlayer={onSelectPlayer} />
      </PlayerColorProvider>,
    ));
  }
  const color = () => container.querySelector<HTMLElement>("[data-pinned]")?.style.getPropertyValue("--player");
  try {
    await render(true, "DEFAULT");
    expect(color()).toBe(PALETTES.DEFAULT[0]);
    expect(checkMasteries).toHaveBeenCalledWith("p");
    checkMasteries.mockClear();
    await render(false, "DEFAULT");
    expect(container.querySelector("aside")?.hasAttribute("inert")).toBe(true);
    await render(true, "DEFAULT");
    expect(container.querySelector("aside")?.hasAttribute("inert")).toBe(false);
    expect(checkMasteries).not.toHaveBeenCalled();

    await render(true, "PASTEL");
    expect(color()).toBe(PALETTES.PASTEL[0]);
    const select = vi.fn();
    await render(true, "PASTEL", select);
    container.querySelector<HTMLButtonElement>('[aria-label^="Open Tester"]')!.click();
    expect(select).toHaveBeenCalledWith("p");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
