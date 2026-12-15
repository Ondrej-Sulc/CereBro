import { useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { WarResult } from "@prisma/client";
import { Check, ChevronLeft, Ellipsis, Lock, Pencil, Swords, Trophy, Unlock } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { EditWarDialog } from "../edit-war-dialog";
import { WarShareMenu, type WarShareProps } from "./war-share-menu";
import styles from "./war-header.module.css";

interface WarHeaderProps extends WarShareProps {
  isUpdatingStatus: boolean;
  onToggleStatus: () => void;
  onTabChange: (tab: string) => void;
  isReadOnly: boolean;
  bgColors?: Record<number, string>;
  defenderImportTrigger?: ReactNode;
}

const defaults = ["#fc8494", "#56c9ff", "#ffcb68"];

export function WarHeader({
  isUpdatingStatus, onToggleStatus, onTabChange, isReadOnly, bgColors, defenderImportTrigger, ...share
}: WarHeaderProps) {
  const { war, currentBattlegroup, status, warProgress } = share;
  const [editing, setEditing] = useState(false);
  const finished = status === "FINISHED";
  const publication = !isReadOnly && !finished && share.fightsReady ? warProgress?.[currentBattlegroup]?.publication : undefined;
  const title = war.name || war.enemyAlliance || "Alliance war";
  const opponent = war.name && war.enemyAlliance && war.name !== war.enemyAlliance ? war.enemyAlliance : null;

  return (
    <header className={styles.header}>
      <div className={styles.identity}>
        <Link href="/planning" className={styles.back} aria-label="All war plans" title="All war plans"><ChevronLeft size={21}/></Link>
        <div>
          <div className={styles.meta}>
            <Swords size={14} />
            <span><span className={styles.full}>Season </span><span className={styles.short}>S</span>{war.season}</span>
            <span>{war.warNumber ? <>W<span className={styles.full}>ar </span>{war.warNumber}</> : "Offseason"}</span>
            <span>T<span className={styles.full}>ier </span>{war.warTier}</span>
          </div>
          <h1 title={opponent ? title + " vs " + opponent : title}>{title}{opponent && <small> vs {opponent}</small>}</h1>
        </div>
      </div>
      <div className={styles.groups} role="group" aria-label="Battlegroups">
        {[1, 2, 3].map(bg => {
          const progress = warProgress?.[bg];
          const total = progress?.total ?? 0;
          const planned = progress?.planned ?? 0;
          const complete = total > 0 && planned === total;
          const label = total ? `${planned}/${total}` : progress ? "Empty" : "—";
          return (
            <button type="button" key={bg} onClick={() => onTabChange(`bg${bg}`)}
              aria-pressed={bg === currentBattlegroup} aria-label={`BG ${bg} ${label}`}
              title={total ? `BG ${bg} · ${planned} of ${total} fights assigned` : progress ? `BG ${bg} · No defenders` : `BG ${bg}`}
              style={{ "--group": bgColors?.[bg] || defaults[bg - 1] } as CSSProperties}>
              <span>BG {bg}</span>
              <span>{complete && <Check size={13} />}{label}</span>
              <i aria-hidden="true"><i style={{ width: total ? Math.min(100, 100 * planned / total) + "%" : "0%" }} /></i>
            </button>
          );
        })}
      </div>
      <div className={styles.actions}>
        {finished && <span className={styles.result} data-result={war.result}>
          {war.result === WarResult.WIN ? <><Trophy size={15}/>Win</> : war.result === WarResult.LOSS ? "Loss" : "Finished"}
        </span>}
        {!!publication && <span className={styles.state} data-state={publication}
          title={`BG ${currentBattlegroup} · ${publication} on My War`}>
          {publication}
        </span>}
        {!isReadOnly && <>
          {defenderImportTrigger && <div className={styles.import}>{defenderImportTrigger}</div>}
          <WarShareMenu {...share} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={styles.options} aria-label="War options" title="War options"><Ellipsis size={20}/></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={8} className={styles.optionsMenu}>
              <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil size={16}/>Edit war details</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={isUpdatingStatus} onSelect={onToggleStatus}>
                {finished ? <><Unlock size={16}/>Reopen war</> : <><Lock size={16}/>Finish war…</>}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {editing && <EditWarDialog war={war} open onOpenChange={setEditing} isFinished={finished} />}
        </>}
      </div>
    </header>
  );
}
