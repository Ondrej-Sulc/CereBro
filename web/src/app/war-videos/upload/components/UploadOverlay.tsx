import styles from "../upload.module.css";

interface UploadOverlayProps {
  isSubmitting: boolean;
  currentUpload: string;
  uploadProgress: number;
}

export function UploadOverlay({ isSubmitting, currentUpload, uploadProgress }: UploadOverlayProps) {
  if (!isSubmitting) return null;
  return (
    <div className={styles.overlay} role="status">
      <div className={styles.panel}>
        <h2>{currentUpload || "Preparing video…"}</h2>
        <progress aria-label="Upload progress" value={uploadProgress || undefined} max={100} />
        <p>{uploadProgress === 100 ? "Finishing up…" : uploadProgress ? `${uploadProgress}% uploaded` : "Keep this page open."}</p>
      </div>
    </div>
  );
}
