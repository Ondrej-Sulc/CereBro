import type { ReactNode } from "react";
import { Link2, UploadCloud } from "lucide-react";
import styles from "../upload.module.css";

export function Choice({ label, first, second, selected, onChange }: {
  label: string;
  first: ReactNode;
  second: ReactNode;
  selected: boolean;
  onChange: (second: boolean) => void;
}) {
  return (
    <div role="group" aria-label={label} className={styles.choice}>
      <span>{label}</span>
      <div>
        <button type="button" aria-pressed={!selected} onClick={() => onChange(false)}>{first}</button>
        <button type="button" aria-pressed={selected} onClick={() => onChange(true)}>{second}</button>
      </div>
    </div>
  );
}

interface WarVideoHeaderProps {
  uploadMode: "single" | "multiple";
  setUploadMode: (mode: "single" | "multiple") => void;
  sourceMode: "upload" | "link";
  setSourceMode: (mode: "upload" | "link") => void;
  canUploadFiles: boolean;
  isEditMode: boolean;
}

export function WarVideoHeader({
  uploadMode, setUploadMode, sourceMode, setSourceMode, canUploadFiles, isEditMode,
}: WarVideoHeaderProps) {
  return (
    <div className={styles.options}>
      {canUploadFiles ? (
        <Choice label="Source" selected={sourceMode === "upload"}
          first={<><Link2 size={17} />Link</>} second={<><UploadCloud size={17} />File</>}
          onChange={file => setSourceMode(file ? "upload" : "link")} />
      ) : <p className={styles.hint}>Use a YouTube link. File uploads are available to eligible alliances.</p>}
      {!isEditMode && <Choice label="Attach videos to" selected={uploadMode === "multiple"}
        first="All selected fights" second="Per fight"
        onChange={multiple => setUploadMode(multiple ? "multiple" : "single")} />}
    </div>
  );
}
