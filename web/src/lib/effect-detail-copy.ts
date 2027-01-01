import type { EffectFact } from '@cerebro/core/domain/champion-effect-facts';

// Pair a short trigger with its continuation. Match the complete reviewed text, never an id,
// so a new condition or a changed game summary always takes precedence over an old caption.
const activations = new Map<string, { trigger: string; detail: string }>([
  ['The opening Heavy hit grants non-stacking Pursuit that lasts longer against Mutants.',
    { trigger: 'First hit of a Heavy Attack', detail: 'Pursuit lasts longer against Mutants and doesn’t stack.' }],
  ["With enough Tempo to ready a Dazzling Dash, dashing forward from outside striking distance or during the opponent's Special grants signature Pursuit, with its timer paused until the Dash ends.",
    { trigger: 'Perform a Dazzling Dash', detail: 'Build enough Tempo, then dash forward from outside striking distance or during the opponent’s Special. The timer pauses until the dash ends.' }],
  ['Triggers when an Immunity activates or the opponent Purifies or Cleanses a Debuff.',
    { trigger: 'Trigger an Immunity', detail: 'Also activates when the opponent Purifies or Cleanses a Debuff.' }],
  ['SP1 activation grants temporary passive Pursuit.',
    { trigger: 'Activate Special 1', detail: 'Grants a temporary Pursuit Passive.' }],
  ['Intercepting or punishing opponent Specials grants Pursuit, lasting longer against Skill opponents and paused during Laura Specials; the granting hits cannot be Evaded.',
    { trigger: 'Intercept or punish a Special', detail: 'The granting hit can’t be Evaded. Pursuit lasts longer against Skill opponents and pauses during Laura’s Specials.' }],
  ['With enough opponent Daunteds, Shatterstar gains Pursuit against non-Tech champions.',
    { trigger: 'Build Daunteds on the opponent', detail: 'Pursuit only activates against non-Tech champions.' }],
  ['Being inflicted with Bleed, Poison or Crush grants temporary Self-Repair up to its stack cap, healing by the greater of its missing-Health and maximum-Health calculations.',
    { trigger: 'When Bleed, Poison or Crush is applied', detail: 'Heals based on missing Health or Max Health, whichever gives more Health.' }],
  ['Starts the fight with indefinite Armor Up that returns after a delay if ended for any reason.',
    { trigger: 'At the start of the fight', detail: 'Armor Up is indefinite. If it ends for any reason, it returns after a delay.' }],
  ['Hitting an opponent recovering from a Special grants True Strike, ignoring Armor, Resistances, Auto-Block and Evade.',
    { trigger: 'Hit the opponent as they recover from a Special.', detail: 'True Strike ignores Armor, Resistances, Auto-Block and Evade.' }],
]);

for (const summary of [
  "With Lizard, this nonstacking synergy grants a temporary Pursuit Passive on Special Attack activation against Spider-Verse Heroes.",
  "With Lizard, activating a Special against Spider-Verse Heroes grants temporary Pursuit; this synergy does not stack.",
  "With Lizard, Kraven gains Passive Pursuit on Special activation against Spider-Verse Heroes; this synergy does not stack.",
  "Against #Spider-Verse Heroes, activating a Special grants a temporary Pursuit Passive; this synergy does not stack.",
  "Against Spider-Verse Heroes, activating a Special Attack grants temporary Pursuit; this synergy does not stack.",
  "With Lizard, activating a Special Attack against #Spider-Verse Heroes grants temporary Passive Pursuit; this synergy does not stack."
]) {
  activations.set(summary, { trigger: 'Activate a Special Attack', detail: 'Only works against #Spider-Verse Heroes.' });
}

export function effectActivation(summary: string, facts?: EffectFact[]) {
  const copy = activations.get(summary);
  if (!copy) return;
  return { trigger: copy.trigger, detail: facts?.[0]?.detail ?? copy.detail };
}
