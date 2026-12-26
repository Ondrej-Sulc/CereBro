"use client";

import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowUpRight, Check, ImagePlus, LockKeyhole, ScanLine, X } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { MASTERIES, type Mastery } from "@/lib/masteries/catalog";
import controls from "./mastery-controls.module.css";
import styles from "./mastery-import.module.css";

type Ranks = Record<string, number>;
type Props = { playerId: string; unlocked: boolean; apply: (ranks: Ranks) => void };
type Review = { tree: Mastery["tree"]; nodes: Mastery[]; preview: string };
const formats = ["image/jpeg", "image/png", "image/webp"];

export function MasteryImport({ playerId, unlocked, apply }: Props) {
  if (!unlocked) return <Link className={controls.control} href="/support" prefetch={false}
    aria-label="Import screenshots · Personal supporter" title="Import screenshots · Personal supporter">
    <LockKeyhole size={16} /><span>Import<span className={styles.fullLabel}> screenshots</span></span>
  </Link>;
  return <Importer key={playerId} playerId={playerId} apply={apply} />;
}

function Importer({ playerId, apply }: Omit<Props, "unlocked">) {
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState("");
  const [reviews, setReviews] = useState<Review[]>([]);
  const [ranks, setRanks] = useState<Ranks>({});
  const [issues, setIssues] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const session = useRef<{ controller: AbortController; previews: string[] } | null>(null);
  const count = Object.keys(ranks).length;

  function cancel() {
    session.current?.controller.abort();
    session.current?.previews.forEach(url => URL.revokeObjectURL(url));
    session.current = null;
  }
  useEffect(() => cancel, []);

  function reset() {
    cancel();
    setProgress("");
    setReviews([]);
    setRanks({});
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
    const warnings: string[] = [];
    const detected: Ranks = {};
    for (const [index, file] of files.entries()) {
      if (controller.signal.aborted) return;
      const label = "Image " + (index + 1);
      if (!formats.includes(file.type) || !file.size || file.size > 8 * 1024 * 1024) {
        warnings.push(label + " · Use a PNG, JPEG or WebP up to 8 MB.");
        continue;
      }
      setProgress("Reading screenshot " + (index + 1) + " of " + files.length + "…");
      const form = new FormData();
      form.set("image", file);
      form.set("playerId", playerId);
      try {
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
        if (accepted.some(review => review.tree === tree)) {
          warnings.push(label + " · Duplicate " + tree + " skipped. Kept the first scan.");
          continue;
        }
        const preview = URL.createObjectURL(file);
        previews.push(preview);
        accepted.push({ tree, nodes, preview });
        for (const node of nodes) detected[node.id] = result.ranks[node.id];
      } catch {
        if (controller.signal.aborted) return;
        warnings.push(label + " · Couldn’t process this screenshot. Try again.");
      }
    }
    if (controller.signal.aborted) return;
    setProgress("");
    setReviews(accepted);
    setRanks(detected);
    setIssues(warnings);
  }

  return <Dialog.Root open={open} onOpenChange={value => value ? setOpen(true) : dismiss()}>
    <Dialog.Trigger className={controls.control} aria-label="Import screenshots"><ScanLine size={18} /> <span>Import<span className={styles.fullLabel}> screenshots</span></span></Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay className={styles.overlay} />
      <Dialog.Content className={styles.panel}>
        <header className={styles.header}>
          <Dialog.Title>{reviews.length ? "Review mastery ranks" : "Import masteries"}</Dialog.Title>
          <Dialog.Close aria-label="Close import"><X size={20} /></Dialog.Close>
        </header>
        <div className={styles.body}>
          <Dialog.Description>
            {reviews.length ? "Check each rank. Choose Skip to keep your current value. Locked and unreadable nodes are skipped."
              : "Choose up to three full landscape screenshots, one per mastery tree. Keep the entire game screen visible."}
          </Dialog.Description>
          {!!issues.length && <ul className={styles.issues} role="alert">
            {issues.map(issue => <li key={issue}>{issue}</li>)}
          </ul>}
          {!reviews.length && !progress && <>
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
          {progress && <p className={styles.progress} role="status">{progress}</p>}
          {reviews.map(({ tree, nodes, preview }) => <section key={tree} className={styles.tree} data-tree={tree}>
            <h3>{tree} <small>{nodes.length} of {MASTERIES.filter(node => node.tree === tree).length} read</small></h3>
            <a href={preview} target="_blank" rel="noopener noreferrer" aria-label={"Open " + tree + " screenshot in a new tab"}>
              <Image src={preview} alt="" width={700} height={320} unoptimized />
              <ArrowUpRight size={22} />
            </a>
            {nodes.map(({ id, name, maxRank }) => <label key={id} className={styles.rank}>
              <span aria-hidden="true" style={{ maskImage: "url(/masteries/" + id + ".svg)" }} />{name}
              <select aria-label={"Import " + name} value={ranks[id] ?? ""} onChange={event => {
                const value = event.target.value;
                setRanks(current => {
                  const next = { ...current };
                  if (value === "") delete next[id];
                  else next[id] = Number(value);
                  return next;
                });
              }}>
                <option value="">Skip</option>
                {Array.from({ length: maxRank + 1 }, (_, rank) => <option key={rank} value={rank}>{rank} / {maxRank}</option>)}
              </select>
            </label>)}
          </section>)}
        </div>
        {!!reviews.length && <footer className={styles.footer}>
          <p>Changes stay in your draft until you save the preset.</p>
          <button className={controls.control} type="button" onClick={reset}>Start over</button>
          <button className={controls.primary} type="button" disabled={!count} onClick={() => {
            if (!session.current || session.current.controller.signal.aborted) return;
            apply(ranks);
            dismiss();
          }}><Check size={16} /> Apply {count} {count === 1 ? "rank" : "ranks"}</button>
        </footer>}
        {progress && <Dialog.Close className={styles.cancel}>Cancel scan</Dialog.Close>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
