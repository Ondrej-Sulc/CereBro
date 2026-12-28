// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { FightWithNode } from "@cerebro/core/data/war-planning/types";
import { useWarMasteries, WarMasteriesProvider } from "./mastery-context";

afterEach(() => vi.unstubAllGlobals());

it("evaluates prospective assignments with other groups and ignores removed local rules", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const request = vi.fn().mockResolvedValue(Response.json({
    assignments: [{ playerId: "other", battlegroup: 2, node: 5, masteryRequirements: [
      { id: "recoil", rank: 1, mode: "required" },
    ] }],
    setups: [
      { playerId: "one", slot: 1, name: "One", ranks: { recoil: 0 } },
      { playerId: "unfinished", slot: 1, name: "Partial", ranks: { recoil: 0, willpower: 3 } },
    ],
  }));
  vi.stubGlobal("fetch", request);
  const container = document.createElement("div");
  const root = createRoot(container);
  const masteryRequirements = [{ id: "recoil", mode: "disabled" as const, rank: 0 }];
  const fight = { node: { nodeNumber: 5 }, battlegroup: 1, playerId: "one", masteryRequirements } as FightWithNode;
  function Probe() {
    const check = useWarMasteries();
    const proposal = { battlegroup: 1, node: 5, masteryRequirements };
    return <span>{[check("one")?.status, check("other", proposal)?.status, check("third", proposal)?.status,
      check("unfinished", proposal)?.status].join("/")}</span>;
  }
  async function render(fights: FightWithNode[]) {
    await act(async () => root.render(<WarMasteriesProvider warId="w" battlegroup={1} fights={fights}>
      <Probe />
    </WarMasteriesProvider>));
  }
  try {
    await render([]);
    expect(request).not.toHaveBeenCalled();
    await render([fight]);
    expect(container.textContent).toBe("match/conflict/empty/unverified");
    await render([{ ...fight, masteryRequirements: [] }]);
    expect(container.textContent).toBe("///");
  } finally { await act(async () => root.unmount()); }
});
