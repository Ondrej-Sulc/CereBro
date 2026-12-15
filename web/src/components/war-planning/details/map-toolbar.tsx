import type { ComponentProps, ReactNode } from "react";
import Image from "next/image";
import { Ban, ChevronDown, Lock, PanelRightClose, Plus, Wrench, Users, X } from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { PickerPanel } from "@/components/comboboxes/picker-panel";
import { ChampionCombobox } from "@/components/comboboxes/ChampionCombobox";
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper";
import type { SeasonBanWithChampion, WarBanWithChampion } from "@cerebro/core/data/war-planning/types";
import type { MapActions } from "../war-map";
import PlanningTools from "../planning-tools";
import styles from "./map-toolbar.module.css";

interface BanProps {
  seasonBans: SeasonBanWithChampion[];
  warBans: WarBanWithChampion[];
  onAddWarBan: (championId: number) => Promise<void>;
  onRemoveWarBan: (banId: string) => Promise<void>;
}

function Bans({ seasonBans, warBans, onAddWarBan, onRemoveWarBan, champions, isReadOnly }: BanProps &
  Pick<ComponentProps<typeof PlanningTools>, "champions" | "isReadOnly">) {
  const all = [...seasonBans, ...warBans];
  const count = all.length;
  const banned = new Set(all.map(ban => ban.championId));
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={styles.bans} aria-label={`Champion bans, ${count}`} title="Champion bans">
          <Ban size={16}/><span className={styles.banLabel}>Bans</span>
          {count > 0 && <>
            <span className={styles.count}>{count}</span>
            <span className={styles.faces} aria-hidden="true">
              {all.slice(0, 5).map(({ champion }) => (
                <Image key={champion.id} src={getChampionImageUrlOrPlaceholder(champion.images, "64")}
                  width={26} height={26} alt="" title={champion.name} unoptimized />
              ))}
              {count > 5 && <small>+{count - 5}</small>}
            </span>
          </>}
          <ChevronDown size={14} />
        </button>
      </PopoverTrigger>
      <PickerPanel title="Champion bans" icon={<Ban size={17}/>} tone="rose">
        <div className={styles.banList}>
          {!!seasonBans.length && <>
            <h4>Season bans <Lock size={12}/></h4>
            {seasonBans.map(({ champion, id }) => (
              <div key={id}>
                <Image src={getChampionImageUrlOrPlaceholder(champion.images, "64")} alt="" width={32} height={32} unoptimized />
                {champion.name}
              </div>
            ))}
          </>}
          <h4>War bans <span>{warBans.length}/5</span></h4>
          {!warBans.length && <p>No champions banned for this war.</p>}
          {warBans.map(({ champion, id }) => (
            <div key={id}>
              <Image src={getChampionImageUrlOrPlaceholder(champion.images, "64")} alt="" width={32} height={32} unoptimized />
              {champion.name}
              {!isReadOnly && <button type="button" aria-label={`Remove ban on ${champion.name}`}
                disabled={id.startsWith("temp-")} onClick={() => onRemoveWarBan(id)}><X size={16}/></button>}
            </div>
          ))}
          {!isReadOnly && warBans.length < 5 && (
            <ChampionCombobox champions={champions.filter(c => !banned.has(c.id))} value=""
              panel={{ title: "Add war ban", icon: <Ban size={17}/>, tone: "rose", align: "center" }}
              onSelect={value => { if (value) void onAddWarBan(Number(value)); }}
              trigger={<button type="button" className={styles.addBan}><Plus size={16}/>Add war ban</button>} />
          )}
        </div>
      </PickerPanel>
    </Popover>
  );
}

interface ToolbarProps extends BanProps, ComponentProps<typeof PlanningTools> {
  actions: MapActions;
  toolsOpen: boolean;
  onToggleTools: () => void;
  rosterVisible: boolean;
  onToggleRoster: () => void;
  deathSummary: ReactNode;
}

export function MapToolbar({
  actions, toolsOpen, onToggleTools, rosterVisible, onToggleRoster, deathSummary,
  warBans, seasonBans, onAddWarBan, onRemoveWarBan, ...tools
}: ToolbarProps) {
  return (
    <div className={styles.bar}>
      <div className={styles.row}>
        <button type="button" aria-label="Toggle players" title="Players" aria-pressed={rosterVisible}
          className={styles.players} onClick={onToggleRoster}>
          <Users size={17}/><span>Players</span>
        </button>
        {actions.jump}
        <Bans seasonBans={seasonBans} warBans={warBans} onAddWarBan={onAddWarBan} onRemoveWarBan={onRemoveWarBan}
          champions={tools.champions} isReadOnly={tools.isReadOnly} />
        {deathSummary}
        <div className={styles.view}>{actions.view}</div>
        <div className={styles.mobileTools}>
          <PlanningTools key={tools.currentBattlegroup} {...tools} />
        </div>
        <button type="button" className={styles.desktopTools} title="Planning tools" aria-label="Planning tools" aria-pressed={toolsOpen} onClick={onToggleTools}>
          {toolsOpen ? <PanelRightClose size={17}/> : <Wrench size={17}/>}<span>Tools</span>
        </button>
      </div>
    </div>
  );
}
