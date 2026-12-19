"use client";

import { useId, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, ArrowUpRight, BookOpen, Check, ChevronDown, Copy, Flag, FolderOpen, Info, Link2, LockKeyhole, MousePointer2,
  PencilLine, Plus, Save, Share2, ShieldCheck, Star, Target, Unlink,
} from "lucide-react";
import { RUN_TITLE_MAX } from "@/lib/explorer-quest-runs/types";
import type { PlanGuide } from "@/lib/explorer-planning/guide-types";
import { planHref } from "./run-draft";
import { ObjectivePreview } from "./objective-preview";
import { GuideVideoLink, PlanDialog, guideLabels } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";
import h from "./run-header.module.css";

type Control = { planner:Planner; close:()=>void };
const labelOf = (guide:PlanGuide) => guide.shortTitle || guide.title;

function GuideFacts({ guide, planner, showSuggestions = true }: { guide:PlanGuide; planner:Planner; showSuggestions?:boolean }) {
  const end = planner.source.encounters.find(fight => fight.id === guide.rules.endEncounterId);
  const required = Object.entries(guide.rules.required ?? {});
  const names = required.map(([from,to]) => planner.source.nodes[from]?.labels?.[to]).filter(Boolean);
  const labels = guideLabels(guide);
  const suggested = showSuggestions && guide.recommendations.length > 0;
  if (!labels.length && !required.length && !end && !suggested) return null;
  return <span className={s.facts}>
    {labels.map(label => <span key={label}>{label}</span>)}
    {required.length > 0 && <span data-tone="required"><LockKeyhole size={12}/>{names.length === required.length
      ? `${names.join(" → ")} required` : `${required.length} required`}</span>}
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
          return <button type="button" key={option.scopeKey} data-objective={option.slug}
            aria-pressed={active} onClick={() => { if (active || start(option, "switch")) close(); }}>
            <span className={s.objectiveName}>{labelOf(option)}{active && <Check size={17}/>}</span>
            <ObjectivePreview option={option} planner={planner}/>
            {option.shortTitle && option.title !== option.shortTitle && <small>{option.title}</small>}
            {option.description && <span className={s.description}>{option.description}</span>}
            {option.scopeKey === "base" && !option.description && <span className={s.baseInfo}>
              Plan your own run with the quest’s standard rules.
            </span>}
            <GuideFacts planner={planner} guide={option}/>
            {option.requiredTeam ? <small>All {option.requiredTeam.members.length} required · {option.requiredTeam.stars}★</small>
              : option.unlimitedSwaps ? <small>Unlimited swaps</small>
              : option.teamLimit != null && <small>Team of up to {option.teamLimit}</small>}
          </button>;
        })}
      </div>
    </div>
  </PlanDialog>;
}

function MyRuns({ planner, close }: Control) {
  const { draft, guide, saved, runs, source, guides, start, rename } = planner;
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
        <button type="button" className={s.secondary} aria-label="New run" onClick={() => { if (start(guide, "empty")) close(); }}>
          <Plus size={17}/>New run
        </button>
        <button type="button" className={s.secondary} onClick={() => { if (start(guide, "copy")) close(); }}>
          <Copy size={16}/>Duplicate
        </button>
      </div>
      {runs.length === 0 ? <p className={s.subtle}>Save your first run to return to its route and picks.</p> : <div className={s.runList}>
        <h3 className={s.subheading}>Switch runs · {runs.length}</h3>
        {runs.map(run => <a key={run.id} href={planHref(source, {run:run.id})}
          aria-current={saved?.id === run.id ? "page" : undefined}>
          <div>
            <strong>{run.title}</strong>
            <small>{guides.find(option => option.scopeKey === run.scopeKey)?.title ?? "Previous objective"} · {run.updatedAt.slice(0,10)}</small>
          </div>
          {run.id === saved?.id ? <Check size={15}/> : <ArrowUpRight size={15}/>}
        </a>)}
      </div>}
      {/* A document visit both triggers the unsaved-drafts guard and reads a fresh private library. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      {planner.profileId && <a className={h.plansLink} href="/planning/quests">All my plans<ArrowUpRight size={16}/></a>}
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
      {draft.dirty && <p className={s.rules}>{address
        ? "The link shows your last save. Stop sharing now to keep your next save private."
        : "Save your edits before creating a new link."}</p>}
      {address ? <>
        <label className={s.nameField}>Read-only link<input className="ph-no-capture ph-mask" readOnly value={address} onFocus={event => event.currentTarget.select()}/></label>
        <div className={s.actionRow}>
          <button type="button" className={s.primary} onClick={async () => {
            try { await navigator.clipboard.writeText(address); setCopy("success"); }
            catch { setCopy("fallback"); }
          }}>{copy === "success" ? <><Check size={16}/>Copied</> : <><Copy size={16}/>Copy link</>}</button>
          <button type="button" className={s.secondary} disabled={busy} onClick={() => {setCopy("idle"); void share(false);}}><Unlink size={16}/>Stop sharing</button>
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

function RunActions({ planner, onRuns, onShare }: { planner:Planner; onRuns:()=>void; onShare:()=>void }) {
  const { source, saved, readOnly, canEdit, canSave, canShare, profileId, busy, guide, draft, save } = planner;
  const base = guide.scopeKey === "base" ? source.title : labelOf(guide);
  const suffix = / · (Run \d+)$/.exec(draft.title);
  const name = suffix && draft.title === base.slice(0, RUN_TITLE_MAX - suffix[0].length) + suffix[0]
    ? suffix[1] : draft.title;
  const isSaved = !!saved && !draft.dirty;
  const saveLabel = busy ? "Saving…" : !profileId ? "Sign in to save" : isSaved ? "Saved"
    : draft.createKey && planner.notice?.recover ? "Retry save" : "Save run";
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
        title="Manage runs" onClick={onRuns} disabled={!canEdit}>
        <FolderOpen size={18}/><span>{name || "Name your run"}</span>
        {draft.dirty && <small>Unsaved</small>}
        <ChevronDown size={16}/>
      </button>
      {saved && <button type="button" className={`${s.secondary} ${h.share}`} data-shared={!!saved.shareToken}
        aria-haspopup="dialog" title={canShare ? "Share this run" : "Save your changes to share"} aria-label="Share this run"
        disabled={!canShare} onClick={onShare}>
        {saved.shareToken ? <><Link2 size={16}/>Shared</> : <><Share2 size={16}/>Share</>}
      </button>}
      <button type="button" className={`${s.primary} ${h.save}`} disabled={!canSave} onClick={() => void save()}
        data-plan-save data-saved={isSaved} aria-live="polite">
        {isSaved ? <Check size={18}/> : <Save size={17}/>}{saveLabel}
      </button>
    </>}
  </div>;
}

function RouteOptions({ planner, onObjectives }: { planner:Planner; onObjectives:()=>void }) {
  const { guide, guides, readOnly, route, canEdit } = planner;
  const canChoose = !readOnly && guides.some(option => !option.hiddenFromPicker && option.scopeKey !== guide.scopeKey);
  const required = Object.keys(guide.rules.required ?? {}).length > 0;
  const alternative = !readOnly && route.sections.some(section => section.kind === "choice" &&
    section.options.some(option => !option.locked && !option.selected));
  return <div className={h.options}>
    {canChoose ? <button type="button" className={`${s.secondary} ${h.objective}`}
      aria-haspopup="dialog" onClick={onObjectives} disabled={!canEdit} aria-label={`Choose objective, ${guide.title}`}>
      <Target size={17}/>{labelOf(guide)}<ChevronDown size={16}/>
    </button> : guide.scopeKey !== "base" && <strong>{guide.title}</strong>}
    <GuideFacts guide={guide} planner={planner} showSuggestions={readOnly}/>
    {guide.demo && <span className={s.warning}>Local preview</span>}
    {alternative && <span className={h.hint}><MousePointer2 size={14}/>Tap a path or fight to change your route</span>}
    {required && <span className={h.locked}><LockKeyhole size={14}/>Pink dashes mark blocked paths</span>}
    {!readOnly && guide.recommendations.length > 0 && <section className={h.suggestions} aria-label="Current route">
      {guide.recommendations.map(option => {
        const active = Object.entries(option.choices).every(([from,to]) => route.choices[from] === to);
        return <button key={option.slug} type="button" className={s.secondary}
          disabled={!canEdit || active} onClick={() => planner.recommend(option.choices)}>
          <Star size={15}/>{active ? "Suggested" : "Use suggestion"} · {option.title}
        </button>;
      })}
    </section>}
  </div>;
}

export function RunHeader({ planner, onViewGuide }: { planner:Planner; onViewGuide:()=>void }) {
  const { source, saved, readOnly, draft, guide, route, advice, guideVideo, variants } = planner;
  const [dialog, open] = useState<"runs" | "share" | "objectives" | null>(null);
  const close = () => open(null);
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const branches = route.sections.flatMap(section => section.kind === "choice"
    ? section.options.filter(option => option.selected).map(option => option.label) : []);
  const notices = new Set(source.notices);
  if (route.gates.length) notices.add(`Gates · ${route.gates.join(", ")}`);
  if (route.swapNodes.length) notices.add(`Champion swaps · ${route.swapNodes.length}`);
  const unknown = guide.championRequirement && !guide.championRequirement.resolved;
  const hasNotes = branches.length > 0 || notices.size > 0;
  const hasGuide = !!(advice || guideVideo);
  const label = hasGuide ? (hasNotes ? "Guide & notes" : "Guide") : unknown ? "Check entry rules" : "Route notes";
  return <>
    <header className={h.header}>
      <div className={h.toolbar}>
        <QuestHeading source={source}/>
        {(hasGuide || hasNotes) && <button type="button" className={h.reference} aria-expanded={expanded}
          aria-controls={detailsId} onClick={() => setExpanded(value => !value)}>
          {hasGuide ? <BookOpen size={17}/> : <Info size={16}/>}{label}<ChevronDown size={15}/>
        </button>}
        <RunActions planner={planner} onRuns={() => open("runs")} onShare={() => open("share")}/>
      </div>
      {!readOnly && saved?.shareToken && draft.dirty && <p className={s.rules}>Saving updates the existing link.</p>}
      {planner.notice?.recover && <p className={s.warning} role="alert">
        {planner.notice.text}{" "}
        <Link href="/planning/quests" prefetch={false} target="_blank" rel="noopener noreferrer">Check My Plans<ArrowUpRight size={13}/></Link>
      </p>}
      {unknown && <p className={s.rules}>Some champion restrictions can’t be verified here. Check your team against the in-game rules.</p>}
      {(hasGuide || hasNotes) && <section className={h.details} id={detailsId} hidden={!expanded} aria-label={label}>
        {hasGuide && <div className={h.links}>
          {advice && <button type="button" className={s.secondary} onClick={onViewGuide}>
            <BookOpen size={16}/>{variants.length > 1 ? `Fight guides · ${variants.length}` : "View fight guide"}
          </button>}
          {guideVideo && <GuideVideoLink url={guideVideo}/>}
        </div>}
        {branches.length > 0 && <p className={h.branchList} aria-live="polite">
          <strong>Selected route</strong> {branches.join(" → ")}
        </p>}
        {notices.size > 0 && <ul>{[...notices].map(note => <li key={note}>{note}</li>)}</ul>}
      </section>}
      <RouteOptions planner={planner} onObjectives={() => open("objectives")}/>
    </header>
    {dialog === "runs" && <MyRuns planner={planner} close={close}/>}
    {dialog === "share" && <ShareRun planner={planner} close={close}/>}
    {dialog === "objectives" && <Objectives planner={planner} close={close}/>}
  </>;
}
