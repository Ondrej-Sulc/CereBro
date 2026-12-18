// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Prisma } from "@prisma/client";
import { findQuest, loadQuestMap } from "../../../../src/data/game-quests";
import { projectQuestSource } from "@/lib/explorer-planning/graph";
import { basePlanGuide } from "@/lib/explorer-planning/guide-rules";
import { loadNecropolisChallenges } from "@/lib/explorer-planning/guide-necropolis";
import type { ExplorerRun, RunChampion, SaveRunInput } from "@/lib/explorer-quest-runs/types";
import { PlanScreen } from "./planning/plan-screen";
import { ObjectivePreview } from "./planning/objective-preview";
import { progressOf, startDraft } from "./planning/run-draft";
import type { PlanScreenProps } from "./planning/scene";
import { QuestMapExplorer } from "./quest-map-explorer";

const actions = vi.hoisted(() => ({ saveExplorerRun:vi.fn(), setExplorerRunShared:vi.fn() }));
vi.mock("@/app/actions/explorer-quest-runs", () => actions);
vi.mock("next/link", () => ({
  default: ({ children, prefetch, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & {prefetch?:boolean}) => {
    void prefetch;
    return <a {...props}>{children}</a>;
  },
}));

const champion:RunChampion = {
  id:1, gameId:"fixture-1", class:"MUTANT", name:"Owned fighter", slug:null, imageUrl:null,
  tags:[], tagRefs:[], obtainable:[6,7], owned:[{stars:7,rank:4}],
};
const manual = { ...champion, id:2, gameId:"fixture-2", class:"TECH" as const, name:"Manual fighter", owned:[] };
let necro:PlanScreenProps;
let root:Root | undefined;
async function fixture(id:string):Promise<PlanScreenProps> {
  const map = (await loadQuestMap(id))!;
  const source = projectQuestSource(findQuest(id)!,map);
  return {
    source, scene:{kind:"quest",map,features:[],portraits:{}}, guides:[basePlanGuide(source)], scopeKey:"base", location:{},
    workspace:{readOnly:false, run:null, runs:[], profileId:"profile", signedIn:true, champions:[champion,manual]},
  };
}
beforeAll(async () => {
  necro = await fixture("me_necropolis_quest");
  const tags = [
    {id:14,name:"Deathless",category:"Organization"},
    {id:15,name:"Carina's Challengers",category:"Carina's Challenges"},
    {id:76,name:"God",category:"Attributes"},
    {id:33,name:"Cul's Worthy",category:"Organization"},
    {id:63,name:"10 Year Challenge",category:"Carina's Challenges"},
    {id:88,name:"Dimensional Being",category:"Attributes"},
  ];
  const db = {tag:{findMany:vi.fn().mockResolvedValue(tags)}} as unknown as Prisma.TransactionClient;
  necro.guides.push(...await loadNecropolisChallenges(necro.source,db));
});
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("ResizeObserver",class { observe() {} disconnect() {} unobserve() {} });
  window.history.replaceState(null,"","/quests/me_necropolis_quest?plan=1");
});
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  vi.restoreAllMocks();
});
async function render(element:React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(element));
}
function get(selector:string) {
  const element = document.querySelector(selector);
  if (!element) throw new Error("Missing planner element " + selector);
  return element;
}
async function tap(selector:string) {
  const el = get(selector);
  await act(async () => { el.dispatchEvent(new MouseEvent("click",{ bubbles:true, cancelable:true })); });
}
const order = () => [...document.querySelectorAll("[data-fight-id]")].map(el => el.getAttribute("data-fight-id"));
function idOf(gameId:string) { return necro.source.encounters.find(f => f.gameId === gameId)!.id; }
function marker(gameId:string) {
  const node = necro.source.encounters.find(f => f.gameId === gameId)!.nodeId;
  return '[data-map-encounter][data-coordinate="' + node + '"]';
}
function record(input:SaveRunInput,id:string):ExplorerRun {
  return {
    id, revision:1, ref:input.ref, scopeKey:input.scopeKey, sourceVersion:input.sourceVersion, title:input.title,
    choices:input.choices, inactiveChoices:input.inactiveChoices ?? {}, selections:input.selections,
    synergyChampionIds:input.synergyChampionIds, synergyStars:input.synergyStars,
    shareToken:null, updatedAt:"2026-12-17T00:00:00.000Z",
  };
}

describe("planning on the actual Explorer map", () => {
  it("keeps a single plan guide visible across fights and links to distinct chapter times privately",async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    const first = startDraft(props.source,guide,[]).route.encounters[0];
    const video = "https://www.youtube.com/watch?v=abcd1234XYZ";
    const chapters = [video + "&t=95s",video + "&t=3603s","https://www.youtube.com/watch?v=abcdef01234"];
    guide.videoUrl = video;
    guide.encounters[first.id] = {
      headline:null,tips:null,counterIds:[],videos:chapters.map(url => ({url})),restrictions:{},
    };
    await render(<PlanScreen {...props}/>);
    const links = () => [...document.querySelectorAll<HTMLAnchorElement>('a[href^="https://www.youtube.com/watch"]')];
    expect(links().map(a => a.href)).toEqual([video,...chapters]);
    expect(links().map(a => a.textContent)).toEqual(["Watch guide","Video guide 1 at 01:35","Video guide 2 at 1:00:03","Video guide 3"]);
    for (const link of links()) {
      expect(link.target).toBe("_blank");
      expect(link.rel).toBe("noopener noreferrer");
      expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
    }
    expect(document.querySelector("iframe")).toBeNull();
    await tap('[aria-label="Next fight"]');
    expect(links().map(a => a.href)).toEqual([video]);
    expect(document.querySelector("[data-focused-fight] a[target=_blank]")).toBeNull();
    await act(async () => root!.render(<PlanScreen {...props} key="no-video" guides={[{...guide,videoUrl:"",encounters:{}}]}/>));
    expect(links()).toEqual([]);
    expect(document.body.textContent).not.toContain("Watch guide");
  });

  it("shows free-form suggested tags as optional text, separate from actual requirements and counters",async () => {
    const props = await fixture("a05_ch01_q01");
    const guide = props.guides[0];
    const [first,second,third] = startDraft(props.source,guide,[]).route.encounters;
    const blank = {headline:null,tips:null,counterIds:[],videos:[],restrictions:{}};
    const suggestions = ["Slow","<strong>Plain text</strong>","PowerControl".repeat(12),"Slow"];
    guide.encounters = {
      [first.id]:{...blank,recommendedTags:suggestions},
      [second.id]:{...blank,headline:"Fixture advice",counterIds:[manual.id],recommendedTags:["Power control"],
        restrictions:{requiredClasses:["TECH"]}},
      [third.id]:{...blank,recommendedTags:["","  "]},
    };
    const selector = '[data-focused-fight] ul[aria-label="Optional suggested tags"]';
    await render(<PlanScreen {...props}/>);
    const list = get(selector);
    expect(list.closest("details")).toBeNull();
    expect([...list.children].map(element => element.textContent)).toEqual(suggestions);
    expect(list.querySelector("strong,button,a")).toBeNull();
    await tap('[aria-label="Choose counter"]');
    expect(get("dialog").textContent).not.toMatch(/Slow|Suggested/);
    await tap('[aria-label="Owned fighter, 7 stars, owned rank 4"]');
    expect(get("[data-focused-fight]").textContent).toContain("Owned fighter");
    await tap('[aria-label="Next fight"]');
    const details = get(selector).closest("details")!;
    expect(details.querySelector("summary")?.textContent).toBe("Tips & counters · 1");
    expect(details.textContent).toContain("Manual fighter");
    expect(get(selector).textContent).toBe("Power control");
    await tap('[aria-label="Choose counter"]');
    expect(get("dialog").textContent).toContain("Tech");
    expect(get("dialog").textContent).not.toContain("Power control");
    expect(document.querySelector('dialog [aria-label^="Owned fighter, 7 stars"]')).toBeNull();
    await tap('[aria-label="Manual fighter, 6 stars, hypothetical"]');
    await tap('[aria-label="Next fight"]');
    expect(document.querySelector(selector)).toBeNull();
    expect(get("[data-focused-fight]").textContent).not.toMatch(/Tips & counters|Suggested tags/);
  });

  it("carries a selected Explorer fight into Plan mode with no guide lookup or sign-in required", async () => {
    const props = await fixture("a05_ch01_q01");
    if (props.scene.kind !== "quest") throw new Error("Expected quest map");
    const {map} = props.scene;
    const node = map.encounters.at(-1)!.coordinate.join(",");
    const html = renderToString(<QuestMapExplorer map={map} initialNode={node}/>);
    const host = document.createElement("div");
    host.innerHTML = html;
    const link = host.querySelector("a[data-plan-entry]")!;
    expect(new URL(link.getAttribute("href")!,window.location.origin).searchParams.get("node")).toBe(node);
    const workspace = {...props.workspace, champions:[manual], profileId:null, signedIn:false};
    await render(<PlanScreen {...props} workspace={workspace} location={{node}}/>);
    expect(get("[data-plan-save]").textContent).toBe("Sign in to save");
    expect(document.querySelector('[aria-label^="Choose objective"]')).toBeNull();
    expect(document.body.textContent).not.toContain("Tips & counters");
    expect(get("[data-focused-fight]").getAttribute("data-focused-fight")).toBe(map.encounters.at(-1)!.id);
    await tap('[aria-label="Choose counter"]');
    await tap('[aria-label="Manual fighter, 6 stars, hypothetical"]');
    expect(get("[data-focused-fight]").textContent).toContain("6★ · Manual");
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
  });

  it("takes the third Epilogue path on a midpoint tap under its returning portal", async () => {
    const props = await fixture("epilogue_ch01_q01");
    if (props.scene.kind !== "quest") throw new Error("Expected quest map");
    const {map} = props.scene;
    const original = JSON.stringify(map);
    const idOf = (gameId:string) => map.encounters.find(fight => fight.gameId === gameId)!.id;
    await render(<PlanScreen {...props} location={{path:"0"}}/>);
    expect(order()).toEqual([idOf("scarletwitch_current")]);

    const step = get('[data-plan-edge="15,16>15,17"]');
    const line = get('[data-from="15,16"][data-to="15,17"] [data-route-line]');
    const mid = (axis:string) => (Number(line.getAttribute(axis+"1"))+Number(line.getAttribute(axis+"2")))/2;
    const scale = .25;
    Object.defineProperty(step.parentElement,"getScreenCTM",{value:() => ({
      a:scale, b:0, c:0, d:scale, e:0, f:0,
    })});
    await act(async () => {step.dispatchEvent(new MouseEvent("click", {
      bubbles:true,detail:1,clientX:mid("x")*scale,clientY:mid("y")*scale,
    }));});
    expect(order()).toEqual([idOf("hulkbuster_movie")]);
    expect(new URL(location.href).searchParams.get("path")).toBe("2");
    const portal = '[data-route-edge][data-from="15,21"][data-to="15,9"]';
    expect(document.querySelectorAll(portal)).toHaveLength(1);
    expect(get(portal).getAttribute("data-route-portal")).toBe("true");
    expect(get(portal+" [data-route-line]").getAttribute("d")).toContain("Q");
    expect(document.querySelectorAll('[data-plan-edge="15,21>15,9"]')).toHaveLength(1);
    expect(JSON.stringify(map)).toBe(original);
  });

  it("keeps the two forks independent and restores inactive picks when a player taps back", async () => {
    await render(<PlanScreen {...necro} location={{path:"2"}}/>);
    const original = order();
    expect(original).toHaveLength(15);
    expect(original[0]).toBe(idOf("ex_titania"));
    await tap(marker("ex_titania"));
    await tap('[aria-label="Choose counter"]');
    await tap('[aria-label="Owned fighter, 7 stars, owned rank 4"]');
    expect(get("[data-focused-fight]").textContent).toContain("7★ R4");
    await tap('[data-plan-edge="24,23>24,22"]');
    expect(order()[7]).not.toBe(original[7]);
    expect(order().slice(0,7)).toEqual(original.slice(0,7));
    await tap('[data-plan-edge="24,23>23,23"]');
    await tap(marker("ex_sauron"));
    expect(order()[0]).toBe(idOf("ex_sauron"));
    expect(order().slice(3)).toEqual(original.slice(3));
    expect(get('[aria-label="Team on this route"]').textContent).toContain("0 / 5");
    await tap(marker("ex_titania"));
    expect(order()).toEqual(original);
    expect(get("[data-focused-fight]").textContent).toContain("Owned fighter");
    expect(get('[aria-label="Team on this route"]').textContent).toContain("1 / 5");
  });

  it("previews all seven objectives with the actual route, optional suggestions and exact required team", async () => {
    const url = (gameId:string|null) => "/fixture/" + gameId + ".png";
    const source = {...necro.source,encounters:necro.source.encounters.map(f => ({...f,imageUrl:url(f.gameId)}))};
    const {members} = necro.guides.find(g => g.slug === "deathless")!.requiredTeam!;
    const fighters = members.map((member,i) => ({...champion,...member,id:10+i,imageUrl:url(member.gameId)}));
    const workspace = {...necro.workspace,champions:[
      {...champion,name:members[0].name,imageUrl:"/wrong-version.png"},...fighters.reverse(),
    ]};
    await render(<PlanScreen {...necro} workspace={workspace} source={source} location={{path:"2"}}/>);
    await tap(marker("ex_jubilee"));
    const chosen = order();
    expect(chosen[0]).toBe(idOf("ex_jubilee"));
    await tap('[aria-label^="Choose objective"]');
    const card = (slug:string) => get('dialog button[data-objective="' + slug + '"]');
    const images = (slug:string) => [...card(slug).querySelectorAll("img")].map(image => image.getAttribute("src"));
    expect(document.querySelectorAll("dialog button[data-objective]")).toHaveLength(7);
    expect(card("base").getAttribute("aria-pressed")).toBe("true");
    for (const [slug,first,last,count] of [
      ["base","ex_jubilee","grandmaster_blackorder",15],
      ["masterful-mutants","ex_sauron","ex_psychoman",7],
      ["worthy-gods","ex_titania","ex_psychoman",7],
      ["carinas-challengers","ex_jubilee","ex_sunspot",7],
      ["ten-year-challenge","ex_titania","grandmaster_blackorder",15],
      ["out-of-this-world","ex_odin","ex_sunspot",7],
    ] as const) {
      expect(card(slug).textContent).toContain(count + " fights on this route");
      expect(card(slug).textContent).toContain("Defenders");
      expect(images(slug)).toHaveLength(4);
      expect(images(slug)[0]).toBe(url(first));
      expect(images(slug).at(-1)).toBe(url(last));
    }
    expect(card("carinas-challengers").textContent).toContain("Right → Path 4 required");
    expect(card("ten-year-challenge").textContent).toContain("1 suggested");
    expect(card("ten-year-challenge").textContent).not.toContain("required");
    expect(card("deathless").textContent).toContain("Required team");
    expect(card("deathless").textContent).toContain("7★ each");
    expect(images("deathless")).toEqual(members.map(member => url(member.gameId)));
    expect(card("deathless").querySelector('[role="img"]')?.getAttribute("aria-label")).toContain(members[0].name);
    expect(card("deathless").textContent).not.toContain("Defenders");
    await tap('[data-objective="masterful-mutants"]');
    expect(order()[0]).toBe(idOf("ex_sauron"));
    await tap('[aria-label^="Choose objective"]');
    expect(images("base")[0]).toBe(url("ex_jubilee"));
    await tap('[data-objective="base"]');
    expect(order()).toEqual(chosen);
  });

  it("gives authored objective covers priority and labels only the fights in a preview", async () => {
    const option = necro.guides[0];
    const {route} = startDraft(necro.source,option,[]);
    const previewRoute = vi.fn(() => route);
    const planner = {previewRoute,champions:[]};
    await render(<ObjectivePreview option={{...option,imageUrl:"/fixture/art.jpg"}} planner={planner}/>);
    expect(get("img").getAttribute("src")).toBe("/fixture/art.jpg");
    expect(previewRoute).not.toHaveBeenCalled();
    const first = {...route.encounters[0],imageUrl:null};
    previewRoute.mockReturnValue({...route,encounters:[first]});
    await act(async () => root!.render(<ObjectivePreview option={option} planner={planner}/>));
    expect(get('[role="img"]').getAttribute("aria-label")).toBe(first.name);
    expect(document.body.textContent).toContain("1 fight on this route");
    expect(document.querySelector("img,svg")).toBeNull();
    previewRoute.mockReturnValue({...route,encounters:[]});
    await act(async () => root!.render(<ObjectivePreview option={option} planner={planner}/>));
    expect(document.body.textContent).toBe("No recorded fights on this route");
    expect(document.querySelector("img,svg")).toBeNull();
  });

  it("changes objective without overwriting the first draft and explains blocked paths and short finishes", async () => {
    await render(<PlanScreen {...necro} location={{path:"2"}}/>);
    const original = order();
    await tap('[aria-label="Add one revive"]');
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="carinas-challengers"]');
    expect(order()).toHaveLength(7);
    expect(order()[0]).toBe(idOf("ex_jubilee"));
    expect(order().at(-1)).toBe(idOf("ex_sunspot"));
    expect(get('[data-from="27,26"][data-to="28,27"]').getAttribute("data-plan-state")).toBe("required");
    expect(get('[data-from="27,26"][data-to="26,27"]').getAttribute("data-plan-state")).toBe("locked");
    expect(new URL(location.href).searchParams.get("objective")).toBe("preset:carinas-challengers");
    const locked = order();
    await tap(marker("ex_titania"));
    expect(order()).toEqual(locked);
    expect(get('[role="alert"]').textContent).toMatch(/objective/i);
    expect(document.querySelector('[aria-label="Route choices"], [data-plan-expand], [data-plan-options], [data-plan-branch], [data-plan-group]')).toBeNull();
    await tap('[data-plan-edge="27,26>26,27"]');
    expect(order()).toEqual(locked);
    expect(get('[role="alert"]').textContent).toContain("requires a different branch");
    expect(document.querySelector("dialog")).toBeNull();
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="base"]');
    expect(order()).toEqual(original);
    expect(get('[aria-label="Remove one revive"]').hasAttribute("disabled")).toBe(false);
  });

  it("keeps the optional full-route suggestion outside the map after switching branches", async () => {
    await render(<PlanScreen {...necro} scopeKey="preset:ten-year-challenge"/>);
    const original = order();
    const suggestion = '[aria-label="Current route"] button';
    expect(get(suggestion).textContent).toContain("Titania → Guardian");
    expect(get(suggestion).hasAttribute("disabled")).toBe(true);
    await tap('[data-plan-edge="27,26>28,27"]');
    expect(order()[0]).not.toBe(original[0]);
    expect(get(suggestion).hasAttribute("disabled")).toBe(false);
    await tap(suggestion);
    expect(order()).toEqual(original);
    expect(document.querySelector("dialog,[data-plan-branch]")).toBeNull();
  });

  it("counts active seven-star challenge members, including synergies, and permits partial draft saves", async () => {
    const guide = necro.guides.find(g => g.scopeKey === "preset:deathless")!;
    const fighters = guide.requiredTeam!.members.map((entry,i) => ({
      ...champion, ...entry, id:10+i, tags:["Deathless"], tagRefs:[{id:14,name:"Deathless"}],
    }));
    const workspace = {...necro.workspace, champions:fighters};
    actions.saveExplorerRun.mockResolvedValue({ok:false,code:"conflict",error:"Run changed on another device."});
    await render(<PlanScreen {...necro} scopeKey={guide.scopeKey} workspace={workspace}/>);
    const team = () => get('[aria-label="Team on this route"]');
    expect(team().textContent).toContain("Required 7★ team · 0 / 5");
    await tap('[aria-label="Choose counter"]');
    await tap('[aria-label="Guillotine (Deathless), 7 stars, owned rank 4"]');
    await tap('[aria-label="Team on this route"] h2 + button');
    await tap('[aria-label="King Groot (Deathless), 7 stars, owned rank 4"]');
    expect(team().textContent).toContain("Required 7★ team · 2 / 5");
    await tap(marker("ex_sauron"));
    expect(team().textContent).toContain("Required 7★ team · 1 / 5");
    await tap("[data-plan-save]");
    expect(actions.saveExplorerRun).toHaveBeenCalledWith(expect.objectContaining({
      synergyChampionIds:[11], synergyStars:{"11":7}, scopeKey:"preset:deathless",
    }));
    expect(get('[role="alert"]').textContent).toContain("Run changed on another device");
    await tap('[aria-label="Remove King Groot (Deathless) from synergies"]');
    expect(team().textContent).toContain("Required 7★ team · 0 / 5");
  });

  it("saves two independent runs for the same map and keeps assigned fights on the first", async () => {
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => ({
      ok:true, run:record(input,"id-"+actions.saveExplorerRun.mock.calls.length),
    }));
    await render(<PlanScreen {...necro} location={{path:"2"}}/>);
    await tap('[aria-label="Choose counter"]');
    await tap('[aria-label="Owned fighter, 7 stars, owned rank 4"]');
    await tap("[data-plan-save]");
    expect(new URL(location.href).searchParams.get("run")).toBe("id-1");
    await tap('[aria-label="New run"]');
    expect(new URL(location.href).searchParams.has("run")).toBe(false);
    await tap(marker("ex_jubilee"));
    await tap("[data-plan-save]");
    const [one,two] = actions.saveExplorerRun.mock.calls.map(([args]) => args);
    expect(one.id).toBeUndefined();
    expect(two.id).toBeUndefined();
    expect(one.createKey).toMatch(/^[a-f0-9-]{36}$/i);
    expect(two.createKey).not.toBe(one.createKey);
    expect(one.title).not.toBe(two.title);
    expect(one.choices["27,26"]).not.toBe(two.choices["27,26"]);
    expect(one.selections[idOf("ex_titania")].counter.championId).toBe(1);
    expect(two.selections).toEqual({});
    await tap('[title="Edit run name"]');
    expect(get('dialog a[href$="run=id-1"]').textContent).toContain(one.title);
    expect(get('dialog a[href$="run=id-2"]').textContent).toContain(two.title);
  });

  it("lets a shared viewer inspect another branch while the owner's walk remains read only", async () => {
    const {source,guides} = necro;
    const draft = startDraft(source,guides[0],[],{path:"2"});
    const run = record({...progressOf(draft), title:"Run shared", ref:source.ref, sourceVersion:source.version,
      scopeKey:"base", profileId:"test"},"shared");
    const workspace = {...necro.workspace, run, profileId:null, signedIn:false, readOnly:true, champions:[]};
    await render(<PlanScreen {...necro} guides={[guides[0]]} workspace={workspace} location={{share:"opaque"}}/>);
    const before = order();
    await tap(marker("ex_jubilee"));
    expect(order()).toEqual(before);
    expect(document.querySelector("[data-plan-save],[aria-label='Choose counter'],[data-plan-edge]")).toBeNull();
    expect(document.body.textContent).toContain("Read only");
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
    expect(actions.setExplorerRunShared).not.toHaveBeenCalled();
  });

  it("keeps an imported continuation and the owner revision when duplicating a short objective into a fresh row", async () => {
    const guide = necro.guides.find(g => g.scopeKey === "preset:carinas-challengers")!;
    const data = startDraft(necro.source,guide,[]);
    const hidden = necro.source.encounters.find(f => f.boss && f.id !== guide.rules.endEncounterId)!;
    const run = record({
      ...progressOf(data), profileId:"profile", ref:necro.source.ref, title:"Imported",
      scopeKey:guide.scopeKey, sourceVersion:necro.source.version, inactiveChoices:{"30,23":"30,22"},
      synergyChampionIds:[2], selections:{[hidden.id]:{counter:{championId:1,stars:null},prefight:null,revivesUsed:3}},
    },"private-source");
    run.revision = 8;
    run.shareToken = "existing-private-token";
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => ({ok:true,run:record(input,"fresh")}));
    await render(<PlanScreen {...necro} workspace={{...necro.workspace,run,runs:[run]}} scopeKey={guide.scopeKey}/>);
    expect(order()).not.toContain(hidden.id);
    await tap('[title="Edit run name"]');
    const duplicate = [...document.querySelectorAll("dialog button")].find(b => b.textContent === "Duplicate")!;
    await act(async () => { (duplicate as HTMLButtonElement).click(); });
    expect(document.querySelector('[aria-label="Share this run"]')).toBeNull();
    await tap("[data-plan-save]");
    const sent = actions.saveExplorerRun.mock.calls[0][0];
    expect(sent).toMatchObject({
      copyOf:{id:"private-source",revision:8}, selections:run.selections,
      inactiveChoices:run.inactiveChoices, synergyChampionIds:[2],
    });
    expect(sent).not.toHaveProperty("id");
    expect(sent.createKey).toMatch(/^[a-f0-9-]{36}$/i);
    expect(sent).not.toHaveProperty("shareToken");
    expect(new URL(location.href).searchParams.get("run")).toBe("fresh");
    expect(location.href).not.toContain("private-source");
    await tap('[aria-label="Add one revive"]');
    await tap("[data-plan-save]");
    expect(actions.saveExplorerRun.mock.calls[1][0]).toMatchObject({id:"fresh",revision:1});
    expect(actions.saveExplorerRun.mock.calls[1][0]).not.toHaveProperty("copyOf");
    expect(actions.saveExplorerRun.mock.calls[1][0]).not.toHaveProperty("createKey");
  });

  it("allows same-copy pre-fights only for explicit unlimited swaps and rejects reuse across active fights", async () => {
    const props = await fixture("a05_ch01_q01");
    const source = {...props.source,teamLimit:null};
    const guide = {...basePlanGuide(source),unlimitedSwaps:true};
    await render(<PlanScreen {...props} source={source} guides={[guide]}/>);
    await tap('[aria-label="Choose counter"]');
    await tap('[aria-label="Owned fighter, 7 stars, owned rank 4"]');
    await tap('[aria-label="Add pre-fight"]');
    expect(get('dialog').textContent).toContain("must match the selected counter");
    await tap('[aria-label="Owned fighter, 7 stars, owned rank 4"]');
    await tap('[aria-label="Next fight"]');
    await tap('[aria-label="Choose counter"]');
    const used = get('[aria-label^="Owned fighter, 7 stars"]');
    expect(used.getAttribute("aria-disabled")).toBe("true");
    expect(used.getAttribute("aria-label")).toContain("already used");
    await tap('[aria-label="Owned fighter, 6 stars, hypothetical"]');
    await tap('[aria-label="Previous fight"]');
    await tap('[aria-label="Remove counter"]');
    expect(get('[aria-label="Add pre-fight"]')).toBeTruthy();
  });

  it("does not grant unlimited swaps when a native team cap is unknown", async () => {
    const props = await fixture("a05_ch01_q01");
    const source = {...props.source,teamLimit:null,simultaneousTeamLimit:1,swapCoverage:"uncaptured" as const};
    await render(<PlanScreen {...props} source={source} guides={[basePlanGuide(source)]}/>);
    expect(get('[aria-label="Team on this route"]').textContent).toContain("1 at a time");
    await tap('[aria-label="Choose counter"]');
    await tap('[aria-label="Owned fighter, 7 stars, owned rank 4"]');
    await tap('[aria-label="Add pre-fight"]');
    expect(get('dialog').textContent).toContain("Use different champions");
    expect(document.querySelector('dialog [aria-label^="Owned fighter, 7 stars"]')).toBeNull();
  });

  it("keeps both guest objectives editable when session storage rejects the handoff", async () => {
    const workspace = {...necro.workspace,profileId:null,signedIn:false,champions:[manual]};
    const write = vi.spyOn(Storage.prototype,"setItem").mockImplementation(() => { throw new Error("Quota exceeded"); });
    await render(<PlanScreen {...necro} workspace={workspace} location={{path:"2"}}/>);
    await tap('[aria-label="Add one revive"]');
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="carinas-challengers"]');
    await tap('[aria-label="Add one revive"]');
    await tap('[aria-label="Add one revive"]');
    const url = window.location.href;
    await tap("[data-plan-save]");
    expect(write).toHaveBeenCalledOnce();
    expect(window.location.href).toBe(url);
    expect(get('[role="alert"]').textContent).toContain("Your edits are still here");
    expect(get('[data-focused-fight]').textContent).toContain("Revives2");
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="base"]');
    expect(get('[data-focused-fight]').textContent).toContain("Revives1");
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
  });

  it("keeps a second objective draft and the masked sharing dialog when the first run's revision changes", async () => {
    const {source,guides} = necro;
    const initial = startDraft(source,guides[0],[],{path:"2"});
    let active = record({...progressOf(initial), title:"My version", ref:source.ref, sourceVersion:source.version,
      scopeKey:"base", profileId:"profile"},"owner");
    const view = () => <PlanScreen {...necro} workspace={{...necro.workspace,run:active,runs:[active]}}
      location={{run:active.id}}/>;
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => {
      active = {...record(input,"owner"),revision:2};
      return {ok:true,run:active};
    });
    actions.setExplorerRunShared.mockImplementation(async ({shared}:{shared:boolean}) => {
      active = {...active,revision:active.revision+1,shareToken:shared ? "private-token" : null};
      return {ok:true,run:active};
    });
    await render(view());
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="carinas-challengers"]');
    await tap('[aria-label="Add one revive"]');
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="base"]');
    await tap('[aria-label="Add one revive"]');
    await tap("[data-plan-save]");
    await act(async () => root!.render(view()));
    await tap('[aria-label="Share this run"]');
    await tap('dialog button:not([aria-label])');
    await act(async () => root!.render(view()));
    expect(actions.setExplorerRunShared).toHaveBeenLastCalledWith({id:"owner",revision:2,shared:true});
    const link = new URL((get("dialog input.ph-no-capture") as HTMLInputElement).value);
    expect(link.searchParams.get("share")).toBe("private-token");
    expect(link.searchParams.get("run")).toBeNull();
    expect(document.body.textContent).not.toContain("private-token");
    const revoke = [...document.querySelectorAll("dialog button")].find(b => b.textContent === "Stop sharing")!;
    await act(async () => { (revoke as HTMLButtonElement).click(); });
    expect(actions.setExplorerRunShared).toHaveBeenLastCalledWith({id:"owner",revision:3,shared:false});
    expect(document.querySelector("dialog input")).toBeNull();
    await tap('[aria-label="Close dialog"]');
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="carinas-challengers"]');
    expect(get("[data-focused-fight]").textContent).toContain("Revives1");
    expect(order()).toHaveLength(7);
  });

  it("reuses a lost first-save key across objective switches, but gives an intentional duplicate a fresh key", async () => {
    actions.saveExplorerRun.mockRejectedValueOnce(new Error("Lost response"))
      .mockImplementation(async (input:SaveRunInput) => ({ok:true,run:record(input,"existing")}));
    await render(<PlanScreen {...necro} location={{path:"2"}}/>);
    await tap('[aria-label="Add one revive"]');
    await tap("[data-plan-save]");
    const sent = actions.saveExplorerRun.mock.calls[0][0];
    expect(sent.createKey).toMatch(/^[a-f0-9-]{36}$/i);
    expect(document.body.innerHTML).not.toContain(sent.createKey);
    expect(location.href).not.toContain(sent.createKey);
    expect(get('[role="alert"] a').getAttribute("href")).toBe("/planning/quests");
    expect(get("[data-plan-save]").textContent).toBe("Retry save");
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="carinas-challengers"]');
    await tap('[aria-label^="Choose objective"]');
    await tap('[data-objective="base"]');
    await tap("[data-plan-save]");
    expect(actions.saveExplorerRun.mock.calls[1][0]).toEqual(sent);
    expect(new URL(location.href).searchParams.get("run")).toBe("existing");
    await tap('[title="Edit run name"]');
    const duplicate = [...document.querySelectorAll("dialog button")].find(b => b.textContent === "Duplicate")!;
    await act(async () => { (duplicate as HTMLButtonElement).click(); });
    await tap("[data-plan-save]");
    const last = actions.saveExplorerRun.mock.calls[2][0];
    expect(last.createKey).toMatch(/^[a-f0-9-]{36}$/i);
    expect(last.createKey).not.toBe(sent.createKey);
    expect(last.copyOf).toEqual({id:"existing",revision:1});
  });

  it("revokes a shared link before saving a private rename and picks, then uses the advanced revision", async () => {
    const props = await fixture("a05_ch01_q01");
    const initial = startDraft(props.source,props.guides[0],[]);
    const saved = record({...progressOf(initial), title:"Previously shared", ref:props.source.ref,
      sourceVersion:props.source.version, scopeKey:"base", profileId:"profile"},"mine");
    saved.shareToken = "prior-token";
    saved.revision = 8;
    actions.setExplorerRunShared.mockResolvedValue({ok:true,run:{...saved,shareToken:null,revision:9}});
    actions.saveExplorerRun.mockImplementation(async (input:SaveRunInput) => ({
      ok:true,run:{...record(input,"mine"),revision:10},
    }));
    await render(<PlanScreen {...props} workspace={{...props.workspace,run:saved,runs:[saved]}} location={{run:saved.id}}/>);
    await tap('[aria-label="Choose counter"]');
    await tap('[aria-label="Owned fighter, 7 stars, owned rank 4"]');
    await tap('[title="Edit run name"]');
    const input = get("dialog input");
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(input,"Private changes");
      input.dispatchEvent(new Event("input",{bubbles:true}));
    });
    await tap('dialog button:not([aria-label])');
    expect(document.body.textContent).toContain("Saving updates the existing link");
    await tap('[aria-label="Share this run"]');
    expect(get("dialog").textContent).toContain("last save");
    const revoke = [...document.querySelectorAll("dialog button")].find(b => b.textContent === "Stop sharing")!;
    await act(async () => { (revoke as HTMLButtonElement).click(); });
    expect(actions.setExplorerRunShared).toHaveBeenCalledWith({id:"mine",revision:8,shared:false});
    expect(actions.saveExplorerRun).not.toHaveBeenCalled();
    expect(get("dialog button:not([aria-label])").hasAttribute("disabled")).toBe(true);
    await tap('[aria-label="Close dialog"]');
    expect(get('[title="Edit run name"]').textContent).toContain("Private changes");
    expect(get('[aria-label="Share this run"]').hasAttribute("disabled")).toBe(true);
    expect(get("[data-focused-fight]").textContent).toContain("Owned fighter");
    await tap("[data-plan-save]");
    expect(actions.saveExplorerRun).toHaveBeenCalledWith(expect.objectContaining({
      id:"mine",revision:9,title:"Private changes",selections:expect.objectContaining({
        [initial.focus!]:expect.objectContaining({counter:{championId:1,stars:7}}),
      }),
    }));
  });
});
