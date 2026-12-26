"use client";

import type { MasteryPreset } from "@/lib/masteries/types";
import { MasteryEditor } from "./mastery-editor";
import { MasteryImport } from "./mastery-import";

export function MasteryWorkspace({ unlocked, ...editor }: {
  playerId: string;
  playerName: string;
  initialPresets: MasteryPreset[];
  unlocked: boolean;
}) {
  return <MasteryEditor {...editor} renderImport={context => (
    <MasteryImport playerId={editor.playerId} unlocked={unlocked} {...context} />
  )} />;
}
