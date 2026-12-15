import type { War } from "@prisma/client";

export function warOpponent(war: Pick<War, "enemyAlliance" | "warNumber">) {
  const name = war.enemyAlliance?.trim();
  return !war.warNumber && name?.toLowerCase() === "offseason" ? undefined : name;
}

export function warDate(value: Date) {
  return new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
