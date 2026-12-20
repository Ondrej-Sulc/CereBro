"use client";

import {
  Angry, ArrowDown, ArrowLeftRight, ArrowUp, Asterisk, Atom, AudioLines, Bandage, BatteryCharging,
  BatteryFull, BatteryLow, BatteryMedium, BatteryPlus, BatteryWarning, BicepsFlexed, Biohazard,
  Blend, Bomb, Bone, BookOpen, Bot, BowArrow, Brain, BrainCircuit, BrickWall, Bubbles, Bug, ChevronsRight,
  CircleDashed, CircleMinus, CirclePlus, CircuitBoard, Clock, CloudFog, CloudLightning, Clover,
  Coins, Compass, CookingPot, Crosshair, Crown, Cylinder, Dna, Drama, Droplets, Eclipse, Egg, Eraser,
  Eye, EyeClosed, EyeOff, Flame, FlameKindling, Focus, FolderSearch, Footprints, Fuel, Gauge, Gavel,
  Gem, Ghost, Globe, Hammer, HandCoins, Heart, HeartOff, HeartPulse, Hourglass, Laugh, Layers, LayoutGrid,
  Lightbulb, Link, ListMinus, LockKeyhole, MicVocal, Mountain, MountainSnow, MoveRight, OctagonMinus,
  Orbit, Pause, PawPrint, Rabbit, Radar, Radiation, RadioTower, RefreshCw, Replace, Scale, ScanEye,
  ScanFace, Search, Shield, ShieldCheck, ShieldHalf, ShieldOff, ShieldPlus, Skull, Snowflake, Spade,
  Sparkles, Squirrel, Star, Sun, Sword, Swords, Target, Timer, Torus, TriangleAlert, Unlink, UserRound,
  Users, WandSparkles, Waves, Wind, X, Zap, type LucideIcon,
} from "lucide-react";
import { useEffectIconOverride } from "@/components/effect-icon-provider";
import { resolveEffectIcon, type EffectIcon, type EffectIconInput, type EffectIconSymbol } from "@/lib/effect-icons";
import { gameIconMaskUrl } from "@/lib/game-icon-url";
import styles from "./effect-glyph.module.css";

const symbols: Record<EffectIconSymbol, LucideIcon | string> = {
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
  dexterity: Rabbit,
  inequity: Scale,
  salve: Bandage,
  "stand-your-ground": BrickWall,
  willpower: Brain,
  strength: BicepsFlexed,
  speed: Gauge,
  ambush: EyeClosed,
  frenzy: Angry,
  bloodlust: Droplets,
  push: MoveRight,
  sense: ScanEye,
  hunt: BowArrow,
  danger: TriangleAlert,
  focus: Focus,
  confront: ScanFace,
  rampage: ChevronsRight,
  peak: Mountain,
  mines: Bomb,
  block: ShieldCheck,
  protect: ShieldPlus,
  stasis: Cylinder,
  shackles: Link,
  unshackled: Unlink,
  lock: LockKeyhole,
  power: BatteryMedium,
  exhaust: BatteryWarning,
  overcharge: BatteryPlus,
  battery: BatteryFull,
  cosmic: Orbit,
  radiation: Radiation,
  planet: Globe,
  dark: Eclipse,
  sun: Sun,
  flame: FlameKindling,
  storm: CloudLightning,
  frost: Snowflake,
  sandstorm: Wind,
  tide: Waves,
  rock: MountainSnow,
  matter: Atom,
  cloak: EyeOff,
  infection: Bug,
  genetics: Dna,
  circuit: CircuitBoard,
  robot: Bot,
  souls: Ghost,
  death: Bone,
  mystic: WandSparkles,
  portal: Torus,
  gem: Gem,
  judgement: Gavel,
  corruption: Biohazard,
  psionic: BrainCircuit,
  illusion: Blend,
  gas: CloudFog,
  wisdom: BookOpen,
  perception: Eye,
  guidance: Compass,
  "all-father": Clock,
  crown: Crown,
  gamble: Clover,
  cards: Spade,
  token: Coins,
  file: FolderSearch,
  search: Search,
  scan: Radar,
  steal: HandCoins,
  cooking: CookingPot,
  crowd: Users,
  tempo: AudioLines,
  encore: MicVocal,
  emotion: Drama,
  laugh: Laugh,
  ego: UserRound,
  scheme: Lightbulb,
  empty: CircleDashed,
  myriad: LayoutGrid,
  spots: Bubbles,
  fuel: Fuel,
  "auto-masher": Hammer,
  panther: PawPrint,
  squirrel: Squirrel,
  egg: Egg,
  // Original monochrome emblems, in the same 24-unit view box as the line icons.
  limber: "M3 9Q13 11 19 3M5 19l7-9 2 6 6 4M9 5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0",
  broken: "M9 3H4L2 15l6 6 4-9-5-1Zm6 0-3 6 5 1-4 11h7l2-12Z",
  "shield-pierce": "M16 4 12 2 4 5v6q0 7 8 11 8-4 8-11M9 15 22 2m-5 0h5v5",
  pierce: "M12 2a10 10 0 0 0-10 10m10 10a10 10 0 0 0 10-10M3 21l8-10 1 3L21 3m-6 1 6-1-1 6",
  "lock-on": "M2 8V2h6m8 0h6v6m0 8v6h-6m-8 0H2v-6M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0M12 12h.01",
  thorns: "M2 21Q14 19 21 3L13 7l2 3M5 20l-1-8 6 5m5-5 6 1-10 5",
  knockout: "M2 4v16m8-16-8 8 8 8m4-12a4 4 0 0 1 8 0v8a4 4 0 0 1-8 0Z",
  release: "M2 13h5l3-7 4 12 3-7h5M3 3h18",
  flash: "M12 2v4m0 12v4M2 12h4m12 0h4M4 4l4 4m8 8 4 4M20 4l-4 4m-8 8-4 4M12 12h.1",
  swarm: "M7 10Q-2 7 4 3l7 6m6 1q9-3 3-7l-7 6M6 13l6-4 6 4-2 6-4 3-4-3Zm1 3h10",
  venom: "M2 5q10-4 20 0l-4 15-3-12H9L6 20Z",
  symbiote: "M2 5q0 14 9 10Zm20 0q0 14-9 10ZM7 19l3 2 2-2 2 2 3-2",
  aura: "M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0ZM5 5q-6 7 0 14M19 5q6 7 0 14M12 2v2m0 16v2",
  curse: "M12 22 2 6l10 4 10-4Zm0-20v8M4 17h16",
  blessing: "M12 2 15 9 22 12 15 15 12 22 9 15 2 12 9 9ZM4 3v3m16-3v3",
  karma: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20q-9 5 0 10t0 10M12 7h.01M12 17h.01",
  rune: "M12 22V2l7 6-7 7-7-7 7-6M5 20l7-5 7 5",
  fear: "M3 12a9 10 0 1 1 18 0 9 10 0 1 1-18 0ZM7 11l2-3m8 3-2-3m-5 10q2-9 4 0Z",
  trap: "M2 5l3 6 3-4 4 6 4-6 3 4 3-6q0 14-10 14T2 5Z",
  bullets: "M3 20V9l3-5 3 5v11Zm12 0V7l3-5 3 5v13ZM3 16h6m6 0h6",
  pit: "M2 9a10 5 0 1 0 20 0 10 5 0 1 0-20 0ZM4 15l5 5h6l5-5M8 9h8",
  web: "M12 2v20M3 7l18 10M3 17l18-10M12 2q2 5 9 5-3 5 0 10-7 0-9 5-2-5-9-5 3-5 0-10 7 0 9-5ZM12 7l4 2v6l-4 2-4-2V9Z",
  spider: "M9 10h6l1 7-4 5-4-5Zm0 1L4 7V2m11 9 5-4V2M9 13l-6-2m12 2 6-2M9 15l-6 3v3m12-6 6 3v3M10 6h4",
  fist: "M4 12V6q0-3 4-2 2-4 5-1 4-1 4 2 4-1 4 3v6l-4 7H8l-5-5v-4h10q0 4-5 4M8 4v5m5-6v6m4-4v5",
  phoenix: "M12 22 9 15 4 11 2 3l8 7 2-7 2 7 8-7-2 8-5 4Zm-9-6 4 3m14-3-4 3",
  butterfly: "M12 10Q2-3 2 7q0 5 5 6-5 7 0 7 4 0 5-5 1 5 5 5 5 0 0-7 5-1 5-6 0-10-10 3Zm0 5v-5m-2-7 2 3 2-3",
  duck: "M22 8l-4 2v4q0 7-8 7T2 11l8 2q-3-9 3-10 4-1 5 4Zm-8-1h.1M7 16h4",
  "cosmic-rod": "M6 22 16 7m-6-2 2 7 7-1M15 5l4-3 2 4-4 2Z",
  "arc-reactor": "M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM6 9h12l-6 10ZM12 2v3M3 16l2-1m16 1-2-1",
  "pym-particles": "M10 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM22 5a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM20 16a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM9 11l2 2m1-7 3-.5m-10 13h.1",
  generic: Sparkles,
};

type Modifier = NonNullable<EffectIcon["modifier"]>;

function ModifierMark({ modifier }: { modifier: Modifier }) {
  if (modifier === "duration") return <Clock className={styles.badge} strokeWidth={3} />;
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
  const stored = useEffectIconOverride(input.name);
  const { url, symbol, modifier, source } = resolveEffectIcon({
    ...input, override: input.override === undefined ? stored : input.override,
  });
  const Icon = symbols[symbol ?? "generic"];
  const mask = url && `url(${JSON.stringify(gameIconMaskUrl(url))}) center / contain no-repeat`;
  return <span aria-hidden="true" className={`${styles.glyph} ${className}`} data-effect-icon={source}
    data-modifier={modifier} style={{ width: size, height: size, color }}>
    {mask
      ? <span className={styles.base} style={{ display: "block", backgroundColor: "currentColor", mask, WebkitMask: mask }} />
      : typeof Icon === "string"
        ? <svg className={styles.base} viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}><path d={Icon} /></svg>
        : <Icon className={styles.base} strokeWidth={2.25} />}
    {modifier && <ModifierMark modifier={modifier} />}
  </span>;
}
