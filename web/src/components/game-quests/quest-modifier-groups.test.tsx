// @vitest-environment jsdom
import {act} from 'react';
import {createRoot,hydrateRoot,type Root} from 'react-dom/client';
import {renderToString} from 'react-dom/server';
import {afterEach,describe,expect,it,vi} from 'vitest';
import {loadQuestMap} from '@cerebro/core/data/game-quests';
import {gameText,type QuestApplication} from '@cerebro/core/domain/game-quests';
import {QuestModifierGroups} from './quest-modifier-groups';

vi.mock('next/link',()=>({default:({prefetch,...props}:React.AnchorHTMLAttributes<HTMLAnchorElement>&{prefetch?:boolean})=>{void prefetch;return <a {...props}/>;}}));
Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
let root:Root|undefined;
afterEach(async()=>{if(root)await act(async()=>root?.unmount());root=undefined;document.body.innerHTML='';vi.restoreAllMocks();vi.unstubAllGlobals();});
async function fixture(){const map=(await loadQuestMap('a09_ch01_q02'))!;return {applications:map.tiles.find(tile=>tile.coordinate.join(',')==='16,31')!.applications,questId:map.questId,sourceHash:map.sourceHash,shareUrl:'/quests/a09_ch01_q02?node=16%2C31',choose:vi.fn(),positionLabel:()=> 'Guillotine 2099'};}
async function render(props:React.ComponentProps<typeof QuestModifierGroups>){const host=document.createElement('div');document.body.append(host);root=createRoot(host);await act(async()=>root!.render(<QuestModifierGroups {...props}/>));return host;}
async function click(element:Element){await act(async()=>{(element as HTMLElement).click();await new Promise(resolve=>setTimeout(resolve,0));});}
function media(initial=false){let matches=initial;const listeners=new Set<()=>void>();vi.stubGlobal('matchMedia',vi.fn(()=>({get matches(){return matches;},addEventListener:(_type:string,callback:()=>void)=>listeners.add(callback),removeEventListener:(_type:string,callback:()=>void)=>listeners.delete(callback)})));return {listeners,change:async(value:boolean)=>act(async()=>{matches=value;listeners.forEach(listener=>listener());})};}

describe('encounter modifier inspector',()=>{
  it.each([false, true])('shows every scope and allows independent disclosure rows (phone %s)', async phone => {
    media(phone);
    const props = await fixture(), host = await render(props);
    const rows = [...host.querySelectorAll<HTMLDetailsElement>('details[data-quest-application]')];
    expect(rows.map(row => row.dataset.questApplication).sort()).toEqual(props.applications.map(application => application.id).sort());
    expect(rows.every(row => !row.open && !row.closest('[hidden]'))).toBe(true);
    expect(rows.every(row => row.querySelector('summary .lucide-chevron-down'))).toBe(true);
    expect(host.querySelector('details[data-quest-application] summary [data-game-modifier-icon]')).not.toBeNull();
    expect(host.querySelector('[role="tablist"], [role="tab"], [role="tabpanel"]')).toBeNull();
    expect(host.querySelector('h3')?.textContent).toContain('Node modifiers');
    const linked = host.querySelector('section[aria-label="Linked modifiers"]')!;
    const global = host.querySelector('section[aria-label="Global modifiers"]')!;
    expect(linked.querySelector('h4')?.textContent).toMatch(/^Linked\s*5$/);
    expect(global.querySelector('h4')?.textContent).toMatch(/^Global\s*8$/);
    const health = [...global.querySelectorAll('summary')].filter(row => row.textContent === 'Health');
    expect(health).toHaveLength(2);
    const target = props.applications.find(application => application.name === 'Act of War - 2')!;
    const row = linked.querySelector<HTMLDetailsElement>(`[data-quest-application="${target.id}"]`)!;
    await click(row.querySelector('summary')!);
    expect(row.textContent).toContain(gameText(target.description));
    await click(health[0]);
    await click(health[1]);
    expect(rows.filter(item => item.open)).toHaveLength(3);
    await click(health[0]);
    expect(row.open).toBe(true);
    expect(health[1].closest('details')?.open).toBe(true);
    expect(health[0].closest('details')?.open).toBe(false);
    const context = linked.querySelector('[data-shared-modifier-context="5"]')!;
    await click(context.querySelector('summary')!);
    await click(context.querySelector('button')!);
    expect(props.choose).toHaveBeenCalledWith(target.sourceCoordinate,true);
  });
  it('opens the exact highlighted Global application and retains definition navigation without per-modifier permalinks',async()=>{
    media();const props=await fixture(),target=props.applications.filter(application=>application.name==='Health').at(-1)!;
    const host=await render({...props,selectedApplication:target.id});
    expect(host.querySelectorAll('[data-quest-application][open]')).toHaveLength(1);
    expect(host.querySelector<HTMLDetailsElement>(`[data-quest-application="${target.id}"]`)!.open).toBe(true);
    expect(host.querySelectorAll('[data-quest-application]')).toHaveLength(13);
    expect(host.querySelector('a[aria-label^="Link to "]')).toBeNull();
    const defined=props.applications.find(application=>application.definitionHref)!;
    expect(host.querySelector(`[data-quest-application="${defined.id}"] a`)?.getAttribute('href')).toBe(defined.definitionHref);
  });
  it.each([true, false])('expands and collapses all applications across scopes with one control (showHeading %s)', async showHeading => {
    const props = await fixture(), host = await render({...props, showHeading});
    expect(Boolean(host.querySelector('h3'))).toBe(showHeading);
    const buttons = () => [...host.querySelectorAll('button')].filter(button => /^(Expand|Collapse) all$/.test(button.textContent ?? ''));
    expect(buttons()).toHaveLength(1);
    const open = () => host.querySelectorAll('details[data-quest-application][open]').length;
    const first = host.querySelector('details[data-quest-application] summary')!;
    await click(first);
    expect(open()).toBe(1);
    expect(buttons()[0].textContent).toBe('Expand all');
    await click(buttons()[0]);
    expect(open()).toBe(props.applications.length);
    expect(host.querySelector('[data-shared-modifier-context][open]')).toBeNull();
    expect(buttons()[0].textContent).toBe('Collapse all');
    await click(first);
    expect(open()).toBe(props.applications.length - 1);
    expect(buttons()[0].textContent).toBe('Expand all');
    await click(first);
    expect(buttons()[0].textContent).toBe('Collapse all');
    await click(buttons()[0]);
    expect(open()).toBe(0);
    expect(buttons()[0].textContent).toBe('Expand all');
  });
  it('omits the bulk control for a single modifier', async () => {
    const props = await fixture(), host = await render({...props, applications:props.applications.slice(0, 1)});
    expect(host.textContent).not.toMatch(/(Expand|Collapse) all/);
    await click(host.querySelector('[data-quest-application] summary')!);
    expect(host.querySelector('[data-quest-application][open]')).not.toBeNull();
    expect(host.textContent).not.toMatch(/(Expand|Collapse) all/);
  });
  it('preserves selection across responsive changes and cleans up its media subscription',async()=>{
    const screen=media();const props=await fixture(),host=await render(props),target=props.applications.find(application=>application.name==='Down and Out - 1')!;
    await click(host.querySelector(`[data-quest-application="${target.id}"] summary`)!);
    await screen.change(true);
    expect(host.querySelector<HTMLElement>(`[data-quest-application="${target.id}"]`)!.hidden).toBe(false);
    expect(host.querySelectorAll('[data-quest-application]')).toHaveLength(13);
    await screen.change(false);
    expect(host.querySelector<HTMLDetailsElement>(`[data-quest-application="${target.id}"]`)!.open).toBe(true);
    await act(async()=>root?.unmount());root=undefined;expect(screen.listeners.size).toBe(0);
  });
  it('retains unknown scopes and distinct context instead of merging records by display name',async()=>{
    media();const props=await fixture(),base=props.applications[0];
    const applications:QuestApplication[]=[{...base,id:'unknown-a',sourceType:'Future',name:'Same name',amount:1},{...base,id:'unknown-b',sourceType:'Future',name:'Same name',amount:2}];
    const host=await render({...props,applications,selectedApplication:'unknown-b'});
    expect(host.querySelector('[data-modifier-scope="Future"] h4')?.textContent).toMatch(/^Future\s*2$/);
    expect(host.querySelectorAll('[data-quest-application]')).toHaveLength(2);
    expect(host.querySelectorAll('[data-shared-modifier-context]')).toHaveLength(0);
    expect(host.querySelector<HTMLDetailsElement>('[data-quest-application="unknown-b"]')!.open).toBe(true);
    expect(host.textContent).toContain('Quantity 2');
  });
  it('hydrates the server disclosure rows on a phone without replacing source records',async()=>{
    media(true);const props=await fixture(),host=document.createElement('div');document.body.append(host);
    host.innerHTML=renderToString(<QuestModifierGroups {...props}/>);
    const first=host.querySelector('details[data-quest-application]');
    expect(first).not.toBeNull();
    const errors=vi.spyOn(console,'error').mockImplementation(()=>{});
    await act(async()=>{root=hydrateRoot(host,<QuestModifierGroups {...props}/>);});
    expect(host.querySelector('details[data-quest-application]')).toBe(first);
    expect(host.querySelector('[role="tablist"]')).toBeNull();
    expect(host.querySelectorAll('[data-quest-application]')).toHaveLength(13);
    expect(errors.mock.calls.some(args=>String(args[0]).match(/hydration|did not match|server rendered/i))).toBe(false);
  });
});
