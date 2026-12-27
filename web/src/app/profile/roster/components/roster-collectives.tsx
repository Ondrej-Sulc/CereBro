"use client";

import { useId, useMemo, useState, type CSSProperties } from "react";
import Image from "next/image";
import { Check, ChevronDown, ChevronRight, RotateCcw, X } from "lucide-react";
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription, DialogClose } from "@/components/ui/dialog";
import { useCollectionState } from "@/components/collections/collection-navigation";
import { getChampionClassColors } from "@/lib/championClassHelper";
import { classRanks, collectivePoints, estimateRank } from "@/lib/strongest-team/collectives";
import { classList, type CollectiveChange, type CollectiveSettings, type Ranks } from "@/lib/strongest-team/settings";
import type { ProfileRosterEntry } from "../types";
import { CLASS_ICONS } from "../constants";
import s from "./roster-collectives.module.css";

export function useRosterCollectives(roster: ProfileRosterEntry[] | null, initial: CollectiveSettings = { enabled: true, overrides: {} }) {
  const [settings, setSettings] = useCollectionState("teamCollectives", initial);
  const totals = useMemo<Ranks>(() => roster ? collectivePoints(roster) : {}, [roster]);
  const ranks = useMemo<Ranks>(() => roster ? classRanks(totals, settings.overrides, !settings.enabled) : {}, [roster, totals, settings]);
  return { settings, setSettings, totals, ranks };
}

type Props = ReturnType<typeof useRosterCollectives> & { playerId: string };

export function RosterCollectives({ playerId, settings, setSettings, totals, ranks }: Props) {
  const [open, setOpen] = useState(false);
  const rankSummary = useId();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const { overrides } = settings;
  const below = !settings.enabled;

  async function saveCollectives(change: CollectiveChange) {
    if (saving) return;
    setSaving(true);
    setSaveError("");
    try {
      const response = await fetch("/api/profile/roster/collectives", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playerId, change }),
      });
      if (response.status === 409) {
        setSaveError("Your active profile changed. Refresh before editing ranks.");
        return;
      }
      if (!response.ok) throw new Error("Save failed");
      setSettings(await response.json());
    } catch {
      setSaveError("Couldn’t save Class Collectives. Please try again.");
    } finally {
      setSaving(false);
    }
  }
  const count = Object.keys(overrides).length;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className={s.trigger} aria-label="Class Collectives" aria-describedby={rankSummary}>
        <span className={s.caption}>
          Collectives
          <small>{below ? "Bonuses off" : count ? count + " custom" : "Auto ranks"}</small>
        </span>
        <span id={rankSummary} className={s.ranks}>
          {classList.map(cls => {
            const title = cls[0] + cls.slice(1).toLowerCase();
            const rank = ranks[cls];
            return (
              <span key={cls} data-custom={!below && overrides[cls] != null} title={title + (rank ? " · Rank " + rank : " · Off")}>
                <Image src={CLASS_ICONS[cls]} width={20} height={20} alt={title} />
                <span aria-hidden="true">{title}</span>
                <b>{rank || "–"}</b>
              </span>
            );
          })}
        </span>
        <ChevronRight size={16} aria-hidden="true" />
      </DialogTrigger>
      {!open && saveError && <p className={s.saveError} role="alert">{saveError}</p>}
      <DialogContent className={s.sheet}>
        <div className={s.row}>
          <DialogTitle>Class Collectives</DialogTitle>
          {count > 0 && !below && (
            <button className={s.reset} aria-label="Reset to auto" disabled={saving} onClick={() => saveCollectives({ reset: true })}>
              <RotateCcw />
              Reset
            </button>
          )}
          <DialogClose aria-label="Close">
            <X />
          </DialogClose>
        </div>
        <div className={s.scroll}>
          <DialogDescription>
            Auto uses your highest rarity of each champion and assumes you claimed every upgrade. Tap a class to match your in-game rank.
          </DialogDescription>
          <button
            className={s.bonuses}
            role="switch"
            aria-checked={!below}
            aria-label="Use class bonuses"
            disabled={saving}
            onClick={() => saveCollectives({ enabled: below })}
          >
            <span>
              Use class bonuses
              <small>Turn off if you’re below Cavalier.</small>
            </span>
            <span className={s.switchTrack} />
          </button>
          <div className={s.classes}>
            {classList.map((cls) => {
              const points = totals[cls] ?? 0;
              const auto = estimateRank(points);
              const title = cls[0] + cls.slice(1).toLowerCase();
              const manual = overrides[cls];
              const rank = ranks[cls];
              return (
                <label
                  key={cls}
                  className={s.collective}
                  data-custom={!below && manual != null}
                  style={{ "--class": getChampionClassColors(cls).color } as CSSProperties}
                >
                  <span className={s.className}>
                    <Image src={CLASS_ICONS[cls]} width={24} height={24} alt="" />
                    {title}
                    <ChevronDown />
                  </span>
                  <span className={s.rank}>
                    {rank ? "Rank " + rank : "Off"}
                    {!below && <small>{manual != null ? "Custom" : auto.estimated ? "Est." : "Auto"}</small>}
                  </span>
                  <small>{points.toLocaleString("en-US")} pts</small>
                  <select
                    aria-label={title + " active rank"}
                    disabled={below || saving}
                    value={below ? "0" : (manual ?? "")}
                    onChange={(e) => saveCollectives({
                      className: cls,
                      rank: e.target.value === "" ? null : Number(e.target.value),
                    })}
                  >
                    <option value="">
                      Auto · {auto.estimated ? "Ranks " + auto.min + "–" + auto.max : "Rank " + auto.rank}
                    </option>
                    <option value="0">Off</option>
                    {Array.from({ length: 25 }, (_, i) => (
                      <option value={i + 1} key={i}>
                        Rank {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
          <p>“Est.” marks a rank based on an estimated threshold. Strongest Team uses these ranks only when comparing Class Collectives.</p>
        </div>
        {saveError && <p className={s.saveError} role="alert">{saveError}</p>}
        <div className={s.bottom}>
          <small aria-live="polite">{saving ? "Saving…" : "Changes save to this profile"}</small>
          <DialogClose disabled={saving}>
            <Check />
            Done
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
