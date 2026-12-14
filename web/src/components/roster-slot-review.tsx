"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Plus, Search, X } from "lucide-react";
import { getMaxRank, normalizeChampionName } from "@/lib/championHelper";
import { maxSigForRarity } from "@/lib/mcoc-prestige";
import type { RosterApiItem, RosterUploadReview } from "@/lib/roster-review";

type Slot = RosterUploadReview["slots"][number];
type Outcome = "added" | "not_card" | "skipped";

// Crop the same compressed image sent to OCR. Only the open card needs a decoder.
function CardPreview({ image, bounds }: { image: Blob; bounds: Slot["bounds"] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const url = URL.createObjectURL(image);
    const source = new Image();
    source.onload = () => {
      const target = canvas.current;
      const context = target?.getContext("2d");
      if (!target || !context) return setFailed(true);
      const { x, y, width, height } = bounds;
      target.width = Math.max(1, Math.round(width));
      target.height = Math.max(1, Math.round(height));
      context.drawImage(source, x, y, width, height, 0, 0, target.width, target.height);
    };
    source.onerror = () => setFailed(true);
    source.src = url;
    return () => {
      source.onload = source.onerror = null;
      URL.revokeObjectURL(url);
    };
  }, [image, bounds]);

  return failed ? <p>Preview unavailable. Check your original screenshot.</p> :
    <canvas ref={canvas} aria-label="Detected area of your screenshot" role="img"
      className="ph-no-capture w-24 max-w-full rounded-lg bg-slate-950 ring-1 ring-white/10" />;
}

const field = "mt-1 h-11 w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 text-base font-semibold tabular-nums text-slate-100 focus:border-sky-400";

export function RosterSlotReview({ choices, playerId, image, slot, finish, remaining, onBack }: {
  choices: RosterUploadReview["choices"]; playerId: string; image?: Blob; slot: Slot; remaining: number;
  finish: (outcome: Outcome, item?: RosterApiItem) => void; onBack: () => void;
}) {
  const [query, setQuery] = useState("");
  const [confirmArea, setConfirmArea] = useState(slot.confidence === "uncertain");
  const [champion, setChampion] = useState<RosterUploadReview["choices"][number]>();
  const [stars, setStars] = useState(slot.stars ?? 0);
  const [rank, setRank] = useState(slot.rank && (!slot.stars || slot.rank <= getMaxRank(slot.stars)) ? slot.rank : 0);
  const [sig, setSig] = useState(String(slot.sigLevel ?? 0));
  const [ascension, setAscension] = useState("0");
  const [duplicate, setDuplicate] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const search = normalizeChampionName(query);
  const matches = choices.filter(c => normalizeChampionName(c.name).includes(search));

  async function save() {
    if (!champion || !stars || !rank || saving || duplicate) return;
    const ascensionLevel = Number(ascension);
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/profile/roster/add", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          createOnly: true, targetPlayerId: playerId, championId: champion.id,
          stars, rank, sigLevel: Number(sig), isAwakened: Number(sig) > 0 || ascensionLevel > 0, ascensionLevel,
        }),
      });
      if (response.ok) return finish("added", await response.json());
      setDuplicate(response.status === 409);
      setError(response.status === 409 ? "Already in this roster. Your existing stats are unchanged."
        : response.status === 400 ? "Check the champion, rank, signature and ascension level."
        : "Could not save this card. Check your roster access and try again.");
    } catch {
      setError("Connection interrupted. Check your roster before trying again.");
    } finally {
      setSaving(false);
    }
  }

  return <form onSubmit={event => { event.preventDefault(); void save(); }}>
    <fieldset disabled={saving} className="min-w-0 pb-2">
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 py-1">
        <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-1.5 font-medium text-sky-300">
          <ArrowLeft size={16} aria-hidden />Back
        </button>
        <span className="text-xs text-slate-400">Image {slot.imageIndex + 1} · {remaining} left</span>
      </div>
      <div className="flex items-center gap-4 py-4">
        {image ? <div className="w-1/3 max-w-24 shrink-0"><CardPreview image={image} bounds={slot.bounds} /></div>
          : <p className="text-sm text-slate-400">Preview unavailable</p>}
        <div className="min-w-0">
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-widest text-slate-400">
            {champion ? "Selected champion" : slot.confidence === "likely" ? "Card review" : "Optional check"}
          </p>
          <h3 className="break-words text-lg font-bold leading-tight text-white">
            {champion?.name ?? (confirmArea ? "Is this a card?" : "Who’s on this card?")}
          </h3>
          {champion ? <button type="button" className="min-h-11 text-sm font-medium text-sky-300"
            onClick={() => { setChampion(undefined); setError(""); setDuplicate(false); }}>Change champion</button>
            : <p className="mt-1.5 text-xs leading-5 text-slate-400">
              {confirmArea ? "This area may be a game control. Nothing was added from it." : "Only add a champion if they’re missing from your roster."}
            </p>}
        </div>
      </div>
      {confirmArea ? <div className="grid gap-2">
        <button type="button" className="min-h-12 rounded-xl bg-sky-400 font-bold text-slate-950 hover:bg-sky-300" onClick={() => finish("not_card")}>
          Not a card
        </button>
        <button type="button" className="min-h-11 rounded-xl border border-slate-700 font-medium text-sky-200" onClick={() => setConfirmArea(false)}>
          Find champion
        </button>
      </div> : champion ? <>
        {!duplicate && <div className="grid grid-cols-2 gap-3 text-xs font-medium text-slate-300">
          <label>Stars<select className={field} required value={stars || ""} onChange={e => {
            const rarity = Number(e.target.value);
            setStars(rarity);
            if (rank > getMaxRank(rarity)) setRank(0);
            setAscension("0");
          }}>
            <option value="">Select</option>
            {[7,6,5,4,3,2,1].map(n => <option key={n} value={n}>{n} ★</option>)}
          </select></label>
          <label>Rank<select className={field} required value={rank || ""} onChange={e => setRank(Number(e.target.value))}>
            <option value="">Select</option>
            {[1,2,3,4,5,6].filter(n => !stars || n <= getMaxRank(stars)).map(n => <option key={n}>{n}</option>)}
          </select></label>
          <label>Signature<input className={field} type="number" inputMode="numeric" min="0" max={stars ? maxSigForRarity(stars) : 200} required
            value={sig} onChange={e => setSig(e.target.value)} /></label>
          <label>Ascension<input className={field} type="number" min="0" max="2147483647" inputMode="numeric" required
            value={ascension} onChange={e => setAscension(e.target.value)} /></label>
        </div>}
        {error && <p role="alert" className="mt-3 rounded-lg bg-amber-400/10 p-3 text-amber-200">{error}</p>}
        {!duplicate && <button type="submit" disabled={!stars || !rank || saving}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-sky-400 font-bold text-slate-950 hover:bg-sky-300 disabled:opacity-50">
          <Plus aria-hidden size={18}/>{saving ? "Saving…" : "Add to roster"}
        </button>}
      </> : <>
        <label className="relative block">
          <Search className="absolute left-3 top-3.5 text-slate-400" size={18} aria-hidden />
          <input type="search" aria-label="Find a champion" placeholder="Search champions" className="h-12 w-full rounded-xl border border-slate-700 bg-slate-950 pl-10 pr-3 text-base text-white focus:border-sky-400"
            value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <div className="my-2 max-h-44 overflow-y-auto divide-y divide-slate-800">
          {matches.slice(0, 20).map(c => <button key={c.id} type="button" onClick={() => setChampion(c)}
            className="flex min-h-11 w-full items-center justify-between px-2 text-left hover:bg-slate-800 focus:bg-slate-800">
            {c.name}<ChevronRight aria-hidden size={16} className="shrink-0 text-slate-500"/>
          </button>)}
          {!matches.length && <p className="p-3">No matching champion.</p>}
          {matches.length > 20 && <p className="p-3 text-slate-400">Type more of the name to narrow the list.</p>}
        </div>
      </>}
      <div className="mt-2 flex items-center gap-2">
        {!confirmArea && (duplicate ? <button type="button" className="min-h-11 text-sky-300" onClick={() => {
          setDuplicate(false);
          setError("");
        }}>Edit details</button> : <button type="button" className="flex min-h-11 items-center gap-1.5 text-slate-400" onClick={() => finish("not_card")}>
          <X size={15} aria-hidden />Not a card
        </button>)}
        <button type="button" className="ml-auto flex min-h-11 items-center gap-1 font-medium text-sky-300" onClick={() => finish("skipped")}>
          Skip<ChevronRight size={16} aria-hidden />
        </button>
      </div>
    </fieldset>
  </form>;
}
