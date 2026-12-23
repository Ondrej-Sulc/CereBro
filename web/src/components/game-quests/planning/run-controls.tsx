"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, ArrowUpRight, BookOpen, Check, ChevronDown, Copy, Flag, FolderOpen, Info, Link2, LockKeyhole,
  PencilLine, Plus, Save, Share2, ShieldCheck, Star, Target, Undo2, Unlink, X,
} from "lucide-react";
import { RUN_TITLE_MAX } from "@/lib/explorer-quest-runs/types";
import { effectiveTeamLimit } from "@/lib/explorer-planning/guide-rules";
import type { PlanGuide } from "@/lib/explorer-planning/guide-types";
import { planHref } from "./run-draft";
import { ObjectivePreview } from "./objective-preview";
import { GuideVideoLink, PlanDialog, guideLabels, pairedTitle } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";
import h from "./run-header.module.css";

type Control = { planner:Planner; close:()=>void };
const labelOf = (guide:PlanGuide) => guide.shortTitle || guide.title;

function GuideFacts({ guide, planner, inPicker = false }: { guide:PlanGuide; planner:Planner; inPicker?:boolean }) {
  const end = planner.source.encounters.find(fight => fight.id === guide.rules.endEncounterId);
  const required = Object.entries(guide.rules.required ?? {});
  const names = inPicker ? required.map(([from,to]) => planner.source.nodes[from]?.labels?.[to]).filter(Boolean) : [];
  const lockLabel = !inPicker ? "Path locked" : names.length === required.length
    ? `${names.join(" → ")} required` : `${required.length} required`;
  const labels = guideLabels(guide);
  const suggested = (inPicker || planner.readOnly) && guide.recommendations.length > 0;
  if (!labels.length && !required.length && !end && !suggested) return null;
  return <span className={s.facts}>
    {labels.map(label => <span key={label}>{label}</span>)}
    {required.length > 0 && <span data-tone="required"><LockKeyhole size={12}/>{lockLabel}</span>}
    {end && <span data-tone="end"><Flag size={12}/>Ends at {end.name}</span>}
    {suggested && <span data-tone="suggested"><Star size={12}/>{guide.recommendations.length} suggested</span>}
  </span>;
}

function Objectives({ planner, close }: Control) {
  const { guide, start, guides } = planner;
  return <PlanDialog title="Planning objective" close={close} large>
    <div className={s.dialogBody}>
      <div className={s.objectives}>
        {guides.filter(option => !option.hiddenFromPicker || option.scopeKey === guide.scopeKey).map(option => {
          const active = option.scopeKey === guide.scopeKey;
          const limit = effectiveTeamLimit(planner.source, option);
          return <button type="button" key={option.scopeKey} data-objective={option.slug}
            aria-pressed={active} disabled={!planner.canChangeObjective} onClick={() => { if (active || start(option, "switch")) close(); }}>
            <span className={s.objectiveName}>{labelOf(option)}{active && <Check size={17}/>}</span>
            <ObjectivePreview option={option} planner={planner}/>
            {option.shortTitle && option.title !== option.shortTitle && <small>{option.title}</small>}
            {option.description && <span className={s.description}>{option.description}</span>}
            {option.scopeKey === "base" && !option.description && <span className={s.baseInfo}>
              Plan your own run with the quest’s standard rules.
            </span>}
            <GuideFacts planner={planner} guide={option} inPicker/>
            {option.requiredTeam ? <small>All {option.requiredTeam.members.length} required · {option.requiredTeam.stars}★</small>
              : option.unlimitedSwaps ? <small>Unlimited swaps</small>
              : Number.isFinite(limit) && <small>Team of up to {limit}</small>}
          </button>;
        })}
      </div>
    </div>
  </PlanDialog>;
}

function MyRuns({ planner, close }: Control) {
  const { draft, guide, saved, runs, source, guides, start, rename, canSwitch } = planner;
  const [name,setName] = useState(draft.title);
  return <PlanDialog title="My runs" close={close}>
    <div className={s.dialogBody}>
      <form className={h.rename} onSubmit={event => {
        event.preventDefault();
        if (!name.trim() || name.trim() === draft.title) return;
        rename(name.trim());
        close();
      }}>
        <label className={s.nameField}>Run name
          <input type="text" value={name} maxLength={RUN_TITLE_MAX} onFocus={event => event.currentTarget.select()}
            onChange={event => setName(event.target.value)}/>
        </label>
        <button type="submit" className={s.primary} disabled={!name.trim() || name.trim() === draft.title}>
          <PencilLine size={16}/>Rename
        </button>
      </form>
      <div className={h.runOptions}>
        <button type="button" className={s.secondary} disabled={!canSwitch} aria-label="New run" onClick={() => { if (start(guide, "empty")) close(); }}>
          <Plus size={17}/>New run
        </button>
        <button type="button" className={s.secondary} disabled={!canSwitch} onClick={() => { if (start(guide, "copy")) close(); }}>
          <Copy size={16}/>Duplicate
        </button>
      </div>
      {runs.length === 0 ? <p className={s.subtle}>Save your first run to return to its route and picks.</p> : <div className={s.runList}>
        <h3 className={s.subheading}>Switch runs · {runs.length}</h3>
        {runs.map(run => <a key={run.id} href={canSwitch ? planHref(source, {run:run.id}) : undefined}
          aria-disabled={!canSwitch}
          aria-current={saved?.id === run.id ? "page" : undefined}>
          <div>
            <strong>{run.title}</strong>
            <small>{guides.find(option => option.scopeKey === run.scopeKey)?.title ?? "Previous objective"} · {run.updatedAt.slice(0,10)}</small>
          </div>
          {run.id === saved?.id ? <Check size={15}/> : <ArrowUpRight size={15}/>}
        </a>)}
      </div>}
      {/* A document visit both triggers the unsaved-drafts guard and reads a fresh private library. */}
      {planner.profileId && <a className={h.plansLink} href={canSwitch ? "/planning/quests" : undefined}
        aria-disabled={!canSwitch}>All my plans<ArrowUpRight size={16}/></a>}
    </div>
  </PlanDialog>;
}

function ShareRun({ planner, close }: Control) {
  const { source, saved, focused, notice, share, busy, canShare, draft } = planner;
  const [copy, setCopy] = useState<"idle"|"success"|"fallback">("idle");
  const path = saved?.shareToken ? planHref(source, {share:saved.shareToken, fight:draft.dirty ? undefined : focused?.id}) : null;
  const address = path ? new URL(path, window.location.origin).href : "";
  return <PlanDialog title="Share this run" close={close}>
    <div className={s.dialogBody}>
      <p className={s.description}>
        Anyone with the link can see your run name, active route and picks. Other branches and your roster stay private.
        {" "}While this run is shared, its active counter picks can contribute to anonymous usage percentages.
      </p>
      <p className={s.rules}>{address
        ? "The link shows your last save. Autosave is off while sharing. Stop sharing before saving private changes."
        : "Creating a link turns off autosave. Choose Save run to publish later edits."}</p>
      {address ? <>
        <label className={s.nameField}>Read-only link<input className="ph-no-capture ph-mask" readOnly value={address} onFocus={event => event.currentTarget.select()}/></label>
        <div className={s.actionRow}>
          <button type="button" className={s.primary} onClick={async () => {
            try { await navigator.clipboard.writeText(address); setCopy("success"); }
            catch { setCopy("fallback"); }
          }}>{copy === "success" ? <><Check size={16}/>Copied</> : <><Copy size={16}/>Copy link</>}</button>
          <button type="button" className={s.secondary} disabled={busy || !canShare} onClick={() => {setCopy("idle"); void share(false);}}><Unlink size={16}/>Stop sharing</button>
        </div>
        {copy === "fallback" && <p role="status" className={s.subtle}>Select the link above to copy it manually.</p>}
      </> : <button type="button" className={s.primary} disabled={!canShare}
        onClick={() => void share(true)}><Link2 size={16}/>Create link</button>}
      {notice && <p role="status" className={notice.kind === "error" ? s.warning : s.subtle}>{notice.text}</p>}
    </div>
  </PlanDialog>;
}

function QuestHeading({ source }: Pick<Planner,"source">) {
  // The source title also identifies a saved run. Split it for display only.
  const parts = source.title.split(" · ");
  const variant = /^(Normal|Hard|Legendary|Progression rank .+)$/i.test(parts.at(-1)!);
  const take = variant || source.ref.kind === "tower" ? 2 : 1;
  const title = parts.slice(-take).join(" · ");
  const context = parts.slice(0,-take).join(" · ");
  const destination = source.ref.kind === "tower" ? "Block details" : "Quest Explorer";
  const back = /^\d+\.\d+\.\d+$/.test(context) ? `${destination} · ${context}` : context || destination;
  return <div className={h.heading}>
    <a href={source.explorerHref} aria-label={back.includes(destination) ? back : `${back}, back to ${destination}`}>
      <ArrowLeft size={16}/>{back}
    </a>
    <h1 aria-label={source.title}>{title}</h1>
  </div>;
}

type SaveStatus = {
  label:string;
  tone?:"saved" | "saving" | "pending" | "warning";
  hint?:string;
  review?:boolean;
};

function saveStatus(planner:Planner, compact:boolean):SaveStatus {
  const { saved, draft, busy, profileId, autosaving, offline, saveError, invalid, recovery, needsSave } = planner;
  if (busy || autosaving) return { label:"Saving…", tone:"saving" };
  if (recovery || saveError?.kind === "conflict") return {
    label:"Review", tone:"warning", review:true, hint:recovery ? "Review local draft" : "Review save conflict",
  };
  if (!profileId) return { label:"Sign in to save" };
  if (saved && !draft.dirty) return { label:"Saved", tone:"saved" };
  if (offline) return { label:"Offline · pending", tone:"warning" };
  if (invalid && draft.dirty) return {
    label:planner.tooMany ? "Over limit" : "Not saved", tone:"warning", hint:"Resolve the team issue to save",
  };
  if (saveError || (draft.createKey && planner.notice?.recover)) return { label:"Retry save", tone:"warning" };
  if (saved && !saved.shareToken && !needsSave) {
    return { label:"Pending", tone:"pending", hint:"Autosave pending. Save now" };
  }
  return { label:compact ? "Save" : "Save run", hint:saved?.shareToken ? "Save and update the shared link" : undefined };
}

function reviewSaveOptions() {
  const panel = document.querySelector<HTMLElement>("[data-plan-save-options]");
  panel?.focus({preventScroll:true});
  panel?.scrollIntoView?.({block:"start"});
}

export function SaveRunButton({ planner, compact = false }: { planner:Planner; compact?:boolean }) {
  const { label, tone, hint, review } = saveStatus(planner, compact);
  return <>
    {planner.undo && <button type="button" className={`${s.secondary} ${h.undo}`} data-plan-undo
      title="Undo last change" onClick={planner.undo} disabled={!planner.canEdit}>
      <Undo2 size={16}/>Undo
    </button>}
    <button type="button" className={`${s.primary} ${h.save}`} disabled={!review && !planner.canSave}
      onClick={review ? reviewSaveOptions : () => void planner.save()} title={hint}
      data-plan-save data-tone={tone} aria-live={compact ? undefined : "polite"}>
      {tone === "saved" ? <Check size={16}/> : !tone && !compact && <Save size={17}/>}{label}
    </button>
  </>;
}

function SaveOptions({ planner }: { planner:Planner }) {
  const { recovery, saveError, notice, saved, draft, invalid, needsSave } = planner;
  const hasRecovery = !!recovery;
  useEffect(() => {
    // Let the initial fight jump settle before bringing the draft decision into view.
    if (!hasRecovery || !window.requestAnimationFrame) return;
    const frame = window.requestAnimationFrame(reviewSaveOptions);
    return () => window.cancelAnimationFrame(frame);
  }, [hasRecovery]);
  if (planner.readOnly) return null;
  if (recovery) return <div className={`${s.notice} ${h.recovery}`} data-plan-save-options tabIndex={-1}>
    <p role="status">Unsaved changes in this tab for <strong className="ph-no-capture ph-mask">{recovery.title}</strong>.{" "}
      {recovery.asNew ? "Restore as a new run to keep the saved version unchanged." : "Restore to review before saving."}
    </p>
    <div className={s.actionRow}>
      <button type="button" className={s.primary} data-plan-restore onClick={planner.restoreRecovery}>Restore</button>
      <button type="button" className={s.secondary} data-plan-discard onClick={planner.dismissRecovery}>Discard</button>
    </div>
  </div>;
  if (saveError || notice?.recover) return <div className={`${s.warning} ${h.recovery}`} data-plan-save-options tabIndex={-1} role="alert">
    <p>{saveError?.text ?? notice?.text}</p>
    <div className={s.actionRow}>
      {saveError?.kind === "conflict" && <button type="button" className={s.secondary} data-plan-save-as-new
        disabled={!planner.canSaveAsNew} onClick={() => void planner.saveAsNew()}>Save as new run</button>}
      {saved && saveError?.kind === "conflict"
        ? <Link href={planHref(planner.source, {run:saved.id})} prefetch={false} target="_blank" rel="noopener noreferrer">
          Open saved run<ArrowUpRight size={13}/>
        </Link>
        : <Link href="/planning/quests" prefetch={false} target="_blank" rel="noopener noreferrer">Check My Plans<ArrowUpRight size={13}/></Link>}
    </div>
  </div>;
  if (invalid && draft.dirty) return <p className={s.rules}>Changes pending. Resolve the team issue to save.</p>;
  if (saved?.shareToken) return <p className={s.rules}>Autosave is off while sharing. Saving updates the existing link.</p>;
  if (needsSave) return <p className={s.rules}>Review your restored changes, then choose Save run to resume autosave.</p>;
  return null;
}

function RunActions({ planner, onRuns, onShare }: { planner:Planner; onRuns:()=>void; onShare:()=>void }) {
  const { source, saved, readOnly, canSwitch, canShare, guide, draft } = planner;
  const base = guide.scopeKey === "base" ? source.title : labelOf(guide);
  const suffix = / · (Run \d+)$/.exec(draft.title);
  const name = suffix && draft.title === base.slice(0, RUN_TITLE_MAX - suffix[0].length) + suffix[0]
    ? suffix[1] : draft.title;
  return <div className={h.actions}>
    {readOnly ? <>
      <div className={`${h.sharedName} ph-no-capture ph-mask`}>
        <span><ShieldCheck size={14}/>Read only</span>
        <strong>{name}</strong>
      </div>
      <a className={s.primary} href={planHref(source, {objective:guide.scopeKey})}><Plus size={17}/>Plan my run</a>
    </> : <>
      <button type="button" className={`${s.secondary} ${h.runMenu} ph-no-capture ph-mask`}
        aria-haspopup="dialog" aria-label={`My runs, ${name}${draft.dirty ? ", unsaved" : ""}`}
        title="Manage runs" onClick={onRuns} disabled={!canSwitch}>
        <FolderOpen size={18}/><span>{name || "Name your run"}</span>
        {draft.dirty && !planner.autosaving && <small className={saved && !saved.shareToken ? "sr-only" : undefined}>Unsaved</small>}
        <ChevronDown size={16}/>
      </button>
      {saved && <button type="button" className={`${s.secondary} ${h.share}`} data-shared={!!saved.shareToken}
        aria-haspopup="dialog" title={canShare ? "Share this run" : "Save your changes to share"} aria-label="Share this run"
        disabled={!canShare || !canSwitch} onClick={onShare}>
        {saved.shareToken ? <><Link2 size={16}/>Shared</> : <><Share2 size={16}/>Share</>}
      </button>}
      <SaveRunButton planner={planner}/>
    </>}
  </div>;
}

function RouteOptions({ planner, onObjectives }: { planner:Planner; onObjectives:()=>void }) {
  const { guide, guides, readOnly, canChangeObjective } = planner;
  const canChoose = !readOnly && guides.some(option => !option.hiddenFromPicker && option.scopeKey !== guide.scopeKey);
  const required = Object.keys(guide.rules.required ?? {}).length > 0;
  return <div className={h.options}>
    {canChoose ? <button type="button" className={`${s.secondary} ${h.objective}`}
      aria-haspopup="dialog" onClick={onObjectives} disabled={!canChangeObjective} aria-label={`Choose objective, ${guide.title}`}>
      <Target size={17}/>{labelOf(guide)}<ChevronDown size={16}/>
    </button> : guide.scopeKey !== "base" && <strong>{guide.title}</strong>}
    <GuideFacts guide={guide} planner={planner}/>
    {guide.demo && <span className={s.warning}>Local preview</span>}
    {required && <span className={h.locked}><LockKeyhole size={14}/>Pink dashes mark blocked paths</span>}
  </div>;
}

const introKey = "cerebro:explorer:plan-help-seen";

export function RunHeader({ planner, onViewGuide }: { planner:Planner; onViewGuide:()=>void }) {
  const { source, saved, readOnly, guide, route, advice, guideVideo, variants } = planner;
  const [dialog, open] = useState<"runs" | "share" | "objectives" | null>(null);
  const close = () => open(null);
  const [expanded, setExpanded] = useState(false);
  const [intro, setIntro] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const detailsId = useId();
  const firstPlan = !readOnly && !saved && !planner.recovery && !planner.runs.length && route.encounters.length > 0;
  useEffect(() => {
    if (!firstPlan) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        if (window.localStorage.getItem(introKey)) return;
        window.localStorage.setItem(introKey,"1");
        setIntro(true);
      } catch { /* Help remains available from the toolbar without storage. */ }
    });
    return () => {active = false;};
  }, [firstPlan]);
  const alternative = !readOnly && route.sections.some(section => section.kind === "choice" &&
    section.options.some(option => !option.locked && !option.selected));
  const hasSuggestions = !readOnly && guide.recommendations.length > 0;
  const notices = new Set(source.notices);
  if (route.gates.length) notices.add(`Gates · ${route.gates.join(", ")}`);
  if (route.swapNodes.length) notices.add(`Champion swaps · ${route.swapNodes.length}`);
  const unknown = guide.championRequirement && !guide.championRequirement.resolved;
  const steps = !readOnly && route.encounters.length > 0 && <span>
    {alternative && "Tap a path to set your route. "}
    {source.ref.kind === "tower" ? "Select a floor" : "Open a fight"} and pick a champion under <strong>Choose counter</strong>.
    {" "}{!planner.profileId ? <strong>Sign in to save</strong>
      : saved?.shareToken ? <>Choose <strong>Save run</strong> to update the shared link.</>
      : !saved || planner.needsSave ? <>Choose <strong>Save run</strong> once. Later edits save automatically.</>
      : "Edits to this private run save automatically."}
  </span>;
  const hasNotes = !!steps || hasSuggestions || notices.size > 0;
  const hasGuide = !!(advice || guideVideo);
  const label = readOnly ? (hasGuide ? "Guide & notes" : "Route notes")
    : hasGuide ? (variants.length > 1 ? "Help & guides" : "Help & guide") : "Plan help";
  return <>
    <header className={h.header}>
      <div className={h.toolbar}>
        <QuestHeading source={source}/>
        {(hasGuide || hasNotes) && <button type="button" ref={trigger} className={h.reference} aria-expanded={expanded}
          aria-controls={detailsId} onClick={() => { setIntro(false); setExpanded(value => !value); }}>
          {hasGuide ? <BookOpen size={17}/> : <Info size={16}/>}{label}<ChevronDown size={15}/>
        </button>}
        <RunActions planner={planner} onRuns={() => open("runs")} onShare={() => open("share")}/>
      </div>
      <SaveOptions planner={planner}/>
      {unknown && <p className={s.rules}>Some champion restrictions can’t be verified here. Check your team against the in-game rules.</p>}
      {intro && firstPlan && !expanded && <div className={h.hint}>
        {steps}
        <button type="button" aria-label="Dismiss planning tip" onClick={() => {
          setIntro(false);
          trigger.current?.focus({preventScroll:true});
        }}><X size={16}/></button>
      </div>}
      {(hasGuide || hasNotes) && <section className={h.details} id={detailsId} hidden={!expanded} aria-label={label}>
        {steps}
        {advice && <div className={h.guideInfo}>
          <div>Active guide · <strong>{pairedTitle(advice)}</strong></div>
          Optional tips and recommended counters appear where available.{" "}
          {variants.length > 1 ? "Switching guides keeps your route and picks." : "Your route and picks stay unchanged."}
        </div>}
        {hasGuide && <div className={h.links}>
          {advice && <button type="button" className={s.secondary} onClick={onViewGuide}>
            <BookOpen size={16}/>{variants.length > 1 ? `Choose guide (${variants.length})` : "View fight guide"}
          </button>}
          {guideVideo && <GuideVideoLink url={guideVideo}/>}
        </div>}
        {hasSuggestions && <section className={h.suggestions} aria-label="Suggested routes">
          {guide.recommendations.map(option => {
            const active = Object.entries(option.choices).every(([from,to]) => route.choices[from] === to);
            return <button key={option.slug} type="button" className={s.secondary}
              disabled={!planner.canEdit || active} onClick={() => planner.recommend(option.choices)}>
              <Star size={15}/>{active ? "Suggested" : "Use suggestion"} · {option.title}
            </button>;
          })}
        </section>}
        {notices.size > 0 && <ul>{[...notices].map(note => <li key={note}>{note}</li>)}</ul>}
      </section>}
      <RouteOptions planner={planner} onObjectives={() => open("objectives")}/>
    </header>
    {dialog === "runs" && <MyRuns planner={planner} close={close}/>}
    {dialog === "share" && <ShareRun planner={planner} close={close}/>}
    {dialog === "objectives" && <Objectives planner={planner} close={close}/>}
  </>;
}
