import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { getShareablePlanId } from "@/app/actions/quest-plan-sharing";
import { useQuestPlanSharing } from "./use-quest-plan-sharing";

const db = vi.hoisted(() => ({ findUnique: vi.fn(), upsert: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
    prisma: { questPlan: { findUnique: db.findUnique }, playerQuestPlan: { upsert: db.upsert } },
}));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: async () => ({ id: "player" }) }));
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_name: string, fn: unknown) => fn }));

const base = { playerId: "player", scopeKey: "base" };
const objective = { ...base, scopeKey: "objective:challenge" };
beforeEach(() => {
    vi.clearAllMocks();
    db.findUnique.mockResolvedValue({ status: "VISIBLE" });
    db.upsert.mockResolvedValue({ id: "base-plan" });
});

it("offers the legacy share action only for a visible base plan", () => {
    function Probe(props: Omit<Parameters<typeof useQuestPlanSharing>[0], "toast">) {
        const { sharePlan } = useQuestPlanSharing({ ...props, toast: vi.fn() });
        return sharePlan ? "Share" : null;
    }
    const quest = { id: "quest", status: "VISIBLE" as const };
    const render = (shareScope?: typeof base) => renderToStaticMarkup(createElement(Probe, { quest, shareScope }));
    expect(render(base)).toBe("Share");
    expect(render(objective)).toBe("");
    expect(render()).toBe("");
});

it.each([objective, { ...base, playerId: "previous-profile" }])(
    "rejects a mismatched scope before creating a base plan (%j)", async scope => {
        await expect(getShareablePlanId("quest", scope)).rejects.toThrow("active profile");
        expect(db.upsert).not.toHaveBeenCalled();
    },
);

it("only shares the active player's visible base plan", async () => {
    db.findUnique.mockResolvedValueOnce({ status: "ARCHIVED" });
    await expect(getShareablePlanId("quest", base)).rejects.toThrow("not visible");
    expect(db.upsert).not.toHaveBeenCalled();
    await expect(getShareablePlanId("quest", base)).resolves.toBe("base-plan");
    expect(db.upsert).toHaveBeenCalledWith(expect.objectContaining({
        where: { playerId_questPlanId_scopeKey: { ...base, questPlanId: "quest" } },
    }));
});
