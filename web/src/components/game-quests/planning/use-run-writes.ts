"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import type { ExplorerRun, RunResult } from "@/lib/explorer-quest-runs/types";
import type { Draft } from "./run-draft";

type SaveError = { kind:"conflict" | "network" | "server"; text:string };
type WriteMode = "automatic" | "manual" | "separate" | "share";
type Notice = { kind:"error" | "success" | "info"; text:string; recover?:boolean };
export type { Notice };

// Focus and the open inspector are local navigation, not changes to save.
export function useAutosave(draft:Draft, enabled:boolean, save:()=>Promise<void>) {
  const submit = useEffectEvent(save);
  useEffect(() => {
    if (!enabled) return;
    const timeout = window.setTimeout(() => void submit(), 1500);
    return () => window.clearTimeout(timeout);
  }, [enabled,draft.saved,draft.title,draft.route.choices,draft.inactiveChoices,draft.selections,
    draft.synergyChampionIds,draft.synergyStars]);
}

export function useRunWrites(saved:ExplorerRun | null, setNotice:(notice:Notice | null)=>void) {
  const [mode,setMode] = useState<WriteMode | null>(null);
  const writing = useRef(false);
  const mounted = useRef(false);
  const [offline,setOffline] = useState(false);
  // A paused or failed run stays paused when the player opens another objective.
  const [paused,setPaused] = useState(new Map<string, SaveError | "restored">());
  const pause = saved && paused.get(saved.id);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    function disconnect() { setOffline(true); }
    function reconnect() {
      setOffline(false);
      setPaused(previous => new Map([...previous].filter(([,error]) =>
        error === "restored" || error.kind !== "network")));
    }
    window.addEventListener("offline",disconnect);
    window.addEventListener("online",reconnect);
    if (!navigator.onLine) disconnect();
    return () => {
      window.removeEventListener("offline",disconnect);
      window.removeEventListener("online",reconnect);
    };
  }, []);

  function pauseAutosave(id:string, reason:SaveError | "restored") {
    setPaused(previous => new Map(previous).set(id,reason));
  }

  async function write(
    action:WriteMode, request:()=>Promise<RunResult>, accept:(run:ExplorerRun)=>void, success:string,
  ) {
    if (!mounted.current || writing.current || offline) return;
    writing.current = true;
    setMode(action);
    const automatic = action === "automatic";
    if (!automatic) setNotice(null);
    const failed = (error:SaveError) => {
      if (saved && action !== "share") {
        // A failed rescue must never change a retry into an update of the stale row.
        pauseAutosave(saved.id,action === "separate" ? {...error,kind:"conflict"} : error);
      } else {
        setNotice({kind:"error",text:error.text,recover:error.kind !== "server"});
      }
    };
    try {
      const result = await request();
      if (!mounted.current) return;
      if (result.ok) {
        if (saved && pause) setPaused(previous => {
          const next = new Map(previous);
          next.delete(saved.id);
          return next;
        });
        accept(result.run);
        if (!automatic) setNotice({kind:"success",text:success});
      } else {
        const conflict = ["conflict","stale","unavailable"].includes(result.code);
        failed({kind:conflict ? "conflict" : "server",text:result.error});
      }
    } catch {
      if (mounted.current) failed({kind:"network",text:"We couldn’t confirm the change. Check your saved runs before trying again."});
    } finally {
      writing.current = false;
      if (mounted.current) setMode(null);
    }
  }

  return {
    write, writing, pauseAutosave, offline, busy:!!mode && mode !== "automatic", autosaving:mode === "automatic",
    needsSave:pause === "restored", saveError:pause && pause !== "restored" ? pause : null,
  };
}
