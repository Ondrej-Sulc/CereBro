"use client";

import { ProductEvents } from "@/lib/observability/events";
import { trackMastery } from "./usage";

import { ScreenshotScanner } from "@/components/screenshot-scanner";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, ChevronDown, CircleAlert, ImagePlus, LockKeyhole, RotateCcw, ScanLine, X } from "lucide-react";
import Link from "next/link";
import { MasteryTree } from "./mastery-tree";
import { rankChange, symbols } from "./mastery-import-comparison";
import { MASTERIES, type Mastery } from "@/lib/masteries/catalog";
import type { MasteryPreset } from "@/lib/masteries/types";
import type { PersonalScreenshotAccess } from "@cerebro/core/services/rosterScreenshotQuotaService";
import controls from "./mastery-controls.module.css";
import styles from "./mastery-import.module.css";

type Ranks = Record<string, number>;
export type ImportContext = {
  slot: number;
  presets: MasteryPreset[];
  drafts?: Partial<Record<number, { name: string; draft: Pick<MasteryPreset, "ranks"> }>>;
  apply: (ranks: Ranks, destination: number, defense?: boolean) => boolean;
};
type Props = ImportContext & { playerId: string; access: PersonalScreenshotAccess };
type Detection = { slot?: number; isDefense?: boolean };
type Review = { tree: Mastery["tree"]; nodes: Mastery[]; preview: string; tabPoints?: number };
type ScanProgress = { index: number; total: number; preview: string; trees: Mastery["tree"][] };
const formats = ["image/jpeg", "image/png", "image/webp"];

function ScanPreview({ index, total, preview, trees }: ScanProgress) {
  return <>
    <ScreenshotScanner kind="masteries" source={preview} />
    <ol className={styles.queue} aria-label="Screenshot progress">
      {Array.from({ length: total }, (_, i) => {
        const tree = trees[i];
        const state = i === index ? "reading" : i > index ? "pending" : tree ? "done" : "skipped";
        return <li key={i} data-state={state} aria-current={i === index ? "step" : undefined}>
          {tree && <Check size={15} />}
          {state === "skipped" && <CircleAlert size={14} />}
          {tree ?? (state === "skipped" ? "Skipped" : state === "reading" ? "Scanning" : "Image " + (i + 1))}
        </li>;
      })}
    </ol>
  </>;
}

function ImportPreview() {
  return <Dialog.Root>
    <Dialog.Trigger className={controls.control} aria-label="Import screenshots · Subscription required" title="Preview screenshot import">
      <LockKeyhole size={16} /><span>Import<span className={styles.fullLabel}> screenshots</span></span>
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className={styles.overlay} />
      <Dialog.Content className={styles.panel}>
        <header className={styles.header}>
          <Dialog.Title>Import screenshots</Dialog.Title>
          <Dialog.Close aria-label="Close preview"><X size={20} /></Dialog.Close>
        </header>
        <div className={styles.body}>
          <Dialog.Description>
            An active personal subscription lets you scan up to three screenshots per setup. CereBro reads the ranks, setup number and AW defense setting.
          </Dialog.Description>
          <table className={styles.example}>
            <thead><tr><th>Offense example</th><th>Draft</th><th>Scan</th></tr></thead>
            <tbody>
              <tr><th>Strength</th><td>1</td><td data-change="up">{symbols.up} 3</td></tr>
              <tr><th>Courage</th><td>2</td><td data-change="down">{symbols.down} 1</td></tr>
              <tr><th>Pierce</th><td>Unknown</td><td data-change="new">{symbols.new} 2</td></tr>
            </tbody>
          </table>
          <p>Compare the scan with your draft, correct or skip ranks, then apply. You decide when to save.</p>
          <p className={styles.caption}>You can always edit, save and compare setups for free.</p>
        </div>
        <footer className={styles.footer}>
          <Dialog.Close className={controls.control}>Keep editing</Dialog.Close>
          <Link className={controls.primary} href="/support" prefetch={false}>View plans</Link>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

function RankSummary({ before, ranks }: { before: Ranks; ranks: Ranks }) {
  const counts = { up: 0, down: 0, same: 0, new: 0 };
  for (const [id, value] of Object.entries(ranks)) {
    const change = rankChange(before[id], value);
    if (change) counts[change]++;
  }
  return <ul className={styles.summary} aria-label="Selected ranks compared with destination" aria-live="polite">
    <li data-change="up">{symbols.up} {counts.up} up</li>
    <li data-change="down">{symbols.down} {counts.down} down</li>
    <li data-change="same">{symbols.same} {counts.same} same</li>
    <li data-change="new" title="Previously unknown ranks">{symbols.new} {counts.new} new</li>
  </ul>;
}

export function MasteryImport({ access, ...context }: Props) {
  if (access.kind === "locked") return <ImportPreview />;
  return <Importer key={context.playerId} access={access} {...context} />;
}

function Importer({ playerId, slot, presets, drafts, apply, access }: Props) {
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<ScanProgress>();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [ranks, setRanks] = useState<Ranks>({});
  const [original, setOriginal] = useState<Ranks>({});
  const [selectedNode, setSelectedNode] = useState<Mastery>(MASTERIES[0]);
  const [detected, setDetected] = useState<Detection>({});
  const [destination, setDestination] = useState(slot);
  const [defense, setDefense] = useState<boolean>();
  const [issues, setIssues] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const session = useRef<{ controller: AbortController; previews: string[] } | null>(null);
  const count = Object.keys(ranks).length;

  const total = Object.values(ranks).reduce((sum, rank) => sum + rank, 0);
  const active = reviews.find(review => review.tree === selectedNode.tree);
  const before = drafts?.[destination]?.draft.ranks ?? presets.find(preset => preset.slot === destination)?.ranks ?? {};
  const tabPoints: Partial<Record<Mastery["tree"], number>> = {};
  const discrepancies: string[] = [];
  for (const review of reviews) {
    if (review.tabPoints == null) continue;
    tabPoints[review.tree] = review.tabPoints;
    const reviewed = review.nodes.reduce((sum, node) => sum + (ranks[node.id] ?? 0), 0);
    if (reviewed !== review.tabPoints) {
      discrepancies.push(`${review.tree} · ${reviewed} reviewed vs ${review.tabPoints} on screenshot`);
    }
  }

  function setupLabel(n: number) {
    const name = drafts?.[n]?.name.trim() ?? presets.find(preset => preset.slot === n)?.name;
    const label = "Setup " + n;
    return name && name !== label ? label + " · " + name : label;
  }

  function editRank(id: string, value: number | undefined) {
    if (original[id] == null) return;
    setRanks(current => {
      const next = { ...current };
      if (value === undefined) delete next[id];
      else next[id] = value;
      return next;
    });
  }

  function cancel() {
    session.current?.controller.abort();
    session.current?.previews.forEach(url => URL.revokeObjectURL(url));
    session.current = null;
  }
  useEffect(() => cancel, []);

  function reset() {
    cancel();
    setProgress(undefined);
    setReviews([]);
    setRanks({});
    setOriginal({});
    setIssues([]);
  }

  function dismiss() {
    reset();
    setOpen(false);
  }

  async function scan(files: File[]) {
    if (!files.length) return;
    reset();
    if (files.length > 3) {
      setIssues(["Choose up to three screenshots, one per tree."]);
      return;
    }
    const controller = new AbortController();
    const previews: string[] = [];
    session.current = { controller, previews };
    const accepted: Review[] = [];
    const trees: Mastery["tree"][] = [];
    const warnings: string[] = [];
    const scanned: Ranks = {};
    let selected: number | undefined;
    const defenseFlags = new Set<boolean>();
    for (const [index, file] of files.entries()) {
      if (controller.signal.aborted) return;
      const label = "Image " + (index + 1);
      if (!formats.includes(file.type) || !file.size || file.size > 8 * 1024 * 1024) {
        warnings.push(label + " · Use a PNG, JPEG or WebP up to 8 MB.");
        continue;
      }
      const form = new FormData();
      form.set("image", file);
      form.set("playerId", playerId);
      try {
        const preview = URL.createObjectURL(file);
        previews.push(preview);
        setProgress({ index, total: files.length, preview, trees: trees.slice() });
        const response = await fetch("/api/profile/masteries/screenshots", {
          method: "POST", body: form, signal: controller.signal,
        });
        const result = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) {
          warnings.push(label + " · " + (result.error || "Couldn’t read this screenshot."));
          if ([401, 403, 409, 429].includes(response.status)) {
            if (response.status !== 429) {
              reset();
              setIssues(warnings);
              return;
            }
            break;
          }
          continue;
        }
        const nodes = MASTERIES.filter(node => {
          const rank = result.ranks?.[node.id];
          return node.tree === result.tree && Number.isInteger(rank) && rank >= 0 && rank <= node.maxRank;
        });
        if (!nodes.length) {
          warnings.push(label + " · No readable ranks. Try a full landscape screenshot.");
          continue;
        }
        const tree = nodes[0].tree;
        const source = [1, 2, 3].includes(result.slot) ? result.slot : undefined;
        if (source && selected && source !== selected) {
          warnings.push(`${label} · Setup ${source} skipped. Import it separately from Setup ${selected}.`);
          continue;
        }
        if (accepted.some(review => review.tree === tree)) {
          warnings.push(label + " · Duplicate " + tree + " skipped. Kept the first scan.");
          continue;
        }
        trees[index] = tree;
        const tabPoints = Number.isSafeInteger(result.tabPoints) && result.tabPoints >= 0 ? result.tabPoints : undefined;
        accepted.push({ tree, nodes, preview, tabPoints });
        selected ??= source;
        if (typeof result.isDefense === "boolean") defenseFlags.add(result.isDefense);
        for (const node of nodes) scanned[node.id] = result.ranks[node.id];
      } catch {
        if (controller.signal.aborted) return;
        warnings.push(label + " · Couldn’t process this screenshot. Try again.");
      }
    }
    if (controller.signal.aborted) return;
    setProgress(undefined);
    trackMastery(ProductEvents.masteryScanFinished, {
      screenshot_count: files.length,
      accepted_tree_count: accepted.length,
      outcome: !accepted.length ? "failure" : accepted.length < files.length ? "partial" : "success",
    });
    if (!accepted.length) cancel();
    setReviews(accepted);
    setRanks(scanned);
    setOriginal(scanned);
    if (accepted.length) setSelectedNode(accepted[0].nodes[0]);
    if (defenseFlags.size > 1) warnings.push("Screenshots disagree on AW defense. Check the setting before applying.");
    const isDefense = defenseFlags.size === 1 ? [...defenseFlags][0] : undefined;
    setDetected({ slot: selected, isDefense });
    setDestination(selected ?? slot);
    setDefense(isDefense);
    setIssues(warnings);
  }

  return <Dialog.Root open={open} onOpenChange={value => value ? setOpen(true) : dismiss()}>
    <Dialog.Trigger className={controls.control} aria-label="Import screenshots"><ScanLine size={18} /> <span>Import<span className={styles.fullLabel}> screenshots</span></span></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className={styles.overlay} />
      <Dialog.Content className={styles.panel}>
        <header className={styles.header}>
          <Dialog.Title>{progress ? <span className={styles.reading} role="status">
            <ScanLine size={19} /> Reading screenshot {progress.index + 1} of {progress.total}
          </span> : active ? "Review import" : "Import masteries"}</Dialog.Title>
          {active && <button className={styles.restart} type="button" onClick={reset}><RotateCcw size={15} />Start over</button>}
          {progress ? <Dialog.Close className={styles.cancel} aria-label="Cancel scan">Cancel</Dialog.Close>
            : <Dialog.Close aria-label="Close import"><X size={20} /></Dialog.Close>}
        </header>
        <div className={styles.body}>
          <Dialog.Description className={active || progress ? styles.srOnly : undefined}>
            {progress ? "Checking mastery ranks, setup and AW defense. You can cancel at any time."
              : active ? "Select a mastery to edit its rank. Skipped and unreadable ranks stay unchanged. Save the draft in the editor."
              : "Choose up to three full landscape screenshots, one per tree from the same setup. Include the setup buttons and AW Defense Default checkbox."}
          </Dialog.Description>
          {active && <div className={styles.destination}>
            <label>
              <span>{detected.slot ? "Import into" : "Confirm setup"}</span>
              <strong><span>{setupLabel(destination)}</span><ChevronDown size={16} /></strong>
              <select aria-label="Import setup" value={destination} onChange={event => {
                const next = Number(event.target.value);
                setDestination(next);
                // Copying ranks elsewhere shouldn't also move the defense assignment.
                setDefense(next === (detected.slot ?? slot) ? detected.isDefense : undefined);
              }}>
                {[1, 2, 3].map(n => <option key={n} value={n}>{setupLabel(n)}{n === detected.slot && " (detected)"}</option>)}
              </select>
            </label>
            <label>
              <span>AW defense</span>
              <strong><span>{defense === undefined ? "Keep current" : defense ? "On" : "Off"}</span><ChevronDown size={16} /></strong>
              <select aria-label="Import AW defense" value={defense === undefined ? "" : String(defense)}
                onChange={event => setDefense(event.target.value === "" ? undefined : event.target.value === "true")}>
                <option value="">Keep current</option>
                <option value="true">On{detected.isDefense === true && " (detected)"}</option>
                <option value="false">Off{detected.isDefense === false && " (detected)"}</option>
              </select>
            </label>
          </div>}
          {!!issues.length && <ul className={styles.issues} role="alert">
            {issues.map(issue => <li key={issue}>{issue}</li>)}
          </ul>}
          {!reviews.length && !progress && <>
            {access.kind === "grace" && <p className={styles.caption}>
              Thanks for supporting CereBro! Your imports are included through {new Date(Date.parse(access.expiresAt) - 1)
                .toLocaleDateString("en-US", { dateStyle: "long", timeZone: "Europe/Prague" })} (Prague time).
              {" "}After that, you’ll need an <Link className="underline" href="/support" prefetch={false}>active subscription</Link>.
            </p>}
            <button type="button" className={styles.pick} onClick={() => input.current?.click()}>
              <ImagePlus size={27} /> Choose screenshots
              <small>PNG, JPEG or WebP · 8 MB each</small>
            </button>
            <input ref={input} hidden type="file" accept={formats.join(",")} multiple aria-label="Mastery screenshots"
              onChange={event => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = "";
                void scan(files);
              }} />
            <p className={styles.caption}>CereBro processes these files on its own server. Review your ranks before applying. Locked and unreadable nodes are skipped.</p>
          </>}
          {progress && <ScanPreview {...progress} />}
          {active && <>
            {!!discrepancies.length && <div role="alert" className={styles.discrepancies}>
              <CircleAlert size={16} aria-hidden="true" />
              <div>
                <strong>Check point totals against the original.</strong>
                {discrepancies.map(message => <p key={message}>{message}</p>)}
                <p>Skipped and unread ranks are excluded.</p>
              </div>
            </div>}
            <RankSummary before={before} ranks={ranks} />
            <MasteryTree selected={selectedNode} select={setSelectedNode} ranks={ranks}
              setRank={editRank} review={{ scanned: original, preview: active.preview, before, tabPoints }} />
          </>}
        </div>
        {active && <footer className={styles.footer}>
          <div aria-live="polite">
            <strong>{total} {total === 1 ? "point" : "points"}</strong>
            <span>{count} {count === 1 ? "rank" : "ranks"} selected</span>
          </div>
          <button className={controls.primary} type="button" disabled={!count} onClick={() => {
            if (!session.current || session.current.controller.signal.aborted) return;
            if (apply(ranks, destination, defense)) {
              trackMastery(ProductEvents.masteryImportApplied, { tree_count: reviews.length });
              dismiss();
            }
          }}><Check size={16} /> Apply to draft</button>
        </footer>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
