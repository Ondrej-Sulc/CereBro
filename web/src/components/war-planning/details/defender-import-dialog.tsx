"use client";

import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Check, ChevronDown, Gift, ImagePlus, ImageUp, Images, Loader2, ScanLine, ScanSearch } from "lucide-react";
import { getWarMapNodeNumbers } from "@cerebro/core/domain/war-map";
import type { ChampionComboboxOption } from "@/components/comboboxes/ChampionCombobox";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { getClipboardImages } from "@/lib/clipboard-images";
import { cn } from "@/lib/utils";
import {
  WAR_DEFENSE_SCREENSHOT_LIMIT, WAR_DEFENSE_UPLOAD_BYTES, WAR_DEFENSE_IMAGE_BYTES,
  type WarDefenseImportMode, type WarDefenseImportPreview, type WarDefenseImportRow, type WarDefenseImportSelection,
} from "@/lib/war-defense-import";
import { DefenderImportScreenshotViewer } from "./defender-import-screenshot-viewer";
import { DefenderReviewRow } from "./defender-import-review-row";

type Props = {
  warId: string;
  battlegroup: number;
  accessMode: WarDefenseImportMode;
  champions: ChampionComboboxOption[];
  onSaved: () => void;
};
type Edit = { node: number; defenderId: number | null; selected: boolean };
type Filter = "review" | "all" | "selected";
const standardNodeNumbers = getWarMapNodeNumbers("STANDARD");
function isFlagged(row: WarDefenseImportRow) {
  if (row.ambiguousFight || row.suggestedDefenderId === null || row.nodeNeedsReview) return true;
  return row.suggestedDefenderId !== row.currentDefenderId && (row.review || row.currentDefenderId !== null);
}

async function requestImport<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) throw new Error(body?.error || "Could not complete the request. Try again.");
  return body as T;
}

export function DefenderImportDialog({ warId, battlegroup, accessMode, champions, onSaved }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<WarDefenseImportPreview | null>(null);
  const [screenshotIndex, setScreenshotIndex] = useState<number | null>(null);
  const [edits, setEdits] = useState<Record<number, Edit>>({});
  const [filter, setFilter] = useState<Filter>("review");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<"scan" | "save" | null>(null);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const screenshotTriggerRef = useRef<HTMLButtonElement>(null);
  const { toast } = useToast();
  const url = `/api/war-planning/defender-import?${new URLSearchParams({ warId, battlegroup: String(battlegroup) })}`;

  useEffect(() => {
    if (preview) headingRef.current?.focus();
  }, [preview]);

  function reset() {
    setOpen(false);
    setFiles([]);
    setPreview(null);
    setScreenshotIndex(null);
    setEdits({});
    setDragging(false);
    setError("");
  }

  function changeOpen(nextOpen: boolean) {
    if (busy) return;
    if (nextOpen) setOpen(true);
    else reset();
  }

  function chooseFiles(incoming: File[], append = false) {
    if (busy || !incoming.length) return;
    const batch = append ? [...files, ...incoming] : incoming;
    if (batch.length > WAR_DEFENSE_SCREENSHOT_LIMIT) {
      setError(`Choose up to ${WAR_DEFENSE_SCREENSHOT_LIMIT} screenshots.`);
      return;
    }
    if (batch.some(file => file.size > WAR_DEFENSE_IMAGE_BYTES)
      || batch.reduce((total, file) => total + file.size, 0) >= WAR_DEFENSE_UPLOAD_BYTES) {
      setError("Choose screenshots under 12 MB each and 40 MB in total.");
      return;
    }
    setFiles(batch);
    setPreview(null);
    setScreenshotIndex(null);
    setEdits({});
    setError("");
  }

  function pasteScreenshots(event: ClipboardEvent<HTMLDivElement>) {
    if (preview || busy) return;
    const pasted = getClipboardImages(event.clipboardData);
    if (!pasted.length) return;
    event.preventDefault();
    chooseFiles(pasted, true);
  }

  async function scan() {
    if (!files.length || busy) return;
    setError("");
    setBusy("scan");
    try {
      const form = new FormData();
      for (const file of files) form.append("image", file);
      const result = await requestImport<WarDefenseImportPreview>(url, { method: "POST", body: form });
      setEdits(Object.fromEntries(result.rows.map(row => [row.node, {
        node: row.node, defenderId: row.suggestedDefenderId,
        selected: row.currentDefenderId === null && !isFlagged(row),
      }])));
      setFilter(result.rows.some(isFlagged) ? "review" : "all");
      setPreview(result);
      if (accessMode === "trial_available" && result.rows.length) router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "The screenshots could not be scanned.");
    } finally {
      setBusy(null);
    }
  }

  // Keep the original reading as the stable key, even when correcting its number.
  const rows = (preview?.rows ?? []).map(row => {
    const edit = edits[row.node];
    const currentDefenderId = edit.node === row.node ? row.currentDefenderId : null;
    const selectable = !row.ambiguousFight && edit.defenderId !== null && edit.defenderId !== currentDefenderId;
    return { row, edit, currentDefenderId, selectable, selected: selectable && edit.selected };
  });
  const assigned = new Set(rows.map(({ edit }) => edit.node));
  const missingNodes = standardNodeNumbers.filter(node => !assigned.has(node));
  const destinations = preview?.emptyNodes?.filter(node => !assigned.has(node)) ?? [];
  const reviewRows = rows.filter(({ row, edit }) => isFlagged(row) || edit.defenderId === null);
  const selectedRows = rows.filter(item => item.selected);
  const selections = selectedRows.flatMap(({ edit, currentDefenderId }): WarDefenseImportSelection[] =>
    edit.defenderId === null ? [] : [{ node: edit.node, defenderId: edit.defenderId, expectedDefenderId: currentDefenderId }]);
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "review", label: "Flagged", count: reviewRows.length },
    { id: "all", label: "Detected", count: rows.length },
    { id: "selected", label: "Selected", count: selections.length },
  ];
  const visibleRows = filter === "review" ? reviewRows : filter === "selected" ? selectedRows : rows;
  const selectableRows = visibleRows.filter(item => item.selectable);
  const allVisibleSelected = selectableRows.length > 0 && selectableRows.every(item => item.selected);
  const checkedFlags = reviewRows.filter(item => item.selected).length;
  const replacements = selections.filter(row => row.expectedDefenderId !== null).length;
  const fileCount = `${files.length} screenshot${files.length === 1 ? "" : "s"}`;

  function openScreenshot(index: number, trigger: HTMLButtonElement) {
    screenshotTriggerRef.current = trigger;
    setScreenshotIndex(index);
  }

  function toggleVisibleSelection() {
    setEdits(current => {
      const next = { ...current };
      for (const { row } of selectableRows) {
        next[row.node] = { ...current[row.node], selected: !allVisibleSelected };
      }
      return next;
    });
  }

  async function save() {
    if (!preview || !selections.length || busy) return;
    setError("");
    setBusy("save");
    try {
      const { changed } = await requestImport<{ changed: number }>(url, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileId: preview.profileId, selections }),
      });
      onSaved();
      toast({ title: changed ? `Saved ${changed} defender${changed === 1 ? "" : "s"} to BG ${battlegroup}` : "Selected defenders are already on the plan" });
      reset();
    } catch (error) {
      setError(error instanceof Error ? error.message : "The defenders could not be saved.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-2" aria-label="Import enemy defenders">
          <ImageUp aria-hidden="true" className="h-4 w-4" />
          <span className="hidden sm:inline">Import defenders</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        className={cn("flex max-h-[94dvh] w-[calc(100%-1rem)] flex-col gap-0 overflow-hidden rounded-xl border-slate-700 bg-slate-950 p-0 text-slate-100",
          preview && rows.length ? "max-w-3xl" : "max-w-2xl")}
        onPaste={pasteScreenshots}
      >
        <input
          ref={inputRef}
          type="file"
          aria-label="War map screenshots"
          accept="image/png,image/jpeg,image/webp"
          multiple
          hidden
          disabled={busy !== null}
          onChange={event => {
            chooseFiles(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = "";
          }}
        />
        <div className="relative flex shrink-0 items-start justify-between gap-2 px-4 py-3.5 sm:items-center sm:px-6 sm:py-5">
          <DialogHeader className="min-w-0 text-left">
            <div className={cn("flex flex-wrap items-center gap-2", preview && rows.length > 0 && "pr-16 sm:pr-0")}>
              <DialogTitle ref={headingRef} tabIndex={-1} className="text-lg outline-none sm:text-xl">
                {preview ? <>Review <span className="sr-only sm:not-sr-only">enemy </span>defenders</> : "Import enemy defenders"}
              </DialogTitle>
              <span className="rounded-md bg-indigo-400/15 px-2 py-1 text-xs font-semibold text-indigo-200">
                BG {battlegroup}
              </span>
            </div>
            <DialogDescription className="text-xs leading-5 text-slate-400 sm:text-sm">
              {preview ? `${rows.length} of ${standardNodeNumbers.length} nodes detected from ${fileCount}.`
                : "Scan one battlegroup at a time. Review the matches before saving."}
            </DialogDescription>
          </DialogHeader>
          {preview && rows.length > 0 && (
            <div className="absolute right-2 top-2.5 flex shrink-0 gap-1 sm:static">
              <Button type="button" variant="outline" aria-label="View screenshots" title="View screenshots"
                className="size-9 border-slate-700 bg-slate-900 p-0 sm:w-auto sm:px-3" disabled={busy !== null}
                onClick={event => openScreenshot(0, event.currentTarget)}>
                <Images aria-hidden="true" /><span className="sr-only sm:not-sr-only">View screenshots</span>
              </Button>
              <Button type="button" variant="ghost" aria-label="Change screenshots" title="Change screenshots"
                className="size-9 p-0 text-slate-300" disabled={busy !== null} onClick={() => inputRef.current?.click()}>
                <ImageUp aria-hidden="true" /><span className="sr-only">Change screenshots</span>
              </Button>
            </div>
          )}
        </div>
        {error && <p className="mx-4 mb-3 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200 sm:mx-6" role="alert">{error}</p>}
        {!preview || !rows.length ? (
          <div className="min-h-0 overflow-y-auto px-4 pb-5 sm:px-6">
            {preview ? (
              <div role="status" className="mb-5 flex items-start gap-3 rounded-xl border border-amber-400/25 bg-amber-400/[.06] p-4">
                <ScanSearch aria-hidden="true" className="mt-0.5 size-6 shrink-0 text-amber-300" />
                <div>
                  <h3 className="font-semibold text-amber-200">No node numbers detected</h3>
                  <p className="mt-1 text-sm text-slate-300">Check that you can read the number under each defender, then try another screenshot.</p>
                  <button type="button" className="mt-3 flex items-center gap-2 text-sm font-medium text-indigo-200 hover:underline"
                    onClick={event => openScreenshot(0, event.currentTarget)}><Images aria-hidden="true" className="size-4" />View screenshots</button>
                </div>
              </div>
            ) : (
              <div className={cn("mb-5 grid justify-items-center gap-3 rounded-xl border border-dashed px-3 py-6 text-center sm:py-8",
                dragging ? "border-indigo-300 bg-indigo-400/20" : "border-indigo-400/50 bg-indigo-400/[.06]")}
                onDragOver={event => {
                  event.preventDefault();
                  if (!busy && event.dataTransfer.types.includes("Files")) setDragging(true);
                }}
                onDragLeave={event => {
                  if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false);
                }}
                onDrop={event => {
                  event.preventDefault();
                  setDragging(false);
                  chooseFiles(Array.from(event.dataTransfer.files));
                }}
              >
                <div className="grid size-12 place-items-center rounded-2xl bg-indigo-400/15 text-indigo-200">
                  {busy === "scan" ? <Loader2 aria-hidden="true" className="size-6 animate-spin" />
                    : files.length ? <Check aria-hidden="true" className="size-6" /> : <ImagePlus aria-hidden="true" className="size-6" />}
                </div>
                <div>
                  <p className="font-semibold">{files.length ? `${fileCount} added` : "Add war map screenshots"}</p>
                  {busy === "scan" ? (
                    <p className="mt-1 text-sm text-slate-400" role="status">Reading node numbers and comparing portraits…</p>
                  ) : (
                    <p className="mt-1 text-xs text-slate-400">Landscape PNG, JPEG or WebP · Up to {WAR_DEFENSE_SCREENSHOT_LIMIT} images</p>
                  )}
                </div>
                <Button type="button" variant={files.length ? "outline" : "default"}
                  className={files.length ? "border-slate-700 bg-slate-900" : "bg-indigo-600 text-white hover:bg-indigo-500"}
                  disabled={busy !== null} onClick={() => inputRef.current?.click()}>
                  {files.length ? "Change screenshots" : "Choose screenshots"}
                </Button>
                {!busy && <p className="hidden text-xs text-slate-400 sm:block">Drop files here or paste with <kbd className="rounded border border-slate-700 px-1 py-0.5 text-slate-300">Ctrl+V</kbd> / <kbd className="rounded border border-slate-700 px-1 py-0.5 text-slate-300">⌘V</kbd></p>}
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2 sm:gap-6">
              <div className="flex items-start gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-lg border border-sky-300/30 bg-sky-600">
                  <svg aria-hidden="true" width="28" height="28" viewBox="0 0 28 28" fill="white">
                    <path d="M5 6H23L14 22Z" stroke="white" strokeWidth="2" fill="none" />
                    <circle cx="5" cy="6" r="4" /><circle cx="23" cy="6" r="4" /><circle cx="14" cy="22" r="4" />
                  </svg>
                </div>
                <div>
                  <h3 className="text-sm font-semibold">Show node numbers</h3>
                  <p className="mt-1 text-sm leading-5 text-slate-400">Tap the three connected dots at the top right of the in-game map.</p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-lg bg-slate-800">
                  <span className="rounded-full border-2 border-orange-400 bg-black px-1.5 text-xs font-medium text-white">24</span>
                </div>
                <div>
                  <h3 className="text-sm font-semibold">Keep each number in view</h3>
                  <p className="mt-1 text-sm leading-5 text-slate-400">Overlap shots slightly. Keep portraits and numbers clear of game menus.</p>
                </div>
              </div>
            </div>
            {accessMode !== "paid" && (
              <div className="mt-5 flex gap-3 rounded-lg bg-indigo-400/10 p-3 text-sm text-indigo-100">
                <Gift className="mt-0.5 size-4 shrink-0 text-indigo-300" aria-hidden="true" />
                <div>
                  <p className="font-semibold">{accessMode === "trial_available" ? "Your alliance gets one free war." : "This is your alliance’s free war."}</p>
                  <p className="mt-0.5 text-xs leading-5 text-indigo-100/80">{accessMode === "trial_available"
                    ? "The first detected node starts the trial for this war. Scan multiple batches across all three battlegroups."
                    : "Keep scanning across all three battlegroups while the plan is open."}</p>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div ref={listRef} className="min-h-0 scroll-pt-24 overflow-y-auto">
            {missingNodes.length > 0 && (
              <details className="group mx-4 mb-3 rounded-lg bg-slate-900 px-3 py-2.5 text-sm sm:mx-6">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-slate-300 [&::-webkit-details-marker]:hidden">
                  <AlertCircle aria-hidden="true" className="size-4 text-slate-400" />
                  <span>{missingNodes.length} missing {missingNodes.length === 1 ? "node" : "nodes"}</span>
                  {missingNodes.length <= 5 && <span className="font-mono text-slate-100">{missingNodes.join(", ")}</span>}
                  <ChevronDown aria-hidden="true" className="ml-auto size-4 group-open:rotate-180" />
                </summary>
                {missingNodes.length > 5 && <p className="mt-1 break-words pl-6 font-mono text-sm text-slate-100">{missingNodes.join(", ")}</p>}
                <p className="mt-1 pl-6 text-xs text-slate-400">Save this batch and scan the missing nodes separately.</p>
              </details>
            )}
            {preview.unavailablePortraits > 0 && (
              <p className="mb-3 px-4 text-xs text-amber-300 sm:px-6">Some catalog portraits were unavailable. Check every suggestion.</p>
            )}
            <div className="sticky top-0 z-10 grid grid-cols-[1fr_auto] items-center border-y border-slate-800 bg-slate-950 px-3 sm:px-6 [@media(max-height:460px)]:static">
              <div className="col-span-2 flex justify-between gap-1 sm:justify-start sm:gap-6" role="group" aria-label="Filter detected nodes">
                {filters.map(item => (
                  <button key={item.id} type="button" aria-pressed={filter === item.id}
                    className={cn("flex min-h-11 items-center gap-1 border-b-2 text-xs font-medium transition-colors sm:gap-2 sm:text-sm",
                      filter === item.id ? "border-indigo-400 text-indigo-200" : "border-transparent text-slate-400 hover:text-white")}
                    onClick={() => {
                      setFilter(item.id);
                      if (listRef.current) listRef.current.scrollTop = 0;
                    }}>
                    {item.label} <span className={cn("rounded-md px-1.5 py-0.5 text-xs tabular-nums",
                      filter === item.id ? "bg-indigo-400/20" : "bg-slate-800/80")}>{item.count}</span>
                  </button>
                ))}
              </div>
              <div className="flex min-h-10 items-center gap-2 text-xs text-slate-400">
                <span role="status">{filter === "review"
                  ? `${checkedFlags} of ${reviewRows.length} flagged rows checked`
                  : "Only checked rows will be saved"}</span>
                <span className="hidden sm:inline">· Tap a crop to see the screenshot</span>
              </div>
              <Button type="button" size="sm" variant="ghost" className="px-1 text-indigo-200 sm:px-2"
                aria-label={allVisibleSelected ? "Deselect all visible defenders" : "Select all visible defenders"}
                disabled={busy !== null || !selectableRows.length} onClick={toggleVisibleSelection}>
                {allVisibleSelected ? "Deselect all" : "Select all"}
              </Button>
            </div>
            {visibleRows.length ? (
              <table className="w-full table-fixed text-sm">
                <thead className="bg-slate-900/80 text-xs font-medium text-slate-400">
                  <tr>
                    <th scope="col" className="w-16 py-2 text-center font-medium sm:w-24">Source</th>
                    <th scope="col" className="w-12 py-2 text-center font-medium sm:w-20">Node</th>
                    <th scope="col" className="py-2 pl-1.5 text-left font-medium sm:pl-3">Defender</th>
                    <th scope="col" className="w-12 py-2 text-center font-medium sm:w-20">Save</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {visibleRows.map(({ row, edit, currentDefenderId, selected, selectable }) => {
                    const source = (row.screenshot ?? 0) - 1;
                    return (
                      <DefenderReviewRow key={row.node} row={row} node={edit.node} defenderId={edit.defenderId}
                        currentDefenderId={currentDefenderId} champions={champions} destinations={destinations}
                        selected={selected} selectable={selectable} disabled={busy !== null}
                        onView={files[source] ? trigger => openScreenshot(source, trigger) : undefined}
                        onEdit={(node, defenderId, checked) => setEdits(previous => ({
                          ...previous, [row.node]: { node, defenderId, selected: checked },
                        }))} />
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <p className="px-4 py-10 text-center text-sm text-slate-400">
                {filter === "review" ? "No detected nodes are flagged for review." : "Choose defenders to save from the Detected list."}
              </p>
            )}
          </div>
        )}
        <DialogFooter className="shrink-0 flex-row flex-wrap items-center gap-2 border-t border-slate-800 bg-slate-950 px-4 py-3 sm:px-6">
          {replacements > 0 && (
            <p className="mr-auto w-full text-center text-xs text-amber-300 sm:w-auto sm:text-left" role="status">
              {replacements} existing {replacements === 1 ? "defender selected for replacement" : "defenders selected for replacement"}
            </p>
          )}
          <Button type="button" variant="ghost" className="ml-auto sm:ml-0" disabled={busy !== null} onClick={() => changeOpen(false)}>Cancel</Button>
          {preview && !rows.length ? (
            <Button type="button" className="bg-indigo-600 text-white hover:bg-indigo-500" onClick={() => inputRef.current?.click()}>
              <ImageUp aria-hidden="true" />Change screenshots
            </Button>
          ) : (
            <Button
              type="button"
              className="h-10 bg-indigo-600 text-white hover:bg-indigo-500"
              disabled={busy !== null || (preview ? !selections.length : !files.length)}
              onClick={preview ? save : scan}
            >
              {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : preview ? <Check aria-hidden="true" /> : <ScanLine aria-hidden="true" />}
              {busy === "save" ? "Saving…" : busy === "scan" ? "Scanning…" : preview
                ? `Save ${selections.length} defender${selections.length === 1 ? "" : "s"}`
                : accessMode === "trial_available" ? "Scan for free" : "Scan screenshots"}
            </Button>
          )}
        </DialogFooter>
        {preview && (
          <DefenderImportScreenshotViewer files={files} index={screenshotIndex} onIndexChange={setScreenshotIndex}
            onCloseAutoFocus={event => {
              event.preventDefault();
              screenshotTriggerRef.current?.focus();
              screenshotTriggerRef.current = null;
            }} />
        )}
      </DialogContent>
    </Dialog>
  );
}
