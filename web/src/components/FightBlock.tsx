import { useState } from "react";
import { ChampionCombobox } from "@/components/comboboxes/ChampionCombobox";
import { MultiChampionCombobox } from "@/components/comboboxes/MultiChampionCombobox";
import { NodeCombobox } from "@/components/comboboxes/NodeCombobox";
import { Check, Minus, Pencil, Plus, Skull, Trophy, X, Zap } from "lucide-react";
import type { WarNode } from "@prisma/client";
import type { Champion } from "@/types/champion";
import { FightMatchup } from "./war-planning/my-war/briefing";
import { RecordingInputs } from "./RecordingInputs";
import type { RecordingDraft } from "@/lib/war-recording-upload";
import styles from "@/app/war-videos/upload/upload.module.css";

export interface FightData {
  id: string;
  nodeId: string;
  attackerId: string;
  defenderId: string;
  prefightChampionIds: string[];
  death: number;
  recordings?: RecordingDraft[];
  existingRecordings?: { id: string; description: string | null }[];
  videoFile?: File | null;
  videoUrl?: string;
  battlegroup?: number;
  description?: string;
}

interface FightBlockProps {
  index: number;
  included: boolean;
  onToggle?: (id: string) => void;
  fight: FightData;
  onFightChange: (fight: FightData) => void;
  onRemove: (fightId: string) => void;
  canRemove: boolean;
  initialChampions: Champion[];
  initialNodes: WarNode[];
  prefightChampions: Champion[];
  uploadMode: "single" | "multiple";
  sourceMode: "upload" | "link";
  savedRecordingIds?: string[];
  errors?: Record<string, string>;
}

export function FightBlock({
  index, included, onToggle, fight,
  onFightChange,
  onRemove,
  canRemove,
  initialChampions,
  initialNodes,
  prefightChampions,
  uploadMode,
  sourceMode,
  errors,
  savedRecordingIds,
}: FightBlockProps) {
  const [editing, setEditing] = useState(!fight.nodeId || !fight.attackerId || !fight.defenderId);
  const champion = (id: string) => initialChampions.find(c => String(c.id) === id);
  const attacker = champion(fight.attackerId);
  const defender = champion(fight.defenderId);
  const node = initialNodes.find(n => String(n.id) === fight.nodeId)?.nodeNumber;
  const title = node != null ? `Node ${node}` : `Fight ${index + 1}`;
  const updateFight = (updates: Partial<FightData>) => onFightChange({ ...fight, ...updates });
  const complete = node != null && attacker && defender;
  const expanded = editing || !complete;
  const locked = !!savedRecordingIds?.length;
  const error = (key: string) => errors?.[`${key}-${fight.id}`];
  const prefights = fight.prefightChampionIds.map(id => champion(id)?.name).filter(Boolean);

  return (
    <article id={`fight-block-${fight.id}`} className={styles.fight} data-included={included} aria-label={title}>
      <fieldset disabled={locked} className={expanded ? undefined : styles.compact}>
        <div className={styles.row}>
          {onToggle ? (
            <label className={styles.include}>
              <input type="checkbox" checked={included} onChange={() => onToggle(fight.id)} />
              {title}
            </label>
          ) : <strong>{title}</strong>}
          {included && <div className={styles.tools}>
            {complete && <button type="button" aria-expanded={expanded} aria-label={`${editing ? "Finish editing" : "Edit"} ${title}`}
              onClick={() => setEditing(!editing)}>
              {editing ? <Check /> : <Pencil />}{editing ? "Done" : "Edit"}
            </button>}
            {canRemove && <button type="button" aria-label={`Remove fight ${index + 1}`} onClick={() => onRemove(fight.id)}><X /></button>}
          </div>}
          {!included && <span>Skipped</span>}
        </div>
        {included && expanded ? (
          <div className={styles.edit}>
            <div>
              <label htmlFor={`node-${fight.id}`}>Node</label>
              <NodeCombobox id={`node-${fight.id}`} nodes={initialNodes} value={fight.nodeId}
                onSelect={nodeId => updateFight({ nodeId })} placeholder="Select" />
              {error("nodeId") && <p role="alert">{error("nodeId")}</p>}
            </div>
            {(["attackerId", "defenderId"] as const).map(key => (
              <div key={key}>
                <label htmlFor={`${key}-${fight.id}`}>{key === "attackerId" ? "Attacker" : "Defender"}</label>
                <ChampionCombobox id={`${key}-${fight.id}`} champions={initialChampions} value={fight[key]}
                  onSelect={value => updateFight({ [key]: value })} placeholder="Select champion" />
                {error(key) && <p role="alert">{error(key)}</p>}
              </div>
            ))}
            <div className={styles.prefights}>
              <label htmlFor={`prefights-${fight.id}`}>Prefights</label>
              <MultiChampionCombobox id={`prefights-${fight.id}`} champions={prefightChampions}
                selectedChampionPool={initialChampions}
                values={fight.prefightChampionIds.map(Number)}
                onSelect={ids => updateFight({ prefightChampionIds: ids.map(String) })}
                placeholder="Select prefights (optional)" />
            </div>
          </div>
        ) : complete && <FightMatchup attacker={attacker} defender={defender} />}
        {included && <div className={styles.outcome}>
          <div className={styles.counter}>
            <button type="button" aria-label={`Decrease deaths for ${title}`} disabled={!fight.death}
              onClick={() => updateFight({ death: Math.max(0, fight.death - 1) })}><Minus /></button>
            <span aria-live="polite" data-solo={!fight.death}>{fight.death
              ? <><Skull size={16} />{fight.death} {fight.death === 1 ? "death" : "deaths"}</>
              : <><Trophy size={16} aria-label="Solo" />0 deaths</>}</span>
            <button type="button" aria-label={`Increase deaths for ${title}`} onClick={() => updateFight({ death: fight.death + 1 })}><Plus /></button>
          </div>
          {!expanded && !!prefights.length && <span><Zap size={15} />{prefights.join(", ")}</span>}
        </div>}
      </fieldset>
      {included && !!fight.existingRecordings?.length && <div className={styles.attached}>
        Already attached
        {fight.existingRecordings.map((video, i) => <a key={video.id} href={`/war-videos/${video.id}`} target="_blank" rel="noopener noreferrer">Video {i + 1}</a>)}
      </div>}
      {included && uploadMode === "multiple" && <>
        <RecordingInputs recordings={fight.recordings || [{ id: fight.id, file: fight.videoFile || null, url: fight.videoUrl || "" }]}
          onChange={recordings => updateFight({ recordings })} sourceMode={sourceMode} savedIds={savedRecordingIds} />
        {error("recordings") && <p role="alert">{error("recordings")}</p>}
      </>}
    </article>
  );
}
