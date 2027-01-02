import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { abilityGuides, guides, guideProps } from "@/lib/data/effect-guides";
import { guideSearch, readGuideFilters, type GuideParams } from "@/lib/effect-guide-ui";
import { EffectGuide } from "../effect-guide";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<GuideParams & { from?: string | string[] }>;
};

async function findGuide({ params }: Props) {
  const { slug } = await params;
  const found = guides.find(guide => guide.slug === slug) ?? abilityGuides.find(guide => guide.slug === slug);
  if (found) return found;
  // Keep old counter bookmarks useful even when there are no playable counters.
  switch (slug) {
    case "death-immunity": redirect("/glossary/guides/abilities-death-immunity");
    case "power-manipulation": redirect("/glossary/845");
    case "power-rate-reduction": redirect("/glossary/984");
    case "root": redirect("/glossary/870");
    default: notFound();
  }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const guide = await findGuide(props);
  if (guide.direction) {
    const verb = guide.direction === "GAIN" ? "gain" : "inflict";
    return {
      title: guide.effect + " abilities · Effect guides | CereBro",
      description: `Find MCOC champions who ${verb} ${guide.effect} and see which teammates they need.`,
    };
  }
  return {
    title: guide.effect + " counters · Effect guides | CereBro",
    description: guide.mechanics?.description ?? "Explore " + guide.effect + " immunities, resistances and synergy requirements in MCOC.",
  };
}

export default async function GuidePage(props: Props) {
  const guide = await findGuide(props);
  const params = await props.searchParams;
  const search = guideSearch(readGuideFilters(params));
  // The next guide may be outside the filtered results. Return to the card that opened the reader.
  const from = typeof params.from === "string" &&
    (guides.some(g => g.slug === params.from) || abilityGuides.some(g => g.slug === params.from))
    ? params.from : guide.slug;
  return <EffectGuide key={guide.slug} {...guideProps(guide)} librarySearch={search} libraryOrigin={from} />;
}
