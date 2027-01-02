import Link from 'next/link';
import { ArrowLeft, BookOpen, ChevronDown, Images } from 'lucide-react';
import { guideForCategory, guideForEffect } from '@/lib/data/effect-guides';
import type { CSSProperties, ReactNode } from 'react';
import { glossaryQuery } from '@/lib/glossary-navigation';
import type { GlossaryCatalog, GlossaryDetail, GlossaryEffect } from '@/lib/data/effect-glossary';
import { EffectGlyph } from '@/components/effect-glyph';
import { GlossaryQueryProvider } from './glossary-category-picker';
import { GlossarySearchForm } from './glossary-search-form';
import { GlossaryCategories } from './glossary-categories';
import { ChampionResults, EmptyState } from './glossary-champion-results';
import { GlossaryEffectList } from './glossary-effect-list';
import styles from './glossary.module.css';

export { EmptyState };

function effectPalette(effect: GlossaryEffect): CSSProperties {
  return { '--effect-color': effect.color } as CSSProperties;
}
export function GlossaryShell({ children, effect }: { children: ReactNode; effect?: GlossaryEffect }) {
  return <div className={`${styles.shell}${effect ? ` ${styles.effectPage}` : ""}`} style={effect ? effectPalette(effect) : undefined}>{children}</div>;
}
function EffectIcon({ effect, size = 36 }: { effect: GlossaryEffect; size?: number }) {
  return <EffectGlyph name={effect.name} iconUrl={effect.iconUrl} categories={effect.categories.map(category => category.name)}
    color={effect.color} size={size} variant="badge" />;
}
function Provenance() {
  return <details className={styles.provenance}><summary><BookOpen size={14} aria-hidden="true" />About this catalog <ChevronDown size={14} aria-hidden="true" /></summary><p>Definitions and categories use CereBro’s recorded effect catalog and bound game glossary. Category totals cover the full catalog, and effects may belong to more than one category. Champion sources keep their own form, direction, conditions and required partners. Reviewed copy and resistance classifications are shown only while their source and evidence bindings are current. Star filters use public obtainable rarities; a synergy’s recorded owner-star requirements also apply. This is a public champion catalog, not a team activation check.</p></details>;
}
export function GlossaryCatalogView({ data }: { data: GlossaryCatalog }) {
  const { filters, results, categories } = data;
  const selectedCategory = categories.find(category => category.id === filters.category);
  const counterGuide = selectedCategory && guideForCategory(selectedCategory.name);
  const title = selectedCategory?.name ?? (filters.category ? 'Unknown category' : 'All effects');
  const currentPage = glossaryQuery('/glossary', filters);
  return <GlossaryShell>
    <div className={styles.catalog}>
      <GlossaryQueryProvider initialQuery={filters.q}>
        <div className={styles.tools}>
          <div className={styles.guideHeading}>
            <h1>Effect glossary</h1>
            <Link prefetch={false} href="/effect-guides" className={styles.guideLink}><Images size={16} aria-hidden />Effect guides</Link>
          </div>
          <GlossarySearchForm options={data.searchOptions} initialQuery={filters.q} categoryId={filters.category}
            returnTo={`${currentPage}#effects-results`}
            clearHref={`${glossaryQuery('/glossary', filters, { q: '' })}#effects-results`}/>
          <div className={styles.categories}>
            <GlossaryCategories categories={categories} filters={filters} catalogTotal={data.catalogTotal} allExamples={data.allExamples}/>
          </div>
        </div>
      </GlossaryQueryProvider>
      <section id="effects-results" className={styles.browseResults} aria-labelledby="effects-title" tabIndex={-1}>
        <div className={styles.resultsHeading}>
          <h2 id="effects-title">{title}</h2>
          <p aria-live="polite" className={filters.q ? styles.matchCount : undefined}>
            {results.total} {results.total === 1 ? 'effect' : 'effects'}{filters.q ? ` matching “${filters.q}”` : ''}
          </p>
          {counterGuide && <Link prefetch={false} href={'/glossary/guides/' + counterGuide.slug} className={styles.guideLink}>
            <Images size={16} aria-hidden />Counter guide · {counterGuide.entries.length} champions
          </Link>}
        </div>
        {selectedCategory?.description && <p className={styles.categoryDescription}>{selectedCategory.description}</p>}
        {results.rows.length ? <GlossaryEffectList key={currentPage} effects={results.rows} previews={results.previews} returnTo={currentPage} />
          : <EmptyState title="No effects found" description="Try a shorter search or explore all categories." href="/glossary" label="Browse all effects" />}
        <Provenance />
      </section>
    </div>
  </GlossaryShell>;
}

export function GlossaryDetailView({ data }: { data: GlossaryDetail }) {
  const { effect, filters } = data;
  const guide = guideForEffect(effect.name);
  const abilityGuide = guideForEffect(effect.name, 'abilities');
  return <GlossaryShell effect={effect}>
    <div className={styles.guideHeading}>
      <Link className={styles.backLink} href={filters.returnTo || '/glossary'}><ArrowLeft size={16} aria-hidden="true" />Effect glossary</Link>
      {(guide || abilityGuide) && <div className={styles.guideLinks}>
        {guide && <Link prefetch={false} href={'/glossary/guides/' + guide.slug} className={styles.guideLink}><Images size={16} aria-hidden />Counter guide</Link>}
        {abilityGuide && <Link prefetch={false} href={'/glossary/guides/' + abilityGuide.slug} className={styles.guideLink}><Images size={16} aria-hidden />{abilityGuide.direction === "GAIN" ? "Gains" : "Inflicts"} guide</Link>}
      </div>}
    </div>
    <header className={styles.detailHero}>
      <EffectIcon effect={effect} size={52} />
      <div className={styles.detailTitle}>
        <h1>{effect.name}</h1>
        {effect.categories.map(category => <Link key={category.id} href={`/glossary?category=${category.id}`}>
          <EffectGlyph kind="category" name={category.name} size={14}/>{category.name}
        </Link>)}
      </div>
      <p className={styles.definition}>{effect.description || 'No definition is recorded for this effect yet.'}</p>
    </header>
    <ChampionResults key={glossaryQuery('/glossary/' + effect.id, filters)} data={data} />
    <Provenance />
  </GlossaryShell>;
}
