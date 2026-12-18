import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { findQuest, loadQuestMap } from "../../../../src/data/game-quests";
import { projectQuestSource } from "@/lib/explorer-planning/graph";
import { basePlanGuide } from "@/lib/explorer-planning/guide-rules";
import type { PlanGuide } from "@/lib/explorer-planning/guide-types";
import { planPage } from "./planning/plan-page";

const mocks = vi.hoisted(() => ({
  getRunWorkspace:vi.fn(), getMyExplorerRunSnapshot:vi.fn(), loadPlanGuides:vi.fn(),
  loadGuideAdvice:vi.fn((_source:unknown, guides:PlanGuide[]) => guides),
  notFound:vi.fn(() => { throw new Error("Missing"); }),
  redirect:vi.fn((href:string) => { throw new Error("Redirect " + href); }),
}));
vi.mock("next/navigation",() => ({notFound:mocks.notFound,redirect:mocks.redirect}));
vi.mock("@/lib/explorer-quest-runs/server",() => mocks);
vi.mock("@/lib/explorer-planning/guides",() => mocks);
vi.mock("@/lib/explorer-planning/guide-advice",() => mocks);
vi.mock("./planning/plan-screen",() => ({PlanScreen:() => null}));

const id = "me_necropolis_quest";
let data:Parameters<typeof planPage>[0]["data"];
beforeAll(async () => {
  const map = (await loadQuestMap(id))!;
  const quest = findQuest(id)!;
  data = {kind:"quest",quest,scene:{kind:"quest",map,features:[],portraits:{}}};
  mocks.loadPlanGuides.mockResolvedValue([basePlanGuide(projectQuestSource(quest,map))]);
});
beforeEach(() => {
  vi.clearAllMocks();
  mocks.getRunWorkspace.mockResolvedValue(null);
  mocks.getMyExplorerRunSnapshot.mockResolvedValue(null);
});

it("recovers a stale owner run only when the authenticated snapshot matches this exact source", async () => {
  const params = {run:"private"};
  await expect(planPage({data,params})).rejects.toThrow("Missing");
  mocks.getMyExplorerRunSnapshot.mockResolvedValue({ref:{kind:"quest",questId:"different"},id:"private"});
  await expect(planPage({data,params})).rejects.toThrow("Missing");
  expect(mocks.redirect).not.toHaveBeenCalled();
  mocks.getMyExplorerRunSnapshot.mockResolvedValue({ref:{kind:"quest",questId:id},id:"private"});
  await expect(planPage({data,params})).rejects.toThrow("Redirect /planning/quests/saved/private");
  expect(mocks.getMyExplorerRunSnapshot).toHaveBeenLastCalledWith("private");
});

it("never asks for a personal snapshot on a public, ambiguous or malformed address", async () => {
  for (const params of [{share:"public"},{legacy:"old"},{run:"mine",share:"public"},{run:"mine",legacy:"old"},{run:["a","b"]}]) {
    await expect(planPage({data,params})).rejects.toThrow("Missing");
  }
  expect(mocks.getMyExplorerRunSnapshot).not.toHaveBeenCalled();
  expect(mocks.redirect).not.toHaveBeenCalled();
  expect(mocks.loadGuideAdvice).not.toHaveBeenCalled();
});

it("only honors a visible guide from the addressed scope and keeps share, key and permissions unchanged", async () => {
  const [base] = await mocks.loadPlanGuides();
  const scoped = { ...base, scopeKey: "preset:other", slug: "other" };
  const variant = { key: "opaque", title: "Test", slug: "hero", videoUrl: null, encounters: {} };
  const catalog = [{ id: 1 }];
  const run = { id:"shared", revision:1, scopeKey:"base" };
  mocks.getRunWorkspace.mockResolvedValue({readOnly:true, run, champions:catalog});
  const load = (guide: string | string[]) => {
    mocks.loadPlanGuides.mockResolvedValueOnce([base, scoped]);
    mocks.loadGuideAdvice.mockImplementationOnce((_source, guides) => guides.map(g => ({ ...g, advice: [variant] })));
    return planPage({ data, params: { share: "public", guide } });
  };
  const selected = await load("hero");
  expect(mocks.loadGuideAdvice).toHaveBeenLastCalledWith(expect.anything(), [base], catalog);
  expect(selected.props.location).toEqual({ share:"public", guide:"hero" });
  expect(selected.props.workspace.readOnly).toBe(true);
  expect(selected.props.guides).toHaveLength(1);
  for (const slug of ["villain", "unlisted", ["hero", "villain"], ""]) {
    const ignored = await load(slug);
    expect(ignored.props.location).toEqual({ share:"public" });
    expect(ignored.key).toBe(selected.key);
  }
});

it("replaces a redacted shared run when the link changes and rejects mismatched scope and stale objective addresses", async () => {
  const run = {id:"shared",revision:1,scopeKey:"base"};
  mocks.getRunWorkspace.mockResolvedValue({readOnly:true,run});
  const a = await planPage({data,params:{share:"one"}});
  const b = await planPage({data,params:{share:"two"}});
  expect(a.key).not.toBe(b.key);
  await expect(planPage({data,params:{share:"one",objective:"unknown"}})).rejects.toThrow("Missing");
  mocks.getRunWorkspace.mockResolvedValue({readOnly:true,run:{...run,scopeKey:"objective:expired"}});
  await expect(planPage({data,params:{share:"one"}})).rejects.toThrow("Missing");
});

it("preserves the mounted editor for an owner save or sharing revision but replaces it for another run",async () => {
  const page = async (id:string,revision:number) => {
    mocks.getRunWorkspace.mockResolvedValue({profileId:"mine",readOnly:false,run:{id,revision,scopeKey:"base"}});
    return planPage({data,params:{run:id}});
  };
  const original = await page("first",1);
  expect((await page("first",2)).key).toBe(original.key);
  expect((await page("second",1)).key).not.toBe(original.key);
});
