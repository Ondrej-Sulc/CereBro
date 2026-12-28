import Link from "next/link";
import { CircleCheck, CircleHelp, Network, TriangleAlert } from "lucide-react";
import { checkRank, describeRule, type MasteryCheck, type MasteryRequirement } from "@/lib/masteries/war";
import styles from "./mastery-check.module.css";

function label(check: MasteryCheck) {
  switch (check.status) {
    case "loading": return "Checking…";
    case "unavailable": return "Unavailable";
    case "conflict": return "Conflicting rules";
    case "empty": return "No setups";
    case "unverified": return "Check setups";
    case "optional": return "Optional only";
    case "unknown": return "Verify ranks";
    case "split": return "Split setups";
    case "miss": return "Needs changes";
    case "match": return "Setup " + check.setup.slot;
    case "suggestion": return "Try setup " + check.setup.slot;
    case "none": return "";
  }
}

function status(check: MasteryCheck) {
  if (check.status === "match" || check.status === "suggestion") return "match";
  if (check.status === "conflict" || check.status === "miss" || check.status === "split" || check.status === "unverified") return "warning";
  return "neutral";
}

export function MasteryBadge({ check }: { check?: MasteryCheck }) {
  if (!check || check.status === "none") return null;
  const tone = status(check);
  const Icon = tone === "match" ? CircleCheck : tone === "warning" ? TriangleAlert : CircleHelp;
  return <span className={styles.badge} data-tone={tone} aria-label={"Masteries · " + label(check)}>
    <Icon size={13} aria-hidden="true" />{label(check)}
  </span>;
}

function node(rule: MasteryRequirement & { battlegroup: number; node: number }) {
  return "BG " + rule.battlegroup + " · Node " + rule.node + " · " + describeRule(rule);
}

function detail(check: MasteryCheck) {
  switch (check.status) {
    case "conflict": return <>These instructions conflict.{check.conflict.map((r, i) => <span key={i}>{node(r)}</span>)}</>;
    case "split": case "miss": case "unknown":
      return <>
        {check.status === "split" ? "No single saved setup covers every fight." :
          check.status === "miss" ? "No saved setup meets all required ranks." : "Some required ranks are unrecorded."}
        <span>Check setup {check.setup.slot} · {check.setup.name}</span>
        {[...check.misses, ...check.unknown].map((r, i) => <span key={i}>{node(r)} · {check.setup.ranks[r.id] == null
          ? "Unknown" : "Saved R" + check.setup.ranks[r.id]}</span>)}
      </>;
    case "empty": return "No saved mastery setups to check.";
    case "unverified": return <>Check the saved allocations before choosing a setup.
      {check.warnings.map(({ slot, reason }) => <span key={slot}>Setup {slot} · {reason}</span>)}
    </>;
    case "optional": return "Only recommendations apply. No saved setup confirms them.";
    case "unavailable": return "Couldn’t load saved setups. Check ranks in game.";
    case "match": return "Meets the required ranks for all assigned fights.";
    case "suggestion": return "Best match for the recommendations. No required ranks.";
  }
}

export function MasteryAdvice({ check, personal }: { check?: MasteryCheck; personal?: boolean }) {
  if (!check || check.status === "none") return null;
  return <div className={styles.advice} data-tone={status(check)} role="status">
    <strong><Network size={16} aria-hidden="true" />{label(check)}
      {(check.status === "match" || check.status === "suggestion") && " · " + check.setup.name}
    </strong>
    <p>{detail(check)}</p>
    {personal && <>
      <p>Confirm your active setup in game before attacking.</p>
      <Link href="/profile/masteries">My masteries →</Link>
    </>}
  </div>;
}

export function FightMasteries({ rules, check }: { rules?: MasteryRequirement[]; check?: MasteryCheck }) {
  if (!rules?.length) return null;
  const setup = check && "setup" in check ? check.setup : undefined;
  return <ul className={styles.rules} aria-label="Mastery instructions">
    {rules.map(rule => <li key={rule.id}>
      <span className={styles.icon} style={{ maskImage: "url(/masteries/" + rule.id + ".svg)" }} />
      <span>{describeRule(rule)}</span>
      {setup && <small data-tone={checkRank(rule, setup) === "met" ? "match" :
        setup.ranks[rule.id] == null || rule.mode === "recommended" ? "neutral" : "warning"}>
        S{setup.slot} · {setup.ranks[rule.id] == null ? "Unknown" : "R" + setup.ranks[rule.id]}
      </small>}
    </li>)}
  </ul>;
}
