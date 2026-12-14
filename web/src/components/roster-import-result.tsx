"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ArrowUpRight, Check, ChevronDown, ChevronRight, ScanLine } from "lucide-react";
import { CLASS_ICONS } from "@/app/profile/roster/constants";
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper";
import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents } from "@/lib/observability/events";
import type { RosterUploadReview, RosterApiItem } from "@/lib/roster-review";
import { RosterSlotReview } from "./roster-slot-review";
import type { DiagnosticOffer } from "@/lib/roster-diagnostics";

export interface ImportResult {
  success: number;
  added: RosterApiItem[];
  errors: string[];
  emptyImport?: boolean;
  review?: RosterUploadReview;
  images?: Map<number, Blob>;
  manualCount?: number;
  diagnostics?: { offer: DiagnosticOffer; file: Blob }[];
}

type Slot = RosterUploadReview["slots"][number];
const keyFor = (item: RosterApiItem) => `${item.champion.id}-${item.stars}`;

function SavedChampions({ items }: { items: RosterApiItem[] }) {
  const [limit, setLimit] = useState(4);
  if (!items.length) return null;
  return <>
    <ul className="divide-y divide-slate-800">
      {items.slice(0, limit).map(({ champion, stars, rank, isAwakened, sigLevel, isAscended, ascensionLevel }) =>
        <li key={`${champion.id}-${stars}`} className="flex items-center gap-3 py-2.5">
          <div className="relative shrink-0">
            <Image src={getChampionImageUrlOrPlaceholder(champion.images, "128")} width={40} height={40}
              className="size-10 rounded-lg bg-slate-800 object-cover ring-1 ring-white/10" alt="" />
            <Image src={CLASS_ICONS[champion.class]} width={18} height={18} alt={champion.class}
              className="absolute -bottom-1 -right-1 rounded-full bg-slate-950 p-0.5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="break-words font-semibold leading-5 text-slate-100">{champion.name}</p>
            <p className="text-xs leading-5 text-slate-400">
              <span className="text-amber-300">{stars}★</span> · Rank {rank}
              {isAwakened && ` · Sig ${sigLevel ?? 0}`}
              {isAscended && ` · A${ascensionLevel || 1}`}
            </p>
          </div>
        </li>)}
    </ul>
    {items.length > 4 && <button type="button" className="min-h-11 w-full border-t border-slate-800 font-medium text-sky-300"
      onClick={() => setLimit(limit < items.length ? limit + 20 : 4)}>
      {limit >= items.length ? "Show fewer" : items.length - limit > 20 ? "Show 20 more" : `Show all ${items.length}`}
    </button>}
  </>;
}

export function RosterImportResult({ result, rosterHref, onChange }: {
  result: ImportResult; rosterHref: string; onChange: (next: ImportResult) => void;
}) {
  const router = useRouter();
  const panel = useRef<HTMLElement>(null);
  const [active, setActive] = useState<Slot["confidence"]>();
  const { review, images, manualCount = 0 } = result;
  const slots = review?.slots ?? [];
  const likely = slots.filter(s => s.confidence === "likely").length;
  const uncertain = slots.length - likely;
  const current = slots.find(s => s.confidence === active);
  useEffect(() => {
    const node = panel.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView?.({ block: "nearest" });
  }, [current]);
  // Overlapping screenshots can update the same entry twice. Keep the last saved stats.
  const entries = [...new Map(result.added.map(item => [keyFor(item), item])).values()];
  const count = entries.length || result.success;

  function finish(slot: Slot, outcome: "added" | "not_card" | "skipped", item?: RosterApiItem) {
    const remaining = slots.filter(s => s !== slot);
    if (!remaining.some(s => s.confidence === active)) setActive(undefined);
    onChange({
      ...result,
      review: review && remaining.length ? { ...review, slots: remaining } : undefined,
      images: remaining.length ? images : undefined,
      added: item ? [item, ...result.added] : result.added,
      manualCount: manualCount + Number(!!item),
    });
    if (item) router.refresh();
    try {
      captureClientEvent(ProductEvents.rosterSlotReviewed, { confidence: slot.confidence, outcome });
    } catch { /* Analytics must never interrupt a correction. */ }
  }

  return <section ref={panel} tabIndex={-1} aria-label="Screenshot review"
    className="scroll-mt-20 rounded-2xl border border-slate-800 bg-slate-900 px-4 text-sm text-slate-200 shadow-lg outline-none">
    {current && review ? <RosterSlotReview
      key={slots.length} slot={current} choices={review.choices} playerId={review.playerId} image={images?.get(current.imageIndex)}
      remaining={active === "likely" ? likely : uncertain}
      onBack={() => setActive(undefined)} finish={(outcome, item) => finish(current, outcome, item)} />
    : <>
      {count > 0 && <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-slate-800 py-3">
        <div role="status">
          <h3 className="flex items-center gap-2 text-base font-semibold tracking-tight text-white">
            <Check aria-hidden className="size-6 rounded-full bg-emerald-400/15 p-1 text-emerald-300" strokeWidth={3} />
            {count} {count === 1 ? "champion" : "champions"} saved
          </h3>
          {manualCount > 0 && <p className="pl-8 text-xs text-emerald-300">{manualCount} added manually</p>}
        </div>
        <Link href={rosterHref} className="inline-flex min-h-11 items-center gap-1 font-medium text-sky-300">
          Roster <ArrowUpRight aria-hidden size={16} />
        </Link>
      </div>}
      {likely > 0 && <button type="button" onClick={() => setActive("likely")}
        className="my-3 flex min-h-12 w-full items-center gap-3 rounded-xl border border-sky-400/20 bg-sky-400/10 px-3 text-left font-semibold text-sky-200 hover:bg-sky-400/20">
        <ScanLine size={19} aria-hidden />Review {likely} {likely === 1 ? "card" : "cards"}<ChevronRight className="ml-auto" size={17} aria-hidden />
      </button>}
      <SavedChampions items={entries} />
      {review && <details className="group border-t border-slate-800">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-xs font-medium text-slate-400 [&::-webkit-details-marker]:hidden">
          {uncertain ? `Optional checks (${uncertain})` : "Review options"}
          <ChevronDown size={16} className="group-open:rotate-180" aria-hidden />
        </summary>
        {uncertain > 0 && <p className="text-xs leading-5 text-slate-400">These areas may be game controls. Check them if a champion is missing.</p>}
        <div className="flex flex-wrap justify-between gap-x-3">
          {uncertain > 0 && <button className="min-h-11 text-sky-300" type="button" onClick={() => setActive("uncertain")}>
            Check {uncertain} {uncertain === 1 ? "area" : "areas"}
          </button>}
          <button type="button" className="min-h-11 text-slate-400" onClick={() => onChange({ ...result, review: undefined, images: undefined })}>
            Dismiss review
          </button>
        </div>
      </details>}
    </>}
  </section>;
}
