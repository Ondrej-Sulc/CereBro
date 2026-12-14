import type { RosterUpdateResult } from "@cerebro/core/commands/roster/ocr/types";
import type { ChampionClass } from "@prisma/client";
import type { RosterWithChampion } from "@/components/UpdatedChampionItem";

export type RosterApiItem = Omit<RosterWithChampion, "champion"> & {
  champion: Omit<RosterWithChampion["champion"], "championClass"> & { class: ChampionClass };
};

type ImageReview = NonNullable<RosterUpdateResult["review"]>;
export type RosterUploadReview = {
  playerId: string;
  choices: ImageReview["choices"];
  slots: (ImageReview["slots"][number] & { imageIndex: number })[];
};
