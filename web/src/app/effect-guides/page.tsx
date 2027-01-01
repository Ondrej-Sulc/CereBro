import type { Metadata } from "next";
import Link from "next/link";
import { BookOpenText } from "lucide-react";
import { guideLibrary } from "@/lib/data/effect-guides";
import type { GuideParams } from "@/lib/effect-guide-ui";
import { GuideLibrary } from "./guide-library";
import styles from "./library.module.css";

export const metadata: Metadata = {
  title: "Effect guides | CereBro",
  description: "Search MCOC guides by effect or champion. See who counters, inflicts or gains each effect and check team requirements.",
};

type Props = { searchParams: Promise<GuideParams> };

export default async function GuidesPage({ searchParams }: Props) {
  const { q, type, sort } = await searchParams;
  return (
    <section className={styles.page} aria-labelledby="guides-title">
      <header className={styles.heading}>
        <h1 id="guides-title">Effect guides</h1>
        <Link href="/glossary" prefetch={false}><BookOpenText size={17} aria-hidden />Effect glossary</Link>
      </header>
      <GuideLibrary {...guideLibrary()} initial={{ q, type, sort }} />
    </section>
  );
}
