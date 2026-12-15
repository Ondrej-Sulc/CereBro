"use client";

import { Check, ArrowRight, UploadCloud } from "lucide-react";
import { useWarVideoForm, type UseWarVideoFormProps } from "./hooks/useWarVideoForm";
import { WarVideoBanner } from "./components/WarVideoBanner";
import { ClipNavigation, focusRecording, WarVideoHeader } from "./components/WarVideoHeader";
import { RecordingInputs } from "@/components/RecordingInputs";
import { PreviewToken } from "./components/RecordingDetails";
import { FightsList } from "./components/FightsList";
import { WarContextSection } from "./components/WarContextSection";
import { UploadOverlay } from "./components/UploadOverlay";
import styles from "./upload.module.css";

export function WarVideoForm(props: UseWarVideoFormProps & { myWarId?: string | null }) {
  const form = useWarVideoForm(props);
  const {
    uploadMode, sourceMode, recordings, savedRecordingIds, fights, isEditMode, isSubmitting,
    errors, videoCount, missingVideos,
  } = form;
  const shared = uploadMode === "single";
  const linked = sourceMode === "link";
  const locked = savedRecordingIds.length > 0;
  const missing = missingVideos[0];
  const action = isEditMode ? (linked ? "Save changes" : "Replace video")
    : locked ? "Retry remaining videos"
    : `${linked ? "Submit" : "Upload"} ${videoCount === 1 ? "video" : "videos"}`;
  const Icon = isEditMode && linked ? Check : linked ? ArrowRight : UploadCloud;

  return (
    <form onSubmit={form.handleSubmit} className={styles.form}>
      <WarVideoBanner mode={props.mode} myWarId={props.myWarId} initialChampions={props.initialChampions}
        initialPlayers={props.initialPlayers} preFilledFights={props.preFilledFights} />
      {form.draft.pending && <div className={styles.resume} role="status">
        <div><strong>Resume your upload?</strong><p>Unsubmitted links and fight details are saved on this device.</p></div>
        <button type="button" onClick={form.draft.restore}>Restore draft</button>
        <button type="button" onClick={form.draft.discard}>Discard</button>
      </div>}
      <PreviewToken value={isEditMode ? undefined : props.token}>
      <fieldset disabled={isSubmitting || form.draft.pending} className={styles.columns}>
        <section className={styles.composer}>
          <fieldset disabled={locked}>
            <WarVideoHeader form={form} />
          </fieldset>
          {shared ? <>
            <RecordingInputs recordings={recordings} onChange={form.setRecordings} sourceMode={sourceMode}
              fights={fights.map((fight, index) => {
                const node = props.initialNodes.find(n => String(n.id) === fight.nodeId)?.nodeNumber;
                const defender = props.initialChampions.find(c => String(c.id) === fight.defenderId);
                const label = node != null ? `Node ${node}` : `Fight ${index + 1}`;
                return { id: fight.id, existingRecordings: fight.existingRecordings, label: defender ? `${label} · ${defender.name}` : label };
              })}
              allowMultiple={!isEditMode} savedIds={savedRecordingIds} />
            {errors.recordings && <p role="alert">{errors.recordings}</p>}
          </> : <ClipNavigation form={form} nodes={props.initialNodes} />}
        </section>
        <FightsList
          fights={form.allFights}
          excluded={form.excluded}
          onToggle={props.preFilledFights?.length && !isEditMode ? form.toggleFight : undefined}
          selectAllFights={form.selectAllFights}
          onFightChange={form.handleFightChange}
          onRemoveFight={form.handleRemoveFight}
          onAddFight={form.handleAddFight}
          initialChampions={props.initialChampions}
          initialNodes={props.initialNodes}
          prefightChampions={form.prefightChampions}
          uploadMode={uploadMode}
          sourceMode={sourceMode}
          errors={errors}
          savedRecordingIds={savedRecordingIds}
        />
        <div className={styles.side}>
          <fieldset disabled={locked} className={styles.panel}>
            <WarContextSection form={form} preFilledFights={props.preFilledFights} />
          </fieldset>
          <div className={styles.submit}>
            <p aria-live="polite">
              {form.invalidTimes ? "Check the highlighted start times."
                : locked ? `${savedRecordingIds.length} of ${videoCount} videos saved`
                : !fights.length ? "Select at least one fight."
                : missing && videoCount > 1 ? <button className={styles.findMissing} type="button" onClick={() => focusRecording(missing.id)}>
                  Go to missing {linked ? "link" : "file"}
                </button>
                : missing ? linked ? "Paste a video link to continue." : "Choose a video file to continue."
                : `${videoCount} video${videoCount === 1 ? "" : "s"} · ${fights.length} fight${fights.length === 1 ? "" : "s"}`}
            </p>
            <button type="submit" disabled={form.isSubmitDisabled}>{action}<Icon size={18} /></button>
            {form.draft.saved && <small className={styles.local}>Link draft saved on this device for 24 hours.</small>}
          </div>
        </div>
      </fieldset>
      </PreviewToken>
      <UploadOverlay isSubmitting={isSubmitting} currentUpload={form.currentUpload} uploadProgress={form.uploadProgress} />
    </form>
  );
}
