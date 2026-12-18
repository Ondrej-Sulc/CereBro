"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, ArrowUpRight, BookOpen, Check, ChevronDown, Copy, Flag, FolderOpen, Link2, LockKeyhole,
  PencilLine, Plus, Save, Share2, ShieldCheck, Star, Target, Unlink,
} from "lucide-react";
import { RUN_TITLE_MAX } from "@/lib/explorer-quest-runs/types";
import type { PlanGuide } from "@/lib/explorer-planning/guide-types";
import { planHref } from "./run-draft";
import { ObjectivePreview } from "./objective-preview";
import { GuideVideoLink, PlanDialog, guideLabels } from "./plan-ui";
import type { Planner } from "./use-run-planner";
import s from "./plan.module.css";

type Control = { planner:Planner; close:()=>void };
const labelOf = (guide:PlanGuide) => guide.shortTitle || guide.title;

function GuideFacts({ guide, planner }: { guide:PlanGuide; planner:Planner }) {
  const end = planner.source.encounters.find(fight => fight.id === guide.rules.endEncounterId);
  const required = Object.entries(guide.rules.required ?? {});
  const names = required.map(([from,to]) => planner.source.nodes[from]?.labels?.[to]).filter(Boolean);
  return <span className={s.facts}>
    {guideLabels(guide).map(label => <span key={label}>{label}</span>)}
    {required.length > 0 && <span data-tone="required"><LockKeyhole size={12}/>{names.length === required.length
      ? `${names.join(" → ")} required` : `${required.length} required`}</span>}
    {end && <span data-tone="end"><Flag size={12}/>Ends at {end.name}</span>}
    {guide.recommendations.length > 0 && <span data-tone="suggested"><Star size={12}/>{guide.recommendations.length} suggested</span>}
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
      <label className={s.nameField}>Run name
        <input type="text" value={name} maxLength={RUN_TITLE_MAX}
          onChange={event => setName(event.target.value)} />
      </label>
      <div className={s.actionRow}>
        <button type="button" className={s.primary} disabled={!name.trim()} onClick={() => {
          if (name.trim() !== draft.title) rename(name.trim());
          close();
        }}><Check size={15}/>Done</button>
        <button type="button" className={s.secondary} onClick={() => { if (start(guide, "empty")) close(); }}><Plus size={16}/>New run</button>
        <button type="button" className={s.secondary} onClick={() => { if (start(guide, "copy")) close(); }}><Copy size={15}/>Duplicate</button>
      </div>
      <h3 className={s.subheading}>Saved on this map · {runs.length}</h3>
      {runs.length === 0 && <p className={s.subtle}>Save your first run to return to its route and picks.</p>}
      <div className={s.runList}>
        {runs.map(run => <a key={run.id} href={planHref(source, {run:run.id})}
          aria-current={saved?.id === run.id ? "page" : undefined}>
          <div><strong>{run.title}</strong><small>{guides.find(option => option.scopeKey === run.scopeKey)?.title} · {run.updatedAt.slice(0,10)}</small></div>
          {run.id === saved?.id ? <Check size={15}/> : <ArrowUpRight size={15}/>}
        </a>)}
      </div>
      {/* A document visit both triggers the unsaved-drafts guard and reads a fresh private library. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      {planner.profileId && <a className={s.videoLink} href="/planning/quests">All my plans<ArrowUpRight size={14}/></a>}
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
      <p className={s.description}>Anyone with the link can see your run name, active route and picks. Other branches and your roster stay private.</p>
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

export function RunHeader({ planner, onViewGuide }: { planner:Planner; onViewGuide:()=>void }) {
  const { source, saved, readOnly, canEdit, canSave, canShare, profileId, busy, guide, guides, draft, start, save } = planner;
  const [dialog, open] = useState<"runs" | "share" | "objectives" | null>(null);
  const close = () => open(null);
  const showObjectives = guides.some(option => !option.hiddenFromPicker && option.scopeKey !== guide.scopeKey);
  const prefix = (guide.scopeKey === "base" ? source.title : labelOf(guide)) + " · ";
  const shortName = draft.title.startsWith(prefix) && /^Run \d+$/.test(draft.title.slice(prefix.length))
    ? draft.title.slice(prefix.length) : draft.title;
  const saveLabel = busy ? "Saving…" : !profileId ? "Sign in to save" : saved && !draft.dirty ? "Saved"
    : draft.createKey && planner.notice?.recover ? "Retry save" : "Save run";
  return <>
    <header className={s.header}>
      <div className={s.heading}>
        <a href={source.explorerHref}><ArrowLeft size={14}/>{source.ref.kind === "tower" ? "Block details" : "Quest Explorer"}</a>
        <h1>{source.title}</h1>
      </div>
      <div className={s.actions}>
        {readOnly ? <>
          <span className={s.readOnly}><ShieldCheck size={15}/>Read only</span>
          <a className={s.primary} href={planHref(source, {objective:guide.scopeKey})}><Plus size={16}/>Plan my run</a>
        </> : <>
          <button type="button" className={s.secondary} onClick={() => open("runs")} disabled={!canEdit}><FolderOpen size={16}/>My runs</button>
          <button type="button" className={s.iconButton} onClick={() => start(guide, "empty")} disabled={!canEdit}
            title="New run" aria-label="New run"><Plus size={17}/></button>
          {saved && <button type="button" className={s.iconButton} title={canShare ? "Share this run" : "Save your changes to share"} aria-label="Share this run"
            disabled={!canShare} onClick={() => open("share")}><Share2 size={16}/></button>}
          <button type="button" className={s.primary} disabled={!canSave} onClick={() => void save()} data-plan-save>
            {saved && !draft.dirty ? <Check size={16}/> : <Save size={16}/>}{saveLabel}
          </button>
        </>}
      </div>
    </header>
    {planner.notice?.recover && <p className={s.warning} role="alert">
      {planner.notice.text}{" "}
      <Link href="/planning/quests" prefetch={false} target="_blank" rel="noopener noreferrer">Check My Plans<ArrowUpRight size={13}/></Link>
    </p>}
    <div className={`${s.runBar} ph-no-capture ph-mask`}>
      {readOnly ? <strong>{shortName}</strong> :
        <button type="button" disabled={!canEdit} className={s.renameButton} title="Edit run name" onClick={() => open("runs")}>
          <PencilLine size={14}/><span>{shortName || "Name your run"}</span>
          <small aria-hidden={!draft.dirty}>Unsaved</small>
        </button>}
      {showObjectives && !readOnly ? <button type="button" className={s.objectiveButton} onClick={() => open("objectives")}
        disabled={!canEdit} aria-label={`Choose objective, ${guide.title}`}><Target size={16}/>{labelOf(guide)}<ChevronDown size={14}/></button>
        : guide.scopeKey !== "base" && <strong>{guide.title}</strong>}
      <GuideFacts guide={guide} planner={planner}/>
      {planner.advice && <button className={s.guideJump} type="button" onClick={onViewGuide}>
        <BookOpen size={14}/>{guide.advice && guide.advice.length > 1 ? `Fight guides · ${guide.advice.length}` : "View fight guide"}
      </button>}
      {planner.guideVideo && <GuideVideoLink url={planner.guideVideo}/>}
      {!readOnly && saved?.shareToken && <button type="button" className={s.smallAction} disabled={!canShare}
        onClick={() => open("share")}><Link2 size={14}/>{draft.dirty ? "Shared · Saving updates the existing link" : "Shared by link"}</button>}
      {guide.demo && <span className={s.warning}>Local preview</span>}
    </div>
    {dialog === "runs" && <MyRuns planner={planner} close={close}/>}
    {dialog === "share" && <ShareRun planner={planner} close={close}/>}
    {dialog === "objectives" && <Objectives planner={planner} close={close}/>}
  </>;
}
