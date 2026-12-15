import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { FightData } from "@/components/FightBlock";
import type { RecordingDraft } from "@/lib/war-recording-upload";

const prefix = "cerebro:war-video-draft:1:";
const lifetime = 24 * 60 * 60 * 1000;
const links = z.array(z.object({
  id: z.string(), url: z.string(), description: z.string().optional(),
  starts: z.record(z.string(), z.string()).optional(),
}).transform(link => ({ ...link, file: null }))).min(1);

const draftSchema = z.object({
  uploadMode: z.enum(["single", "multiple"]),
  contextMode: z.enum(["alliance", "global"]),
  visibility: z.enum(["public", "alliance"]),
  season: z.string(), warNumber: z.string(), warTier: z.string(), mapType: z.string(),
  battlegroup: z.string(), isOffseason: z.boolean(), description: z.string(),
  playerInVideoId: z.string(), customPlayerName: z.string(),
  excluded: z.array(z.string()), recordings: links,
  fights: z.array(z.object({
    id: z.string(), nodeId: z.string(), attackerId: z.string(), defenderId: z.string(),
    prefightChampionIds: z.array(z.string()), death: z.number(), recordings: links,
  })).min(1),
});
type Draft = z.output<typeof draftSchema>;
type State = Omit<Draft, "recordings" | "fights"> & { recordings: RecordingDraft[]; fights: FightData[] };

// Only persist fields in the schema. Files, tokens and links returned by the
// server for existing videos must never become part of a draft.
function encode(state: State) {
  const hasLinks = [...state.recordings, ...state.fights.flatMap(f => f.recordings ?? [])].some(r => r.url.trim());
  if (!hasLinks) return null;
  const parsed = draftSchema.safeParse(state);
  return parsed.success ? JSON.stringify(parsed.data) : null;
}

function readDraft(key: string) {
  try {
    const entry = JSON.parse(localStorage.getItem(key) ?? "null");
    if (Number.isFinite(entry?.expires) && entry.expires > Date.now()) return draftSchema.parse(entry.data);
  } catch { /* Corrupt data or disabled storage. */ }
  return null;
}

function pruneExpired() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(prefix)) continue;
      if (!readDraft(key)) localStorage.removeItem(key);
    }
  } catch { /* Storage is optional in private browsing. */ }
}

export function useVideoDraft(scope: string | null, enabled: boolean, state: State, onRestore: (draft: Draft) => void) {
  const key = scope ? prefix + scope : null;
  // UploadPageClient mounts a fresh form only after resolving the user's session.
  const [pending, setPending] = useState(() => key ? readDraft(key) : null);
  const [unavailable, setUnavailable] = useState(false);
  const finished = useRef(false);
  const lastWrite = useRef<string | null>(null);
  const ready = key && !pending && enabled && !unavailable;
  const data = ready ? encode(state) : null;

  useEffect(pruneExpired, []);
  useEffect(() => {
    if (!ready || !key || finished.current) return;
    try {
      if (data) {
        const value = JSON.stringify({ expires: Date.now() + lifetime, data: JSON.parse(data) });
        localStorage.setItem(key, value);
        lastWrite.current = value;
      } else if (lastWrite.current && localStorage.getItem(key) === lastWrite.current) {
        localStorage.removeItem(key);
        lastWrite.current = null;
      }
    } catch {
      queueMicrotask(() => setUnavailable(true));
    }
  }, [data, key, ready]);

  const clear = useCallback(() => {
    if (!key) return;
    try {
      if (pending || (lastWrite.current && localStorage.getItem(key) === lastWrite.current)) localStorage.removeItem(key);
    } catch { /* Storage unavailable. */ }
    setPending(null);
  }, [key, pending]);

  return {
    saved: !!data,
    pending: !!pending,
    restore: () => { if (pending) onRestore(pending); setPending(null); },
    discard: clear,
    finish: useCallback(() => { finished.current = true; clear(); }, [clear]),
  };
}
