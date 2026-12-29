"use client";

import { memo, useState, useEffect, useCallback, useMemo } from "react";
import type { Player, ChampionClass, Tag } from "@prisma/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Users, Shield, Wrench, X, Check, Swords, TriangleAlert, Plus, Search, Loader2 } from "lucide-react";
import type { ActiveDefensePlan } from "@cerebro/core/data/war-planning/types";
import { PlayerCombobox } from "@/components/comboboxes/PlayerCombobox";
import { RosterRank } from "@/components/comboboxes/picker-panel";
import { WarRouteArt } from "./my-war/summary";
import styles from "./planning-tools.module.css";
import { ChampionCombobox } from "@/components/comboboxes/ChampionCombobox";
import { getPlayerRoster, getOwnersOfChampion } from "@/app/planning/actions";
import Image from "next/image";
import { toast } from "@/hooks/use-toast";
import { usePlayerColor } from "./player-color-context";
import { getChampionClassColors } from "@/lib/championClassHelper";
import type { WarPlannerChampion } from "@/types/champion";
import { AttackPreferenceBadge } from "./attack-preference-badge";

interface PlanningToolsPanelProps {
  players: Player[];
  champions: WarPlannerChampion[];
  allianceId: string;
  onClose?: () => void;
  currentBattlegroup?: number;
  onAddExtra?: (playerId: string, championId: number, starLevel?: number) => void;
  initialPlayerId?: string | null;
  assignedChampions: { playerId: string; championId: number }[];
  activeTag?: Tag | null;
  activeDefensePlan?: ActiveDefensePlan | null;
  planningSide?: "attack" | "defense";
  isReadOnly?: boolean;
}

type RosterWithChampion = Awaited<ReturnType<typeof getPlayerRoster>>[number];
type RosterWithPlayer = Awaited<ReturnType<typeof getOwnersOfChampion>>[number];

function DefensePlacementBadge({ plan, playerId, championId, stars }: {
  plan?: ActiveDefensePlan | null;
  playerId: string;
  championId: number;
  stars: number;
}) {
  const isOnDefense = plan?.placements.some(placement =>
    placement.playerId === playerId && placement.defenderId === championId &&
    (placement.starLevel === null || placement.starLevel === stars)
  );
  if (!isOnDefense) return null;
  return (
    <span role="img" aria-label="Placed on Defense" title="Placed on Defense" className="shrink-0 text-amber-500">
      <TriangleAlert className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

const CLASS_ICONS: Record<ChampionClass, string> = {
  SCIENCE: "/assets/icons/Science.png",
  SKILL: "/assets/icons/Skill.png",
  MYSTIC: "/assets/icons/Mystic.png",
  COSMIC: "/assets/icons/Cosmic.png",
  TECH: "/assets/icons/Tech.png",
  MUTANT: "/assets/icons/Mutant.png",
  SUPERIOR: "/assets/icons/Superior.png" // Fallback if needed, though likely not in filter list
};

const CLASSES: ChampionClass[] = ["SCIENCE", "SKILL", "MYSTIC", "COSMIC", "TECH", "MUTANT"];

export default function PlanningToolsPanel({
  players,
  champions,
  allianceId,
  onClose,
  currentBattlegroup,
  onAddExtra,
  initialPlayerId,
  assignedChampions,
  activeTag,
  activeDefensePlan,
  planningSide = "attack",
  isReadOnly = false
}: PlanningToolsPanelProps) {
  const { getPlayerColor } = usePlayerColor();
  const [selectedChampionId, setSelectedChampionId] = useState("");
  const [requestedPlayerId, setSelectedPlayerId] = useState(initialPlayerId ?? "");
  const [selectedClass, setSelectedClass] = useState<ChampionClass | null>(null);
  const [prevInitialId, setPrevInitialId] = useState(initialPlayerId);
  if (initialPlayerId !== prevInitialId) {
    setPrevInitialId(initialPlayerId);
    setSelectedPlayerId(initialPlayerId ?? "");
    setSelectedClass(null);
  }

  const filteredPlayers = useMemo(() => currentBattlegroup
    ? players.filter(p => p.battlegroup === currentBattlegroup)
    : players, [players, currentBattlegroup]);
  const selectedPlayerId = filteredPlayers.some(player => player.id === requestedPlayerId) ? requestedPlayerId : "";
  const assigned = useMemo(() => new Set(assignedChampions.map(a => a.playerId + ":" + a.championId)), [assignedChampions]);
  const getOwners = useCallback(async (id: string) => {
    return getOwnersOfChampion(Number(id), allianceId, currentBattlegroup);
  }, [allianceId, currentBattlegroup]);
  const roster = useLookup(selectedPlayerId, getPlayerRoster);
  const owners = useLookup(selectedChampionId, getOwners);
  const filteredRoster = roster.rows.filter(row => !selectedClass || row.champion.class === selectedClass);
  const selectedChampion = champions.find(c => String(c.id) === selectedChampionId);
  const group = currentBattlegroup ? "BG " + currentBattlegroup : "Alliance";

  function result(item: RosterWithChampion | RosterWithPlayer) {
    const champion = "champion" in item ? item.champion : selectedChampion;
    if (!champion) return null;
    const owner = "player" in item ? item.player : null;
    const playerId = owner?.id ?? selectedPlayerId;
    return (
      <ResultRow key={item.id} item={item} champion={champion} playerId={playerId}
        ownerColor={owner ? getPlayerColor(owner.id) : undefined}
        isAssigned={assigned.has(playerId + ":" + champion.id)}
        onAddExtra={isReadOnly ? undefined : onAddExtra} planningSide={planningSide}
        activeTag={activeTag} activeDefensePlan={activeDefensePlan} />
    );
  }

  return (
    <section className={styles.panel}>
      <header className={styles.header}>
        <WarRouteArt/>
        <span><Wrench size={14}/>{group} · {planningSide}</span>
        <h3>Planning tools</h3>
        {onClose && <button type="button" onClick={onClose} aria-label="Close tools"><X size={18}/></button>}
      </header>
      <Tabs defaultValue="roster" className={styles.tools}>
        <TabsList className={styles.tabs}>
          <TabsTrigger value="roster"><Users size={15}/>Player roster</TabsTrigger>
          <TabsTrigger value="owners"><Search size={15}/>Find owners</TabsTrigger>
        </TabsList>

        <TabsContent value="roster" className={styles.tab}>
          <PlayerCombobox players={filteredPlayers} value={selectedPlayerId || undefined}
            onSelect={id => { setSelectedPlayerId(id ?? ""); setSelectedClass(null); }}
            className={styles.picker} placeholder="Choose a player"
            panel={{ title: "Choose player", icon: <Users size={17}/>, detail: group, align: "center" }}/>
          {roster.rows.length > 0 && (
            <div className={styles.classes} role="group" aria-label="Champion classes">
              <button type="button" onClick={() => setSelectedClass(null)} aria-pressed={!selectedClass}>All</button>
              {CLASSES.map(c => (
                <button key={c} type="button" aria-pressed={selectedClass === c} title={c}
                  onClick={() => setSelectedClass(selectedClass === c ? null : c)}>
                  <Image src={CLASS_ICONS[c]} alt={c} width={21} height={21}/>
                </button>
              ))}
            </div>
          )}
          <div className={styles.results} key={selectedPlayerId + selectedClass}>
            {filteredRoster.length ? filteredRoster.map(result) : (
              <LookupStatus {...roster} text={!filteredPlayers.length ? "No players in this battlegroup."
                : !selectedPlayerId ? "Choose a player to see their champions."
                : selectedClass ? "No champions in this class." : "This player has no roster entries."}/>
            )}
          </div>
        </TabsContent>

        <TabsContent value="owners" className={styles.tab}>
          <ChampionCombobox value={selectedChampionId} champions={champions} onSelect={setSelectedChampionId}
            className={styles.picker} placeholder="Choose a champion"
            panel={{ title: "Find owners", icon: <Search size={17}/>, detail: group, align: "center" }}/>
          <div className={styles.results} key={selectedChampionId}>
            {owners.rows.length ? owners.rows.map(result) : (
              <LookupStatus {...owners} text={selectedChampionId ? "No matching roster entries in " + group + "."
                : "Choose a champion to see who has them in " + group + "."}/>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </section>
  );
}

type ResultRowProps = Pick<PlanningToolsPanelProps, "onAddExtra" | "activeTag" | "activeDefensePlan" | "planningSide"> & {
  item: RosterWithChampion | RosterWithPlayer;
  champion: RosterWithChampion["champion"] | WarPlannerChampion;
  playerId: string;
  ownerColor?: string;
  isAssigned: boolean;
};

// Only the affected player/champion copies change when an assignment is added or rolled back.
const ResultRow = memo(function ResultRow({
  item, champion, playerId, ownerColor, isAssigned, onAddExtra, planningSide, activeTag, activeDefensePlan,
}: ResultRowProps) {
  const owner = "player" in item ? item.player : null;
  const canAdd = !!onAddExtra && !(isAssigned && planningSide === "attack");
  const isTactic = activeTag && champion.tags?.some(t => t.name === activeTag.name);
  const name = owner?.ingameName ?? champion.name;
  const color = ownerColor ?? getChampionClassColors(champion.class).color;
  const image = "player" in item ? item.player.avatar : item.champion.portrait;
  const add = () => {
    if (!canAdd) return;
    onAddExtra(playerId, champion.id, item.stars);
    if (planningSide === "defense" && item.reservedForAttack) {
      toast({
        title: "Reserved for attack",
        description: `${champion.name} is marked as attack-reserved for this player.`,
        variant: "destructive",
      });
    }
  };
  return (
    <button type="button" className={styles.result + " rounded-md"} data-assigned={isAssigned}
      disabled={!canAdd} onClick={add} title={canAdd ? (owner ? "Add to " + name : "Add " + name) : name}>
      {image ? (
        <Image src={image} alt={name} width={38} height={38} unoptimized style={{ borderColor: color }} />
      ) : <span className={styles.initial} style={{ borderColor: color }}>{name.slice(0, 1)}</span>}
      <span className={styles.detail}>
        <strong style={owner ? undefined : { color: `color-mix(in srgb, ${color} 53%, white)` }}>{name}</strong>
        <RosterRank rank={item} />
      </span>
      <span className={styles.markers}>
        {isTactic && <Shield size={15} aria-label="War tactic" className="text-teal-300"/>}
        <DefensePlacementBadge plan={activeDefensePlan} playerId={playerId} championId={champion.id} stars={item.stars}/>
        {planningSide === "attack" && item.preferAvoidOnAttack && <AttackPreferenceBadge/>}
        {item.reservedForAttack && (
          <span role="img" aria-label="Reserved for attack" title="Reserved for attack" className="text-amber-400">
            <Swords size={16} aria-hidden="true"/>
          </span>
        )}
      </span>
      {isAssigned ? <Check size={17} className="text-emerald-300" aria-label="Assigned"/>
        : canAdd && <Plus size={17} className="text-sky-300" aria-label="Add"/>}
    </button>
  );
});

// Each tab owns its request. Late results must never appear under another player or champion.
function useLookup<T>(key: string, search: (key: string) => Promise<T[]>) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; attempt: number; rows: T[] | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let active = true;
    search(key).then(
      rows => { if (active) setResult({ key, attempt, rows }); },
      () => { if (active) setResult({ key, attempt, rows: null }); }
    );
    return () => { active = false; };
  }, [key, search, attempt]);

  const current = key && result?.key === key && result.attempt === attempt ? result : null;
  return { rows: current?.rows ?? [], loading: !!key && !current, failed: current?.rows === null,
    retry: () => setAttempt(n => n + 1) };
}

function LookupStatus({ loading, failed, retry, text }: { loading: boolean; failed: boolean; retry: () => void; text: string }) {
  return (
    <div role="status" className={styles.hint}>
      {loading ? <><Loader2 className="animate-spin" size={20}/>Loading…</>
        : failed ? <>Couldn’t load the roster.<button type="button" onClick={retry}>Try again</button></>
        : <><Search size={23}/>{text}</>}
    </div>
  );
}
