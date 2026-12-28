"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { FightWithNode } from "@cerebro/core/data/war-planning/types";
import { checkWarMasteries, type MasteryCheck, type MasteryFight, type WarMasteryData } from "@/lib/masteries/war";

type Context = (playerId: string, proposal?: MasteryFight) => MasteryCheck | undefined;
const Masteries = createContext<Context>(() => undefined);
export const useWarMasteries = () => useContext(Masteries);

export function WarMasteriesProvider({ warId, battlegroup, fights, children }: {
  warId: string;
  battlegroup: number;
  fights: FightWithNode[];
  children: ReactNode;
}) {
  const active = fights.some(f => f.masteryRequirements?.length);
  const url = active ? "/api/war-planning/masteries?warId=" + encodeURIComponent(warId) + "&battlegroup=" + battlegroup : "";
  const [snapshot, setSnapshot] = useState<{ url: string; data?: WarMasteryData }>();
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!controller.signal.aborted) setSnapshot({ url, data });
      } catch {
        if (!controller.signal.aborted) setSnapshot({ url });
      } finally { pending = false; }
    }
    void refresh();
    const timer = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [url]);

  const check = useMemo<Context>(() => {
    const data = snapshot?.url === url ? snapshot.data : undefined;
    const assignments = fights.flatMap(f => f.playerId && !f.attemptOfId && f.masteryRequirements?.length
      ? [{ playerId: f.playerId, node: f.node.nodeNumber, battlegroup, masteryRequirements: f.masteryRequirements }] : []);
    return (playerId, proposal) => {
      if (!active) return undefined;
      const local: MasteryFight[] = assignments.filter(f => f.playerId === playerId && f.node !== proposal?.node);
      if (proposal?.masteryRequirements?.length) local.push(proposal);
      if (!local.length) return undefined;
      if (!data) return { status: snapshot?.url === url ? "unavailable" : "loading" };
      return checkWarMasteries(
        [...local, ...data.assignments.filter(f => f.playerId === playerId)],
        data.setups.filter(s => s.playerId === playerId),
      );
    };
  }, [active, fights, battlegroup, snapshot, url]);
  return <Masteries.Provider value={check}>{children}</Masteries.Provider>;
}
