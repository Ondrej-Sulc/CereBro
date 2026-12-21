"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { ArrowLeft, ArrowUpRight, CirclePlay, UserRound, X } from "lucide-react";
import { formatFightTime } from "@/lib/war-video-time";
import type { RunChampion } from "@/lib/explorer-quest-runs/types";
import type { QuestSelectionRestrictions } from "@/lib/player-quest-selection";
import type { PlanGuide } from "@/lib/explorer-planning/guide-types";
import s from "./plan.module.css";

export function Portrait({ entry, size = 36 }: {
  entry?: { imageUrl: string | null; name?: string } | null; size?: number;
}) {
  return <span className={s.portrait} style={{width:size,height:size}} aria-hidden="true">
    {entry?.imageUrl ? <Image src={entry.imageUrl} width={size} height={size} alt="" unoptimized/>
      : <UserRound size={Math.round(size * .55)}/>}
  </span>;
}

export function championLabel(champion?: RunChampion) {
  return champion?.name ?? "Previous selection";
}

// Published titles are preserved. Only normalize a paired guide's trailing tag.
export function pairedTitle({slug,title}:{slug?:string; title:string}) {
  if (slug === "hero") return title.replace(/(\|\s*)#hero$/i,"$1#Hero");
  if (slug === "villain") return title.replace(/(\|\s*)#(?:villain|villian)$/i,"$1#Villain");
  return title;
}

export function GuideVideoLink({ url, position }: { url:string; position?:number }) {
  // The guide projection emits canonical watch URLs with an optional start in seconds.
  const seconds = Number(/&t=(\d+)s$/.exec(url)?.[1]);
  const chapter = Number.isSafeInteger(seconds) && seconds > 0 ? " at " + formatFightTime(seconds) : "";
  const label = position == null ? "Watch on YouTube" : "Video guide " + position;
  return <a className={position == null ? s.smallAction : s.videoLink} href={url} target="_blank"
    rel="noopener noreferrer" referrerPolicy="no-referrer" title="Open YouTube in a new tab">
    {position == null && <CirclePlay size={14}/>}{label}{chapter}<ArrowUpRight size={14}/>
  </a>;
}

export function PlanDialog({ title, children, close, large = false, picker, back }: {
  title: string; children:ReactNode; close:()=>void; large?:boolean; picker?:boolean; back?:()=>void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = ref.current!;
    const before = document.activeElement;
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
    return () => {
      element.close?.();
      if (before instanceof HTMLElement) before.focus({preventScroll:true});
    };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    const dialog = ref.current;
    if (!picker || !viewport || !dialog) return;
    // On mobile the keyboard can shorten the visual viewport without
    // changing dvh. Leave pinch zoom to the browser.
    function resize() {
      if (!viewport || !dialog) return;
      const height = viewport.scale === 1 ? viewport.height : window.innerHeight;
      const top = viewport.scale === 1 ? viewport.offsetTop : 0;
      dialog.style.setProperty("--picker-height",height+"px");
      dialog.style.setProperty("--picker-top",top+"px");
      dialog.style.setProperty("--picker-bottom",Math.max(0,window.innerHeight-height-top)+"px");
    }
    resize();
    viewport.addEventListener("resize",resize);
    viewport.addEventListener("scroll",resize);
    return () => {
      viewport.removeEventListener("resize",resize);
      viewport.removeEventListener("scroll",resize);
    };
  },[picker]);
  // The map's compact toolbar and scrolling inspector must not clip a picker.
  return createPortal(<dialog ref={ref} aria-labelledby={titleId} className={`${s.dialog} ph-no-capture ph-mask`} data-large={large} data-picker={picker}
    onKeyDown={event => {
      // The fullscreen map has its own Escape handler and Tab loop.
      if (event.key === "Escape" || event.key === "Tab") event.stopPropagation();
    }}
    onCancel={event => {event.preventDefault(); (back ?? close)();}}
    onClick={event => {if (event.target === event.currentTarget) close();}}>
    <div className={s.dialogSurface}>
      <header className={s.dialogTop}>
        {back && <button type="button" className={s.iconButton} aria-label="Back to champions" onClick={back}>
          <ArrowLeft size={18} aria-hidden="true"/>
        </button>}
        <h2 id={titleId}>{title}</h2>
        <button type="button" aria-label="Close dialog" className={s.iconButton} onClick={close}><X size={18}/></button>
      </header>
      {children}
    </div>
  </dialog>, document.fullscreenElement ?? document.body);
}

export function restrictionLabels(rules?: QuestSelectionRestrictions | null) {
  if (!rules) return [];
  const {minStarLevel:min, maxStarLevel:max, requiredClasses, requiredTags, requiredTagMode} = rules;
  const rarity = min && max ? min === max ? `${min}★` : `${min}–${max}★` : min ? `${min}★+` : max ? `Up to ${max}★` : "";
  return [
    rarity, requiredClasses?.map(item => item[0] + item.slice(1).toLowerCase()).join(" or "),
    requiredTags?.map(tag => tag.name).join(requiredTagMode === "ANY" ? " or " : " + "),
  ].filter((label): label is string => Boolean(label));
}

export function guideLabels(guide: PlanGuide) {
  return [...new Set([
    ...(guide.towerRestriction ? [guide.towerRestriction.label] : []),
    ...restrictionLabels(guide.restrictions), ...restrictionLabels(guide.restrictions.objective),
  ])];
}

export function adviceLabels(rules?: QuestSelectionRestrictions) {
  if (!rules) return [];
  return restrictionLabels({
    ...rules, maxStarLevel:rules.minStarLevel === 7 ? 7 : rules.maxStarLevel,
    requiredTags:rules.requiredTags?.map(tag => ({...tag,name:"#"+tag.name.replace(/^#/,"")})),
  });
}
