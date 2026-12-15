import { useMemo, useRef, useState } from "react";
import Image from "next/image";
import { Close } from "@radix-ui/react-dialog";
import { ArrowRight, Hash, Search } from "lucide-react";
import Fuse from "fuse.js";
import type { ChampionClass } from "@prisma/client";
import { getChampionClassColors } from "@/lib/championClassHelper";
import type { ArchiveFilters } from "@/lib/war-archive-filters";
import styles from "./filters.module.css";

export interface SearchChampion {
  id: number;
  name: string;
  class: ChampionClass;
  portraitUrl: string;
}

export function FightSearch({ champions, filters, onApply }: {
  champions: SearchChampion[];
  filters: ArchiveFilters;
  onApply: (next: ArchiveFilters) => void;
}) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const nodeButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const index = useMemo(() => new Fuse(champions, {
    keys: ["name"], threshold: 0.3, ignoreLocation: true,
  }), [champions]);
  const term = query.trim();
  const number = /^(?:node\s*)?#?(\d{1,3})$/i.exec(term)?.[1];
  const node = Number(number) > 0 ? String(Number(number)) : "";
  const matches = term ? index.search(term).map(hit => hit.item) : champions;

  return (
    <>
      <label className={styles.input}>
        <Search size={18} />
        <input type="search" value={query} aria-label="Champion or node" autoComplete="off"
          placeholder="Try Silk or node 7" onChange={event => {
            setQuery(event.target.value);
            setLimit(20);
            if (list.current) list.current.scrollTop = 0;
          }}
          onKeyDown={event => {
            if (event.key === "Enter" && node && !event.nativeEvent.isComposing) nodeButton.current?.click();
          }} />
      </label>
      <div className={styles.scroll} ref={list}>
        {node && (
          <Close asChild>
            <button type="button" className={styles.node} ref={nodeButton} onClick={() => onApply({ ...filters, node })}>
              <Hash size={16} />Node {node}<ArrowRight size={17} />
            </button>
          </Close>
        )}
        {matches.slice(0, limit).map(champion => (
          <div key={champion.id} className={styles.champion}>
            <div>
              <Image src={champion.portraitUrl} width={34} height={34} unoptimized alt=""
                style={{ borderColor: getChampionClassColors(champion.class).color }} />
              <span>{champion.name}</span>
            </div>
            {(["attacker", "defender"] as const).map(role => (
              <Close key={role} asChild>
                <button type="button" aria-label={`${champion.name} as ${role}`}
                  aria-pressed={filters[role] === champion.name}
                  onClick={() => onApply({ ...filters, [role]: champion.name })}>
                  {role === "attacker" ? "Attacker" : "Defender"}
                </button>
              </Close>
            ))}
          </div>
        ))}
        {matches.length > limit && (
          <button className={styles.more} onClick={() => setLimit(limit + 30)}>More champions</button>
        )}
        {!node && !matches.length && <p className={styles.empty} role="status">No matches. Try a champion name or node number.</p>}
      </div>
    </>
  );
}
