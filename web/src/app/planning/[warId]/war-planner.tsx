"use client";

import { useMemo, type ComponentProps } from "react";
import WarDetailsClient from "@/components/war-planning/war-details-client";
import { decodePlannerRosters, type PlannerPageProps } from "@/lib/planner-rosters";

export default function WarPlanner({ players, ...props }: PlannerPageProps<ComponentProps<typeof WarDetailsClient>>) {
  const decoded = useMemo(() => decodePlannerRosters(players), [players]);
  return <WarDetailsClient {...props} players={decoded} />;
}
