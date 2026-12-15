"use client";

import { Check, Film, Link2, UploadCloud } from "lucide-react";
import { useWarVideoForm, type UseWarVideoFormProps } from "./hooks/useWarVideoForm";
import { WarVideoHeader } from "./components/WarVideoHeader";
import { RecordingInputs } from "@/components/RecordingInputs";
import { FightsList } from "./components/FightsList";
import { WarContextSection } from "./components/WarContextSection";
import { UploadOverlay } from "./components/UploadOverlay";
import styles from "./upload.module.css";

export function WarVideoForm(props: UseWarVideoFormProps) {
  const form = useWarVideoForm(props);
  const {
    uploadMode, sourceMode, recordings, savedRecordingIds, fights, isEditMode, isSubmitting,
    errors, isSolo, contextMode, canUploadFiles, videoCount, missingVideo,
  } = form;
  const shared = uploadMode === "single";
  const linked = sourceMode === "link";
  const locked = savedRecordingIds.length > 0;
  const action = isEditMode ? (linked ? "Save changes" : "Replace video")
    : locked ? "Retry remaining videos"
    : `${linked ? "Submit" : "Upload"} ${videoCount === 1 ? "video" : "videos"}`;
  const Icon = isEditMode && linked ? Check : linked ? Link2 : UploadCloud;

  return (
    <form onSubmit={form.handleSubmit} className={styles.form}>
      <fieldset disabled={isSubmitting} className={styles.columns}>
        <div className={styles.main}>
          <section className={styles.panel}>
            <h2><Film size={20} />{isEditMode ? "Recording" : "Recordings"}</h2>
            <fieldset disabled={locked}>
              <WarVideoHeader
                uploadMode={uploadMode}
                setUploadMode={form.setUploadMode}
                sourceMode={sourceMode}
                setSourceMode={form.setSourceMode}
                canUploadFiles={canUploadFiles && !isSolo && contextMode === "alliance"}
                isEditMode={isEditMode}
              />
            </fieldset>
            {shared && <>
              <RecordingInputs recordings={recordings} onChange={form.setRecordings} sourceMode={sourceMode}
                allowMultiple={!isEditMode} savedIds={savedRecordingIds} />
              {errors.recordings && <p role="alert">{errors.recordings}</p>}
            </>}
          </section>
          <FightsList
            fights={form.allFights}
            excluded={form.excluded}
            onToggle={props.preFilledFights?.length && !isEditMode ? form.toggleFight : undefined}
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
        </div>

        <div className={styles.side}>
          <fieldset disabled={locked} className={styles.panel}>
            <WarContextSection form={form} preFilledFights={props.preFilledFights} />
          </fieldset>
          <div className={styles.submit}>
            <p aria-live="polite">
              {locked ? `${savedRecordingIds.length} of ${videoCount} videos saved`
                : !fights.length ? "Select at least one fight."
                : missingVideo ? linked ? "Paste a link for each video." : "Choose a file for each video."
                : `${videoCount} video${videoCount === 1 ? "" : "s"} · ${fights.length} fight${fights.length === 1 ? "" : "s"}`}
            </p>
            <button type="submit" disabled={form.isSubmitDisabled}><Icon size={18} />{action}</button>
          </div>
        </div>
      </fieldset>
      <UploadOverlay isSubmitting={isSubmitting} currentUpload={form.currentUpload} uploadProgress={form.uploadProgress} />
    </form>
  );
}
