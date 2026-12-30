import Image from 'next/image';
import { ChevronDown, Layers, Link2, Star } from 'lucide-react';
import { memo, type CSSProperties } from 'react';
import type { ChampionClass } from '@prisma/client';
import { EFFECT_FORM_LABELS } from '@cerebro/core/domain/ability-source';
import { EffectGlyph } from '@/components/effect-glyph';
import { getChampionClassColors } from '@/lib/championClassHelper';
import type { GlossaryEffect } from '@/lib/data/effect-glossary';
import type { GlossaryCard } from '@/lib/data/glossary-card';
import { formSymbol } from '@/lib/effect-form-symbols';
import styles from './glossary-champion-grid.module.css';

function FormMark({ mark, effect }: { mark: GlossaryCard['forms'][number]; effect: GlossaryEffect }) {
  const name = EFFECT_FORM_LABELS[mark.form];
  const { fill, ring } = formSymbol(mark.form === 'BUFF' ? 'Buff' : mark.form === 'DEBUFF' ? 'Debuff' : 'Passive',
    mark.direction === 'UNKNOWN' ? undefined : mark.direction);
  const backgroundColor = mark.form === 'PASSIVE' && mark.direction === 'UNKNOWN' ? '#7554c2' : fill;
  return <span data-form={mark.form} className={styles.form}>
    <span className={styles.formIcon} data-ring={ring} style={{ backgroundColor }}>
      <EffectGlyph name={effect.name} iconUrl={effect.iconUrl} color="white" size={ring ? 13 : 15} />
    </span>{name}
  </span>;
}

function CardMeta({ card, effect }: { card: GlossaryCard; effect: GlossaryEffect }) {
  return <span className={styles.meta}>
    {card.team && <span className={styles.partners} title={card.partners.map(p => p.name).join(', ')}>
      <span className={styles.faces}>{card.partners.slice(0, 3).map(p =>
        <Image key={p.name} src={p.portrait} alt="" width={22} height={22} />)}</span>
      {card.partnerLabel}
    </span>}
    {card.awakened && <span className={styles.awakened}><Star size={13} fill="currentColor" aria-hidden />Awakened</span>}
    {card.resistance && <span className={styles.resistance}>{card.resistance}</span>}
    {card.forms.map(mark => <FormMark key={mark.form} mark={mark} effect={effect} />)}
    {!card.team && card.partners.length > 0 && <span className={styles.optional}><Link2 size={14} aria-hidden />Optional synergy</span>}
    {!card.team && !card.partners.length && card.sourceCount > 1 && card.forms.length < 2 && !card.resistance &&
      <span><Layers size={13} aria-hidden />{card.sourceCount} sources</span>}
  </span>;
}

export const GlossaryChampionCard = memo(function GlossaryChampionCard({ card, effect, expanded, onToggle }: {
  card: GlossaryCard; effect: GlossaryEffect; expanded: boolean; onToggle: (id: number, anchor: HTMLButtonElement) => void;
}) {
  const color = getChampionClassColors(card.championClass as ChampionClass)?.color ?? '#94a3b8';
  return <button type="button" className={styles.card} data-champion-id={card.id}
    aria-expanded={expanded} aria-controls={expanded ? 'sources-' + card.id : undefined}
    style={{ '--champion-color': color } as CSSProperties} onClick={event => onToggle(card.id, event.currentTarget)}>
    <span className={styles.portrait}>
      <Image src={card.portrait} alt="" width={128} height={128} loading="lazy" />
    </span>
    <span className={styles.body}>
      <span className={styles.name}><strong id={'champion-name-' + card.id}>{card.name}</strong><ChevronDown size={17} aria-hidden /></span>
      <span className={styles.trigger}>{card.trigger}</span>
      <CardMeta card={card} effect={effect}/>
    </span>
  </button>;
});
