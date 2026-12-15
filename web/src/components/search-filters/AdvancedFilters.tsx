import { useEffect, useState, type ReactNode } from "react";
import { Close } from "@radix-ui/react-dialog";
import { CalendarDays, ChevronDown, Map, Shield, Trophy, Users, type LucideIcon } from "lucide-react";
import { AsyncPlayerCombobox } from "@/components/comboboxes/AsyncPlayerCombobox";
import { AsyncAllianceCombobox } from "@/components/comboboxes/AsyncAllianceCombobox";
import { ARCHIVE_LIMIT, archiveQuery, defaultAdvanced, type ArchiveFilters } from "@/lib/war-archive-filters";
import styles from "./filters.module.css";

interface AdvancedFiltersProps {
  filters: ArchiveFilters;
  resultCount?: number;
  onApply: (next: ArchiveFilters) => void;
  availableSeasons: number[];
  playerName?: string;
  allianceName?: string;
}

function usePreviewCount(query: string, initialCount?: number) {
  const [preview, setPreview] = useState<{ query: string; count: number }>();
  useEffect(() => {
    if (initialCount !== undefined) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/war-videos/count?${query}`, { signal: controller.signal });
        if (!response.ok) return;
        const { count } = await response.json();
        if (!controller.signal.aborted) setPreview({ query, count });
      } catch {
        // A missing preview should never prevent filtering.
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, initialCount]);
  return initialCount ?? (preview?.query === query ? preview.count : undefined);
}

const fieldStyle = "h-11 bg-[#071226] border-[#344c6d] rounded-lg [&_.text-slate-500]:text-slate-300";

export function AdvancedFilters({ filters, resultCount, onApply, availableSeasons, playerName, allianceName }: AdvancedFiltersProps) {
  const [draft, setDraft] = useState(filters);
  const { map, outcome, season, war, tier, battlegroup, player, alliance } = draft;
  const query = archiveQuery(draft);
  const count = usePreviewCount(query, query === archiveQuery(filters) ? resultCount : undefined);
  const context = [
    season.length > 2 ? `${season.length} seasons` : season.map(s => `S${s}`).join(", "),
    war && (war === "0" ? "Offseason" : `War ${war}`), tier && `T${tier}`,
  ].filter(Boolean).join(" · ");
  const people = [player, alliance].filter(Boolean).join(" · ");
  const [expanded, setExpanded] = useState(
    battlegroup ? "bg" : people ? "people" : context ? "context" : outcome ? "result" : map === "BIG_THING" ? "map" : ""
  );

  function update(patch: Partial<ArchiveFilters>) {
    setDraft(current => ({ ...current, ...patch }));
  }

  function group(id: string, Icon: LucideIcon, label: string, summary: string, children: ReactNode) {
    const open = expanded === id;
    return (
      <section className={styles.group}>
        <button type="button" className={styles.row} aria-expanded={open} aria-label={label}
          onClick={() => setExpanded(open ? "" : id)}>
          <Icon size={17} />{label}
          <span data-active={!!summary}>{summary || (id === "map" ? "Standard" : "Any")}</span>
          <ChevronDown size={16} />
        </button>
        {open && <div className={styles.options}>{children}</div>}
      </section>
    );
  }

  return (
    <>
      <div className={styles.scroll}>
        {group("map", Map, "Map", map === "BIG_THING" ? "Big Thing" : "",
          <div className={styles.segments}>
            {(["STANDARD", "BIG_THING"] as const).map(value => (
              <button key={value} aria-pressed={map === value} onClick={() => update({ map: value })}>
                {value === "STANDARD" ? "Standard" : "Big Thing"}
              </button>
            ))}
          </div>
        )}
        {group("result", Trophy, "Fight result", outcome === "solo" ? "Solo" : outcome === "deaths" ? "Deaths" : "",
          <div className={styles.segments}>
            {(["", "solo", "deaths"] as const).map(value => (
              <button key={value} aria-pressed={outcome === value} onClick={() => update({ outcome: value })}>
                {value === "solo" ? "Solo" : value === "deaths" ? "Deaths" : "Any"}
              </button>
            ))}
          </div>
        )}
        {group("context", CalendarDays, "Season, war & tier", context,
          <>
            <div className={styles.label}>Seasons
              {!!season.length && <button onClick={() => update({ season: [] })}>Clear seasons</button>}
            </div>
            <div className={styles.seasons}>
              {availableSeasons.map(s => {
                const value = String(s);
                const selected = season.includes(value);
                return (
                  <button key={s} aria-label={`Season ${s}`} aria-pressed={selected}
                    onClick={() => update({ season: selected ? season.filter(n => n !== value) : [...season, value] })}>
                    S{s}
                  </button>
                );
              })}
            </div>
            <div className={styles.selects}>
              <label>War
                <select value={war} onChange={event => update({ war: event.target.value })}>
                  <option value="">Any</option>
                  <option value="0">Offseason</option>
                  {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>War {i + 1}</option>)}
                </select>
              </label>
              <label>Tier
                <select value={tier} onChange={event => update({ tier: event.target.value })}>
                  <option value="">Any</option>
                  {Array.from({ length: 22 }, (_, i) => <option key={i} value={i + 1}>Tier {i + 1}</option>)}
                </select>
              </label>
            </div>
          </>
        )}
        {group("bg", Users, "Battlegroup", battlegroup && (battlegroup === "0" ? "None" : `BG ${battlegroup}`),
          <div className={styles.segments}>
            {["", "0", "1", "2", "3"].map(value => (
              <button key={value} aria-pressed={battlegroup === value} onClick={() => update({ battlegroup: value })}>
                {value === "0" ? "None" : value || "Any"}
              </button>
            ))}
          </div>
        )}
        {group("people", Shield, "Player & alliance", people,
          <>
            <div className={styles.label}>Player
              {playerName && <button aria-pressed={player === playerName}
                onClick={() => update({ player: player === playerName ? "" : playerName })}>Me</button>}
            </div>
            <AsyncPlayerCombobox value={player} onSelect={value => update({ player: value })} className={fieldStyle} />
            <div className={styles.label}>Alliance
              {allianceName && <button aria-pressed={alliance === allianceName}
                onClick={() => update({ alliance: alliance === allianceName ? "" : allianceName })}>My alliance</button>}
            </div>
            <AsyncAllianceCombobox value={alliance} onSelect={value => update({ alliance: value })} className={fieldStyle} />
          </>
        )}
      </div>
      <footer className={styles.footer}>
        <button type="button" onClick={() => update(defaultAdvanced)}>Reset</button>
        <Close asChild>
          <button type="button" className={styles.apply} onClick={() => onApply(draft)} aria-live="polite">
            {count === undefined ? "Show fights" : count === ARCHIVE_LIMIT ? `Show latest ${ARCHIVE_LIMIT} fights`
              : `Show ${count} ${count === 1 ? "fight" : "fights"}`}
          </button>
        </Close>
      </footer>
    </>
  );
}
