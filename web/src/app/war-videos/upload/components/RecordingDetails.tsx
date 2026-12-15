import Image from "next/image";
import { createContext, useContext, useEffect, useState } from "react";
import { AlertTriangle, Clock3, ExternalLink, Film } from "lucide-react";
import type { FightData } from "@/components/FightBlock";
import type { RecordingDraft } from "@/lib/war-recording-upload";
import { recordingKey, youtubePreviewId } from "@/lib/youtube";
import { formatFightTime, parseFightTime } from "@/lib/war-video-time";
import styles from "../upload.module.css";

export type RecordingFight = Pick<FightData, "id" | "existingRecordings"> & { label: string };
export const PreviewToken = createContext<string | undefined>(undefined);

function YoutubePreview({ id }: { id: string }) {
  const token = useContext(PreviewToken);
  const [title, setTitle] = useState<string | null | undefined>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch("/api/war-videos/preview", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, token }), signal: controller.signal,
        });
        const data = response.ok ? await response.json() : null;
        setTitle(data?.title || null);
      } catch {
        if (!controller.signal.aborted) setTitle(null);
      }
    }, 350);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [id, token]);

  return (
    <a className={styles.preview} href={`https://www.youtube.com/watch?v=${id}`} target="_blank" rel="noopener noreferrer">
      {failed ? <Film size={24} /> : <Image alt="" width={96} height={54} unoptimized referrerPolicy="no-referrer"
        onError={() => setFailed(true)} src={`https://img.youtube.com/vi/${id}/mqdefault.jpg`} />}
      <span>{title === undefined ? "Loading preview…" : title || "Check video on YouTube"}</span>
      <ExternalLink size={16} aria-hidden="true" />
    </a>
  );
}

export function RecordingPreview({ url, fights, repeated }: { url: string; fights: RecordingFight[]; repeated: boolean }) {
  const id = youtubePreviewId(url);
  const key = recordingKey(url);
  const attached = fights.filter(f => f.existingRecordings?.some(video => video.key === key));
  return (
    <>
      {id && <YoutubePreview key={id} id={id} />}
      {(attached.length > 0 || repeated) && <p className={styles.duplicate} role="status">
        <AlertTriangle size={17} />{attached.length
          ? `Already attached to ${attached.map(f => f.label).join(", ")}. Check the selected fights before submitting.`
          : "This video is already in this list. Check the links before submitting."}
      </p>}
    </>
  );
}

export function FightTimes({ fights, recording, onChange }: {
  fights: RecordingFight[];
  recording: RecordingDraft;
  onChange: (starts: Record<string, string>) => void;
}) {
  const [open, setOpen] = useState(false);
  const starts = recording.starts ?? {};
  const count = fights.filter(f => starts[f.id]?.trim()).length;
  const invalid = fights.some(f => Number.isNaN(parseFightTime(starts[f.id] ?? "")));
  if (!fights.length) return null;
  return (
    <div className={styles.times}>
      <button type="button" aria-expanded={open || invalid} onClick={() => setOpen(!open)}>
        <Clock3 size={16} />{fights.length === 1 ? "Start time" : "Fight timestamps"}{count ? ` · ${count} set` : " (optional)"}
      </button>
      {(open || invalid) && <div>
        <p>Use 1:25 or 1:02:30. Leave blank for the original start.</p>
        {fights.map(fight => {
          const value = starts[fight.id] ?? "";
          const seconds = parseFightTime(value);
          return (
            <label key={fight.id}>
              <span>{fight.label}</span>
              <input type="text" placeholder="0:00" maxLength={8} autoComplete="off" value={value}
                aria-label={`Start time for ${fight.label}`} aria-invalid={Number.isNaN(seconds)}
                onChange={event => onChange({ ...starts, [fight.id]: event.target.value })}
                onBlur={() => {
                  if (seconds != null && Number.isFinite(seconds)) onChange({ ...starts, [fight.id]: formatFightTime(seconds) });
                }} />
            </label>
          );
        })}
        {invalid && <p role="alert">Use mm:ss or h:mm:ss. Seconds must be between 00 and 59.</p>}
      </div>}
    </div>
  );
}
