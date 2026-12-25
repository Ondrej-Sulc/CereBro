import Image from "next/image";
import { getChampionImageUrlOrPlaceholder } from "@/lib/championHelper";
import { getChampionClassColors } from "@/lib/championClassHelper";
import { EffectGlyph } from "@/components/effect-glyph";
import type { CoverageRow } from "@/lib/roster-coverage";
import type { ProfileRosterEntry } from "../types";
import s from "./roster-coverage.module.css";

export function Portrait({ entry, size }: { entry: { champion: Pick<ProfileRosterEntry["champion"], "images" | "class"> }; size: number }) {
  return <Image alt="" src={getChampionImageUrlOrPlaceholder(entry.champion.images, "64")}
    width={size} height={size} className={s.portrait} unoptimized
    style={{ borderColor: getChampionClassColors(entry.champion.class).color }} />;
}

export function CheckIcon({ row }: { row: Pick<CoverageRow, "kind" | "name" | "iconUrl" | "color"> }) {
  const category = row.kind === "category";
  return <span className={s.glyph}>
    <EffectGlyph name={row.name} kind={row.kind} iconUrl={row.iconUrl} color={row.color}
      size={category ? 20 : 29} variant={category ? "plain" : "badge"} />
  </span>;
}
