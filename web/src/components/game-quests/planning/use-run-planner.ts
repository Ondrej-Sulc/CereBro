"use client";

import { useEffect, useRef, useState } from "react";
import { saveExplorerRun, setExplorerRunShared } from "@/app/actions/explorer-quest-runs";
import { effectiveTeamLimit } from "@/lib/explorer-planning/guide-rules";
import type { PlanGuide } from "@/lib/explorer-planning/guide-types";
import { RouteError } from "@/lib/explorer-planning/route";
import { isSoloRoute, routeEditConflict, routeEligibilityConflict } from "@/lib/explorer-planning/route-eligibility";
import type { RouteChoices, RouteTarget } from "@/lib/explorer-planning/route-types";
import type { ExplorerRun, RunPick, RunSelection } from "@/lib/explorer-quest-runs/types";
import {
  activeTeam, applySuggestion, changeFight, newTitle, planHref, progressOf, resumeGuestDrafts, routeThrough,
  signInWithDraft, startDraft, swapConflict, type Draft,
} from "./run-draft";
import type { PlanScreenProps } from "./scene";
import { useFightGuides } from "./use-fight-guides";
import { useRunRecovery } from "./use-run-recovery";
import { useAutosave, useRunWrites, type Notice } from "./use-run-writes";

export type Planner = ReturnType<typeof useRunPlanner>;

export function useRunPlanner(props:PlanScreenProps) {
  const { source, guides, workspace, scopeKey, location } = props;
  const { readOnly, profileId, champions } = workspace;
  const [runs, setRuns] = useState(workspace.runs);
  const resumeRun = !readOnly && !!workspace.run && location.run === workspace.run.id &&
    !location.fight && !location.region && !location.node && !location.path && !location.guide && !location.resume;
  const [draft, setDraft] = useState(() => {
    const initial = startDraft(source, guides.find(option => option.scopeKey === scopeKey)!,
      workspace.runs, location, workspace.run);
    if (resumeRun) {
      const unfinished = initial.route.encounters.find(fight => !initial.selections[fight.id]?.counter);
      if (unfinished) initial.focus = unfinished.id;
    }
    return initial;
  });
  const [otherDrafts, setOtherDrafts] = useState(new Map<string, Draft>());
  const [inspected, setInspected] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [undoDraft,setUndoDraft] = useState<Draft | null>(null);
  const signingIn = useRef(false);
  const { guide, route, saved, focus, selections } = draft;
  const { recovery, restoreRecovery, dismissRecovery, clearRecovery } = useRunRecovery(props,draft,otherDrafts);
  const { write, writing, pauseAutosave, busy, autosaving, offline, saveError, needsSave } = useRunWrites(saved,setNotice);
  const fightGuides = useFightGuides(draft,props);
  const focused = route.encounters.find(fight => fight.id === focus);
  const team = activeTeam(draft), limit = effectiveTeamLimit(source, guide);
  const tooMany = team.size > limit;
  const solo = isSoloRoute(source);
  const pairedPrefight = solo || !!guide.unlimitedSwaps;
  const swapIssue = swapConflict(draft);
  const conflict = swapIssue ?? (readOnly ? null : routeEligibilityConflict(source,draft,champions));
  const canEdit = !readOnly && !busy && !recovery;
  const canSwitch = canEdit && !autosaving;
  const unsaved = draft.dirty || [...otherDrafts.values()].some(entry => entry.dirty);
  // An owner can keep an unchanged old assignment while correcting other picks.
  const invalid = tooMany || !!swapIssue || !draft.title.trim() || !!routeEditConflict(source,draft,champions);
  const writable = canSwitch && !offline && !invalid;
  const canSave = writable && (!saved || draft.dirty) && saveError?.kind !== "conflict";
  const canSaveAsNew = writable && !!profileId && !!saved && draft.dirty && !!saveError;
  const canShare = !!saved && canSwitch && !offline && (!!saved.shareToken || (!draft.dirty && !tooMany)) && !guide.demo;
  // Publishing changes to an existing public link always takes an explicit save.
  const automatic = canSave && !!profileId && !!saved && !saved.shareToken && !saveError && !needsSave;
  const canChangeObjective = canSwitch && !automatic;
  useAutosave(draft,automatic,() => save("automatic"));

  useEffect(() => {
    if (!unsaved || readOnly) return;
    const preventLoss = (event: BeforeUnloadEvent) => {
      if (signingIn.current) { signingIn.current = false; return; }
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", preventLoss);
    return () => window.removeEventListener("beforeunload", preventLoss);
  }, [unsaved, readOnly]);

  useEffect(() => {
    if (!location.resume || readOnly || workspace.run) return;
    let active = true;
    const nonce = location.resume;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const restored = resumeGuestDrafts(source, guides, scopeKey, nonce);
        setDraft(restored.draft);
        setOtherDrafts(restored.others);
        const text = restored.others.size ? "Drafts restored. Switch objectives to return to your other picks." : "Draft restored.";
        setNotice({ kind:"info", text:text + (profileId ? " Save to keep this run on your profile." : " Sign in to save.") });
      } catch {
        setNotice({ kind:"error", text:"This sign-in draft is missing or out of date. Check tab storage and reload to try again. Your saved runs are unchanged." });
        return;
      }
      const url = new URL(window.location.href);
      url.searchParams.delete("resume");
      window.history.replaceState(null, "", url);
    });
    return () => { active = false; };
  }, [location, profileId, readOnly, source, guides, workspace, scopeKey]);

  function address(next: Draft) {
    if (readOnly) return;
    const href = planHref(source, {
      run:next.saved?.id, objective:next.guide.scopeKey !== "base" ? next.guide.scopeKey : undefined,
      path:!next.saved && next.route.pathIndex !== null ? String(next.route.pathIndex) : undefined,
      fight:next.focus ?? undefined,
      guide:location.guide && next.guide.scopeKey === guide.scopeKey ? fightGuides.advice?.slug : undefined,
    });
    window.history.replaceState(null, "", href);
  }

  function objectiveDraft(option:PlanGuide) {
    if (option.scopeKey === guide.scopeKey) return draft;
    return otherDrafts.get(option.scopeKey) ?? startDraft(source, option, runs);
  }

  function start(guide: PlanGuide, mode: "switch" | "empty" | "copy") {
    if (!canSwitch || writing.current || (mode === "switch" && !canChangeObjective)) return false;
    if (mode === "empty" && draft.dirty && !window.confirm("Start a new run and discard the unsaved changes in this run?")) return false;
    const next = mode === "copy"
      ? { ...draft, title:newTitle(source, guide, runs), saved:null, dirty:true, createKey:undefined,
        copyOf:saved ? { id:saved.id, revision:saved.revision } : draft.copyOf }
      : mode === "switch" ? objectiveDraft(guide) : startDraft(source, guide, runs);
    if (guide.scopeKey !== draft.guide.scopeKey) {
      const book = new Map(otherDrafts);
      book.set(draft.guide.scopeKey, draft);
      book.delete(guide.scopeKey);
      setOtherDrafts(book);
    }
    if (mode === "empty") clearRecovery(draft);
    setUndoDraft(null);
    setDraft(next); setInspected(null); address(next);
    setNotice(mode === "switch" && draft.dirty ? { kind:"info", text:"Your previous choices are kept in this tab. Switch objectives to return." } : null);
    return true;
  }

  function inspect(node: string) {
    if (!Object.hasOwn(source.nodes, node)) return;
    setInspected(node);
    setNotice(null);
  }

  function showFight(id: string) {
    if (!route.encounters.some(e => e.id === id)) return;
    setDraft(current => ({ ...current, focus:id }));
    address({...draft,focus:id});
    setInspected(null); setNotice(null);
  }

  function target(target: RouteTarget) {
    if (busy || recovery) return;
    const selected = "encounterId" in target ? source.encounters.find(fight => fight.id === target.encounterId) : undefined;
    const node = "node" in target ? target.node : "to" in target ? target.to : selected?.nodeId;
    if (!node || !Object.hasOwn(source.nodes, node)) return;
    if (readOnly) {
      const hit = route.encounters.find(f => f.id === selected?.id || f.nodeId === node);
      if (hit) showFight(hit.id);
      else inspect(node);
      return;
    }
    try {
      const next = routeThrough(source, draft, target);
      const currentIds = source.nodes[node].encounterIds;
      let focus = next.route.encounters.find(e => e.id === selected?.id || currentIds.includes(e.id));
      const changed = next.route.nodes.join("|") !== route.nodes.join("|");
      if (("from" in target || changed) && !focus) {
        const index = next.route.nodes.indexOf(node);
        const ids = new Set(next.route.nodes.slice(index).flatMap(id => source.nodes[id].encounterIds));
        focus = next.route.encounters.find(fight => ids.has(fight.id));
      }
      const updated = { ...next, focus:focus?.id ?? next.focus };
      if (changed) setUndoDraft(draft);
      setDraft(updated);
      setInspected(focus ? null : node);
      setNotice(changed ? { kind:"info", text:`Route updated · ${next.route.encounters.length} fights` } : null);
      if (focus) address(updated);
    } catch (error) {
      setInspected(node);
      setNotice({ kind:"error", text:error instanceof RouteError ? error.message : "The route could not be changed." });
    }
  }

  function recommend(choices: RouteChoices) {
    if (!canEdit) return;
    try {
      const next = applySuggestion(source, draft, choices);
      if (next.route.nodes.join("|") !== route.nodes.join("|")) setUndoDraft(draft);
      setDraft(next); setInspected(null); address(next);
      setNotice({ kind:"info", text:"Suggested route applied. You can still change any optional branch." });
    } catch {
      setNotice({ kind:"error", text:"This suggestion no longer matches the map." });
    }
  }

  function updateFight(id: string, patch: Partial<RunSelection>) {
    if (!canEdit || !route.encounters.some(fight => fight.id === id)) return;
    const previous = selections[id];
    const replacing = ("counter" in patch && previous?.counter) || ("prefight" in patch && previous?.prefight);
    setUndoDraft(replacing ? draft : null);
    setDraft(current => changeFight(current, id, patch, pairedPrefight)); setNotice(null);
  }

  function pick(kind: "counter" | "prefight" | "synergy", value: RunPick) {
    if (!canEdit) return;
    if (kind === "synergy") {
      setUndoDraft(null);
      setDraft(current => ({
        ...current, dirty:true, synergyChampionIds:[...new Set([...current.synergyChampionIds, value.championId])],
        synergyStars: value.stars ? {...current.synergyStars,[value.championId]:value.stars} : current.synergyStars,
      }));
      setNotice(null);
    } else if (focused) updateFight(focused.id, { [kind]: value });
  }

  function removeSynergy(id: number) {
    if (!canEdit) return;
    setUndoDraft(draft);
    setDraft(current => {
      const synergyStars = {...current.synergyStars};
      delete synergyStars[id];
      return { ...current, dirty:true, synergyStars, synergyChampionIds:current.synergyChampionIds.filter(other => other !== id) };
    });
    setNotice(null);
  }

  function rename(title: string) {
    if (!canEdit) return;
    setUndoDraft(null);
    setDraft(current => ({ ...current, dirty:true, title })); setNotice(null);
  }

  function undo() {
    if (!canEdit || !undoDraft) return;
    // Restore only the editable fields. An intervening save may have advanced the revision.
    const dirty = autosaving || undoDraft.dirty || undoDraft.saved !== saved;
    const {route, focus, inactiveChoices, selections, synergyChampionIds, synergyStars} = undoDraft;
    const next = {...draft,route,focus,inactiveChoices,selections,synergyChampionIds,synergyStars,dirty};
    setUndoDraft(null);
    if (!dirty) clearRecovery(draft);
    setDraft(next); setInspected(null); setNotice(null); address(next);
  }

  function restore() {
    const restored = restoreRecovery();
    if (!restored) return;
    if (restored.saved) pauseAutosave(restored.saved.id,"restored");
    setUndoDraft(null);
    setDraft(restored); setInspected(null); setNotice(null); address(restored);
  }

  function accept(run: ExplorerRun, mode:"manual" | "automatic" | "separate" | "share") {
    clearRecovery(draft);
    setDraft(current => {
      // Rebase intervening edits onto the revision just acknowledged. Navigating
      // to another fight while saving should neither get lost nor cause a write.
      if (mode === "share" || (mode === "automatic" && current !== draft &&
          (current.title !== draft.title || JSON.stringify(progressOf(current)) !== JSON.stringify(progressOf(draft))))) {
        return {...current,saved:run};
      }
      return {...current,title:run.title,saved:run,copyOf:undefined,createKey:undefined,dirty:false};
    });
    const {id,ref,sourceVersion,title,scopeKey,revision,updatedAt} = run;
    setRuns(previous => [{id,ref,sourceVersion,title,scopeKey,revision,updatedAt}, ...previous.filter(other => other.id !== id)]);
    if (mode !== "automatic") address({...draft,saved:run});
  }

  async function save(mode:"manual" | "automatic" | "separate" = "manual") {
    if (mode === "separate" ? !canSaveAsNew : !canSave) return;
    if (mode === "automatic" && !automatic) return;
    if (!profileId) {
      try {
        const {callbackUrl, loginUrl} = signInWithDraft(source, draft, otherDrafts, fightGuides.advice);
        // Back from canceled authentication must land on the same recoverable
        // address, including when the browser discards this page from memory.
        window.history.replaceState(null, "", callbackUrl);
        signingIn.current = true;
        window.location.assign(loginUrl);
      } catch {
        signingIn.current = false;
        setNotice({ kind:"error", text:"Couldn’t keep all drafts through sign-in. Your edits are still here. Check that this tab can store data, then try again." });
      }
      return;
    }
    await write(mode,() => {
      const updating = mode !== "separate" && saved;
      const createKey = updating ? undefined : draft.createKey ?? window.crypto.randomUUID();
      if (createKey && !draft.createKey) setDraft(current => ({...current, createKey}));
      return saveExplorerRun({
        ...progressOf(draft), profileId, ref:source.ref, sourceVersion:source.version, title:draft.title.trim(),
        scopeKey:guide.scopeKey, ...(updating ? { id:updating.id, revision:updating.revision }
          : {createKey, ...(mode !== "separate" && draft.copyOf && { copyOf:draft.copyOf })}),
      });
    }, run => accept(run,mode), "Run saved");
  }

  async function share(shared: boolean) {
    if (!saved || !canShare || (shared && draft.dirty) || shared === !!saved.shareToken) return;
    await write("share",() => setExplorerRunShared({ id:saved.id, revision:saved.revision, shared }),
      run => accept(run,"share"), shared ? "Read-only link created" : "Sharing stopped");
  }

  return {
    ...fightGuides,
    source, guides, champions, runs, draft, route, guide, saved, focused, selections, resumeRun,
    team, limit, tooMany, solo, pairedPrefight, conflict, inspected, readOnly, profileId, canEdit, canSave, canShare, notice, busy,
    canSwitch, canChangeObjective, autosaving, offline, saveError, invalid, needsSave, canSaveAsNew, saveAsNew:() => save("separate"),
    undo:undoDraft && canEdit ? undo : null, recovery, restoreRecovery:restore, dismissRecovery,
    start, rename, target, inspect, showFight, pick, updateFight, recommend, removeSynergy, save:() => save(), share,
    previewRoute: (option:PlanGuide) => objectiveDraft(option).route,
    explainLocked: (text:string) => setNotice({kind:"error",text}),
    closeInspection: () => { setInspected(null); setNotice(null); },
  };
}
