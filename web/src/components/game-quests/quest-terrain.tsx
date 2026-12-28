import { getImageProps } from "next/image";

export type QuestTerrainArtwork = { url: string; width: number; height: number };

// Keep both shaded surfaces on the same candidate, even in full screen.
// On phones the 2x fallback for a 320px slot caps this decoration at 640px.
export function QuestTerrain({ artwork, className }: { artwork: QuestTerrainArtwork; className?: string }) {
  const { url: src, width, height } = artwork;
  const mobile = getImageProps({ src, alt: "", width: 320, height: 320 }).props.src;
  const { props } = getImageProps({ src, alt: "", width, height, sizes: "760px" });
  return <picture className={className}>
    <source media="(max-width: 600px)" srcSet={mobile} />
    <img {...props} alt="" />
  </picture>;
}
