export const diagnosticConsent = "roster-full-image-7d-v1";
export const diagnosticReasons = {
  review: "Possible card",
  skipped: "Incomplete card details",
  empty: "No champions found",
  interrupted: "Processing interrupted",
} as const;

export const diagnosticFeedback = {
  false_alarm: "All champions were found",
  missed_card: "A champion was missed",
  incorrect: "Wrong champion or stats",
} as const;

export type DiagnosticSummary = {
  id: string;
  imageIndex: number;
  reason: string;
  sharedAt: Date;
  expiresAt: Date;
};

export type DiagnosticOffer = {
  uploadId: string;
  imageIndex: number;
  reason: keyof typeof diagnosticReasons;
  signature: string;
};
