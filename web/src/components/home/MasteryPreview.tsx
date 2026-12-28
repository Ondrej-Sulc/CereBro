"use client";

import { useState } from "react";
import { Swords } from "lucide-react";
import type { Mastery } from "@/lib/masteries/catalog";
import tokens from "@/components/masteries/mastery-token.module.css";
import styles from "./home-masteries.module.css";

type PreviewNode = Pick<Mastery, "id" | "name" | "frame" | "x" | "y"> & {
  effect: string;
  parent?: string;
  path: string[];
};

export function MasteryPreview({ nodes }: { nodes: PreviewNode[] }) {
  const [selected, select] = useState("precision");
  const current = nodes.find(node => node.id === selected)!;

  return (
    <div className={styles.preview} role="group" aria-label="Offense mastery preview">
      <div className={styles.caption}>
        <span><Swords size={16} aria-hidden="true" /> Offense</span>
        Select a mastery to see its path
      </div>
      <div className={styles.tree}>
        <svg aria-hidden="true" className={styles.links}>
          {nodes.map(node => {
            const parent = nodes.find(item => item.id === node.parent);
            return parent && <line key={node.id} pathLength={100} style={{ animationDelay: (node.path.length - 2) * 70 + "ms" }}
              x1={parent.x + "%"} y1={parent.y + "%"}
              x2={node.x + "%"} y2={node.y + "%"} data-active={current.path.includes(node.id)} />;
          })}
        </svg>
        {nodes.map(node => (
          <button type="button" key={node.id} aria-pressed={node.id === selected} aria-label={node.name}
            title={node.name} data-active={current.path.includes(node.id)} onClick={() => select(node.id)}
            style={{ left: node.x + "%", top: node.y + "%" }}>
            <span className={tokens.token} data-frame={node.frame} aria-hidden="true">
              <span style={{ maskImage: "url(/masteries/" + node.id + ".svg)" }} />
            </span>
          </button>
        ))}
      </div>
      <div className={styles.result} aria-live="polite" aria-atomic="true">
        <div><strong>{current.name}</strong> · Rank 1<p>{current.effect}</p></div>
        <span>{current.path.length} {current.path.length === 1 ? "point" : "points"} total</span>
      </div>
    </div>
  );
}
