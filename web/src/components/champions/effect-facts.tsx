import type { EffectFact } from '@cerebro/core/domain/champion-effect-facts';
import { Dna, Layers, Percent, Shield, Star, Timer, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './effect-facts.module.css';

function factIcon({ label, value }: EffectFact) {
  if (label.startsWith('At Sig')) return Star;
  if (label === 'vs. Mutants') return Dna;
  if (label.startsWith('vs.')) return Users;
  if (label === 'Chance') return Percent;
  if (value.endsWith('s')) return Timer;
  if (value.endsWith('%')) return Shield;
  return Layers;
}

/** Keep the value with its qualifier, even when the reader is narrower than a phone. */
export function EffectFacts({ facts }: { facts?: EffectFact[] }) {
  if (!facts?.length) return null;
  return <dl className={styles.facts} data-effect-facts>
    {facts.map(fact => {
      const Icon = factIcon(fact);
      return <div key={fact.label}>
        <dt><Icon aria-hidden size={14} />{fact.label}</dt>
        <dd>{fact.value}</dd>
      </div>;
    })}
  </dl>;
}

export function EffectExplanation({ facts, children }: { facts?: EffectFact[]; children: ReactNode }) {
  if (!facts?.length) return children;
  return <div className={styles.explanation}>
    <EffectFacts facts={facts} />
    {children && <div>{children}</div>}
  </div>;
}

/** Attack names (SP1), rarities, and isolated digits are not effect values. */
export function ReviewedSummary({ text }: { text: string }) {
  return text.split(/(\b\d+(?:\.\d+)?(?:%|s\b| seconds?\b| stacks?\b))/gi)
    .map((part, index) => index % 2 ? <strong key={index}>{part}</strong> : part);
}
