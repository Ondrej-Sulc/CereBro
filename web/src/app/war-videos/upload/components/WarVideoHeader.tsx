import type { ReactNode } from "react";
import { Check, Clapperboard, Film, Info, Layers, Link2, UploadCloud } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { WarNode } from "@prisma/client";
import type { useWarVideoForm } from "../hooks/useWarVideoForm";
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

export function WarVideoHeader({ form }: { form: ReturnType<typeof useWarVideoForm> }) {
  const { uploadMode, sourceMode, isEditMode, setUploadMode, setSourceMode } = form;
  const shared = uploadMode === "single";
  const canUpload = form.canUploadFiles && !form.isSolo && form.contextMode === "alliance";
  return (
    <>
      <div className={styles.source}>
        <h2><Clapperboard size={20} />{isEditMode ? "Recording" : "Recordings"}</h2>
        {canUpload ? (
          <Choice label="Source" selected={sourceMode === "upload"}
            first={<><Link2 size={16} />Link</>} second={<><UploadCloud size={16} />File</>}
            onChange={file => setSourceMode(file ? "upload" : "link")} />
        ) : (
          <Popover>
            <PopoverTrigger type="button" aria-label="About file uploads" className={styles.info}><Info size={18} /></PopoverTrigger>
            <PopoverContent className="max-w-[85vw] border-slate-600 bg-slate-950 text-sm text-slate-100">
              Use a YouTube link. File uploads are available to eligible alliances.
            </PopoverContent>
          </Popover>
        )}
      </div>
      {!isEditMode && (
        <div className={styles.modes} role="group" aria-label="Attach videos to">
          <button type="button" aria-pressed={shared} onClick={() => setUploadMode("single")}><Layers size={17} />All selected fights</button>
          <button type="button" aria-pressed={!shared} onClick={() => setUploadMode("multiple")}><Film size={17} />Per fight</button>
        </div>
      )}
    </>
  );
}

export function focusRecording(id: string) {
  const input = document.getElementById(`recording-${id}`);
  input?.scrollIntoView({ block: "center" });
  input?.focus({ preventScroll: true });
}

export function ClipNavigation({ form, nodes }: { form: ReturnType<typeof useWarVideoForm>; nodes: WarNode[] }) {
  const { fights, allFights, missingVideos } = form;
  if (!fights.length) return <p className={styles.clips}>Select a fight to add its video.</p>;
  const multipleGroups = new Set(fights.map(fight => fight.battlegroup)).size > 1;
  const clips = fights.map(fight => {
    const node = nodes.find(n => String(n.id) === fight.nodeId)?.nodeNumber;
    const entries = fight.recordings ?? [];
    const missing = entries.find(video => missingVideos.includes(video));
    const input = missing ?? entries.find(video => !form.savedRecordingIds.includes(video.id));
    const number = node ?? allFights.indexOf(fight) + 1;
    const group = multipleGroups && fight.battlegroup ? `BG${fight.battlegroup} · ` : "";
    return { id: fight.id, input, label: `${group}${number}`, name: `${group}${node == null ? "Fight" : "Node"} ${number}`, ready: !missing };
  });
  return (
    <nav className={styles.clips} aria-label="Jump to video">
      <p aria-live="polite">Videos added for {clips.filter(clip => clip.ready).length} of {clips.length} {clips.length === 1 ? "fight" : "fights"}</p>
      <div>
        {clips.map(({ id, input, label, name, ready }) => (
          <button key={id} type="button" data-ready={ready} aria-label={`${name}, ${ready ? "video added" : "missing video"}`}
            onClick={() => input ? focusRecording(input.id) : document.getElementById(`fight-block-${id}`)?.scrollIntoView({ block: "center" })}>
            {ready && <Check size={15} />}{label}
          </button>
        ))}
      </div>
    </nav>
  );
}
