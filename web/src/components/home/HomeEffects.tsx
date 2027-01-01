import Image from "next/image";
import Link from "next/link";
import { ArrowRight, BookOpenText, ChevronRight, Images, Search } from "lucide-react";
import { EffectGlyph } from "@/components/effect-glyph";
import { abilityGuides, guides, guideProps, type Guide } from "@/lib/data/effect-guides";
import { HomeGuidePicker, type GuideLink } from "./HomeGuidePicker";
import styles from "./home-effects.module.css";

const effectSearches = ["Bleed", "Armor Up", "Regeneration"];
const allGuides = [...guides, ...abilityGuides];

function guideAction({ direction }: Guide): GuideLink["action"] {
  return direction === "GAIN" ? "Gain" : direction === "INFLICT" ? "Inflict" : "Counter";
}

// Keep the full guide entries, conditions and portrait maps on the server.
const guideLinks = allGuides.map<GuideLink>(guide => ({
  effect: guide.effect, slug: guide.slug, action: guideAction(guide), count: guide.entries.length,
})).sort((a, b) => a.effect.localeCompare(b.effect, "en"));

const featuredGuides = [
  { slug: "bleed", examples: ["Colossus", "Ultron", "Thing"] },
  { slug: "abilities-shock", examples: ["Storm", "Shuri", "Doctor Doom"] },
  { slug: "abilities-regeneration", examples: ["Wolverine", "Deadpool", "Rogue"] },
].flatMap(({ slug, examples }) => {
  const guide = allGuides.find(item => item.slug === slug);
  if (!guide) return [];
  const { portraits } = guideProps(guide);
  const champions = examples.filter(name => portraits[name] && guide.entries.some(entry => entry.name === name));
  return [{ guide, portraits, champions }];
});

export function HomeGuideShortcut({ className }: { className: string }) {
  return (
    <HomeGuidePicker guides={guideLinks} className={className}>
      <Images aria-hidden="true" /> Effect Guides
    </HomeGuidePicker>
  );
}

function FeaturedGuides() {
  return (
    <ul className={styles.guideList} aria-label="Featured guides">
      {featuredGuides.map(({ guide, portraits, champions }) => (
        <li key={guide.slug}>
          <Link href={`/glossary/guides/${guide.slug}`} prefetch={false} data-effect={guide.effect}>
            <EffectGlyph name={guide.effect} iconUrl={guide.iconUrl} variant="badge" color="var(--tone)" size={36} />
            <span className={styles.guideTitle}>
              <strong>{guideAction(guide)} {guide.effect}</strong>
              <span>{guide.entries.length} champions</span>
            </span>
            <span className={styles.portraits} aria-hidden="true">
              {champions.map(name => <Image key={name} src={portraits[name]} title={name} alt="" width={40} height={40} />)}
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function HomeEffects() {
  return (
    <div className={styles.effects}>
      <article className={styles.glossary} aria-labelledby="home-glossary">
        <h2 id="home-glossary"><BookOpenText aria-hidden="true" />Effect Glossary</h2>
        <p>See what an effect does and who can apply it. Check resistances and immunities.</p>
        <form role="search" aria-label="Effect glossary" action="/glossary#effects-results" method="get" className={styles.search}>
          <Search size={19} aria-hidden="true" />
          <input type="search" name="q" maxLength={100} aria-label="Search effects and definitions"
            placeholder="Search effects" enterKeyHint="search" />
          <button type="submit" aria-label="Search effects"><ArrowRight size={20} aria-hidden="true" /></button>
        </form>
        <ul aria-label="Effect searches" className={styles.shortcuts}>
          {effectSearches.map(name => (
            <li key={name}>
              <Link href={`/glossary?${new URLSearchParams({ q: name })}#effects-results`} prefetch={false} data-effect={name}>
                <EffectGlyph name={name} variant="badge" color="var(--tone)" size={40} />
                <span>{name}</span>
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/glossary" prefetch={false} className={styles.browse}>
          Browse all effects <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </article>
      <article className={styles.guides} aria-labelledby="home-guides">
        <h2 id="home-guides"><Images aria-hidden="true" />Effect Guides</h2>
        <p>Compare champions and see which abilities need a teammate to work.</p>
        <FeaturedGuides />
        <HomeGuidePicker guides={guideLinks} className={styles.browse}>
          Browse all {guideLinks.length} guides <ArrowRight size={16} aria-hidden="true" />
        </HomeGuidePicker>
      </article>
    </div>
  );
}
