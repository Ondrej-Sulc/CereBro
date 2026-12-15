import { useState } from "react";
import { X } from "lucide-react";
import { defaultFilters, type ArchiveFilters } from "@/lib/war-archive-filters";
import styles from "./filters.module.css";

const MOBILE_LIMIT = 3;

export function ActiveFilterChips({ filters, onApply }: {
  filters: ArchiveFilters;
  onApply: (next: ArchiveFilters) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { q, attacker, defender, node, map, outcome, season, war, tier, battlegroup, player, alliance } = filters;
  const labels = {
    attacker: attacker && `Attacker · ${attacker}`,
    defender: defender && `Defender · ${defender}`,
    node: node && `Node ${node}`,
    q: q && `Search · ${q}`,
    map: map === "BIG_THING" && "Big Thing",
    outcome: outcome && (outcome === "solo" ? "Solo" : "Deaths"),
    war: war && (war === "0" ? "Offseason" : `War ${war}`),
    tier: tier && `Tier ${tier}`,
    battlegroup: battlegroup && (battlegroup === "0" ? "No BG" : `BG ${battlegroup}`),
    player: player && `Player · ${player}`,
    alliance: alliance && `Alliance · ${alliance}`,
  };
  const chips: { key: string; label: string; remove: () => void }[] = [];
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    const label = labels[key];
    if (label) chips.push({ key, label, remove: () => onApply({ ...filters, [key]: defaultFilters[key] }) });
  }
  for (const value of season) {
    chips.push({
      key: `season-${value}`,
      label: `Season ${value}`,
      remove: () => onApply({ ...filters, season: season.filter(s => s !== value) }),
    });
  }
  return (
    <>
      {chips.map(({ key, label, remove }, i) => (
        <button key={key} type="button" aria-label={`Remove ${label}`} onClick={remove}
          className={!expanded && i >= MOBILE_LIMIT ? styles.extra : undefined}>
          <span>{label}</span><X size={13} />
        </button>
      ))}
      {chips.length > MOBILE_LIMIT && (
        <button type="button" className={styles.expand} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? "Show fewer" : `+${chips.length - MOBILE_LIMIT} more`}
        </button>
      )}
      {chips.length + Number(filters.hasVideo) > 1 && (
        <button type="button" className={styles.clear} onClick={() => onApply(defaultFilters)}>Clear all</button>
      )}
    </>
  );
}
