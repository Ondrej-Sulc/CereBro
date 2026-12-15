import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, Swords } from "lucide-react";
import { WarRouteArt } from "@/components/war-planning/my-war/summary";
import { getChampionImageUrl, isChampionImages } from "@/lib/championHelper";
import type { UseWarVideoFormProps } from "../hooks/useWarVideoForm";
import styles from "../upload.module.css";

type BannerProps = Pick<UseWarVideoFormProps, "mode" | "initialChampions" | "initialPlayers" | "preFilledFights"> & {
  myWarId?: string | null;
};

export function WarVideoBanner({ myWarId, mode, initialChampions, initialPlayers, preFilledFights }: BannerProps) {
  const first = preFilledFights?.[0];
  const war = mode !== "edit" && first?.war;
  const player = initialPlayers.find(p => p.id === first?.player?.id);
  const groups = new Set(preFilledFights?.map(f => f.battlegroup).filter(Boolean));
  const ids = new Set(preFilledFights?.flatMap(f => [f.attackerId, f.defenderId]));
  const frames = Array.from(ids).slice(0, 5).flatMap(id => {
    const champ = initialChampions.find(c => c.id === id);
    return champ && isChampionImages(champ.images) ? [champ] : [];
  });

  return (
    <header className={styles.banner}>
      <div className={styles.art} aria-hidden="true">
        {frames.length ? (
          <div className={styles.strip}>
            {frames.map(champ => (
              <Image key={champ.id} src={getChampionImageUrl(champ.images, "128")}
                alt="" width={128} height={128} unoptimized />
            ))}
          </div>
        ) : <WarRouteArt />}
      </div>
      <div className={styles.eyebrow}>
        {myWarId && <Link href={`/planning/${encodeURIComponent(myWarId)}/my-war`}><ArrowLeft size={15} />My War</Link>}
        <span><Swords size={14} />{war ? `Season ${war.season} · ${war.warNumber ? `War ${war.warNumber}` : "Offseason"}` : "Alliance War"}</span>
      </div>
      <h1>{mode === "edit" ? "Edit war video" : "Add war videos"}</h1>
      {war && <p>
        <strong>{player?.ingameName || first.player?.ingameName || "You"}</strong>
        {!!groups.size && <span>BG {Array.from(groups).join(", ")}</span>}
        {war.warTier && <span>Tier {war.warTier}</span>}
        <span>{war.mapType === "BIG_THING" ? "Big Thing" : "Standard map"}</span>
      </p>}
    </header>
  );
}
