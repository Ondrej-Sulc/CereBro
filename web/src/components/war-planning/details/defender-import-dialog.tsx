"use client";

import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ImageUp, Images, Loader2, ScanLine } from "lucide-react";
import { getWarMapNodeNumbers } from "@cerebro/core/domain/war-map";
import { ChampionCombobox, type ChampionComboboxOption } from "@/components/comboboxes/ChampionCombobox";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { getClipboardImages } from "@/lib/clipboard-images";
import { cn } from "@/lib/utils";
import {
  WAR_DEFENSE_SCREENSHOT_LIMIT, WAR_DEFENSE_UPLOAD_BYTES, WAR_DEFENSE_IMAGE_BYTES,
  type WarDefenseImportMode, type WarDefenseImportPreview, type WarDefenseImportRow, type WarDefenseImportSelection,
} from "@/lib/war-defense-import";
import { DefenderImportScreenshotViewer } from "./defender-import-screenshot-viewer";

type Props = {
  warId: string;
  battlegroup: number;
  accessMode: WarDefenseImportMode;
  champions: ChampionComboboxOption[];
  onSaved: () => void;
};
type Edit = { defenderId: number | null; selected: boolean };
type Filter = "review" | "all" | "selected";
const standardNodeNumbers = getWarMapNodeNumbers("STANDARD");

function canSelect(row: WarDefenseImportRow, defenderId: number | null): defenderId is number {
  return !row.ambiguousFight && defenderId !== null && defenderId !== row.currentDefenderId;
}

function reviewReason(row: WarDefenseImportRow, defenderId: number | null) {
  if (row.ambiguousFight) return "multiple";
  if (defenderId === null) return "missing";
  if (defenderId === row.currentDefenderId) return null;
  if (row.currentDefenderId !== null) return "replacement";
  return row.review ? "match" : null;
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
        defenderId: row.suggestedDefenderId,
        selected: canSelect(row, row.suggestedDefenderId) && !row.review && row.currentDefenderId === null,
      }])));
      setFilter(result.rows.some(row => reviewReason(row, row.suggestedDefenderId) !== null) ? "review" : "all");
      setPreview(result);
      if (accessMode === "trial_available" && result.rows.length) router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "The screenshots could not be scanned.");
    } finally {
      setBusy(null);
    }
  }

  function selectDefender(row: WarDefenseImportRow, value: string) {
    const defenderId = value ? Number(value) : null;
    setEdits(previous => ({
      ...previous,
      [row.node]: { defenderId, selected: canSelect(row, defenderId) },
    }));
  }

  const rows = preview?.rows ?? [];
  const detectedNodes = new Set(rows.map(row => row.node));
  const missingNodes = preview ? standardNodeNumbers.filter(node => !detectedNodes.has(node)) : [];
  const reviewRows = rows.filter(row => reviewReason(row, edits[row.node].defenderId) !== null);
  const selections = rows.flatMap((row): WarDefenseImportSelection[] => {
    const edit = edits[row.node];
    if (!edit.selected || !canSelect(row, edit.defenderId)) return [];
    return [{ node: row.node, defenderId: edit.defenderId, expectedDefenderId: row.currentDefenderId }];
  });
  const selectedNodes = new Set(selections.map(row => row.node));
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "review", label: "Flagged", count: reviewRows.length },
    { id: "all", label: "Detected", count: rows.length },
    { id: "selected", label: "Selected", count: selections.length },
  ];
  const visibleRows = filter === "review" ? reviewRows : filter === "selected" ? rows.filter(row => selectedNodes.has(row.node)) : rows;
  const selectableRows = visibleRows.filter(row => canSelect(row, edits[row.node].defenderId));
  const allVisibleSelected = selectableRows.length > 0 && selectableRows.every(row => selectedNodes.has(row.node));
  const replacements = selections.filter(row => row.expectedDefenderId !== null).length;
  const fileCount = `${files.length} screenshot${files.length === 1 ? "" : "s"}`;

  function openScreenshot(index: number, trigger: HTMLButtonElement) {
    screenshotTriggerRef.current = trigger;
    setScreenshotIndex(index);
  }

  function toggleVisibleSelection() {
    setEdits(current => {
      const next = { ...current };
      for (const row of selectableRows) {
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
        className="flex max-h-[90dvh] w-[calc(100%-1rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-xl border-slate-700 bg-slate-950 p-0 text-slate-100"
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
        <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 px-4 pb-4 pt-5 sm:px-6">
          <DialogHeader className="min-w-0 text-left">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <DialogTitle ref={headingRef} tabIndex={-1} className="text-xl outline-none">
                {preview ? "Review enemy defenders" : "Import enemy defenders"}
              </DialogTitle>
              <span className="rounded-md border border-indigo-400/30 bg-indigo-400/10 px-2 py-0.5 text-xs font-semibold text-indigo-200">
                BG {battlegroup}
              </span>
            </div>
            <DialogDescription className="text-slate-400">
              {preview ? `${rows.length} of ${standardNodeNumbers.length} nodes detected from ${fileCount}.`
                : "Use overlapping war map screenshots from this battlegroup."}
            </DialogDescription>
          </DialogHeader>
          {preview && (
            <div className="flex flex-wrap gap-1">
              <Button type="button" variant="outline" size="sm" className="border-slate-700" disabled={busy !== null} onClick={event => openScreenshot(0, event.currentTarget)}>
                <Images aria-hidden="true" /> View screenshots
              </Button>
              <Button type="button" variant="ghost" size="sm" className="text-slate-300" disabled={busy !== null} onClick={() => inputRef.current?.click()}>
                <ImageUp aria-hidden="true" /> Change screenshots
              </Button>
            </div>
          )}
        </div>
        {!preview && accessMode !== "paid" && (
          <p className="mx-4 mb-3 rounded-md border border-indigo-400/25 bg-indigo-400/10 px-3 py-2 text-sm text-indigo-100 sm:mx-6">
            {accessMode === "trial_available"
              ? "Your alliance gets one free war. Once a scan detects a node, this war becomes your free war. You can scan multiple batches across all three battlegroups."
              : "This is your alliance’s free war. You can keep importing screenshots across all three battlegroups while the plan is open."}
          </p>
        )}
        {error && <p className="mx-4 mb-3 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200 sm:mx-6" role="alert">{error}</p>}
        {!preview ? (
          <div className="min-h-0 overflow-y-auto px-4 pb-4 sm:px-6">
            <div
              className={cn(
                "grid justify-items-center gap-3 rounded-lg border border-dashed px-4 py-8 text-center transition-colors sm:py-12",
                dragging ? "border-indigo-400 bg-indigo-400/15" : "border-slate-600 bg-slate-900/60",
              )}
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
              <div className="grid size-11 place-items-center rounded-lg border border-indigo-400/25 bg-indigo-400/10 text-indigo-200">
                {busy === "scan" ? <Loader2 aria-hidden="true" className="size-5 animate-spin" /> : <Images aria-hidden="true" className="size-5" />}
              </div>
              <div>
                <p className="font-semibold">{files.length ? `${fileCount} added` : "Drop or paste war map screenshots here"}</p>
                {busy === "scan" ? (
                  <p className="mt-1 text-sm text-slate-400" role="status">Reading node numbers and comparing portraits…</p>
                ) : (
                  <>
                    <p className="mt-1 text-sm text-slate-300">Paste with <kbd>Ctrl+V</kbd> or <kbd>⌘V</kbd></p>
                    <p className="mt-1 text-xs text-slate-400">PNG, JPEG or WebP · Up to {WAR_DEFENSE_SCREENSHOT_LIMIT} screenshots</p>
                  </>
                )}
              </div>
              <Button type="button" variant="outline" className="border-slate-700 bg-slate-950" disabled={busy !== null} onClick={() => inputRef.current?.click()}>
                {files.length ? "Change screenshots" : "Choose screenshots"}
              </Button>
            </div>
          </div>
        ) : (
          <>
            {missingNodes.length > 0 && (
              <details
                open={missingNodes.length <= 12}
                className="mx-4 mb-3 shrink-0 rounded-lg border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-sm sm:mx-6"
              >
                <summary className="cursor-pointer font-semibold text-amber-200">
                  {missingNodes.length} missing {missingNodes.length === 1 ? "node" : "nodes"}
                </summary>
                <p className="mt-1 font-mono tabular-nums text-slate-100">{missingNodes.join(", ")}</p>
                {rows.length > 0 && (
                  <p className="mt-1 text-xs text-slate-300">You can save this batch and scan the missing nodes separately.</p>
                )}
              </details>
            )}
            <div className="shrink-0 space-y-2 border-y border-slate-800 bg-slate-900/60 px-3 py-2 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <div className="flex flex-wrap gap-1" role="group" aria-label="Filter detected nodes">
                  {filters.map(item => (
                    <Button
                      key={item.id}
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-pressed={filter === item.id}
                      className={cn("gap-1.5 px-2 text-slate-300 sm:px-3", filter === item.id && "bg-indigo-400/15 text-indigo-100")}
                      onClick={() => {
                        setFilter(item.id);
                        if (listRef.current) listRef.current.scrollTop = 0;
                      }}
                    >
                      {item.label} <span className="rounded bg-slate-950/60 px-1.5 font-mono tabular-nums">{item.count}</span>
                    </Button>
                  ))}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="ml-auto px-2 text-indigo-200"
                  aria-label={allVisibleSelected ? "Deselect all visible defenders" : "Select all visible defenders"}
                  disabled={busy !== null || !selectableRows.length}
                  onClick={toggleVisibleSelection}
                >
                  {allVisibleSelected ? "Deselect all" : "Select all"}
                </Button>
              </div>
              {preview.unavailablePortraits > 0 && (
                <p className="px-2 text-xs text-amber-300">Some catalog portraits were unavailable. Check every suggestion.</p>
              )}
            </div>
            <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto">
              {visibleRows.length ? (
                <table className="w-full table-fixed text-sm">
                  <thead className="sticky top-0 z-10 bg-slate-950 text-xs font-medium text-slate-400">
                    <tr className="shadow-[0_1px_0_0_rgb(30_41_59)]">
                      <th scope="col" className="w-12 py-2 text-center sm:w-16">Node</th>
                      <th scope="col" className="w-14 py-2 text-center sm:w-28">Crops</th>
                      <th scope="col" className="py-2 pl-2 text-left sm:pl-3">Defender</th>
                      <th scope="col" className="w-12 py-2 text-center sm:w-16">Save</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80">
                    {visibleRows.map(row => {
                      const edit = edits[row.node];
                      const reason = reviewReason(row, edit.defenderId);
                      const alreadySaved = edit.defenderId !== null && edit.defenderId === row.currentDefenderId;
                      const current = champions.find(champion => champion.id === row.currentDefenderId)?.name ?? "saved defender";
                      const checked = selectedNodes.has(row.node);
                      const sourceIndex = (row.screenshot ?? 0) - 1;
                      const crops = <>
                        {row.evidence && (
                          <Image src={row.evidence} alt={`Screenshot portrait on node ${row.node}`} width={44} height={44} unoptimized
                            className="ph-no-capture size-9 rounded-md border border-slate-700 bg-slate-900 object-cover sm:size-11" />
                        )}
                        {row.badgeEvidence && (
                          <Image src={row.badgeEvidence} alt={`Node badge read as ${row.node}`} width={44} height={27} unoptimized
                            className="ph-no-capture h-auto w-9 rounded border border-slate-700 bg-slate-900 sm:w-11" />
                        )}
                      </>;
                      const status = reason === "multiple" ? "Multiple fights · edit on map"
                        : alreadySaved ? "Already on plan"
                          : reason === "replacement" ? `${row.nodeNeedsReview ? "Check node number · " : ""}Replaces ${current}`
                            : reason === "missing" ? (row.currentDefenderId !== null ? `Current defender · ${current}` : "Choose a defender to save")
                              : reason === "match" ? (row.nodeNeedsReview ? "Check node number" : "Check defender match") : null;
                      return (
                        <tr key={row.node} className={cn("focus-within:bg-slate-900/80", reason && !checked && "bg-amber-400/[0.035]")}>
                          <th scope="row" className="py-2 text-center font-mono font-semibold tabular-nums text-slate-200">{row.node}</th>
                          <td className="py-1.5">
                            {files[sourceIndex] ? (
                              <button type="button" aria-label={`View source screenshot for node ${row.node}`}
                                title={`View screenshot ${row.screenshot}`} disabled={busy !== null}
                                onClick={event => openScreenshot(sourceIndex, event.currentTarget)}
                                className="mx-auto flex min-h-11 cursor-zoom-in flex-col items-center justify-center gap-1 rounded-md p-1 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-indigo-400 sm:flex-row">
                                {crops}
                                {!row.evidence && !row.badgeEvidence && <Images aria-hidden="true" className="size-4 text-slate-400" />}
                              </button>
                            ) : row.evidence || row.badgeEvidence ? (
                              <div className="flex flex-col items-center justify-center gap-1 sm:flex-row">{crops}</div>
                            ) : <span className="block text-center text-slate-500" aria-label="Crops unavailable">—</span>}
                          </td>
                          <td className="py-2 pl-2 sm:pl-3">
                            <Label htmlFor={`war-defender-${row.node}`} className="sr-only">Defender on node {row.node}</Label>
                            <ChampionCombobox
                              id={`war-defender-${row.node}`}
                              champions={champions}
                              value={edit.defenderId?.toString() ?? ""}
                              onSelect={value => selectDefender(row, value)}
                              disabled={busy !== null || row.ambiguousFight}
                              placeholder="Choose defender"
                              className="min-h-10 rounded-md border-slate-700 bg-slate-900/70 py-0.5 pl-1 [&>div:first-child>span]:text-slate-100"
                            />
                            {status && <p className={cn("mt-1 text-xs", reason && !checked ? "text-amber-300" : "text-slate-400")}>{status}</p>}
                          </td>
                          <td className="py-2 text-center">
                            <Checkbox
                              className="mx-auto size-6 border-slate-500 data-[state=checked]:border-indigo-400 data-[state=checked]:bg-indigo-400 data-[state=checked]:text-slate-950"
                              aria-label={`Save defender on node ${row.node}`}
                              checked={checked}
                              disabled={busy !== null || !canSelect(row, edit.defenderId)}
                              onCheckedChange={selected => setEdits(previous => ({
                                ...previous, [row.node]: { ...previous[row.node], selected: selected === true },
                              }))}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <p className="px-4 py-10 text-center text-sm text-slate-400">
                  {!rows.length ? "No numbered defender badges found. Try a closer view of the war map."
                    : filter === "review" ? "No detected nodes are flagged for review." : "Choose defenders to save from the Detected list."}
                </p>
              )}
            </div>
          </>
        )}
        <DialogFooter className="shrink-0 flex-row flex-wrap items-center gap-2 border-t border-slate-800 bg-slate-950 px-4 py-3 sm:px-6">
          {replacements > 0 && (
            <p className="mr-auto text-xs text-amber-300" role="status">
              {replacements} existing {replacements === 1 ? "defender selected for replacement" : "defenders selected for replacement"}
            </p>
          )}
          <Button type="button" variant="ghost" className="ml-auto sm:ml-0" disabled={busy !== null} onClick={() => changeOpen(false)}>Cancel</Button>
          <Button
            type="button"
            className="bg-indigo-600 text-white hover:bg-indigo-500"
            disabled={busy !== null || (preview ? !selections.length : !files.length)}
            onClick={preview ? save : scan}
          >
            {busy ? <Loader2 aria-hidden="true" className="animate-spin" /> : !preview && <ScanLine aria-hidden="true" />}
            {busy === "save" ? "Saving…" : busy === "scan" ? "Scanning…" : preview
              ? `Save ${selections.length} defender${selections.length === 1 ? "" : "s"}`
              : accessMode === "trial_available" ? "Scan for free" : "Scan screenshots"}
          </Button>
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
