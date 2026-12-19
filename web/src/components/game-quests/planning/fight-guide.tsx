"use client";

import { useId, useState, type ReactNode } from "react";
import { ArrowUpRight, BookOpen, ChevronDown, ChevronUp, Route } from "lucide-react";
import { SimpleMarkdown } from "@/components/ui/simple-markdown";
import type { EncounterGuide } from "@/lib/explorer-planning/guide-types";
import { toRunRosterEntry } from "@/lib/explorer-quest-runs/champion";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import { fitsAdvice } from "./pick-candidates";
import { fightAdviceLabels } from "./counter-summary";
import { adviceLabels, GuideVideoLink } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";
import c from "./counter-choices.module.css";
import g from "./fight-guide.module.css";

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

function isSubheading(line:string) {
  return /^(?:\*\*[^*]+\*\*|__[^_]+__|#{1,6}\s+\S.*):?$/.test(line);
}

function shortTip(line:string, limit:number) {
  if (line.length <= limit) return line;
  // A cut inside emphasis would expose raw Markdown. Keep the bullet, strip
  // emphasis from this excerpt only and take whole Unicode code points.
  const plain = line.replace(/^\* /,"- ").replace(/\*\*(.*?)\*\*|\*(.*?)\*|_(.*?)_/g,"$1$2$3");
  const points = Array.from(plain);
  if (points.length <= limit) return line;
  const fragment = points.slice(0,limit - 1).join("");
  const space = fragment.lastIndexOf(" ");
  return fragment.match(/^.+[.!?](?=\s)/)?.[0] ?? (space > 40 ? fragment.slice(0,space) : fragment) + "…";
}

function strategyLead(lines:string[]) {
  const limit = 160;
  const [first,second] = lines;
  const lead = lines.slice(0,2).join("\n");
  const orphan = lines.length > 2 && isSubheading(second);
  if (lead.length <= limit && !orphan) return lead;
  // Keep a heading with its advice. If the heading itself fills the preview,
  // give that space to the tip and leave the full section for expansion.
  if (second && isSubheading(first)) {
    const body = lines.find(line => !isSubheading(line)) ?? second;
    const room = limit - first.length - 1;
    return room >= 40 ? first + "\n" + shortTip(body,room) : shortTip(body,limit);
  }
  return shortTip(first,limit);
}

function Strategy({ entry, children }:{ entry:EncounterGuide; children:ReactNode }) {
  const [expanded,setExpanded] = useState(false);
  const id = useId();
  const {headline,tips,recommendedTags = [],videos} = entry;
  const lines = tips?.split(/\r\n?|\n/).map(line => line.trim()).filter(Boolean) ?? [];
  const lead = strategyLead(lines);
  const long = lines.length > 2 || lead !== lines.join("\n");
  const extras = !expanded && [
    recommendedTags.length && `${recommendedTags.length} ${recommendedTags.length === 1 ? "tag" : "tags"}`,
    videos.length && `${videos.length} ${videos.length === 1 ? "video" : "videos"}`,
  ].filter(Boolean).join(" · ");
  return <>
    {(headline || tips) && <div className={s.strategy}>
      {headline && <strong>{headline}</strong>}
      {tips && lead && <div id={id}><SimpleMarkdown content={expanded ? tips : lead} className={s.description}/></div>}
      {long && <button type="button" className={g.expand} aria-expanded={expanded} aria-controls={id} onClick={() => setExpanded(!expanded)}
        aria-label={expanded ? "Collapse strategy" : "Read full strategy"} aria-describedby={extras ? id+"-extras" : undefined}>
        <span>{expanded ? <>Collapse strategy<ChevronUp size={13}/></> : <>Read full strategy<ChevronDown size={13}/></>}</span>
        {extras && <span id={id+"-extras"} className={s.subtle}>{extras}</span>}
      </button>}
    </div>}
    {(!long || expanded) && children}
  </>;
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
      <Strategy entry={entry}>
        {tags}
        {entry.videos.length > 0 && <div className={s.chapters}>
          {entry.videos.map((video,i) => <GuideVideoLink key={video.url} url={video.url} position={i+1}/>)}
        </div>}
      </Strategy>
    </div>
  </details>;
}
