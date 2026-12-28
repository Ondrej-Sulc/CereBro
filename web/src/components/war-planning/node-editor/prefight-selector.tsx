import { Trash2, Plus, Zap } from "lucide-react";
import { ChampionCombobox } from "@/components/comboboxes/ChampionCombobox";
import { PlayerCombobox } from "@/components/comboboxes/PlayerCombobox";
import type { WarPlannerChampion } from "@/types/champion";
import { PlayerWithRoster } from "@cerebro/core/data/war-planning/types";
import { getChampionImageUrl } from '@/lib/championHelper';
import Image from "next/image";
import { getChampionClassColors } from "@/lib/championClassHelper";
import styles from "./node-editor.module.css";

interface PrefightEntry {
  championId: number;
  playerId: string | null;
}

interface PrefightSelectorProps {
  prefights: PrefightEntry[];
  onChange: (newPrefights: PrefightEntry[]) => void;
  availableChampions: WarPlannerChampion[];
  allChampions: WarPlannerChampion[];
  players: PlayerWithRoster[];
  disabled?: boolean;
}

export function PrefightSelector({
  prefights,
  onChange,
  availableChampions,
  allChampions,
  players,
  disabled = false
}: PrefightSelectorProps) {
  if (disabled && !prefights.length) return null;

  const handleAdd = (championIdStr: string) => {
    if (disabled) return;
    const championId = parseInt(championIdStr, 10);
    if (isNaN(championId)) return;
    if (!prefights.some(p => p.championId === championId)) {
      onChange([...prefights, { championId, playerId: null }]);
    }
  };

  const handleRemove = (championId: number) => {
    if (disabled) return;
    onChange(prefights.filter(p => p.championId !== championId));
  };

  const handlePlayerChange = (championId: number, playerId: string | undefined) => {
    if (disabled) return;
    onChange(prefights.map(p => 
      p.championId === championId 
        ? { ...p, playerId: playerId === undefined ? null : playerId } 
        : p
    ));
  };

  return (
    <section aria-label="Prefights">
      <div className={styles.prefightHeading}>
        <h4><Zap size={16}/>Prefights</h4>
        {!disabled && <ChampionCombobox
          panel={{ title: "Add prefight", icon: <Zap size={17}/>, tone: "gold", align: "end" }}
          champions={availableChampions.filter(c => !prefights.some(p => p.championId === c.id))}
          value="" onSelect={handleAdd}
          trigger={<button type="button" aria-label="Add prefight"><Plus size={16}/>Add</button>}
        />}
      </div>
      {prefights.map((p) => {
        // Use allChampions for lookup to ensure we display even if not in available list
        const champ = allChampions.find(c => c.id === p.championId) || availableChampions.find(c => c.id === p.championId);
        if (!champ) return null;

        // Filter players who own this champion vs those who don't
        const owners = players.filter(player =>
            player.roster.some(r => r.championId === p.championId)
        ).sort((a, b) => {
            // Sort by rank
            const rosterA = a.roster.find(r => r.championId === p.championId)!;
            const rosterB = b.roster.find(r => r.championId === p.championId)!;
            if (rosterA.stars !== rosterB.stars) return rosterB.stars - rosterA.stars;
            if (rosterA.rank !== rosterB.rank) return rosterB.rank - rosterA.rank;
            return a.ingameName.localeCompare(b.ingameName);
        });

        const sortedPlayers = [...owners, ...players.filter(player => !player.roster.some(r => r.championId === p.championId)).sort((a, b) => a.ingameName.localeCompare(b.ingameName))];

        const color = getChampionClassColors(champ.class).color;
        return (
          <div key={p.championId} className={styles.prefight}>
            <Image src={getChampionImageUrl(champ.images, "64")} unoptimized alt="" width={40} height={40}
              style={{ borderColor: color }}/>
            <div>
              <strong style={{ color: `color-mix(in srgb, ${color} 62%, white)` }}>{champ.name}</strong>
              <PlayerCombobox players={sortedPlayers} value={p.playerId || undefined}
                panel={{ title: "Choose provider", icon: <Zap size={17}/>, tone: "gold", detail: champ.name }}
                onSelect={val => handlePlayerChange(p.championId, val)}
                label={"Prefight provider for " + champ.name} placeholder={disabled ? "Unassigned" : "Choose provider"}
                compact attackerId={p.championId} disabled={disabled} className={styles.provider}/>
            </div>
            {!disabled && <button type="button" aria-label={"Remove " + champ.name + " prefight"}
              onClick={() => handleRemove(p.championId)}><Trash2 size={15}/></button>}
          </div>
        );
      })}
    </section>
  );
}
