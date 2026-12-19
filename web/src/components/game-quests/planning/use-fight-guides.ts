import { useEffect, useMemo, useState } from "react";
import type { EncounterGuide, PlanGuide } from "@/lib/explorer-planning/guide-types";
import type { Draft } from "./run-draft";
import type { PlanScreenProps } from "./scene";
import { adviceLabels } from "./plan-ui";

// Preference is local to this tab. The guide key is public and scoped to the
// map and objective. No account, run or share identifiers enter storage.
function preference(guide:PlanGuide) {
  const variants = guide.advice;
  return variants && variants.length > 1 ? "cerebro:guide:" + variants[0].key : null;
}

export function useFightGuides(draft:Draft, {guides,scopeKey,workspace,location}:PlanScreenProps) {
  const {champions,readOnly} = workspace;
  // A refresh can replace or withdraw advice without remounting this draft.
  // Take only the active objective and route from the draft, never old content.
  const {route} = draft;
  const guide = guides.find(option => option.scopeKey === draft.guide.scopeKey);
  const variants = guide?.advice ?? [];
  const addressed = guides.find(option => option.scopeKey === scopeKey);
  const request = location.guide && addressed?.advice?.find(option => option.slug === location.guide)?.key;
  const [choices,setChoices] = useState({request, values:new Map<string,string>()});
  const key = guide && preference(guide);
  const selected = (key && choices.request === request && choices.values.get(key)) || request;
  const advice = variants.find(option => option.key === selected) ?? variants[0];
  useEffect(() => {
    // Keep the first render identical to the server even when restoring another variant.
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const restored = new Map<string,string>();
      try {
        for (const option of guides) {
          const item = preference(option);
          const saved = item && window.sessionStorage.getItem(item);
          if (item && saved && option.advice?.some(variant => variant.key === saved)) restored.set(item,saved);
        }
      } catch { /* The explicit address still applies with storage disabled. */ }
      const target = addressed && preference(addressed);
      if (request && target) restored.set(target,request);
      if (restored.size) setChoices(current => ({
        request, values:current.request === request ? new Map([...restored,...current.values]) : restored,
      }));
    });
    return () => {active = false;};
  }, [guides,request,addressed]);

  function chooseAdvice(value:string) {
    const option = variants.find(option => option.key === value);
    if (!key || !option) return;
    setChoices(current => ({request,values:new Map(current.values).set(key,value)}));
    try { window.sessionStorage.setItem(key,value); }
    catch { /* Storage is optional. The choice still survives fight and objective changes. */ }
    // On an explicitly addressed guide only, keep refresh in sync with the
    // switch. Read the live URL so a saved run or fight can never be lost.
    const url = new URL(window.location.href);
    if (!readOnly && url.searchParams.has("guide")) {
      if (option.slug) url.searchParams.set("guide",option.slug);
      else url.searchParams.delete("guide");
      window.history.replaceState(window.history.state,"",url);
    }
  }

  // An optional variant replaces the whole presentation, including intentionally
  // empty fights. Gameplay eligibility always uses the untouched draft.guide.
  const display = advice ?? guide;
  const guidance = useMemo(() => {
    const result = new Map<string,EncounterGuide>();
    if (!display) return result;
    const playable = new Set(champions.map(champion => champion.id));
    for (const {id} of route.encounters) {
      const entry = display.encounters[id];
      if (!entry) continue;
      const counterIds = [...new Set(entry.counterIds.filter(id => playable.has(id)))];
      const recommendedTags = entry.recommendedTags?.filter(tag => tag.trim());
      const headline = entry.headline?.trim() || null;
      const tips = entry.tips?.trim() || null;
      if (headline || tips || counterIds.length || recommendedTags?.length || entry.videos.length ||
          (entry.difficulty && entry.difficulty !== "NORMAL") || (advice && adviceLabels(entry.restrictions).length)) {
        result.set(id,{...entry,counterIds,recommendedTags,headline,tips});
      }
    }
    return result;
  },[champions,route,display,advice]);
  // Community picks can exist even for a fight without authored advice.
  return {advice,variants,chooseAdvice,guidance,guideVideo:display?.videoUrl,counterStats:display?.counterStats};
}
