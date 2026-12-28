// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadQuestMap } from "../../../../src/data/game-quests";
import { QuestMapExplorer } from "./quest-map-explorer";
import { ChampionQuestEncounterLink } from "./champion-quest-encounter-link";
import { QuestRewards } from "./quest-rewards";
import { QuestApplicationDetails } from "./quest-application-details";
import { projectQuestPortraits } from "@/lib/game-quests/presentation";
import { QuestMapExplorerFlightV1 } from "./quest-map-explorer-flight";
import { packQuestMap } from "@/lib/game-quests/pack-quest-map";
import { unpackQuestMap } from "@/lib/game-quests/map-transport";
vi.mock("next/link", () => ({ default: ({ href, children, prefetch, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: boolean }) => { void prefetch; return <a href={href} {...props}>{children}</a>; } }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
HTMLElement.prototype.scrollBy = vi.fn();
HTMLElement.prototype.scrollTo = vi.fn();
let root: Root | undefined;
afterEach(async () => { if (root) await act(async () => root?.unmount()); document.body.innerHTML = ""; });
async function render(element: React.ReactNode) {
  const host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root!.render(element));
  return host;
}
describe("quest map controls", () => {
  it("keeps the path filter beside map controls, including when a 7.1.1 route is selected", async () => {
    const map = (await loadQuestMap("a07_ch01_q01"))!;
    const host = await render(<QuestMapExplorer map={map}/>);
    const tools = host.querySelector('[role="group"][aria-label="Map controls"]')!;
    const route = host.querySelector<HTMLSelectElement>('[aria-label="Recorded routes"]')!;
    expect(tools?.contains(route)).toBe(true);
    expect(tools.querySelectorAll("button")).toHaveLength(4);
    const canvas = host.querySelector('[aria-label="Scrollable quest map"]')!.parentElement!;
    expect(tools.parentElement).toBe(canvas.parentElement);
    expect(canvas.contains(tools)).toBe(false);
    expect(route.options).toHaveLength(map.paths.length + 1);
    const last = map.paths.at(-1)!;
    await act(async () => {
      route.value = String(last.index);
      route.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(route.selectedOptions[0].textContent).toContain(`Route ${last.index + 1}`);
    const destination = host.querySelector('a[data-plan-entry]')!.getAttribute("href")!;
    expect(new URL(destination, window.location.href).searchParams.get("path")).toBe(String(last.index));
  });

  it.each(["p01_ch01_q01", "epilogue_ch01_q01", "me_crucible_ch01_q01"])("passes through small or unique maps unchanged (%s)", async id => {
    const map = (await loadQuestMap(id))!;
    const payload = packQuestMap(map);
    expect(payload).toBe(map);
    expect(unpackQuestMap(payload)).toBe(map);
  });

  it.each(["a05_ch01_q01", "epilogue_ch01_q01"])("renders the same explorer for raw and transported %s", async id => {
    const map = (await loadQuestMap(id))!;
    const before = JSON.stringify(map);
    const expected = renderToStaticMarkup(<QuestMapExplorer map={map} />);
    const payload = packQuestMap(map);
    expect(renderToStaticMarkup(<QuestMapExplorerFlightV1 map={payload} />)).toBe(expected);
    expect(JSON.stringify(map)).toBe(before);
  });

  it("keeps distinct parameters, targets and links for occurrences of the same effect at the same source", async () => {
    const map = (await loadQuestMap("realm3"))!;
    const [first, ...tiles] = map.tiles;
    const [base] = first.applications;
    const applications = [
      ...first.applications,
      { ...base, id: "parameters", parameters: { ...base.parameters, extra: undefined } },
      { ...base, id: "links", definitionHref: null },
      { ...base, id: "targets", linkedTargets: [tiles[0].coordinate] },
    ];
    const fixture = { ...map, tiles: [{ ...first, applications }, ...tiles] };
    const payload = packQuestMap(fixture);
    if (!("applicationBodies" in payload)) throw new Error("Expected a packed map");
    expect(unpackQuestMap(payload).tiles[0].applications).toStrictEqual(applications);
    expect(() => unpackQuestMap({ ...payload, applicationBodies: [] })).toThrow("Missing quest application body");
  });

  it("preserves Realm's exact modifier IDs and links when sharing thousands of application bodies", async () => {
    const map = (await loadQuestMap("realm3"))!;
    const payload = packQuestMap(map);
    expect("applicationBodies" in payload && payload.applicationBodies.length).toBe(7);
    expect(unpackQuestMap(payload)).toStrictEqual(map);

    const tile = map.tiles.find(t => t.coordinate.join(",") === "20,0")!;
    const application = tile.applications.find(a => a.definitionHref)!;
    const host = await render(<QuestMapExplorerFlightV1 map={payload} initialPath="2" initialNode="20,0" initialApplication={application.id} />);
    const highlighted = host.querySelector<HTMLDetailsElement>("[data-highlighted]")!;
    expect(highlighted.open).toBe(true);
    expect(highlighted.id).toBe(`application-${application.id}`);
    expect(highlighted.querySelector("a")?.getAttribute("href")).toBe(application.definitionHref);
    expect(host.querySelector('a[aria-label="Link to this location"]')?.getAttribute("href")).toBe("/quests/realm3?path=2&node=20%2C0");
  }, 15000);

  it("links an exact DB-bound NPC from its recorded map location without changing placement or classification", async () => {
    const map = (await loadQuestMap("me_pain2024_fin_ques2"))!, encounter = map.encounters.find(encounter => encounter.gameId === "ares")!, before = JSON.stringify(map);
    const portraits = projectQuestPortraits(map, [{ id: 809, gameId: "ares", name: "Ares", slug: "ares", class: "SKILL", images: { p_128: "/test/ares.png" } }]);
    const host = await render(<QuestMapExplorer map={map} portraits={portraits} initialNode={encounter.coordinate.join(",")} />);
    const inspector = host.querySelector('section[aria-labelledby="coordinate-heading"]')!;
    expect(inspector.querySelector('a[href="/champions/ares"]')).not.toBeNull();
    expect(inspector.textContent).toContain("NPC / legacy defender");
    expect(host.querySelector('[data-map-portrait="ares"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-map-encounter]')).toHaveLength(map.encounters.length);
    expect(JSON.stringify(map)).toBe(before);
  });
  it('labels a recorded boss separately from an empty quest finish',async()=>{
    const map=(await loadQuestMap('a09_ch03_q02'))!;
    const host=await render(<QuestMapExplorer map={map} initialNode="40,10"/>);
    const inspector=()=>host.querySelector('section[aria-labelledby="coordinate-heading"]')!;
    expect([...inspector().querySelectorAll('p')].some(p=>p.textContent==='Quest finish')).toBe(true);
    expect([...inspector().querySelectorAll('p')].some(p=>p.textContent==='Final boss')).toBe(false);
    await act(async()=>host.querySelector('[data-map-encounter][data-coordinate="37,7"]')!.dispatchEvent(new MouseEvent('click',{bubbles:true})));
    expect([...inspector().querySelectorAll('p')].some(p=>p.textContent==='Boss')).toBe(true);
  });
  it('starts with all paths and treats route highlighting as optional shareable state', async () => {
    const map=(await loadQuestMap('a05_ch01_q01'))!;
    const before=JSON.stringify(map);
    window.history.replaceState(null,'','/quests/a05_ch01_q01');
    const host=await render(<QuestMapExplorer map={map}/>);
    const route=host.querySelector<HTMLSelectElement>('[aria-label="Recorded routes"]')!;
    expect(route.value).toBe('');
    expect(host.querySelectorAll('[data-route-pulse]')).toHaveLength(host.querySelectorAll('[data-route-edge]').length);
    expect(host.querySelector('ol')).toBeNull();
    expect(host.textContent).not.toContain('All placed opponents');
    expect(host.querySelector('a[aria-label="Link to this location"]')?.getAttribute('href')).not.toContain('path=');
    await act(async()=>{route.value='2';route.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(new URL(window.location.href).searchParams.get('path')).toBe('2');
    expect(host.querySelectorAll('[data-route-pulse]').length).toBeGreaterThan(0);
    const explicit=window.location.href;
    await act(async()=>{route.value='';route.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(new URL(window.location.href).searchParams.has('path')).toBe(false);
    expect(host.querySelectorAll('[data-route-pulse]')).toHaveLength(host.querySelectorAll('[data-route-edge]').length);
    await act(async()=>{window.history.replaceState(null,'',explicit);window.dispatchEvent(new PopStateEvent('popstate'));});
    expect(route.value).toBe('2');
    expect(JSON.stringify(map)).toBe(before);
  });

  it('keeps location selection on the map without a Connected points section in the inspector', async()=>{
    const map=(await loadQuestMap('me_crucible_ch01_q01'))!;
    const tile=map.tiles.find(t=>t.coordinate.join(',')==='27,18')!;
    const host=await render(<QuestMapExplorer map={map} initialNode="27,18"/>);
    const inspector=host.querySelector('section[aria-labelledby="coordinate-heading"]')!;
    expect(inspector.querySelector('[data-map-connections]')).toBeNull();
    expect(inspector.textContent).not.toContain('Connected points');
    await act(async()=>host.querySelector(`[data-quest-board] [data-coordinate="${tile.links[0].join(',')}"]`)!.dispatchEvent(new MouseEvent('click',{bubbles:true})));
    expect(new URL(window.location.href).searchParams.get('node')).toBe(tile.links[0].join(','));
  });
  it('keeps the single optional route control inside full screen and preserves selection on exit', async()=>{
    const map=(await loadQuestMap('a05_ch01_q01'))!;
    const host=await render(<QuestMapExplorer map={map}/>);
    await act(async()=>host.querySelector<HTMLButtonElement>('[aria-label="Enter full screen"]')!.click());
    const board=host.querySelector('[data-quest-board]')!;
    expect(board.getAttribute('data-fullscreen')).toBe('true');
    expect(host.querySelectorAll('[aria-label="Recorded routes"]')).toHaveLength(1);
    const route=board.querySelector<HTMLSelectElement>('[aria-label="Recorded routes"]')!;
    expect(route.value).toBe('');
    await act(async()=>{route.value='2';route.dispatchEvent(new Event('change',{bubbles:true}));});
    expect(new URL(window.location.href).searchParams.get('path')).toBe('2');
    await act(async()=>document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));
    expect(board.getAttribute('data-fullscreen')).toBe('false');
    expect(route.value).toBe('2');
    expect(host.querySelector('[aria-label="Link to this location"]')?.getAttribute('href')).toContain('path=2');
  });
  it.each(['native', 'fallback'] as const)('updates the same location inspector inside %s full screen', async mode => {
    const map = (await loadQuestMap('a05_ch01_q01'))!;
    const [first, next] = map.encounters;
    let active: Element | null = null;
    const properties = [[document, 'fullscreenElement'], [document, 'exitFullscreen'], [Element.prototype, 'requestFullscreen']] as const;
    const original = properties.map(([target, name]) => Object.getOwnPropertyDescriptor(target, name));
    const setFullscreen = (element: Element | null) => {
      active = element;
      document.dispatchEvent(new Event('fullscreenchange'));
    };
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => active });
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: async () => setFullscreen(null) });
    Object.defineProperty(Element.prototype, 'requestFullscreen', {
      configurable: true,
      value: async function (this: Element) {
        if (mode === 'fallback') throw new Error('Fullscreen unavailable');
        setFullscreen(this);
      },
    });
    try {
      const host = await render(<QuestMapExplorer map={map} initialNode={first.coordinate.join(',')}/>);
      const inspector = host.querySelector('section[aria-labelledby="coordinate-heading"]')!;
      await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Enter full screen"]')!.click());
      const fullscreen = mode === 'native' ? document.fullscreenElement : host.querySelector('[role="dialog"][aria-modal="true"]');
      expect(fullscreen?.contains(inspector)).toBe(true);
      expect(fullscreen?.querySelector('[aria-label="Recorded routes"]')).not.toBeNull();

      await act(async () => fullscreen!.querySelector(`[data-map-encounter="${next.id}"]`)!.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      expect(inspector.querySelector('[aria-label="Link to this location"]')?.getAttribute('href')).toBe(
        `/quests/${map.questId}?${new URLSearchParams({ node: next.coordinate.join(',') })}`,
      );
      const heading = inspector.querySelector('#coordinate-heading')!.textContent;
      expect(heading).toContain(next.champion?.name ?? next.name);

      await act(async () => fullscreen!.querySelector<HTMLButtonElement>('[aria-label="Exit full screen"]')!.click());
      expect(host.querySelector('section[aria-labelledby="coordinate-heading"]')).toBe(inspector);
      expect(inspector.querySelector('#coordinate-heading')!.textContent).toBe(heading);
    } finally {
      if (active) await act(async () => setFullscreen(null));
      properties.forEach(([target, name], index) => {
        if (original[index]) Object.defineProperty(target, name, original[index]);
        else Reflect.deleteProperty(target, name);
      });
    }
  });

  it('opens only the linked application when restoring an exact source-bound link',async()=>{
    const map=(await loadQuestMap('a09_ch03_q02'))!;
    const tile=map.tiles.find(t=>t.coordinate.join(',')==='13,19')!;
    const application=tile.applications.find(a=>a.sourceType==='Global')!;
    const host=await render(<QuestMapExplorerFlightV1 map={packQuestMap(map)} initialNode="13,19"/>);
    expect(host.querySelector<HTMLElement>('[data-modifier-scope="Global"]')!.hidden).toBe(false);
    expect(host.querySelector('[data-quest-application][open]')).toBeNull();
    const params=new URLSearchParams({node:'13,19',application:application.id,sourceHash:map.sourceHash});
    await act(async()=>{window.history.replaceState(null,'',`/quests/${map.questId}?${params}`);window.dispatchEvent(new PopStateEvent('popstate'));});
    expect(host.querySelector<HTMLElement>('[data-modifier-scope="Global"]')!.hidden).toBe(false);
    expect(host.querySelector<HTMLDetailsElement>(`[data-quest-application="${application.id}"]`)?.open).toBe(true);
    expect(host.querySelectorAll('[data-quest-application][open]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-quest-application]')).toHaveLength(14);
  });
  it("groups Medusa's linked and global modifiers while sharing only their repeated context", async () => {
    const map = (await loadQuestMap("a09_ch03_q02"))!;
    const tile = map.tiles.find(t => t.coordinate.join(',') === '13,19')!;
    const before = JSON.stringify(tile.applications);
    const payload = packQuestMap(map);
    expect(unpackQuestMap(payload)).toStrictEqual(map);
    const host = await render(<QuestMapExplorerFlightV1 map={payload} initialNode="13,19" initialApplication={tile.applications[3].id} />);
    const inspector = host.querySelector('section[aria-labelledby="coordinate-heading"]')!;
    const linked = inspector.querySelector('[data-modifier-scope="Link"]')!;
    const global = inspector.querySelector('[data-modifier-scope="Global"]')!;
    expect(linked).not.toBeNull();
    expect(global).not.toBeNull();
    expect(linked.querySelector('h4')?.textContent).toMatch(/^Linked\s*6$/);
    expect(global.querySelector('h4')?.textContent).toMatch(/^Global\s*8$/);
    expect(inspector.querySelector('[role="tablist"]')).toBeNull();
    expect(linked.querySelectorAll('[data-quest-application]')).toHaveLength(6);
    expect(global.querySelectorAll('[data-quest-application]')).toHaveLength(8);
    expect([...inspector.querySelectorAll('[data-quest-application]')].map(row => row.getAttribute('data-quest-application'))).toEqual(tile.applications.map(a => a.id));
    const context = linked.querySelector<HTMLDetailsElement>('[data-shared-modifier-context="6"]')!;
    expect(context.open).toBe(false);
    expect(context.querySelector('summary')?.textContent).toContain('Shared modifier details');
    expect(inspector.querySelectorAll('[data-modifier-context]')).toHaveLength(1);
    expect(context.querySelectorAll('button')).toHaveLength(7);
    expect(linked.querySelector('[data-quest-application] [data-modifier-context]')).toBeNull();
    const highlighted = inspector.querySelector('[data-highlighted]')!;
    expect(highlighted.getAttribute('data-quest-application')).toBe(tile.applications[3].id);
    expect((highlighted as HTMLDetailsElement).open).toBe(true);
    expect(global.hasAttribute('hidden')).toBe(false);
    expect(highlighted.id).toBe(`application-${tile.applications[3].id}`);
    expect(highlighted.querySelector('a[aria-label^="Link to "]')).toBeNull();
    expect(JSON.stringify(tile.applications)).toBe(before);
    await act(async () => context.querySelector('summary')!.click());
    expect(context.open).toBe(true);
    await act(async () => context.querySelector('button')!.click());
    expect(new URL(window.location.href).searchParams.get('node')).toBe(tile.applications[0].sourceCoordinate.join(','));
  });

  it("keeps different modifier context and unknown scopes separate without merging applications", async () => {
    const map = (await loadQuestMap("a09_ch03_q02"))!;
    const tile = map.tiles.find(t => t.coordinate.join(',') === '13,19')!;
    const base = tile.applications[0];
    const variations = [
      {}, {}, { amount: 2 }, { remainActive: null }, { remainActive: true },
      { sourceCoordinate: tile.coordinate }, { linkedTargets: [tile.coordinate] }, { target: 'attacker' as const },
    ].map((changes, index) => ({ ...base, ...changes, id: `variant-${index}`, name: `Modifier ${index}` }));
    const routine = { ...base, sourceCoordinate: tile.coordinate, linkedTargets: [] };
    const applications = [...variations, ...['Global', 'Local', 'Other scope'].map(sourceType => ({ ...routine, sourceType, id: sourceType }))];
    const fixture = { ...map, tiles: map.tiles.map(t => t === tile ? { ...t, applications } : t) };
    const host = await render(<QuestMapExplorer map={fixture} initialNode="13,19" />);
    const inspector = host.querySelector('section[aria-labelledby="coordinate-heading"]')!;
    expect([...inspector.querySelectorAll('[data-modifier-scope]')].map(section => section.getAttribute('data-modifier-scope'))).toEqual(['Local', 'Link', 'Global', 'Other scope']);
    const linked = inspector.querySelector('[data-modifier-scope="Link"]')!;
    expect(linked.querySelectorAll('[data-quest-application]')).toHaveLength(8);
    expect(linked.querySelectorAll('[data-modifier-context]')).toHaveLength(7);
    expect(linked.querySelectorAll('[data-shared-modifier-context="2"]')).toHaveLength(1);
    expect(linked.textContent).toContain('Quantity 2');
    expect(linked.textContent).toContain('Persistence not recorded');
    expect(linked.textContent).toContain('Source marked persistent');
    expect(linked.textContent).toContain('Attacker');
    expect(inspector.querySelector('[data-modifier-scope="Local"] [data-modifier-context]')).toBeNull();
    expect(inspector.querySelectorAll('[data-quest-application]')).toHaveLength(applications.length);
  });

  it("links a quest modifier name to its exact game-definition page and keeps its description toggle", async () => {
    const map = (await loadQuestMap("me_mausoleum_ch01_q02"))!;
    const tile = map.tiles.find(t => t.applications.some(a => a.name === "Contagion"))!;
    const application = tile.applications.find(a => a.name === "Contagion")!;
    const host = await render(<QuestApplicationDetails application={application} questId={map.questId} sourceHash={map.sourceHash} shareUrl="/quests/me_mausoleum_ch01_q02" choose={() => {}}/>);
    const modifier = host.querySelector<HTMLDetailsElement>("[data-quest-application]")!;
    const link = modifier.querySelector<HTMLAnchorElement>('a[aria-label="View Contagion node modifier"]');
    expect(link?.getAttribute("href")).toBe(`/nodes/${encodeURIComponent(application.effectId)}`);
    expect(modifier.open).toBe(false);
    await act(async () => modifier.querySelector("summary")!.click());
    expect(modifier.open).toBe(true);
    expect(modifier.querySelector('a[aria-label="Link to Contagion modifier"]')).toBeNull();
    await act(async () => root!.render(<QuestApplicationDetails application={{...application,definitionHref:null}} questId={map.questId} sourceHash={map.sourceHash} shareUrl="/quests/me_mausoleum_ch01_q02" choose={() => {}}/>));
    expect(host.querySelector('a[href^="/nodes/"]')).toBeNull();
    expect(host.textContent).toContain("Contagion");
  });
  it("keeps encounter modifier rows compact until expanded", async () => {
    const map = (await loadQuestMap("me_crucible_ch01_q01"))!;
    const host = await render(<QuestMapExplorer map={map} initialNode="27,18" />);
    const inspector = host.querySelector('section[aria-labelledby="coordinate-heading"]')!;
    const modifiers = [...inspector.querySelectorAll<HTMLDetailsElement>('[data-quest-application]')];
    expect(modifiers).toHaveLength(9);
    expect(modifiers.every(modifier => !modifier.open)).toBe(true);
    await act(async()=>modifiers[0].querySelector('summary')!.click());
    expect(modifiers[0].open).toBe(true);
    expect(inspector.querySelector('h2')?.textContent).toContain("Crossbones");
    expect([...inspector.querySelectorAll('h2,h3')].filter(h => h.textContent?.includes("Crossbones"))).toHaveLength(1);
    expect(inspector.textContent).not.toMatch(/Selected location|Recorded build|Defender data|Local · defender/);
    expect(inspector.textContent).toContain("Node modifiers");
    expect(inspector.querySelector('[data-map-connections]')).toBeNull();
  });

  it("hides routine modifier metadata while retaining linked sources, attacker labels and incoming anchors", async () => {
    const map = (await loadQuestMap("a05_ch01_q01"))!;
    const application = map.tiles.flatMap(t => t.applications)[0];
    const choose = vi.fn();
    const host = await render(<QuestApplicationDetails application={{ ...application, sourceType:"Local",target:"defender",amount:1,remainActive:false,linkedTargets:[] }} questId={map.questId} sourceHash={map.sourceHash} shareUrl="/quests/a05_ch01_q01?path=0" choose={choose}/>);
    expect(host.querySelector<HTMLDetailsElement>('[data-quest-application]')?.open).toBe(false);
    expect(host.querySelector('[data-modifier-context]')).toBeNull();
    expect(host.querySelector('summary')?.textContent).not.toMatch(/Local|defender/);
    await act(async () => root!.render(<QuestApplicationDetails application={{...application,sourceType:"Link",target:"attacker"}} questId={map.questId} sourceHash={map.sourceHash} shareUrl="/quests/a05_ch01_q01?path=0" choose={choose}/>));
    expect(host.querySelector('summary')?.textContent).toContain("Linked");
    expect(host.querySelector('summary')?.textContent).toContain("Attacker");
    expect(host.querySelector<HTMLDetailsElement>('[data-modifier-context]')?.open).toBe(false);
    const source = [...host.querySelectorAll('button')].find(b=>b.textContent?.includes("Source location"))!;
    await act(async()=>source.click());
    expect(choose).toHaveBeenCalledWith(application.sourceCoordinate,true);
    expect(host.querySelector('[data-quest-application]')?.id).toBe(`application-${application.id}`);
    expect(host.querySelector('a[aria-label^="Link to "]')).toBeNull();
    expect(host.textContent).not.toContain(map.sourceHash);
    await act(async () => root!.render(<QuestApplicationDetails application={{...application,sourceType:"Global",target:"defender"}} questId={map.questId} sourceHash={map.sourceHash} shareUrl="/quests/a05_ch01_q01?path=0" choose={choose}/>));
    expect(host.querySelector('summary')?.textContent).toContain("Global");
    expect(host.querySelector('summary')?.textContent).not.toContain("defender");
  });

  it("renders saved native description line breaks without changing source text", async () => {
    const map = (await loadQuestMap("me_mausoleum_ch01_q01"))!;
    const application = map.tiles.flatMap(t => t.applications).find(a => a.id === "4,4:defender:10")!;
    const nativeDescription = application.description!;
    expect(nativeDescription).toContain("\\nThe Attacker");
    const host = await render(<QuestApplicationDetails application={application} questId={map.questId} sourceHash={map.sourceHash} shareUrl="/quests/me_mausoleum_ch01_q01" initialOpen choose={() => {}} />);
    const description = host.querySelector("details > p")!.textContent!;
    expect(description).toContain("Nodes.\nThe Attacker");
    expect(description).not.toContain("\\n");
    expect(description).not.toContain("[fcf000]");
    expect(application.description).toBe(nativeDescription);
  });
  it("renders the actual unresolved-component application with missing native description without guessing an icon",async()=>{
    const map=(await loadQuestMap("a06_ch02_q05"))!;
    const application=map.tiles.flatMap(t=>t.applications).find(a=>a.id==="11,11:defender:1")!;
    expect(application.description).toBeNull();expect(application.iconKey).toBeNull();
    const host=await render(<QuestApplicationDetails application={application} questId={map.questId} sourceHash={map.sourceHash} shareUrl="/quests/a06_ch02_q05?node=11%2C11" initialOpen choose={()=>{}}/>);
    expect(host.querySelector('summary')?.textContent).toContain("Like Old Days");
    expect(host.textContent).toContain("Description unavailable for this saved application.");
    expect(application.effectId).toBe("pve_ragthor_sb3");
    expect(host.textContent).not.toContain(application.effectId);expect(host.querySelector('[data-game-modifier-icon]')).toBeNull();
    expect(host.textContent).not.toContain("11,11");
  });
  it("keeps reward ranges and named outcomes visible without exposing internal reward tokens",async()=>{
    const host=await render(<QuestRewards rewards={[{key:"fragments",scope:"masteryCompletionRewards",token:"exact-token",sourceType:"gf",type:"item",name:"Crystal shards",quantity:1,amount:"5–10",imageUrl:null,href:null},{key:"outcome",scope:"potentialCompletionRewards",token:"internal-offer-token",sourceType:"offer",type:"item",name:"Special offer",quantity:1,recordedOutcome:true,imageUrl:null,href:null}]}/>);
    expect(host.textContent).toContain("Crystal shards");
    expect(host.textContent).toContain("5–10");
    expect(host.textContent).toContain("Special offer");
    expect(host.textContent).not.toMatch(/exact-token|internal-offer-token|Source data/);
  });
  it("accumulates rapid wheel input and keeps source coordinates out of public text and labels",async()=>{
    const map=(await loadQuestMap("a05_ch01_q01"))!;
    const host=await render(<QuestMapExplorer map={map} initialNode="10,21"/>);
    const viewport=host.querySelector('[aria-label="Scrollable quest map"]')!;
    const initialScale=Number(host.querySelector('[data-zoom]')?.getAttribute('data-zoom'));
    await act(async()=>{viewport.dispatchEvent(new WheelEvent("wheel",{deltaY:-100,bubbles:true,cancelable:true}));viewport.dispatchEvent(new WheelEvent("wheel",{deltaY:-100,bubbles:true,cancelable:true}));});
    expect(Number(host.querySelector('[data-zoom]')?.getAttribute('data-zoom'))).toBeCloseTo(initialScale*Math.exp(.4));
    expect(host.textContent).not.toMatch(/\b10,\s*21\b/);
    expect(host.textContent).not.toContain("Route position");
    expect(host.querySelector('[aria-label="Route position"]')).toBeNull();
    expect([...host.querySelectorAll('title,[aria-label]')].every(e=>!(/\b\d+,\s*\d+\b/.test(e.getAttribute('aria-label')??e.textContent??'')))).toBe(true);
    expect(host.querySelector('a[href*="node=10%2C21"]')).not.toBeNull();
  });
  it("makes a final-boss-only saved preview explicit without inventing other placements", async () => {
    const map = (await loadQuestMap("realm3"))!;
    const host = await render(<QuestMapExplorer map={map} />);
    expect(host.querySelector('[data-encounter-coverage]')?.textContent).toContain("only the final-boss placement");
    expect(host.querySelectorAll('[data-map-encounter]')).toHaveLength(1);
    expect(host.querySelector('[aria-label="Recorded routes"] option[value="0"]')?.textContent).toBe("Route 1 · 1 fight");
    expect(map.paths).toHaveLength(20);
  });
  it("shows native application labels without color markup while preserving source text", async () => {
    const map = (await loadQuestMap("me_pain2024_fin_quest"))!;
    const application = map.tiles.flatMap(t => t.applications).find(a => a.name === "[fcf000]Superiority:[-] Paragon")!;
    expect(application).toBeDefined();
    const host = await render(<QuestApplicationDetails application={application} questId={map.questId} sourceHash={map.sourceHash} shareUrl="/quests/me_pain2024_fin_quest?node=12,32" initialOpen={false} choose={() => {}} />);
    expect(host.querySelector("summary")?.textContent).toContain("Superiority: Paragon");
    expect(host.querySelector("summary")?.textContent).not.toContain("[fcf000]");
    expect(application.name).toBe("[fcf000]Superiority:[-] Paragon");
  });
  it("selects actual placed defenders, preserves shared paths and changes route", async () => {
    const map = (await loadQuestMap("a05_ch01_q01"))!;
    const host = await render(<QuestMapExplorer map={map} initialPath="0" initialNode="10,21" />);
    expect(host.querySelector('[data-encounter-coverage]')).toBeNull();
    expect(host.textContent).toContain("Gambit");
    expect(host.textContent).toContain("Ability Accuracy is increased by 20%");
    const route = host.querySelector<HTMLSelectElement>('[aria-label="Recorded routes"]')!;
    await act(async () => { route.value = "2"; route.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(route.value).toBe("2");
    expect(route.selectedOptions[0].textContent).toBe("Route 3 · 8 fights");
    expect(host.textContent).not.toContain("Encounter order");
    expect(host.querySelector("ol")).toBeNull();
    const encounter=map.encounters.find(e=>e.pathIndices.includes(2))!;
    const marker=[...host.querySelectorAll<SVGGElement>('[data-map-encounter]')].find(node=>node.getAttribute('data-map-encounter')===encounter.id)!;
    await act(async()=>marker.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
    expect(marker.getAttribute('aria-pressed')).toBe('true');
    expect(new URL(window.location.href).searchParams.get('node')).toBe(encounter.coordinate.join(','));
    expect(host.querySelector('section[aria-labelledby="coordinate-heading"]')?.textContent).toContain(encounter.champion?.name??encounter.name);
    const zoom = host.querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!;
    await act(async () => zoom.click());
    expect(Number(host.querySelector("svg[data-zoom]")?.getAttribute("data-zoom"))).toBeGreaterThan(1);
    expect(host.querySelectorAll("[data-map-encounter]")).toHaveLength(map.encounters.length);
  });
  it("ignores invalid route/coordinate links and keeps an NPC unlinked", async () => {
    const map = (await loadQuestMap("a04_ch04_q06"))!;
    const host = await render(<QuestMapExplorer map={map} initialPath="99" initialNode="24,1" />);
    expect(host.querySelector<HTMLSelectElement>('[aria-label="Recorded routes"]')?.value).toBe("");
    expect(host.textContent).toContain("NPC / legacy defender");
    expect(host.querySelector('[data-quest-portrait="fallback"]')).not.toBeNull();
    expect(host.querySelector('a[href="/champions/maestro"]')).toBeNull();
    expect(host.querySelector('a[href*="node=24%2C1"]')).not.toBeNull();
  });
  it("offers exact gameId lookup outside acquisition, without loading a catalog", async () => {
    const host = await render(<ChampionQuestEncounterLink gameId="punisher_legacy" />);
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/quests/encounters?gameId=punisher_legacy");
    expect(host.textContent).toContain("as an opponent");
    await act(async () => root!.render(<ChampionQuestEncounterLink gameId={null} />));
    expect(host.querySelector("a")).toBeNull();
  });
  it("uses exact portraits and native NPC art without playable aliases", async () => {
    const map = (await loadQuestMap("a04_ch04_q06"))!;
    const portraits = { hulk: { name: "Hulk", href: "/champions/hulk", imageUrl: "https://example.com/hulk.png", className: "Science", color: "green" }, maestro: { name: "Wrong guess", href: "/champions/maestro", imageUrl: "https://example.com/wrong.png", className: "Science", color: "green" } };
    const host = await render(<QuestMapExplorer map={map} portraits={portraits} initialNode="24,1" />);
    expect(host.textContent).not.toContain("Wrong guess");
    expect(host.querySelector('img[src*="wrong"]')).toBeNull();
    expect(host.querySelector('[data-map-portrait="hulk"]')).not.toBeNull();
    expect(host.querySelector('[data-map-portrait="maestro"]')).toBeNull();
    const hulk=host.querySelector('[data-map-portrait="hulk"]')!.closest('[data-map-encounter]')!;
    await act(async()=>hulk.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
    const inspector=host.querySelector('section[aria-labelledby="coordinate-heading"]')!;
    expect(inspector.querySelector('[data-quest-portrait="resolved"]')).not.toBeNull();
    expect(inspector.textContent).toContain('Hulk');
    expect(inspector.textContent).toContain('Science');
    const boss = host.querySelector<SVGGElement>('[data-map-encounter*="finalBossID"]')!;
    await act(async () => boss.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(boss.getAttribute("aria-pressed")).toBe("true");
    await act(async () => root!.render(<QuestMapExplorer map={map} initialNode="24,1" portraits={{...portraits,maestro:{name:"MAESTRO",href:null,imageUrl:"/game-quests/permanent-art/verified.webp",className:"NPC / legacy defender",color:"gray",nativeGameId:"maestro"}}}/>));
    expect(host.querySelector('[data-map-portrait="maestro"]')).not.toBeNull();
    expect(host.querySelector('a[href="/champions/maestro"]')).toBeNull();
  });
  it("shows only relevant reward scopes with readable exact destinations", async () => {
    const host = await render(<QuestRewards rewards={[{ key: "one", name: "MYTHIC CRYSTAL", scope: "masteryCompletionRewards", token: "mythic_shard_crystal", type: "crystal", quantity: 1, href: "/crystals/mythic_shard_crystal", imageUrl: null }]} />);
    expect(host.textContent).toContain("100% exploration");
    expect(host.textContent).not.toContain("Fixed champion rewards");
    expect(host.textContent).not.toContain("mythic_shard_crystal");
    await act(async () => host.querySelector<HTMLButtonElement>('[data-quest-reward] button')!.click());
    expect(document.querySelector('[role="dialog"] a')?.getAttribute("href")).toBe("/crystals/mythic_shard_crystal");
    await act(async () => root!.render(<QuestRewards rewards={[]} />));
    expect(host.textContent).toBe("");
  });
});
