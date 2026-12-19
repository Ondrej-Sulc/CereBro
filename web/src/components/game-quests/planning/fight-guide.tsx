"use client";

import { useState } from "react";
import { ArrowUpRight, BookOpen, ChevronDown, ChevronUp, Route } from "lucide-react";
import { SimpleMarkdown } from "@/components/ui/simple-markdown";
import { toRunRosterEntry } from "@/lib/explorer-quest-runs/champion";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import { fitsAdvice } from "./pick-candidates";
import { fightAdviceLabels } from "./counter-summary";
import { adviceLabels, GuideVideoLink } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";
import c from "./counter-choices.module.css";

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
  const compact = variants.length === 1 && !!planner.guide.wheelRules;
  const hints = adviceLabels(advice.restrictions).filter(label => !compact || label !== "7★");
  const hasRegions = route.encounters.some(fight => fight.kind === "region");
  const guidedRoute = !planner.readOnly && guidance.size < route.encounters.length && advice.guideHref;
  return <section className={`${s.guideSelector} ${compact ? c.compactGuide : ""}`} data-guide-selector tabIndex={-1} aria-label="Optional fight guide">
    <div><BookOpen size={15}/>{compact ? <strong>{advice.title}</strong> : "Optional guide"}
      <span aria-live="polite">{guidance.size} of {route.encounters.length} {hasRegions ? "encounters" : "fights"}</span></div>
    {variants.length === 1 ? !compact && <strong>{advice.title}</strong> :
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
  const hints = fightAdviceLabels(planner,focused.id);
  const mismatch = !!(advice && selected && picked?.stars &&
    !fitsAdvice(advice,focused.id,toRunRosterEntry(selected,picked.stars)));
  const difficulty = entry.difficulty === "HARD" ? "Hard" : entry.difficulty === "EASY" ? "Easy" : null;
  const tags = entry.recommendedTags?.length ? <div className={s.suggestedTags}>
    <h3>Suggested tags <span>Optional</span></h3>
    <ul role="list" aria-label="Optional suggested tags">
      {entry.recommendedTags.map((tag,index) => <li key={index}>{tag}</li>)}
    </ul>
  </div> : null;
  if (!entry.headline && !entry.tips && !entry.videos.length && !difficulty &&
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
