import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronRight, Clock3, Film, Map, ShieldAlert, Swords, UsersRound } from "lucide-react";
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

function HomeRoute() {
  return (
    <svg aria-hidden="true" className={styles.homeRoute} viewBox="0 0 400 160" fill="none">
      <g fill="#c6ecff" opacity=".65">
        <circle cx="140" cy="27" r="1" /><circle cx="225" cy="19" r="1.4" />
        <circle cx="273" cy="38" r="1" /><circle cx="112" cy="53" r="1.5" />
        <circle cx="369" cy="30" r="1.3" /><circle cx="184" cy="50" r="1" />
      </g>
      <path fill="#285096" d="M0 122 73 79 92 87 151 37 196 78 250 23 318 96 385 47 400 61V160H0Z" />
      <path fill="#3967ad" d="m151 37 45 41-36-14-23 42ZM250 23l68 73-40-18-24-34-22 22ZM385 47l15 14v37l-23-23Z" />
      <path fill="#193872" d="m0 142 72-36 32 7 73-56 53 50 83-68 48 52 39-12v81H0Z" />
      <path fill="#255397" d="m177 57-10 34-32 19 84-17ZM313 39l-23 47-56 36 85-31 13-27Z" />
      <path fill="#102950" d="m0 124 90 4 77-37 51 24 48-38 62 30 39-24 33 14v63H0Z" />
      <path fill="#0b1c39" d="m0 147 142-29 92 17 89-22 47 10 30-12v49H0Z" />
      <g stroke="#86c8ff" strokeOpacity=".36" strokeWidth="1.5" strokeDasharray="4 5">
        <path d="m59 100 59-4 42-38 62 43 48 26 49-57 50 18 42-36M118 96l70 42 34-37 97-31M270 127l92 25 7-64" />
      </g>
      <g fill="#5381b4">
        <circle cx="118" cy="96" r="4" /><circle cx="160" cy="58" r="4" /><circle cx="188" cy="138" r="4" />
        <circle cx="270" cy="127" r="4" /><circle cx="369" cy="88" r="4" />
      </g>
      <path stroke="#52d4ff" strokeWidth="3" strokeLinejoin="round" d="m38 156 75-31 63-44 46 20 48-40 49 9" />
      <g fill="#16386e" stroke="#88e8ff" strokeWidth="3">
        <circle cx="113" cy="125" r="5" /><circle cx="176" cy="81" r="6" />
        <circle cx="222" cy="101" r="6" /><circle cx="270" cy="61" r="6" />
      </g>
      <circle cx="319" cy="70" r="21" fill="#4dd8ff" opacity=".2" />
      <circle cx="319" cy="70" r="14" stroke="#99eaff" strokeOpacity=".6" />
      <path fill="#edfaff" d="M317 66V21l32 10-28 11v24Z" />
      <circle cx="319" cy="70" r="8" fill="#49d6ff" stroke="#effcff" strokeWidth="3" />
    </svg>
  );
}

function championTasks(war: MyWar, championId: number) {
  const tasks = war.groups.flatMap(bg => {
    const nodes = war.fights.filter(f => f.battlegroup === bg && f.attacker?.id === championId).map(f => f.node);
    const prefights = war.prefights.filter(p => p.battlegroup === bg && p.champion.id === championId).map(p => p.node);
    const roles = [];
    if (nodes.length) roles.push(`${nodes.length === 1 ? "Node" : "Nodes"} ${nodes.join(", ")}`);
    if (prefights.length) roles.push(`${prefights.length === 1 ? "Prefight" : "Prefights"} ${prefights.join(", ")}`);
    if (!roles.length) return [];
    return [`${war.groups.length > 1 ? `BG${bg} · ` : ""}${roles.join(" · ")}`];
  });
  return tasks.join(" / ") || "Extra";
}

export function WarSummary({ war, home = false }: { war: MyWar; home?: boolean }) {
  const count = war.fights.length;
  const group = war.groups.length === 1 ? `Battlegroup ${war.groups[0]}` : `BGs ${war.groups.join(", ")}`;
  const shared = (
    <p className={home ? styles.shared : "mt-1 text-xs text-sky-200"}>
      {home && <Clock3 size={14} aria-hidden="true" />}
      <span>Shared <time dateTime={war.publishedAt.toISOString()}>{war.publishedAt.toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} UTC</time></span>
    </p>
  );
  return (
    <div className={home ? styles.card : styles.summary}>
      <div className={styles.banner}>
        {home ? <HomeRoute /> : <RouteArt />}
        <p className={styles.kicker}><Swords size={15} />Season {war.season} · {war.warNumber ? `War ${war.warNumber}` : "Offseason"}</p>
        <h1>My War</h1>
        <p>{war.enemy && <>vs <strong>{war.enemy}</strong> · </>}{group}</p>
        {!home && shared}
      </div>
      {(war.team.length > 0 || home) && (
        <div className={styles.team}>
          {!home && <h2>Bring these champions</h2>}
          {war.team.length > 0 && (
            <ul aria-label="Assigned champions">{war.team.map(c => (
              <li key={c.id}>
                <Portrait champion={c} size={home ? 48 : 35} />
                <span>{c.name}{home && <small>{championTasks(war, c.id)}</small>}</span>
              </li>
            ))}</ul>
          )}
          {war.conflicts.length > 0 && (
            <p className="flex items-start gap-2 text-sm text-amber-300"><ShieldAlert size={18} className="shrink-0" />
              Also assigned on defense: {war.conflicts.map(c => c.name).join(", ")}. Check with your planner.
            </p>
          )}
          {home && (
            <div className={styles.cardActions}>
              {shared}
              <Link prefetch={false} href={`/planning/${war.id}/my-war`} className={styles.primary}>
                {count ? `View my ${count} fight${count === 1 ? "" : "s"}` : "View my assignments"} <ArrowRight size={18} />
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const shortcuts = [
  { href: "/profile/roster", label: "My roster", hint: "Manage your champions", Icon: UsersRound, color: "text-sky-300" },
  { href: "/war-videos", label: "War videos", hint: "Watch past matchups", Icon: Film, color: "text-violet-300" },
  { href: "/planning/quests", label: "Quest planner", hint: "Plan routes and counters", Icon: Map, color: "text-emerald-300" },
  { href: "/planning", label: "War planner", hint: "View alliance plans", Icon: Swords, color: "text-orange-300" },
];

export function MyWarHome({ war, name }: { war: MyWar; name: string }) {
  return (
    <section className={styles.home} aria-label="Your Alliance War">
      <div className={styles.homeColumn}>
        <p className={styles.welcome}>Welcome back, <span>{name}</span></p>
        <WarSummary war={war} home />
      </div>
      <nav aria-label="Quick links" className={styles.homeColumn}>
        <h2>Quick links</h2>
        <div className={styles.shortcuts}>
          {shortcuts.map(({ href, label, hint, Icon, color }) => (
            <Link key={href} href={href} prefetch={false} className={styles.shortcut}>
              <span className={`${styles.shortcutIcon} ${color}`}><Icon size={22} aria-hidden="true" /></span>
              <ChevronRight className={styles.chevron} size={18} aria-hidden="true" />
              <strong>{label}</strong>
              <span className={styles.hint}>{hint}</span>
            </Link>
          ))}
        </div>
      </nav>
    </section>
  );
}
