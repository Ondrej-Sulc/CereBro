import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Film, Map, ShieldAlert, Swords, UsersRound } from "lucide-react";
import { getChampionImageUrl } from "@/lib/championHelper";
import { getChampionClassColors } from "@/lib/championClassHelper";
import type { MyWar, WarChampion } from "@/lib/data/my-war";
import styles from "./my-war.module.css";

export function Portrait({ champion, size = 40 }: { champion: WarChampion | null; size?: number }) {
  const dimension = `var(--portrait-size, ${size}px)`;
  if (!champion) return <span className={styles.portrait} style={{ width: dimension, height: dimension }}>?</span>;
  const color = getChampionClassColors(champion.class).color;
  const type = champion.class[0] + champion.class.slice(1).toLowerCase();
  return (
    <span className={styles.portrait} style={{ width: dimension, height: dimension, borderColor: color }}>
      <Image src={getChampionImageUrl(champion.images, size > 64 ? "128" : "64")} alt="" width={size} height={size} unoptimized />
      <Image src={`/assets/icons/${type}.png`} alt={type} width={size > 64 ? 25 : 16} height={size > 64 ? 25 : 16} className={styles.badge} style={{ borderColor: color }} />
    </span>
  );
}

function RouteArt() {
  return (
    <svg aria-hidden="true" className={styles.art} viewBox="0 0 200 128" preserveAspectRatio="none">
      <path fill="#4477d7" opacity=".14" d="M0 128 79 21 112 57 142 6 200 59V128Z" />
      <path fill="#4874e2" opacity=".25" d="M21 128 84 47 114 87 160 19 200 77V128Z" />
      <path fill="#10305b" d="m0 128 71-45 19 12 23-19 18 12 31-23 38 25v38Z" />
      <path fill="#0b2145" d="m0 128 70-18 25 6 56-23 16 6 33-14v43Z" />
      <path stroke="#6995cd" opacity=".48" fill="none" d="M40 117 79 71 112 88 146 67 160 32 195 71 161 104 112 88 87 128M79 71 160 32M146 67 195 71M112 88 135 128" />
      <path fill="none" stroke="#52ceff" strokeWidth="3" strokeLinejoin="round" d="M40 117 79 71 112 88 146 67 160 32" />
      <g fill="#102f5e" stroke="#76e0ff" strokeWidth="2.5">
        <circle cx="79" cy="71" r="5" /><circle cx="112" cy="88" r="5" /><circle cx="146" cy="67" r="5" />
      </g>
      <circle cx="160" cy="32" r="14" fill="#61d6ff" opacity=".19" />
      <circle cx="160" cy="32" r="7" stroke="#d4f7ff" strokeWidth="2" fill="#50ccff" />
      <path fill="#c6f2ff" d="M159 26V6l19 5-17 6v9Z" />
    </svg>
  );
}

export function WarSummary({ war, home = false }: { war: MyWar; home?: boolean }) {
  const count = war.fights.length;
  const group = war.groups.length === 1 ? `Battlegroup ${war.groups[0]}` : `BGs ${war.groups.join(", ")}`;
  return (
    <div className={home ? styles.card : styles.summary}>
      <div className={styles.banner}>
        <RouteArt />
        <p className={styles.kicker}><Swords size={15} />Season {war.season} · {war.warNumber ? `War ${war.warNumber}` : "Offseason"}</p>
        <h1>My War</h1>
        <p>{war.enemy && <>vs <strong>{war.enemy}</strong> · </>}{group}</p>
        <p className="mt-1 text-xs text-sky-200">Shared <time dateTime={war.publishedAt.toISOString()}>{war.publishedAt.toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} UTC</time></p>
      </div>
      {(war.team.length > 0 || home) && (
        <div className={styles.team}>
          {!home && <h2>Bring these champions</h2>}
          {war.team.length > 0 && (
            <ul>{war.team.map(c => (
              <li key={c.id}>
                <Portrait champion={c} size={home ? 30 : 35} />
                <span>{c.name}</span>
              </li>
            ))}</ul>
          )}
          {war.conflicts.length > 0 && (
            <p className="flex items-start gap-2 text-sm text-amber-300"><ShieldAlert size={18} className="shrink-0" />
              Also assigned on defense: {war.conflicts.map(c => c.name).join(", ")}. Check with your planner.
            </p>
          )}
          {home && (
            <Link prefetch={false} href={`/planning/${war.id}/my-war`} className={styles.primary}>
              {count ? `View my ${count} fight${count === 1 ? "" : "s"}` : "View my assignments"} <ArrowRight size={18} />
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

const shortcuts = [
  { href: "/profile/roster", label: "My roster", Icon: UsersRound, color: "text-sky-300" },
  { href: "/war-videos", label: "War videos", Icon: Film, color: "text-violet-300" },
  { href: "/planning/quests", label: "Quest planner", Icon: Map, color: "text-emerald-300" },
  { href: "/planning", label: "War planner", Icon: Swords, color: "text-orange-300" },
];

export function MyWarHome({ war, name }: { war: MyWar; name: string }) {
  return (
    <section className={styles.home} aria-label="Your Alliance War">
      <div>
        <p className="mb-4 text-2xl font-bold tracking-tight">Welcome back, {name}</p>
        <WarSummary war={war} home />
      </div>
      <nav aria-label="Quick links">
        <h2>Quick links</h2>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {shortcuts.map(({ href, label, Icon, color }) => (
            <Link key={href} href={href} prefetch={false} className={styles.shortcut}>
              <Icon size={22} className={color} />{label}
            </Link>
          ))}
        </div>
      </nav>
    </section>
  );
}
