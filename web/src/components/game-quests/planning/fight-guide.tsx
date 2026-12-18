"use client";

import { useId, useRef, useState } from "react";
import { ArrowUpRight, BookOpen, Check, ChevronDown, ChevronUp, LockKeyhole, Route } from "lucide-react";
import { SimpleMarkdown } from "@/components/ui/simple-markdown";
import { toRunRosterEntry } from "@/lib/explorer-quest-runs/champion";
import type { RunChampion, RunPick } from "@/lib/explorer-quest-runs/types";
import { fitsAdvice, pickCandidates, type PickCandidate } from "./pick-candidates";
import { adviceLabels, championLabel, GuideVideoLink, Portrait } from "./plan-ui";
import { RarityOptions } from "./roster-picker";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";

type Props = { planner:Planner };
type Catalog = ReadonlyMap<number,RunChampion>;

// Published titles are preserved. Only normalize a paired guide's trailing tag.
function pairedTitle({slug,title}:{slug?:string; title:string}) {
  if (slug === "hero") return title.replace(/(\|\s*)#hero$/i,"$1#Hero");
  if (slug === "villain") return title.replace(/(\|\s*)#(?:villain|villian)$/i,"$1#Villain");
  return title;
}

export function GuideSelector({ planner }:Props) {
  const { advice, variants, chooseAdvice, guidance, route } = planner;
  if (!advice) return null;
  const hints = adviceLabels(advice.restrictions);
  const hasRegions = route.encounters.some(fight => fight.kind === "region");
  const guidedRoute = !planner.readOnly && guidance.size < route.encounters.length && advice.guideHref;
  return <section className={s.guideSelector} data-guide-selector tabIndex={-1} aria-label="Optional fight guide">
    <div><BookOpen size={15}/>Optional guide
      <span aria-live="polite">{guidance.size} of {route.encounters.length} {hasRegions ? "encounters" : "fights"}</span></div>
    {variants.length === 1 ? <strong>{advice.title}</strong> :
      <select aria-label="Choose a fight guide" value={advice.key} title={pairedTitle(advice)} disabled={planner.busy}
        onChange={event => chooseAdvice(event.target.value)}>
        {variants.map(option => <option key={option.key} value={option.key}>{pairedTitle(option)}</option>)}
      </select>}
    {hints.length > 0 && <p className={s.guideHints}>For this guide · {hints.join(" · ")}</p>}
    {!guidance.size && <p className={s.subtle}>No fight tips for this route.</p>}
    {guidedRoute && <div className={s.guidedRoute}>
      <a href={guidedRoute} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
        <Route size={14}/>Open guided route<ArrowUpRight size={13}/>
      </a>
      <small>Opens a new plan</small>
    </div>}
  </section>;
}

function CounterOptions({ planner, candidate, picked, currentName, close }: Props & {
  candidate:PickCandidate; picked:RunPick | null; currentName:string; close:()=>void;
}) {
  const [stars,setStars] = useState<number | null>(null);
  const [why,setWhy] = useState("");
  const {champion,copies,reason} = candidate;
  const copy = copies.find(c => c.stars === stars && !c.error);
  const unchanged = picked?.championId === champion.id && picked.stars === stars;
  const prefight = planner.focused && planner.selections[planner.focused.id]?.prefight;
  const losesPrefight = planner.guide.unlimitedSwaps && prefight &&
    (prefight.championId !== champion.id || (copy && prefight.stars !== copy.stars));
  const confirm = picked ? `Replace ${currentName}` : `Use ${champion.name} as counter`;
  return <div className={s.counterOptions} role="group" aria-label={`Counter options for ${champion.name}`}>
    {reason ? <p className={s.rules}>{reason}</p> : <>
      <strong>Choose a rarity for {champion.name}</strong>
      <RarityOptions copies={copies} label={champion.name} selectedStars={stars}
        onChoose={value => {setWhy("");setStars(value);}} onBlocked={message => {setWhy(message);setStars(null);}}/>
      {copies.some(c => !c.owned) && <p className={s.subtle}>Manual copies are hypothetical.</p>}
      {why && <p role="status" className={s.warning}>{why}</p>}
      {losesPrefight && <p role="status" className={s.warning}>Replacing this counter also clears its pre-fight.</p>}
    </>}
    <div className={s.confirmCounter}>
      <button className={s.secondary} type="button" aria-label="Cancel counter change" onClick={close}>Cancel</button>
      {!reason && <button className={s.primary} type="button" aria-label={confirm}
        disabled={!planner.canEdit || !copy || unchanged} onClick={() => {
          if (!copy || unchanged) return;
          planner.pick("counter",{championId:champion.id,stars:copy.stars});
          close();
        }}>{confirm}</button>}
    </div>
  </div>;
}

function RecommendedCounters({ planner, champions, suggestions, picked, mismatch }: Props & {
  champions:Catalog; suggestions:RunChampion[]; picked:RunPick | null; mismatch:boolean;
}) {
  const {readOnly,canEdit,draft,limit} = planner;
  const [more,setMore] = useState(false);
  const [preview,setPreview] = useState<number | null>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const id = useId();
  // Keep the author's sequence inside each group. A shared guide has no roster context.
  const group = (item:PickCandidate) => item.owned ? 0 : item.hasEligible ? 1 : 2;
  const publicChoices = readOnly ? suggestions.map(champion => ({...champion,owned:[]})) : suggestions;
  const ordered = pickCandidates(publicChoices,draft,"counter",limit,planner.advice,true).candidates;
  if (!readOnly) ordered.sort((a,b) => group(a)-group(b));
  const visible = more ? ordered : ordered.slice(0,4);
  const currentName = championLabel(picked ? champions.get(picked.championId) : undefined);
  const toggleLabel = more ? "Show fewer recommended counters" : `Show all ${ordered.length} recommended counters`;
  function close() {
    setPreview(null);
    trigger.current?.focus({preventScroll:true});
  }
  function card(option:PickCandidate) {
    const {champion} = option;
    const active = picked?.championId === champion.id;
    const owned = option.copies.find(copy => copy.owned && !copy.error);
    const outside = option.outside || (active && mismatch);
    const status = outside ? "Outside guide" : active ? "Picked" : option.reason ? "Unavailable" :
      readOnly ? "" : owned ? `Owned · ${owned.stars}★` : "Manual";
    const statusId = id + "-" + champion.id;
    const content = <>
      <Portrait entry={champion} size={32}/>
      <span><strong>{champion.name}</strong>
        {status && <small id={statusId} className={outside ? s.outside : undefined}>{active && !outside && <Check size={11}/>}{status}</small>}
      </span>
    </>;
    if (readOnly) return <div className={s.suggestion} key={champion.id} data-picked={active && !outside}>{content}</div>;
    return <button key={champion.id} type="button" className={s.suggestion} disabled={!canEdit}
      data-picked={active && !outside} data-owned={!!owned} aria-expanded={preview === champion.id}
      aria-label={`View ${champion.name} counter options`} aria-describedby={statusId}
      onClick={event => {
        trigger.current = event.currentTarget;
        setPreview(preview === champion.id ? null : champion.id);
      }}>
      {content}
      {option.reason ? <LockKeyhole size={13}/> : <ChevronDown size={14} data-caret/>}
    </button>;
  }
  return <section className={s.recommended} aria-label="Recommended counters">
    <header>
      <h3>Recommended counters</h3>
      {ordered.length > 4 && <button type="button" aria-expanded={more} aria-label={toggleLabel}
        onClick={() => {setMore(!more);setPreview(null);}}>
        {more ? "Show fewer" : `Show all ${ordered.length}`}
      </button>}
    </header>
    {Array.from({length:Math.ceil(visible.length/2)},(_,i) => {
      // The inline picker follows its own row, including when a long list is expanded.
      const start = i*2;
      const row = visible.slice(start,start+2);
      const candidate = row.find(item => item.champion.id === preview);
      return <div key={i} className={s.counterPair}>
        {row.map(card)}
        {candidate && <CounterOptions key={candidate.champion.id} planner={planner} candidate={candidate}
          picked={picked} currentName={currentName} close={close}/>}
      </div>;
    })}
  </section>;
}

function Strategy({ tips }:{ tips:string }) {
  const [expanded,setExpanded] = useState(false);
  const long = tips.length > 190 || tips.split("\n").length > 4;
  return <div className={s.strategy} data-preview={long && !expanded}>
    <SimpleMarkdown content={tips} className={s.description}/>
    {long && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
      aria-label={expanded ? "Collapse strategy" : "Read full strategy"}>
      {expanded ? <>Show less<ChevronUp size={13}/></> : <>Read full strategy<ChevronDown size={13}/></>}
    </button>}
  </div>;
}

export function FightGuide({ planner, champions }:Props & {champions:Catalog}) {
  const {focused,guidance,selections,advice} = planner;
  const entry = focused && guidance.get(focused.id);
  if (!focused || !entry) return null;
  const picked = selections[focused.id]?.counter ?? null;
  const selected = picked && champions.get(picked.championId);
  const hints = advice ? adviceLabels(entry.restrictions) : [];
  const mismatch = !!(advice && selected && picked?.stars &&
    !fitsAdvice(advice,focused.id,toRunRosterEntry(selected,picked.stars)));
  const suggestions = entry.counterIds.map(id => champions.get(id)!);
  const difficulty = entry.difficulty === "HARD" ? "Hard" : entry.difficulty === "EASY" ? "Easy" : null;
  const tags = entry.recommendedTags?.length ? <div className={s.suggestedTags}>
    <h3>Suggested tags <span>Optional</span></h3>
    <ul role="list" aria-label="Optional suggested tags">
      {entry.recommendedTags.map((tag,index) => <li key={index}>{tag}</li>)}
    </ul>
  </div> : null;
  if (!entry.headline && !entry.tips && !entry.videos.length && !suggestions.length && !difficulty &&
    !hints.length && !mismatch && focused.kind !== "region") return tags;
  return <details className={s.fightGuide} open>
    <summary><BookOpen size={15}/>Fight guide
      {difficulty && <span data-difficulty={entry.difficulty}>Guide rating · {difficulty}</span>}
      <ChevronDown size={15}/>
    </summary>
    <div className={s.guideContent}>
      {focused.kind === "region" && <p className={s.subtle}>This defender may appear in this region.</p>}
      {!!hints.length && <p className={s.guideHints}>For this fight · {hints.join(" · ")}</p>}
      {mismatch && <p className={s.guideHints} role="status">{selected?.name} {picked?.stars}★ is outside this guide. Your pick is unchanged.</p>}
      {suggestions.length > 0 && <RecommendedCounters planner={planner} champions={champions}
        suggestions={suggestions} picked={picked} mismatch={mismatch} key={`${picked?.championId}:${picked?.stars}`}/>}
      {(entry.headline || entry.tips) && <div>
        {entry.headline && <strong>{entry.headline}</strong>}
        {entry.tips && <Strategy tips={entry.tips}/>}
      </div>}
      {tags}
      {entry.videos.length > 0 && <div className={s.chapters}>
        {entry.videos.map((video,i) => <GuideVideoLink key={video.url} url={video.url} position={i+1}/>)}
      </div>}
    </div>
  </details>;
}
