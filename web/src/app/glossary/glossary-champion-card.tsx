import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { ChampionClass } from '@prisma/client';
import { EFFECT_DIRECTION_LABELS, EFFECT_FORM_LABELS, readAbilitySource } from '@cerebro/core/domain/ability-source';
import { formatGameText } from '@cerebro/core/domain/champion-ability-text/renderer';
import { resistanceLabel } from '@cerebro/core/domain/champion-resistance';
import { EffectSources, SynergySourceBadge } from '@/components/champions/effect-sources';
import { summarizeChampionKitSource } from '@/lib/champion-kit';
import { getChampionImageUrlOrPlaceholder } from '@/lib/championHelper';
import { getChampionClassColors } from '@/lib/championClassHelper';
import type { GlossaryDetail } from '@/lib/data/effect-glossary';
import { isSynergyApplication } from '@/lib/effect-glossary';
import styles from './glossary.module.css';

type Champion = GlossaryDetail['results']['rows'][number];
type ApplicationData = Champion['applications'][number];

function readable(text?: string | null) {
  if (!text || /[{}]|\b(?:unresolved|legacy|audit)\b|\b(?:text|link|addition):\s*\d+|\bvalue\s+(?:missing|not recorded)/i.test(text)) return '';
  return formatGameText(text).trim();
}

function addsDetail(original: string, brief: string, label: string) {
  if (!original || original === brief) return false;
  // Short trigger fragments often recur verbatim in the reviewed sentence.
  const normalize = (text: string) => text.toLowerCase().replace(/[.,;:…]+(?=\s|$)/g, '').replace(/\s+/g, ' ');
  const detail = normalize(original);
  return !!detail && detail !== normalize(label) && !` ${normalize(brief)} `.includes(` ${detail} `);
}

function describeSource(application: ApplicationData) {
  const { condition, effectForm, effectDirection } = readAbilitySource(application);
  const synergy = isSynergyApplication(application);
  // Legacy synergy copy can contain the only record of the partner requirements.
  const original = readable(application.requirements ? application.requirements.condition : condition);
  const summary = synergy ? '' : readable(application.overviewSummary);
  const brief = summary || original;
  let label = readable(application.sourceLabel);
  if (!label || label === 'Base kit' || label === 'Conditional') {
    // The Kit fallback is also used for unrecognized triggers. Never infer one from the link destination.
    label = summarizeChampionKitSource(brief);
    if (/^start(?:s)? each fight\b/i.test(brief)) label = 'Fight start';
    else if (/^special attacks\b/i.test(brief)) label = 'Special Attacks';
    else if (label === 'Base kit') label = application.type === 'IMMUNITY' ? 'Immunity' : application.type === 'RESISTANCE' ? 'Resistance' : 'Ability';
  }
  return { application, effectForm, effectDirection, synergy, label, brief, summary,
    extra: addsDetail(original, brief, label) ? original : '' };
}
type Source = ReturnType<typeof describeSource>;

function prioritizeSources(sources: Source[]) {
  if (sources.length <= 2) return sources;
  const [first, ...others] = sources;
  // A sparse entry between two distinct forms shouldn't push the second form out of the preview.
  const second = others.find(row => row.effectForm !== 'UNKNOWN' && row.effectForm !== first.effectForm && row.label !== first.label)
    ?? others.find(row => row.label !== first.label)
    ?? others[0];
  return [first, second, ...others.filter(row => row !== second)];
}

export function GlossaryChampionCard({ champion, stars }: { champion: Champion; stars: string }) {
  const { synergySources } = champion;
  const applications = synergySources ? champion.applications.filter(row => !isSynergyApplication(row)) : champion.applications;
  const sources = prioritizeSources(applications.map(describeSource));
  const remaining = sources.slice(2);
  const triggers = [...new Set(remaining.map(row => row.label))];
  const renderSource = (row: Source) => <SourceRow key={`${row.application.id}:${row.application.type}`} row={row} champion={champion.name} />;
  const color = getChampionClassColors(champion.class as ChampionClass)?.color ?? '#94a3b8';
  const query = new URLSearchParams({ tab: 'synergies' });
  if (stars) query.set('rarity', stars);
  const synergies = champion.applications.filter(isSynergyApplication);
  const partners = [...new Set(synergies.flatMap(row => row.synergyChampions.map(partner => partner.champion.name)))];
  const grouped = synergySources && <div className={styles.kitSynergySources} data-synergy-sources data-source-ids={synergies.map(row => row.id).join(',')}>
    <EffectSources effect={synergySources.effect} groups={synergySources.groups} synergiesHref={champion.slug ? `/champions/${champion.slug}?${query}` : undefined} />
  </div>;
  return <article className={styles.championCard} aria-label={champion.name}>
    <div className={styles.championIdentity} style={{ '--champion-color': color } as CSSProperties}>
      <Image src={getChampionImageUrlOrPlaceholder(champion.images, '64')} alt="" width={44} height={44} className={styles.portrait} />
      <div>
        <h3 className={styles.championName}>{champion.slug
          ? <Link prefetch={false} href={`/champions/${champion.slug}${stars ? `?rarity=${stars}` : ''}`}>{champion.name}<ArrowUpRight size={15} aria-hidden="true" /></Link>
          : champion.name}</h3>
        <p>{champion.class.charAt(0) + champion.class.slice(1).toLowerCase()}</p>
      </div>
    </div>
    {sources.slice(0, 2).map(renderSource)}
    {remaining.length > 0 && <details className={styles.moreSources}>
      <summary>{remaining.length} more {remaining.length === 1 ? 'source' : 'sources'}
        <span>{triggers.slice(0, 2).join(', ')}{triggers.length > 2 && '…'}</span><ChevronDown size={15} aria-hidden="true" />
      </summary>
      {remaining.map(renderSource)}
    </details>}
    {grouped && sources.length > 0 && synergies.length > 1 ? <details className={styles.moreSources}>
      <summary>Synergy sources
        {partners.length > 0 && <span>{partners.slice(0, 2).join(', ')}{partners.length > 2 && ` +${partners.length - 2}`}</span>}
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      {grouped}
    </details> : grouped}
  </article>;
}

function ReviewedSummary({ text }: { text: string }) {
  // Preserve the reviewed wording. Attack numbers and unqualified digits are not effect values.
  return text.split(/(\b\d+(?:\.\d+)?(?:%|s\b| seconds?\b| stacks?\b))/gi)
    .map((part, index) => index % 2 ? <strong key={index}>{part}</strong> : part);
}

function SourceRow({ row, champion }: { row: Source; champion: string }) {
  const { application, effectForm, effectDirection, synergy, label, brief, summary, extra } = row;
  const { requirements, sourceHref, resistance } = application;
  const reference = sourceHref && <Link prefetch={false} className={styles.sourceLink} href={sourceHref}
    aria-label={`${label} for ${champion} · ${application.ability.name}`}>{label}<ArrowUpRight size={14} aria-hidden="true" /></Link>;
  return <section className={styles.application} data-source-id={application.id}>
    <h4 className={styles.sourceMetadata}>
      {extra || !reference ? <span>{label}</span> : reference}
      {effectForm !== 'UNKNOWN' && <span>{EFFECT_FORM_LABELS[effectForm]}</span>}
      {application.type === 'ABILITY' && effectDirection !== 'UNKNOWN' && <span>{EFFECT_DIRECTION_LABELS[effectDirection]}</span>}
      {resistance && <span className={styles.resistance}>{resistanceLabel(resistance)}</span>}
    </h4>
    {synergy && <SynergySourceBadge champions={application.synergyChampions.map(({ champion }) => ({
      name: champion.name, slug: champion.slug ?? null, images: champion.images, class: champion.class,
    }))} />}
    {brief && brief !== label && <p className={styles.brief}>{summary ? <ReviewedSummary text={summary} /> : brief}</p>}
    {requirements && <div className={styles.requirements}>
      <p>Requires this champion at <strong>{requirements.ownerStars.map(star => `${star}★`).join('/')}</strong> with:</p>
      <div className={styles.partnerAlternatives}>{requirements.partners.split(/(\s+(?:OR|AND)\s+)/i).map((part, index) =>
        <span key={index} className={/^\s+(?:OR|AND)\s+$/i.test(part) ? styles.partnerConnector : undefined}>
          <PartnerRequirement text={part} partners={application.synergyChampions} />
        </span>)}</div>
      {requirements.nonStacking && !/do(?:es)? not stack/i.test(brief) && <p>Does not stack.</p>}
    </div>}
    {extra && <details className={styles.sourceDetails}>
      <summary aria-label={`Ability details for ${champion} · ${label}`}>Ability details <ChevronDown size={15} aria-hidden="true" /></summary>
      {reference}
      <p>{extra}</p>
    </details>}
  </section>;
}

function PartnerRequirement({ text, partners }: { text: string; partners: ApplicationData['synergyChampions'] }) {
  const names = partners.map(partner => partner.champion.name).sort((a, b) => b.length - a.length);
  if (!names.length) return <>{text}</>;
  const pattern = new RegExp(`(${names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return <>{text.split(pattern).map((part, index) => {
    const partner = partners.find(partner => partner.champion.name.toLowerCase() === part.toLowerCase());
    return partner?.champion.slug ? <Link key={index} prefetch={false} href={`/champions/${partner.champion.slug}`}>{part}</Link> : part;
  })}</>;
}
