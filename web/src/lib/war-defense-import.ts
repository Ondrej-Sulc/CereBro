export const WAR_DEFENSE_SCREENSHOT_LIMIT = 12;
export const WAR_DEFENSE_UPLOAD_BYTES = 40 * 1024 * 1024;
export const WAR_DEFENSE_IMAGE_BYTES = 12 * 1024 * 1024;

export type WarDefenseImportMode = "paid" | "trial_available" | "trial_active";

export type TrialFunding = { currentMonthMinor: number; thresholdMinor: number };
export type WarDefenseImportResult = { changed: number; trialFunding?: TrialFunding };

export type WarDefenseImportRow = {
  node: number;
  suggestedDefenderId: number | null;
  currentDefenderId: number | null;
  review: boolean;
  nodeNeedsReview?: boolean;
  championNeedsReview?: boolean;
  ambiguousFight: boolean;
  evidence?: string;
  badgeEvidence?: string;
  /** One-based position in the uploaded batch. */
  screenshot?: number;
};

export type WarDefenseImportPreview = {
  profileId: string;
  rows: WarDefenseImportRow[];
  /** Undetected nodes that can receive a number correction without replacing a defender. */
  emptyNodes?: number[];
  missingCount: number;
  unreadCount: number;
  unavailablePortraits: number;
};

export type WarDefenseImportSelection = {
  node: number;
  defenderId: number;
  expectedDefenderId: number | null;
};
