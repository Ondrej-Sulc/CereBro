"use client";

import { Check, ArrowRight, UploadCloud } from "lucide-react";
import { useWarVideoForm, type UseWarVideoFormProps } from "./hooks/useWarVideoForm";
import { WarVideoBanner } from "./components/WarVideoBanner";
import { ClipNavigation, focusRecording, WarVideoHeader } from "./components/WarVideoHeader";
import { RecordingInputs } from "@/components/RecordingInputs";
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
      <fieldset disabled={isSubmitting} className={styles.columns}>
        <section className={styles.composer}>
          <fieldset disabled={locked}>
            <WarVideoHeader form={form} />
          </fieldset>
          {shared ? <>
            <RecordingInputs recordings={recordings} onChange={form.setRecordings} sourceMode={sourceMode}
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
              {locked ? `${savedRecordingIds.length} of ${videoCount} videos saved`
                : !fights.length ? "Select at least one fight."
                : missing && videoCount > 1 ? <button className={styles.findMissing} type="button" onClick={() => focusRecording(missing.id)}>
                  Go to missing {linked ? "link" : "file"}
                </button>
                : missing ? linked ? "Paste a video link to continue." : "Choose a video file to continue."
                : `${videoCount} video${videoCount === 1 ? "" : "s"} · ${fights.length} fight${fights.length === 1 ? "" : "s"}`}
            </p>
            <button type="submit" disabled={form.isSubmitDisabled}>{action}<Icon size={18} /></button>
          </div>
        </div>
      </fieldset>
      <UploadOverlay isSubmitting={isSubmitting} currentUpload={form.currentUpload} uploadProgress={form.uploadProgress} />
    </form>
  );
}
