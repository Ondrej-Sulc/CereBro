import Link from "next/link";
import { ArrowRight, ScanLine, SlidersHorizontal } from "lucide-react";
import { MASTERIES } from "@/lib/masteries/catalog";
import { masteryEffect } from "@/lib/masteries/effects";
import { editMasteryRank, parentById } from "@/lib/masteries/paths";
import { MasteryPreview } from "./MasteryPreview";
import home from "./home-discovery.module.css";
import styles from "./home-masteries.module.css";

// Send only the opening Offense branch to the public demo. The full catalog,
// editor and private profile data stay off the homepage client.
const branch = MASTERIES.filter(node => node.tree === "Offense")
  .map(({ id, name, frame, x, y }) => ({
    id, name, frame, x: (x + 1) * 10, y: y * 20,
    effect: masteryEffect(id, 1),
    parent: parentById.get(id),
    path: Object.keys(editMasteryRank({ ranks: {} }, id, 1).ranks),
  })).filter(node => node.path.includes("strength"));

export function HomeMasteries() {
  return (
    <section id="masteries" aria-labelledby="masteries-title" className={home.container}>
      <div className={styles.feature}>
        <div className={styles.heading}>
          <div className={home.sectionBadge}><SlidersHorizontal aria-hidden="true" /> My profile</div>
          <h2 id="masteries-title">Masteries</h2>
          <p>Build and compare up to three setups per profile for free. Track your points as you edit and choose a setup for Alliance War defense.</p>
        </div>
        <MasteryPreview nodes={branch} />
        <div className={styles.actions}>
          <Link className={home.primaryLink} href="/profile/masteries" prefetch={false}>
            Open My Masteries <ArrowRight aria-hidden="true" />
          </Link>
          <p><ScanLine size={17} aria-hidden="true" /> An active personal subscription unlocks screenshot imports.</p>
        </div>
      </div>
    </section>
  );
}
