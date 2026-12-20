import {
  ArrowDown, ArrowLeftRight, ArrowUp, Asterisk, BatteryCharging, BatteryLow, CircleMinus,
  CirclePlus, Crosshair, Eraser, Flame, Footprints, Heart, HeartOff, HeartPulse, Hourglass,
  Layers, ListMinus, OctagonMinus, Pause, RadioTower, RefreshCw, Replace, Shield, ShieldHalf,
  ShieldOff, Skull, Sparkles, Star, Sword, Swords, Target, Timer, X, Zap, type LucideIcon,
} from "lucide-react";
import { resolveEffectIcon, type EffectIcon, type EffectIconInput, type EffectIconSymbol } from "@/lib/effect-icons";
import { gameIconMaskUrl } from "@/lib/game-icon-url";
import styles from "./effect-glyph.module.css";

const symbols: Record<EffectIconSymbol, LucideIcon> = {
  "Ability Accuracy Reduction": Target,
  "Auto-Block Counters": ShieldOff,
  "Buff Control (Opponent)": ListMinus,
  "Damage Over Time (DoT)": Hourglass,
  "Death Counters": Skull,
  "Debuff Control (Self)": Eraser,
  "Evasion Counters": Footprints,
  "Miss Counters": Crosshair,
  "Power Control (Opponent)": BatteryLow,
  "Power Control (Self)": BatteryCharging,
  "Regeneration (Self)": HeartPulse,
  "Regeneration Control (Opponent)": HeartOff,
  "Unstoppable Counters": OctagonMinus,
  charge: Zap,
  stack: Layers,
  timer: Timer,
  form: Replace,
  burst: Asterisk,
  pause: Pause,
  refresh: RefreshCw,
  "non-contact": RadioTower,
  combo: Swords,
  damage: Flame,
  reverse: ArrowLeftRight,
  critical: Star,
  buff: CirclePlus,
  debuff: CircleMinus,
  attack: Sword,
  armor: Shield,
  health: Heart,
  resist: ShieldHalf,
  generic: Sparkles,
};

type Modifier = NonNullable<EffectIcon["modifier"]>;

function ModifierMark({ modifier }: { modifier: Modifier }) {
  if (modifier === "slash") {
    return <svg className={styles.slash} viewBox="0 0 24 24" strokeLinecap="round">
      <path d="M3 21 21 3" stroke="#081524" strokeWidth="5" />
      <path d="M3 21 21 3" stroke="#ff9b98" strokeWidth="2.6" />
    </svg>;
  }
  if (modifier === "immunity" || modifier === "resistance") {
    return <svg className={styles.badge} viewBox="0 0 24 24">
      <path d="M12 2 21 6v6q0 6-9 10-9-4-9-10V6Z" stroke="currentColor" strokeWidth="2"
        fill={modifier === "immunity" ? "currentColor" : "none"} />
      {modifier === "resistance" && <path d="M12 2v20q-9-4-9-10V6Z" fill="currentColor" />}
    </svg>;
  }
  const Mark = { up: ArrowUp, down: ArrowDown, remove: X }[modifier];
  return <Mark className={styles.badge} strokeWidth={4} />;
}

/** Decorative only. Keep the effect name and kind in the surrounding label. */
export function EffectGlyph({ size = 18, color, className = "", ...input }: EffectIconInput & {
  size?: number;
  color?: string;
  className?: string;
}) {
  const { url, symbol, modifier, source } = resolveEffectIcon(input);
  const Icon = symbols[symbol ?? "generic"];
  const mask = url && `url(${JSON.stringify(gameIconMaskUrl(url))}) center / contain no-repeat`;
  return <span aria-hidden="true" className={`${styles.glyph} ${className}`} data-effect-icon={source}
    data-modifier={modifier} style={{ width: size, height: size, color }}>
    {mask
      ? <span className={styles.base} style={{ display: "block", backgroundColor: "currentColor", mask, WebkitMask: mask }} />
      : <Icon className={styles.base} strokeWidth={2.25} />}
    {modifier && <ModifierMark modifier={modifier} />}
  </span>;
}
