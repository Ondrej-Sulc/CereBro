"use client";

import { useMemo, type ComponentProps } from "react";
import DefenseDetailsClient from "@/components/war-planning/defense-details-client";
import { decodePlannerRosters, type PlannerPageProps } from "@/lib/planner-rosters";

export default function DefensePlanner({ players, ...props }: PlannerPageProps<ComponentProps<typeof DefenseDetailsClient>>) {
  const decoded = useMemo(() => decodePlannerRosters(players), [players]);
  return <DefenseDetailsClient {...props} players={decoded} />;
}
