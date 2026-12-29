import Image from "next/image";
import { memo, useMemo, type CSSProperties } from "react";
import { Users, ChevronLeft, ChevronRight, TriangleAlert, Swords, MapPin, X, Zap } from "lucide-react";
import styles from "./players.module.css";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { PlayerWithRoster, FightWithNode } from "@cerebro/core/data/war-planning/types";
import { War, WarMapType, ChampionClass } from "@prisma/client";
import { getChampionImageUrlOrPlaceholder } from '@/lib/championHelper';
import { ExtraChampion } from "../hooks/use-war-planning";
import type { WarPlannerChampion, ChampionImages } from "@/types/champion";
import { usePlayerColor } from "../player-color-context";
import { useWarMasteries } from "../mastery-context";
import { MasteryBadge } from "../mastery-check";
import { getChampionClassColors } from "@/lib/championClassHelper";
import { getPathInfo } from "@cerebro/core/data/war-planning/path-logic";

interface PlayerListContentProps {
  players: PlayerWithRoster[];
  currentFights: FightWithNode[];
  highlightedPlayerId: string | null;
  onHighlightPlayer: (playerId: string | null) => void;
  onSelectPlayer: (playerId: string | null) => void;
  currentBattlegroup: number;
  extraChampions: ExtraChampion[];
  onAddExtra: (playerId: string, championId: number) => void;
  onRemoveExtra: (extraId: string) => void;
  champions: WarPlannerChampion[];
  onClose?: () => void; 
  war: War; 
  isReadOnly?: boolean;
  activeDefensePlan?: { placements: { defenderId: number | null; playerId: string | null }[] } | null;
}

export const PlayerListContent = memo(function PlayerListContent({
  players,
  currentFights,
  highlightedPlayerId,
  onHighlightPlayer,
  onSelectPlayer,
  currentBattlegroup,
  extraChampions,
  champions,
  onClose,
  war, 
  activeDefensePlan
}: PlayerListContentProps) {
  const { getPlayerColor } = usePlayerColor();
  const championLimit = war.mapType === WarMapType.BIG_THING ? 2 : 3;

  const isChampionOnDefense = (championId: number, playerId: string) => {
      return activeDefensePlan?.placements?.some(p => p.defenderId === championId && p.playerId === playerId) ?? false;
  };

  const playerStats = useMemo(() => {
    const stats = new Map<string, {
      champions: { id: number; name: string; images: ChampionImages; class: ChampionClass; isExtra?: boolean; extraId?: string }[],
      uniqueCount: number;
      assignedNodes: Set<number>;
      prefightNodes: Set<number>;
    }>();

    const addChamp = (pid: string, cid: number, cname: string, cimages: ChampionImages, champClass: ChampionClass, isExtra = false, extraId?: string) => {
        if (!stats.has(pid)) {
            stats.set(pid, { champions: [], uniqueCount: 0, assignedNodes: new Set(), prefightNodes: new Set() });
        }
        const stat = stats.get(pid)!;
        if (!stat.champions.some(c => c.id === cid)) {
            stat.champions.push({
                id: cid,
                name: cname,
                images: cimages,
                class: champClass,
                isExtra,
                extraId
            });
            stat.uniqueCount++;
        }
    };

    const addNode = (pid: string, nodeNumber: number) => {
        if (!stats.has(pid)) {
            stats.set(pid, { champions: [], uniqueCount: 0, assignedNodes: new Set(), prefightNodes: new Set() });
        }
        stats.get(pid)!.assignedNodes.add(nodeNumber);
    };

    const addPrefightNode = (pid: string, nodeNumber: number) => {
        if (!stats.has(pid)) {
            stats.set(pid, { champions: [], uniqueCount: 0, assignedNodes: new Set(), prefightNodes: new Set() });
        }
        stats.get(pid)!.prefightNodes.add(nodeNumber);
    };

    currentFights.forEach(fight => {
        if (fight.player && fight.attacker) {
            addChamp(fight.player.id, fight.attacker.id, fight.attacker.name, fight.attacker.images, fight.attacker.class);
            if (fight.node) {
                addNode(fight.player.id, fight.node.nodeNumber);
            }
        }

        if (fight.prefightChampions) {
            fight.prefightChampions.forEach(pf => {
                if (pf.player) {
                    const fullChamp = champions.find(c => c.id === pf.id);
                    if (fullChamp) {
                        addChamp(pf.player.id, pf.id, fullChamp.name, fullChamp.images, fullChamp.class);
                        if (fight.node) {
                            addPrefightNode(pf.player.id, fight.node.nodeNumber);
                        }
                    }
                }
            });
        }
    });

    extraChampions.forEach(ex => {
        if (ex.battlegroup === currentBattlegroup) {
            const fullChamp = champions.find(c => c.id === ex.championId);
            if (fullChamp) {
                addChamp(ex.playerId, ex.championId, ex.champion.name, ex.champion.images, fullChamp.class, true, ex.id);
            }
        }
    });

    return stats;
  }, [currentFights, extraChampions, currentBattlegroup, champions]);

  const checkMasteries = useWarMasteries();
  const sortedPlayers = useMemo(() => {
      return [...players]
        .filter(p => p.battlegroup === currentBattlegroup)
        .sort((a, b) => {
            return a.ingameName.localeCompare(b.ingameName);
        });
  }, [players, currentBattlegroup]);

  const getAssignmentLabel = (assignedNodes: Set<number> | undefined, prefightNodes: Set<number> | undefined) => {
      const allNodes = new Set([...(assignedNodes || []), ...(prefightNodes || [])]);
      
      if (allNodes.size === 0) return "Unassigned";

      if (war.mapType === WarMapType.BIG_THING) {
          const nodes = Array.from(allNodes).sort((a, b) => a - b);
          return (nodes.length === 1 ? "Node " : "Nodes ") + nodes.join(", ");
      }

      const s1Paths = new Set<number>();
      const s2Paths = new Set<number>();
      
      allNodes.forEach(node => {
          const pathInfo = getPathInfo(node);
          if (pathInfo?.section === 1) s1Paths.add(pathInfo.path);
          if (pathInfo?.section === 2) s2Paths.add(pathInfo.path);
      });

      const paths = (list: Set<number>) => Array.from(list).sort((a, b) => a - b).join(", ");
      if (!s1Paths.size && !s2Paths.size) return (allNodes.size === 1 ? "Node " : "Nodes ") + paths(allNodes);
      if (s1Paths.size && paths(s1Paths) === paths(s2Paths)) return "Path " + paths(s1Paths);
      return [s1Paths.size ? "S1 P" + paths(s1Paths) : "", s2Paths.size ? "S2 P" + paths(s2Paths) : ""].filter(Boolean).join(" · ");
  };

  return (
    <section className={styles.list} aria-label={`BG ${currentBattlegroup} players`}>
      <header className={styles.heading}>
        <Users size={17} />
        <h2>Players</h2><span>{sortedPlayers.length}</span>
        {onClose && (
          <button type="button" onClick={onClose} aria-label="Close players" title="Close players">
            <ChevronLeft size={17}/><X size={18}/>
          </button>
        )}
      </header>

      <div className={styles.rows} key={currentBattlegroup}>
        {!sortedPlayers.length && (
          <div className={styles.empty}>
            <Users size={26}/>
            <strong>No players in BG {currentBattlegroup}</strong>
            <p>Assign battlegroup roles in Discord to see players here.</p>
          </div>
        )}
        {sortedPlayers.map(player => {
          const stat = playerStats.get(player.id);
          const count = stat?.uniqueCount ?? 0;
          const fights = stat?.assignedNodes.size ?? 0;
          const prefights = stat?.prefightNodes.size ?? 0;
          const pinned = highlightedPlayerId === player.id;
          const route = getAssignmentLabel(stat?.assignedNodes, stat?.prefightNodes);
          const pinTitle = (pinned ? "Stop highlighting " : "Highlight ") + player.ingameName + " on the map";
          return (
            <div className={styles.row} key={player.id} data-pinned={pinned}
              style={{ "--player": getPlayerColor(player.id) } as CSSProperties}>
              <button type="button" className={styles.briefing} onClick={() => onSelectPlayer(player.id)}
                aria-label={`Open ${player.ingameName}’s briefing, ${fights} fights, ${route}`}>
                <Avatar className={styles.avatar}>
                  <AvatarImage src={player.avatar || undefined} alt="" />
                  <AvatarFallback>{player.ingameName.slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className={styles.name}>{player.ingameName}</span>
                <span className={styles.route}>
                  {fights > 0 && <span><Swords size={13}/>{fights}</span>}
                  {prefights > 0 && <span title="Prefights"><Zap size={12}/>{prefights}</span>}
                  <MasteryBadge check={checkMasteries(player.id)} />
                  <span>{route}</span>
                </span>
                {count > 0 && (
                  <span className={styles.team}>
                    {stat?.champions.map(champ => (
                      <span key={champ.id} title={champ.name + (champ.isExtra ? " · Extra" : "")}>
                        <Image src={getChampionImageUrlOrPlaceholder(champ.images, "64")} alt={champ.name}
                          width={30} height={30} unoptimized
                          style={{ borderColor: champ.isExtra ? "#ff85bf" : getChampionClassColors(champ.class).color }}/>
                        {isChampionOnDefense(champ.id, player.id) && (
                          <span title="Placed on Defense"><TriangleAlert size={14} aria-label="Placed on Defense"/></span>
                        )}
                      </span>
                    ))}
                    {count < championLimit && Array.from({ length: championLimit - count }, (_, i) => <i key={i}/>)}
                    <small data-over={count > championLimit}>{count}/{championLimit}</small>
                  </span>
                )}
                <ChevronRight className={styles.arrow} size={15}/>
              </button>
              {(fights > 0 || prefights > 0) && (
                <button type="button" className={styles.pin} aria-label={pinTitle} title={pinTitle}
                  aria-pressed={pinned} onClick={() => onHighlightPlayer(pinned ? null : player.id)}>
                  <MapPin size={16}/>
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
});
