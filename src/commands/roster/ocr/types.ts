import { Champion, Roster } from "@prisma/client";

// --- Interfaces for data structures ---
export type Vertex = { x: number; y: number };

export interface OcrResult {
  text: string;
  bounds: Vertex[];
}

export interface ChampionGridCell {
  bounds: Vertex[];
  championName?: string;
  champion?: ChampionData;
  powerRating?: string;
  ratingBounds?: Vertex[];
  isAwakened?: boolean;
  isAscended?: boolean;
  ascensionLevel?: number;
  awakenedCheckBounds?: Vertex[];
  shortNameSolveBounds?: Vertex[];
  innerPortraitCropBounds?: Vertex[];
  bestMatchImageBuffer?: Buffer | null;
}

export interface ChampionData {
  id: number;
  name: string;
  shortName: string;
  discordEmoji: string | null;
}

export interface RosterUpdateResult {
  review?: {
    slots: import("../../../services/roster/rosterReview.js").RosterReviewSlot[];
    choices: { id: number; name: string }[];
  };
  champions: RosterWithChampion[][];
  count: number;
  errors?: string[];
}

export interface RosterDebugResult {
  message: string;
  imageBuffer?: Buffer;
  debugImageBuffer?: Buffer;
}

export type RosterWithChampion = Roster & { champion: Champion };
