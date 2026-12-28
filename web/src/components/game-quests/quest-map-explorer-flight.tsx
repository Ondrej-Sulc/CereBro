"use client";

import { useMemo, type ComponentProps } from "react";
import { unpackQuestMap, type QuestMapTransport } from "@/lib/game-quests/map-transport";
import { QuestMapExplorer } from "./quest-map-explorer";

type Props = Omit<ComponentProps<typeof QuestMapExplorer>, "map"> & { map: QuestMapTransport };

// Keep the packed wire format on its own Flight reference. Older bundles know
// QuestMapExplorer only as a consumer of fully expanded maps.
export function QuestMapExplorerFlightV1({ map: payload, ...props }: Props) {
  const map = useMemo(() => unpackQuestMap(payload), [payload]);
  return <QuestMapExplorer {...props} map={map} />;
}
