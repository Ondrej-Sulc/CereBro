export const forms = ["Debuff", "Buff", "Passive", "Instant"] as const;
export type Form = typeof forms[number];

export const instantBurst = "M12 0l3 4 5-2v5l4 2-3 4 2 5-5 1-2 5-4-3-4 3-2-5-5-1 2-5-3-4 4-2V2l5 2Z";
export const instantBolt = "M13 4 6 14h5l-1 6 8-11h-5Z";

// A passive keeps the effect's color but loses the white ring.
export function formSymbol(form: Form, direction?: "GAIN" | "INFLICT") {
  if (form === "Instant") return { fill: "#ffcb54", ring: false };
  const ring = form !== "Passive";
  const gain = ring ? form === "Buff" : direction === "GAIN";
  return {
    fill: gain ? (ring ? "#087e68" : "#12a082") : (ring ? "#cd293e" : "#e54453"),
    ring,
  };
}
