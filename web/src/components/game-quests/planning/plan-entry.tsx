import Link from "next/link";
import { ArrowUpRight, Route, Layers3 } from "lucide-react";
import styles from "./plan-entry.module.css";

/** Keep roster and guide lookups off the ordinary Explorer request. */
export function PlanEntry({ href, block }: { href: string; block?: number }) {
  if (!block) return <Link href={href} prefetch={false} data-plan-entry className={styles.plan}>
    <Route size={18} aria-hidden="true"/>Plan a run
  </Link>;
  return <nav className={styles.mode} aria-label="Quest view">
    <span aria-current="page"><Layers3 size={16} aria-hidden="true"/>Floors</span>
    <Link href={href} prefetch={false} data-plan-entry>
      <Route size={16} aria-hidden="true"/>{`Plan block ${block}`}
      <ArrowUpRight size={14} aria-hidden="true"/>
    </Link>
  </nav>;
}
