import Link from "next/link";
import { ArrowUpRight, Map as MapIcon, Route, Layers3 } from "lucide-react";
import styles from "./plan-entry.module.css";

/** Keep roster and guide lookups off the ordinary Explorer request. */
export function PlanEntry({ href, block }: { href: string; block?: number }) {
  const Icon = block ? Layers3 : MapIcon;
  return <nav className={styles.mode} aria-label="Quest view">
    <span aria-current="page"><Icon size={16} aria-hidden="true"/>{block ? "Floors" : "Explore"}</span>
    <Link href={href} prefetch={false} data-plan-entry>
      <Route size={16} aria-hidden="true"/>{block ? `Plan block ${block}` : "Plan a run"}
      <ArrowUpRight size={14} aria-hidden="true"/>
    </Link>
  </nav>;
}
