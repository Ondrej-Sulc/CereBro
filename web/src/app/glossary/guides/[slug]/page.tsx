import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { guides, guideProps } from "@/lib/data/effect-guides";
import { EffectGuide } from "../effect-guide";

type Props = { params: Promise<{ slug: string }> };

async function findGuide({ params }: Props) {
  const { slug } = await params;
  return guides.find(guide => guide.slug === slug) ?? notFound();
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const guide = await findGuide(props);
  return {
    title: guide.effect + " counters · Effect guides | CereBro",
    description: "Explore " + guide.effect + " immunities, resistances and synergy requirements in MCOC.",
  };
}

export default async function GuidePage(props: Props) {
  const guide = await findGuide(props);
  return <EffectGuide key={guide.slug} {...guideProps(guide)} />;
}
