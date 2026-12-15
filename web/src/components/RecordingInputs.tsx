'use client';

import { ArrowUp, ArrowDown, Plus, X, FileVideo, Link2, AlignLeft, Check } from 'lucide-react';
import type { RecordingDraft } from '@/lib/war-recording-upload';
import { recordingKey } from '@/lib/youtube';
import { FightTimes, RecordingPreview, type RecordingFight } from '@/app/war-videos/upload/components/RecordingDetails';
import styles from '@/app/war-videos/upload/upload.module.css';

export function RecordingInputs({ recordings, onChange, sourceMode, fights, allowMultiple = true, savedIds = [] }: {
  fights: RecordingFight[];
  recordings: RecordingDraft[];
  onChange: (recordings: RecordingDraft[]) => void;
  sourceMode: 'upload' | 'link';
  allowMultiple?: boolean;
  savedIds?: string[];
}) {
  const update = (index: number, changes: Partial<RecordingDraft>) =>
    onChange(recordings.map((recording, i) => i === index ? { ...recording, ...changes } : recording));
  const move = (index: number, offset: number) => {
    const next = [...recordings];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    onChange(next);
  };
  const upload = sourceMode === 'upload';
  return (
    <div className={styles.recordings}>
      {recordings.map((recording, index) => {
        const saved = savedIds.includes(recording.id);
        const id = `recording-${recording.id}`;
        const number = index + 1;
        return (
          <div className={styles.recording} key={recording.id}>
            <div className={styles.row}>
              <label htmlFor={id}>{upload ? "Video file" : "Video link"}{recordings.length > 1 && ` ${number}`}</label>
              {saved && <span className={styles.saved}><Check size={16} />Saved</span>}
              {allowMultiple && recordings.length > 1 && !saved && <div className={styles.tools}>
                <button type="button" aria-label={`Move video ${number} up`} disabled={index === 0 || savedIds.length > 0} onClick={() => move(index, -1)}><ArrowUp /></button>
                <button type="button" aria-label={`Move video ${number} down`} disabled={number === recordings.length || savedIds.length > 0} onClick={() => move(index, 1)}><ArrowDown /></button>
                <button type="button" aria-label={`Remove video ${number}`} onClick={() => onChange(recordings.filter((_, i) => i !== index))}><X /></button>
              </div>}
            </div>
            {upload ? (
              <div className={styles.file}>
                <input id={id} type="file" accept="video/*" multiple={allowMultiple} disabled={saved}
                  onChange={event => {
                    const files = Array.from(event.target.files || []);
                    if (!files.length) return;
                    const next = recordings.map((item, i) => i === index ? { ...item, file: files[0] } : item);
                    next.splice(index + 1, 0, ...files.slice(1).map(file => ({ id: crypto.randomUUID(), file, url: '' })));
                    onChange(next);
                  }} />
                <FileVideo size={20} />
                <span>{recording.file?.name || (allowMultiple ? "Choose one or more files" : "Choose a video file")}</span>
              </div>
            ) : (
              <div className={styles.link}>
                <Link2 size={19} />
                <input id={id} type="url" value={recording.url} disabled={saved} placeholder="Paste a YouTube link"
                  onChange={event => update(index, { url: event.target.value })} required />
              </div>
            )}
            {!upload && !saved && recording.url.trim() && <RecordingPreview url={recording.url} fights={fights}
              repeated={recordings.slice(0, index).some(other => recordingKey(other.url) === recordingKey(recording.url))} />}
            {!saved && <FightTimes recording={recording} fights={fights} onChange={starts => update(index, { starts })} />}
            {allowMultiple && <div className={styles.videoActions}>
              {!saved && <details className={styles.description}>
                <summary><AlignLeft size={16} />{recording.description ? "Edit description" : "Add description"}</summary>
                <textarea aria-label={`Video ${number} description`} value={recording.description || ''} rows={2}
                  placeholder="Notes for this video" onChange={event => update(index, { description: event.target.value })} />
              </details>}
              {number === recordings.length && <button type="button"
                onClick={() => onChange([...recordings, { id: crypto.randomUUID(), file: null, url: '' }])}>
                <Plus size={17} />Another video
              </button>}
            </div>}
          </div>
        );
      })}
    </div>
  );
}
