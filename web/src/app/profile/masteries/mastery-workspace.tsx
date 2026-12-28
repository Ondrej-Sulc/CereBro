"use client";

import type { MasteryPreset } from "@/lib/masteries/types";
import type { PersonalScreenshotAccess } from "@cerebro/core/services/rosterScreenshotQuotaService";
import { MasteryEditor } from "./mastery-editor";
import { MasteryImport } from "./mastery-import";

export function MasteryWorkspace({ access, ...editor }: {
  playerId: string;
  playerName: string;
  initialPresets: MasteryPreset[];
  access: PersonalScreenshotAccess;
}) {
  return <MasteryEditor {...editor} renderImport={context => (
    <MasteryImport playerId={editor.playerId} access={access} {...context} />
  )} />;
}
