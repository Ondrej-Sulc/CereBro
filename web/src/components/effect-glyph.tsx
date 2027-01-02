"use client";

import Image from "next/image";
import { useState } from "react";
import {
  Activity, Angry, ArrowDown, ArrowLeftRight, ArrowUp, ArrowUpRight, Asterisk, Atom, AudioLines, Bandage,
  BatteryCharging, BatteryFull, BatteryLow, BatteryMedium, BatteryPlus, BatteryWarning, BicepsFlexed,
  Biohazard, Bird, Blend, Bomb, Bone, BookOpen, Bot, BowArrow, Brain, BrainCircuit, BrickWall, Bubbles,
  Bug, BugOff, BugPlay, ChevronsRight, CircleChevronDown, CircleDashed, CircleDot, CircleMinus,
  CirclePlus, CircleX, CircuitBoard, Clock, CloudFog, CloudLightning, Clover, Coins, Compass, CookingPot,
  Crosshair, Crown, Cylinder, Diamond, Dna, Drama, Droplets, Eclipse, Egg, Eraser, Eye, EyeClosed, EyeOff,
  Feather, Flame, FlameKindling, FlaskConical, Flower, Focus, FolderSearch, Footprints, Frown, Fuel,
  Gauge, Gavel, Gem, Ghost, Globe, Hammer, HandCoins, HandFist, Heart, HeartOff, HeartPulse, Hourglass,
  Laugh, Layers, LayoutGrid, Lightbulb, Link, ListMinus, LoaderPinwheel, LockKeyhole, Magnet, MicVocal,
  Mountain, MountainSnow, MoveRight, OctagonMinus, Orbit, Pause, PawPrint, PersonStanding, Pill, Rabbit,
  Radar, Radiation, Radio, RadioTower, RefreshCcw, RefreshCw, Replace, Scale, ScanEye, ScanFace,
  ScanSearch, Search, Shield, ShieldAlert, ShieldCheck, ShieldHalf, ShieldOff, ShieldPlus, ShieldX, Shrub, Skull,
  Slash, Snowflake, Spade, Sparkle, Sparkles, Squirrel, Star, Sun, Sword, Swords, Target, Timer, Torus, Triangle,
  TriangleAlert, Unlink, Unplug, UserRound, Users, VenetianMask, Wand, WandSparkles, Waves, Waypoints,
  Webhook, Wind, X, Zap,
  type LucideIcon,
} from "lucide-react";
import { useEffectIconOverride } from "@/components/effect-icon-provider";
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
  "Unblockable Counters": ShieldAlert,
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
  limber: PersonStanding,
  broken: Unplug,
  "shield-pierce": ShieldX,
  pierce: ArrowUpRight,
  "lock-on": ScanSearch,
  thorns: Shrub,
  knockout: CircleX,
  release: Activity,
  flash: LoaderPinwheel,
  swarm: BugPlay,
  venom: FlaskConical,
  symbiote: VenetianMask,
  aura: Radio,
  curse: Triangle,
  blessing: Sparkle,
  karma: RefreshCcw,
  rune: Diamond,
  fear: Frown,
  trap: Magnet,
  bullets: Pill,
  pit: CircleChevronDown,
  web: Webhook,
  spider: BugOff,
  fist: HandFist,
  phoenix: Feather,
  butterfly: Flower,
  duck: Bird,
  "cosmic-rod": Wand,
  "arc-reactor": CircleDot,
  "pym-particles": Waypoints,
  generic: Sparkles,
};

type Modifier = NonNullable<EffectIcon["modifier"]>;
const defaultBadgeColor = "#b8c5d6";

function ModifierMark({ modifier }: { modifier: Modifier }) {
  if (modifier === "duration") return <Clock className={styles.badge} viewBox="-3 -3 30 30" strokeWidth={3} />;
  if (modifier === "slash") return <Slash className={styles.badge} viewBox="-7 -7 38 38" strokeWidth={7} />;
  if (modifier === "immunity" || modifier === "resistance") {
    return <svg className={styles.badge} viewBox="-4 -4 32 32">
      <path d="M12 2 21 6v6q0 6-9 10-9-4-9-10V6Z" stroke="currentColor" strokeWidth="3" strokeLinejoin="round"
        fill={modifier === "immunity" ? "currentColor" : "none"} />
      {modifier === "resistance" && <path d="M12 2v20q-9-4-9-10V6Z" fill="currentColor" />}
    </svg>;
  }
  const Mark = { up: ArrowUp, down: ArrowDown, remove: X }[modifier];
  return <Mark className={styles.badge} strokeWidth={4.5} />;
}

/** Decorative only. Keep the effect name and kind in the surrounding label. */
export function EffectGlyph({ size = 18, color, className = "", variant = "plain", ...input }: EffectIconInput & {
  size?: number;
  color?: string;
  className?: string;
  variant?: "plain" | "badge";
}) {
  const stored = useEffectIconOverride(input.name);
  const [failedUrl, setFailedUrl] = useState<string>();
  const { url, symbol, modifier, source, baseColor } = resolveEffectIcon({
    ...input, override: input.override === undefined ? stored : input.override,
  });
  const badge = variant === "badge" && input.kind !== "category";
  const hue = badge && (!color || color === defaultBadgeColor) ? baseColor ?? defaultBadgeColor : color;
  const src = url && gameIconMaskUrl(url);
  const mask = src && !badge && `url(${JSON.stringify(src)}) center / contain no-repeat`;
  // A missing file must still leave a visible mark, including for automatic and saved artwork.
  const fallback = src && failedUrl === src ? resolveEffectIcon({ name: input.name, categories: input.categories }) : null;
  const Icon = symbols[symbol ?? fallback?.symbol ?? "generic"];
  return <span aria-hidden="true" className={`${styles.glyph} ${className}`} data-effect-icon={source}
    data-variant={badge ? "badge" : undefined} data-modifier={modifier}
    style={{ width: size, height: size, color: hue }}>
    {mask
      ? <span className={styles.base} style={{ display: "block", backgroundColor: "currentColor", mask, WebkitMask: mask }} />
      : src && !fallback
        ? <Image unoptimized key={src} src={src} alt="" width={size} height={size} className={styles.base} onError={() => setFailedUrl(src)} />
        : <Icon className={styles.base} strokeWidth={2.25} />}
    {modifier && <ModifierMark modifier={modifier} />}
  </span>;
}
