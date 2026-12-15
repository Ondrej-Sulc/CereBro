import { Globe, Map, Users } from "lucide-react";
import { MemoizedSelect } from "@/components/MemoizedSelect";
import { CreatablePlayerCombobox } from "./CreatablePlayerCombobox";
import { Choice } from "./WarVideoHeader";
import type { PreFilledFight, useWarVideoForm } from "../hooks/useWarVideoForm";
import styles from "../upload.module.css";

export function WarContextSection({ form, preFilledFights }: {
  form: ReturnType<typeof useWarVideoForm>;
  preFilledFights: PreFilledFight[] | null;
}) {
  const {
    mapType, isOffseason, playerInVideoId, customPlayerName, playerOptions, battlegroup, errors,
    season, warNumber, warTier, visibility, description, contextMode, isSolo, isEditMode,
  } = form;
  const alliance = contextMode === "alliance";
  const prefilled = !!preFilledFights?.length && !isEditMode;
  const playerName = playerOptions.find(p => p.value === playerInVideoId)?.label;
  const groups = [...new Set(form.fights.map(f => f.battlegroup || battlegroup).filter(Boolean))];
  const showDescription = isEditMode || form.uploadMode === "multiple" || form.recordings.length > 1 || !!description;
  return (
    <>
      <h2><Map size={20} />War details</h2>
      {prefilled ? (
        <dl className={styles.summary}>
          <div><dt>Player</dt><dd>{playerName || "You"}</dd></div>
          <div><dt>Season {season}</dt><dd>{isOffseason ? "Offseason" : `War ${warNumber}`}</dd></div>
          <div><dt>Tier</dt><dd>{warTier || "Unassigned"}</dd></div>
          {alliance && <div><dt>Battlegroup</dt><dd>{groups.join(", ") || "—"}</dd></div>}
          <div><dt>Map</dt><dd>{mapType === "BIG_THING" ? "Big Thing" : "Standard"}</dd></div>
          {(errors.season || errors.warNumber || errors.warTier || errors.battlegroup) && (
            <div role="alert">{errors.season || errors.warNumber || errors.warTier || errors.battlegroup} Check the war plan before continuing.</div>
          )}
        </dl>
      ) : (
        <div className={styles.fields}>
          {!isSolo && <Choice label="Upload for" selected={!alliance}
            onChange={global => form.setContextMode(global ? "global" : "alliance")}
            first="My alliance" second="Global / solo" />}
          <div>
            <label htmlFor="playerInVideo">Player</label>
            <CreatablePlayerCombobox value={playerInVideoId} customValue={customPlayerName}
              onChange={form.handlePlayerChange} options={playerOptions} />
          </div>
          <Choice label="Map" selected={mapType === "BIG_THING"} first="Standard" second="Big Thing"
            onChange={big => form.setMapType(big ? "BIG_THING" : "STANDARD")} />
          {alliance && <Choice label="War status" selected={isOffseason}
            first="In season" second="Offseason" onChange={form.setIsOffseason} />}
          <div className={styles.numbers}>
            <div>
              <label htmlFor="season">Season</label>
              <input id="season" type="text" inputMode="numeric" pattern="[0-9]*" value={season}
                onChange={e => form.setSeason(e.target.value)} required />
              {errors.season && <p role="alert">{errors.season}</p>}
            </div>
            {alliance && !isOffseason && <div>
              <label htmlFor="warNumber">War number</label>
              <MemoizedSelect id="warNumber" value={warNumber} onValueChange={form.setWarNumber}
                placeholder="Select" options={form.warNumberOptions} required contentClassName="max-h-60 overflow-y-auto" />
              {errors.warNumber && <p role="alert">{errors.warNumber}</p>}
            </div>}
            <div>
              <label htmlFor="warTier">Tier</label>
              <MemoizedSelect id="warTier" value={warTier} onValueChange={form.setWarTier}
                placeholder="Select" options={form.warTierOptions} required contentClassName="max-h-60 overflow-y-auto" />
              {errors.warTier && <p role="alert">{errors.warTier}</p>}
            </div>
          </div>
          {alliance && <div>
            <label htmlFor="battlegroup">Battlegroup</label>
            <MemoizedSelect id="battlegroup" value={battlegroup} onValueChange={form.setBattlegroup}
              placeholder="Select battlegroup" options={form.battlegroupOptions} required />
            {errors.battlegroup && <p role="alert">{errors.battlegroup}</p>}
          </div>}
        </div>
      )}
      <div className={styles.sharing}>
        {alliance ? (
          <Choice label="Visibility" selected={visibility === "alliance"} onChange={limited => form.setVisibility(limited ? "alliance" : "public")}
            first={<><Globe size={16} />Public</>} second={<><Users size={16} />Alliance</>} />
        ) : <strong>Public video</strong>}
        <p className={styles.hint}>{visibility === "alliance"
          ? "Listed for your alliance. Anyone with the direct link can watch."
          : "Visible to everyone in the war video archive."}</p>
      </div>
      {showDescription && <div className={styles.defaultDescription}>
        <label htmlFor="description">{isEditMode ? "Description" : "Shared description"} (optional)</label>
        <textarea id="description" rows={3} value={description} onChange={e => form.setDescription(e.target.value)}
          placeholder={isEditMode ? "Add notes about this video" : "Used for videos without their own description"} />
      </div>}
    </>
  );
}
