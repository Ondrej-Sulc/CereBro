"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { UserRound, X } from "lucide-react";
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

export function PlanDialog({ title, children, close, large = false }: {
  title: string; children:ReactNode; close:()=>void; large?:boolean;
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
  // The map's compact toolbar and scrolling inspector must not clip a picker.
  return createPortal(<dialog ref={ref} aria-labelledby={titleId} className={`${s.dialog} ph-no-capture ph-mask`} data-large={large}
    onKeyDown={event => {
      // The fullscreen map has its own Escape handler and Tab loop.
      if (event.key === "Escape" || event.key === "Tab") event.stopPropagation();
    }}
    onCancel={event => {event.preventDefault(); close();}}
    onClick={event => {if (event.target === event.currentTarget) close();}}>
    <div className={s.dialogSurface}>
      <header className={s.dialogTop}>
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
  return [...new Set([...restrictionLabels(guide.restrictions), ...restrictionLabels(guide.restrictions.objective)])];
}
