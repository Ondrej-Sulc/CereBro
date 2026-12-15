import Image from "next/image";
import { WarRouteArt } from "@/components/war-planning/my-war/summary";
import { getChampionImageUrl } from "@/lib/championHelper";
import styles from "./upload/upload.module.css";

export function ChampionFilmstrip({ frames }: { frames: { id: number; images: unknown }[] }) {
  return (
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
  );
}
