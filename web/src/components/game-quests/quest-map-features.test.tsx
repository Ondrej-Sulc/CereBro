// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { QuestMapFeatureLocation } from "@/lib/game-quests/map-features";
import type { QuestRewardView } from "@/lib/game-quests/presentation";
import { QuestMapFeatureDetails, QuestMapFeatureMarker } from "./quest-map-features";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root | undefined;
function mockArtwork(cache: "loaded" | "broken" | "cold") {
  const requests:Artwork[] = [];
  class Artwork {
    complete = cache !== "cold";
    naturalWidth = cache === "loaded" ? 38 : 0;
    url = "";
    onload?: () => void;
    onerror?: () => void;
    set src(url:string) { this.url = url; requests.push(this); }
  }
  vi.stubGlobal("Image",Artwork);
  return requests;
}
beforeEach(() => { mockArtwork("loaded"); });
afterEach(async () => {
  if (root) await act(async () => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});
async function render(element: ReactNode, svg = true) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(svg ? <svg>{element}</svg> : element));
  return host;
}
const gateLocation = (): QuestMapFeatureLocation => ({
  coordinate: [7, 12],
  gates: [{ id: "internal-gate", coordinate: [7, 12], pathIndices: [0, 2], label: "Skill gate", kind: "class", requirements: ["2 Skill champions"], resolved: true }],
  pickups: [],
});
const reward = (overrides: Partial<QuestRewardView> = {}): QuestRewardView => ({
  key: "internal-reward", scope: "pathRewards", token: "internal-item", sourceType: "inv", name: "Revive", quantity: 7,
  amount: "×7", type: "item", imageUrl: "/exact-revive.webp", href: null, ...overrides,
});
const pickupLocation = (rows: QuestRewardView[] = [reward()]): QuestMapFeatureLocation => ({
  coordinate: [7, 12], gates: [],
  pickups: [{ id: "internal-pickup", coordinate: [7, 12], pathIndices: [0, 2, 4], rewards: rows }],
});

it("shows gate requirements as full hashtag labels with explicit exclusions", async () => {
  const location = gateLocation();
  location.gates[0] = { ...location.gates[0], kind: "tags", label: "At least 3 champions: Hero and Flying and not Defensive: Guard",
    requirements: ["At least 3 champions: Hero and Flying and not Defensive: Guard"],
    visual: { kind: "tags", images: [], countLabel: "≥3", caption: "#Hero and #Flying and not #Defensive: Guard",
      tagGroups: [[{ label: "Hero", negated: false }, { label: "Flying", negated: false }, { label: "Defensive: Guard", negated: true }]] } };
  const host = await render(<QuestMapFeatureDetails location={location}/>, false);
  const section = host.querySelector('[aria-label="Gate requirements"]')!;
  expect([...section.querySelectorAll('[data-gate-tag]')].map(tag => tag.textContent)).toEqual(["#Hero", "#Flying", "not #Defensive: Guard"]);
  expect(section.textContent).toContain("Champions required");
  expect(section.textContent).toContain("≥3");
  expect(section.textContent).not.toContain("…");
});

it("separates alternative tag groups without flattening their AND requirements", async () => {
  const location = gateLocation();
  location.gates[0] = { ...location.gates[0], kind: "tags", visual: { kind: "tags", images: [], caption: "(#Mystic and #X-Magica) or (#Mystic and #Provocateur)",
    tagGroups: [[{ label: "Mystic", negated: false }, { label: "X-Magica", negated: false }], [{ label: "Mystic", negated: false }, { label: "Provocateur", negated: false }]] } };
  const host = await render(<QuestMapFeatureDetails location={location}/>, false);
  const groups = [...host.querySelectorAll('[data-gate-tag-group]')];
  expect(groups.map(group => [...group.querySelectorAll('[data-gate-tag]')].map(tag => tag.textContent))).toEqual([["#Mystic", "#X-Magica"], ["#Mystic", "#Provocateur"]]);
  expect(host.querySelector('[data-gate-tag-or]')?.textContent).toBe("or");
});

it("links a tag gate to matching catalog champions and the roster with its exact AND tags", async () => {
  const location = gateLocation();
  location.gates[0] = { ...location.gates[0], kind: "tags", visual: { kind: "tags", images: [], caption: "#Hero and #Stark Tech",
    tagGroups: [[{ label: "Hero", negated: false }, { label: "Stark Tech", negated: false }]],
    filterGroups: [[{ kind: "tag", value: "Hero", negated: false }, { kind: "tag", value: "Stark Tech", negated: false }]] } };
  const host = await render(<QuestMapFeatureDetails location={location}/>, false);
  const links = [...host.querySelectorAll<HTMLAnchorElement>('a')];
  expect(links.map(link => link.textContent)).toEqual(["Matching champions", "My roster"]);
  for (const link of links) {
    const url = new URL(link.href);
    expect(JSON.parse(url.searchParams.get('tags')!)).toEqual(["Hero", "Stark Tech"]);
    expect(url.searchParams.get('tagLogic')).toBe('AND');
  }
  expect(new URL(links[0].href).pathname).toBe('/champions');
  expect(new URL(links[1].href).pathname).toBe('/profile/roster');
  expect(new URL(links[1].href).searchParams.get('unowned')).toBe('true');
});

it("makes a visible gate selectable by pointer and keyboard using its human name", async () => {
  const onChoose = vi.fn();
  const host = await render(<QuestMapFeatureMarker location={gateLocation()} x={100} y={120} selected active onChoose={onChoose}/>);
  const marker = host.querySelector<SVGGElement>('[role="button"]')!;
  expect(marker).not.toBeNull();
  expect(marker.getAttribute("tabindex")).toBe("0");
  expect(marker.getAttribute("aria-pressed")).toBe("true");
  expect(marker.getAttribute("aria-label")).toContain("Skill gate");
  expect(marker.querySelector("title")?.textContent).toContain("Skill gate");
  expect(marker.querySelector("path")?.getAttribute("d")).toBeTruthy();
  expect(marker.querySelector('image')).toBeNull();
  expect(host.textContent).not.toMatch(/internal-gate|7,12|unlocked|eligible|collected/i);
  await act(async () => {
    marker.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    marker.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    marker.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    marker.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }));
  });
  expect(onChoose).toHaveBeenCalledTimes(3);
});

it("hydrates all four Gold markers after a cached failure without relying on an SVG error event",async () => {
  const requests = mockArtwork("broken");
  const gold = reward({name:"Gold",quantity:90000,amount:"×90,000",imageUrl:"/cached-broken.webp"});
  const scene = <svg>{[1,2,3,4].map(index => <QuestMapFeatureMarker key={index} location={pickupLocation([gold])}
    x={index*50} y={120} selected={false} active onChoose={vi.fn()}/>)}</svg>;
  const host = document.createElement("div");
  host.innerHTML = renderToString(scene);
  document.body.append(host);
  expect(requests).toHaveLength(0);
  expect(host.querySelectorAll("[data-pickup-fallback]")).toHaveLength(4);
  expect(host.querySelector("image")).toBeNull();
  const onRecoverableError = vi.fn();
  await act(async () => { root = hydrateRoot(host,scene,{onRecoverableError}); });
  expect(onRecoverableError).not.toHaveBeenCalled();
  expect(requests.map(request => request.url)).toEqual(["/cached-broken.webp"]);
  expect(host.querySelectorAll("[data-pickup-fallback]")).toHaveLength(4);
  expect(host.querySelector("image")).toBeNull();
  expect(host.querySelectorAll('[aria-label*="Gold"][aria-label*="90,000"]')).toHaveLength(4);
});

it("keeps a single visible fallback through a cold failure and allows a subsequent successful load",async () => {
  const requests = mockArtwork("cold");
  const gold = reward({name:"Gold",quantity:90000,amount:"×90,000",imageUrl:"/cold-gold.png"});
  const marker = (id:number) => <QuestMapFeatureMarker key={id} location={pickupLocation([gold])}
    x={100} y={120} selected={false} active onChoose={vi.fn()}/>;
  const host = await render(marker(0));
  expect(host.querySelectorAll("[data-pickup-fallback]")).toHaveLength(1);
  await act(async () => {requests[0].onerror!();});
  expect(host.querySelectorAll("[data-pickup-fallback]")).toHaveLength(1);
  expect(host.querySelector("image")).toBeNull();
  await act(async () => {root!.render(<svg>{marker(1)}</svg>);});
  expect(requests).toHaveLength(2);
  expect(host.querySelectorAll("[data-pickup-fallback]")).toHaveLength(1);
  await act(async () => {requests[1].naturalWidth = 38; requests[1].onload!();});
  expect(host.querySelector("[data-pickup-fallback]")).toBeNull();
  expect(host.querySelectorAll("image")).toHaveLength(1);
  expect(host.querySelector("image")?.getAttribute("href")).toBe("/cold-gold.png");
  expect(host.querySelector("[data-pickup-amount]")?.textContent).toContain("90,000");
});

it("restores the gem if the SVG itself fails after a successful warm-cache check",async () => {
  const gold = reward({name:"Gold",quantity:90000,amount:"×90,000",imageUrl:"/offline-gold.png"});
  const host = await render(<QuestMapFeatureMarker location={pickupLocation([gold])} x={100} y={120}
    selected={false} active onChoose={vi.fn()}/>);
  const photo = host.querySelector("image")!;
  await act(async () => {photo.dispatchEvent(new Event("error"));});
  expect(host.querySelector("image")).toBeNull();
  expect(host.querySelector("[data-pickup-fallback]")).not.toBeNull();
  expect(host.querySelector("[data-pickup-amount]")?.textContent).toContain("90,000");
  expect(host.querySelector("[aria-label]")?.getAttribute("aria-label")).toContain("Gold");
});

it("shows recorded pickup artwork and its own amount without multiplying shared routes", async () => {
  const host = await render(<QuestMapFeatureMarker location={pickupLocation()} x={100} y={120} selected={false} active onChoose={vi.fn()}/>);
  const marker = host.querySelector('[role="button"]')!;
  expect(marker.getAttribute("aria-label")).toContain("Revive");
  expect(marker.getAttribute("aria-label")).toContain("×7");
  expect(marker.querySelector("image")?.getAttribute("href")).toBe("/exact-revive.webp");
  expect(marker.querySelector("text")?.textContent).toBe("×7");
  expect(host.textContent).not.toMatch(/×21|internal-pickup|internal-item|internal-reward|7,12/);
  await act(async () => root!.render(<svg><QuestMapFeatureMarker location={pickupLocation([reward({ quantity: 0, amount: "5–10" })])} x={100} y={120} selected={false} active onChoose={vi.fn()}/></svg>));
  expect(host.querySelector("text")?.textContent).toBe("5–10");
  expect(host.querySelector('[role="button"]')?.getAttribute("aria-label")).toContain("5–10");
});

it("keeps compact encounter badges decorative with one parent selection target", async () => {
  const onChoose = vi.fn(), parentChoose = vi.fn();
  const location = { ...gateLocation(), pickups: pickupLocation().pickups };
  const host = await render(<g role="button" tabIndex={0} aria-label="Boss, Skill gate and Revive pickup" onClick={parentChoose}>
    <circle cx="100" cy="120" r="33"/>
    <QuestMapFeatureMarker location={location} x={100} y={120} selected={false} active onChoose={onChoose} compact/>
  </g>);
  const badge = host.querySelector<SVGGElement>('[data-map-feature]')!;
  expect(host.querySelectorAll('[role="button"]')).toHaveLength(1);
  expect(host.querySelectorAll('[tabindex]')).toHaveLength(1);
  expect(badge.getAttribute("aria-hidden")).toBe("true");
  expect(badge.getAttribute("pointer-events")).toBe("none");
  expect(badge.querySelector("image")?.getAttribute("href")).toBe("/exact-revive.webp");
  expect(badge.querySelector("[data-pickup-amount] text")?.textContent).toBe("×7");
  await act(async () => {
    badge.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    badge.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  expect(onChoose).not.toHaveBeenCalled();
  expect(parentChoose).toHaveBeenCalledOnce();
});

it("shows recorded gate requirements and keeps colocated pickup placements separate", async () => {
  const location: QuestMapFeatureLocation = {
    ...gateLocation(),
    gates: [...gateLocation().gates, { ...gateLocation().gates[0], id: "unresolved-gate", label: "Gate", requirements: [], resolved: false }],
    pickups: [...pickupLocation().pickups, { ...pickupLocation().pickups[0], id: "second-pickup", rewards: [reward({ key: "second-reward", quantity: 2, amount: "×2" })] }],
  };
  const host = await render(<QuestMapFeatureDetails location={location}/>, false);
  expect(host.textContent).toContain("Gate requirements");
  expect(host.textContent).toContain("Skill gate");
  expect(host.textContent).toContain("2 Skill champions");
  expect(host.textContent).toContain("Requirements not specified in the recorded definition.");
  expect(host.textContent).toContain("Path pickups");
  const rewardTiles = [...host.querySelectorAll('[data-quest-reward]')];
  expect(rewardTiles).toHaveLength(2);
  expect(rewardTiles[0].querySelector("button")?.getAttribute("aria-label")).toContain("Revive · ×7");
  expect(rewardTiles[1].querySelector("button")?.getAttribute("aria-label")).toContain("Revive · ×2");
  expect(rewardTiles.every(tile => tile.querySelector("[data-reward-name]")?.textContent === "Revive")).toBe(true);
  expect(host.textContent).not.toMatch(/×9|×21|internal-|unresolved-gate|second-pickup|eligible|unlocked|collected|owned/i);
});

it("uses a neutral public gate label when its recorded definition is unresolved", async () => {
  const location = gateLocation();
  location.gates[0] = { ...location.gates[0], label: "internal_barrier_token", resolved: false, requirements: [] };
  const host = await render(<>
    <svg><QuestMapFeatureMarker location={location} x={100} y={120} selected={false} active onChoose={vi.fn()}/></svg>
    <QuestMapFeatureDetails location={location}/>
  </>, false);
  expect(host.querySelector('[role="button"]')?.getAttribute("aria-label")).toBe("Gate");
  expect(host.textContent).not.toContain("internal_barrier_token");
  expect(host.textContent).toContain("Requirements not specified in the recorded definition.");
});

it("shows selectable chest artwork and its location without inventing reward contents", async () => {
  const location: QuestMapFeatureLocation = { ...gateLocation(), gates: [],
    chests: [{ id: "native-chest", coordinate: [7,12], pathIndices: [0,2], imageUrl: "/exact-chest.webp" }] };
  const choose=vi.fn();
  const host=await render(<><svg><QuestMapFeatureMarker location={location} x={100} y={120} selected active onChoose={choose}/></svg><QuestMapFeatureDetails location={location}/></>,false);
  const marker=host.querySelector('[role="button"]')!;
  expect(marker.getAttribute("aria-label")).toBe("Chest");
  expect(marker.querySelector("image")?.getAttribute("href")).toBe("/exact-chest.webp");
  expect(marker.querySelector("text")).toBeNull();
  expect(host.textContent).toContain("Contents not specified.");
  expect(host.textContent).toContain("Route 1");expect(host.textContent).toContain("Route 3");
  expect(host.textContent).not.toMatch(/native-chest|gold|guaranteed|collected|×1|7,12/i);
  await act(async()=>marker.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true})));
  expect(choose).toHaveBeenCalledOnce();
});
