"use client";

import { useRef, type ReactNode } from "react";
import Image from "next/image";
import { Check, SearchX, Star, X } from "lucide-react";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { PopoverClose, PopoverContent } from "@/components/ui/popover";
import type { RosterInfo } from "@/lib/war-briefing";
import styles from "./picker-panel.module.css";

export type PickerHeading = {
  title: string;
  icon: ReactNode;
  tone?: "sky" | "rose" | "gold" | "violet";
  detail?: string;
  align?: "start" | "center" | "end";
};

export function PickerPanel({ title, icon, tone = "sky", detail, align = "start", children }: PickerHeading & { children: ReactNode }) {
  return (
    <PopoverContent
      data-picker-panel={tone} aria-label={title} className={styles.panel}
      sideOffset={7} align={align} collisionPadding={16}
      onCloseAutoFocus={event => {
        // Radix restores focus after unmount. If a second picker has opened
        // already, focusing the previous trigger would dismiss the new one.
        if (document.querySelector('[data-picker-panel][data-state="open"]')) event.preventDefault();
      }}
      onWheel={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()} onTouchMove={e => e.stopPropagation()}
    >
      <div className={styles.heading}>
        {icon}
        <h4>{title}</h4>
        {detail && <span title={detail}>{detail}</span>}
      </div>
      {children}
      <PopoverClose type="button" className={styles.close} aria-label="Close"><X size={17}/></PopoverClose>
    </PopoverContent>
  );
}

type SearchPanelProps = {
  panel?: PickerHeading;
  placeholder: string;
  search: string;
  onSearch: (value: string) => void;
  defaultClassName: string;
  empty: boolean;
  emptyLabel: string;
  children: ReactNode;
};

export function SearchPanel({ panel, search, onSearch, placeholder, defaultClassName, empty, emptyLabel, children }: SearchPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const input = <CommandInput ref={inputRef} placeholder={placeholder} value={search} onValueChange={onSearch}/>;
  const command = (
    <Command shouldFilter={false} label={panel?.title} className="h-auto">
      {panel ? <div className={styles.search}>
        {input}
        {search && <button type="button" aria-label="Clear search" onClick={() => {
          onSearch("");
          inputRef.current?.focus();
        }}><X size={15}/></button>}
      </div> : input}
      <CommandList className="max-h-none overflow-visible">
        {panel && empty ? <div className={styles.empty} role="status"><SearchX size={20}/>{emptyLabel}</div> : children}
      </CommandList>
    </Command>
  );
  if (panel) return <PickerPanel {...panel}>{command}</PickerPanel>;

  return (
    <PopoverContent className={defaultClassName} sideOffset={4}
      onWheel={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()} onTouchMove={e => e.stopPropagation()}>
      {command}
    </PopoverContent>
  );
}

export function PickerGroup({ name, count }: { name: string; count: number }) {
  return <div className={styles.group}>{name}<span>{count}</span></div>;
}

type OptionProps = {
  id: string;
  name: string;
  image?: string | null;
  color?: string;
  rank?: RosterInfo;
  picked: boolean;
  indicator?: ReactNode;
  onSelect: () => void;
};

export function PickerOption({ id, name, image, color, rank, picked, indicator, onSelect }: OptionProps) {
  return (
    <CommandItem value={id} onSelect={onSelect} data-picked={picked} className={styles.option}>
      {image ? (
        <Image src={image} alt="" width={36} height={36} unoptimized className={styles.portrait} style={{ borderColor: color }}/>
      ) : <span className={styles.initial}>{Array.from(name)[0]?.toUpperCase()}</span>}
      <span className={styles.identity}>
        <strong style={color ? { color: `color-mix(in srgb, ${color} 53%, white)` } : undefined}>{name}</strong>
        {rank && <RosterRank rank={rank}/>}
      </span>
      {indicator}
      {picked && <span className={styles.check}><Check size={16} strokeWidth={2.6}/><span className="sr-only">Current choice</span></span>}
    </CommandItem>
  );
}

export function RosterRank({ rank }: { rank: RosterInfo }) {
  return (
    <span className={styles.rank}>
      <span>{rank.stars}<Star size={11} fill="currentColor" aria-label="stars"/></span>
      R{rank.rank}
      {rank.isAscended && <span>{rank.ascensionLevel > 0 ? "A" + rank.ascensionLevel : "Ascended"}</span>}
      {rank.isAwakened && rank.sigLevel > 0 && <b>S{rank.sigLevel}</b>}
    </span>
  );
}
