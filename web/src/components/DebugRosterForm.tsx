"use client";

import { ScreenshotScanner } from "@/components/screenshot-scanner";

import { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Upload, X, Bug, Clipboard, Maximize2, ShieldCheck, Zap, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import Image from "next/image";
import axios from "axios";
import { useRouter } from "next/navigation";
import { Dialog, DialogClose, DialogContent, DialogTrigger, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import type { GridCell } from "@cerebro/core/services/roster/types";
import { TransformWrapper, TransformComponent, useControls } from "react-zoom-pan-pinch";
import { SharedRosterDiagnostics } from "./roster-diagnostics";
import type { DiagnosticSummary } from "@/lib/roster-diagnostics";

const ZoomControls = () => {
  const { zoomIn, zoomOut, resetTransform } = useControls();
  return (
    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-black/50 backdrop-blur-sm p-1.5 rounded-full z-[100] pointer-events-auto">
      <button
        type="button"
        onClick={() => zoomOut()}
        className="p-3.5 hover:bg-white/20 rounded-full text-white/80 hover:text-white transition-colors"
        title="Zoom Out"
        aria-label="Zoom Out"
      >
        <ZoomOut className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => resetTransform()}
        className="p-3.5 hover:bg-white/20 rounded-full text-white/80 hover:text-white transition-colors"
        title="Reset Zoom"
        aria-label="Reset Zoom"
      >
        <RotateCcw className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => zoomIn()}
        className="p-3.5 hover:bg-white/20 rounded-full text-white/80 hover:text-white transition-colors"
        title="Zoom In"
        aria-label="Zoom In"
      >
        <ZoomIn className="w-4 h-4" />
      </button>
    </div>
  );
};

type QueueItem = { key: string; file: File } | { key: string; copy: DiagnosticSummary };

function LocalThumbnail({ file }: { file: File }) {
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file);
    if (img.current) img.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  // eslint-disable-next-line @next/next/no-img-element
  return <img ref={img} alt={file.name} className="h-full w-full object-contain" />;
}

interface DebugRosterApiItem {
  fileName: string;
  debug?: string;
  success: boolean;
  error?: string;
  grid?: GridCell[];
}

export function DebugRosterForm({ shared = [] }: { shared?: DiagnosticSummary[] }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<DebugRosterApiItem[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [adding, setAdding] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const queuedIds = new Set(queue.flatMap(item => "copy" in item ? [item.copy.id] : []));

  const enqueue = useCallback((items: QueueItem[]) => {
    setStatusMessage("");
    setQueue(prev => {
      const unique = new Map(prev.map(item => [item.key, item]));
      for (const item of items) if (!unique.has(item.key)) unique.set(item.key, item);
      return [...unique.values()];
    });
  }, []);

  const addFiles = useCallback(async (newFiles: File[]) => {
    if (loading || adding) return;
    if (newFiles.some(file => !file.type.startsWith("image/"))) {
      setStatusMessage("Choose image files only.");
      return;
    }
    setAdding(true);
    try {
      // The same image can have different names across paste, drop and upload.
      const items = await Promise.all(newFiles.map(async file => {
        const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
        return { key: "file:" + Array.from(new Uint8Array(hash)).join("."), file };
      }));
      enqueue(items);
    } catch {
      setStatusMessage("Could not read the selected images. Please try again.");
    } finally { setAdding(false); }
  }, [loading, adding, enqueue]);

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      // Ignore if user is typing in an input or textarea (except our file input)
      const target = e.target as HTMLElement;
      if ((target.tagName === "INPUT" && (target as HTMLInputElement).type !== "file") || target.tagName === "TEXTAREA") {
        return;
      }

      const items = e.clipboardData?.items;
      if (!items) return;

      const pastedFiles: File[] = [];
      let foundImage = false;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf("image") !== -1) {
          const file = items[i].getAsFile();
          if (file) {
            foundImage = true;
            // Give it a name since clipboard files often lack them
            const namedFile = new File([file], `pasted-image-${Date.now()}-${i}.png`, { type: file.type });
            pastedFiles.push(namedFile);
          }
        }
      }

      if (foundImage) {
        e.preventDefault();
        addFiles(pastedFiles);
      }
    };

    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [addFiles]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(Array.from(e.target.files));
      e.target.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || adding || queue.length === 0) return;

    setLoading(true);
    setResults([]);
    setStatusMessage("Processing...");

    const formData = new FormData();
    for (const item of queue) {
      if ("copy" in item) formData.append("diagnosticIds", item.copy.id);
      else formData.append("images", item.file);
    }

    try {
      const response = await axios.post<{ results: DebugRosterApiItem[] }>("/api/admin/debug-roster", formData);
      setResults(response.data.results);
      setQueue([]);
      if (queuedIds.size) router.refresh();
      setStatusMessage(`Processed ${response.data.results.filter(result => result.success).length} of ${queue.length} screenshots.`);
    } catch (err: unknown) {
      if (axios.isAxiosError<{ error: string }>(err)) {
        setStatusMessage("Error: " + (err.response?.data?.error || err.message));
      } else {
        setStatusMessage("Error: " + (err instanceof Error ? err.message : String(err)));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ph-no-capture space-y-5">
      {!loading && <SharedRosterDiagnostics copies={shared} queuedIds={queuedIds}
        onQueue={copy => enqueue([{ key: copy.id, copy }])} />}
      <Card className="border-slate-800 bg-slate-900/50">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Bug className="w-6 h-6 text-yellow-500" />
            Screenshot queue ({queue.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="space-y-4">

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <label
                  onDragOver={event => event.preventDefault()}
                  onDrop={event => { event.preventDefault(); addFiles(Array.from(event.dataTransfer.files)); }}
                  className="col-span-2 md:col-span-2 flex flex-col items-center justify-center w-full h-36 focus-within:ring-2 focus-within:ring-cyan-300 border-2 border-slate-700 border-dashed rounded-lg cursor-pointer bg-slate-950/30 hover:bg-slate-900/50 hover:border-cyan-400/50 transition-all group"
                >
                  <div className="flex flex-col items-center justify-center pt-5 pb-6 text-center px-4">
                    <Upload className="w-10 h-10 mb-3 text-slate-500 group-hover:text-cyan-300 transition-colors" />
                    <p className="mb-2 text-sm text-slate-400">
                      <span className="font-semibold text-cyan-300">Choose or drop images</span> or <span className="text-cyan-300/80">Paste from clipboard</span>
                    </p>
                    <div className="flex items-center gap-1.5 mt-2 text-xs text-slate-500">
                      <Clipboard className="w-3 h-3" />
                      <span>Ctrl+V supported</span>
                    </div>
                  </div>
                  <Input
                    type="file"
                    className="sr-only"
                    disabled={loading || adding}
                    multiple
                    accept="image/*"
                    onChange={handleFileChange}
                  />
                </label>

                <AnimatePresence>
                  {queue.map(item => (
                    <motion.div
                      key={item.key}
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.5 }}
                      className="relative aspect-video rounded-lg overflow-hidden border border-slate-700 bg-slate-950/60 group"
                    >
                      {"copy" in item ? (
                        <div className="flex h-full flex-col justify-center gap-1 px-2 pr-9 text-xs text-slate-200 sm:px-4">
                          <ShieldCheck className="h-5 w-5 text-sky-300" aria-hidden />
                          Shared image {item.copy.imageIndex + 1}
                        </div>
                      ) : <LocalThumbnail file={item.file} />}
                      <button
                        type="button"
                        aria-label={"copy" in item ? `Remove shared image ${item.copy.imageIndex + 1}` : `Remove ${item.file.name}`}
                        disabled={loading} onClick={() => setQueue(prev => prev.filter(row => row.key !== item.key))}
                        className="absolute top-0 right-0 p-3 bg-black/60 hover:bg-red-500/80 rounded-full text-white"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              {queue.length > 0 && <Button variant="outline" type="button" disabled={loading} onClick={() => { setQueue([]); setStatusMessage(""); }}>Clear queue</Button>}
              <Button type="submit" disabled={loading || adding || queue.length === 0}>
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Processing...
                  </>
                ) : (
                  "Process & Debug"
                )}
              </Button>
            </div>
          </form>

          {loading && <ScreenshotScanner kind="roster" source={queue.find(item => "file" in item)?.file} />}
          {statusMessage && (
            <p role="status" className="text-center text-slate-400 mt-4">{statusMessage}</p>
          )}
        </CardContent>
      </Card>

      {results.length > 0 && (
        <div className="space-y-8">
          {results.map((res, i) => (
            <Card key={i} className="border-slate-800 bg-slate-900/50 overflow-hidden">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 p-4 sm:p-6">
                <div className="min-w-0">
                  <CardTitle>Result {i + 1}</CardTitle>
                  <p className="text-xs text-muted-foreground mt-1 break-all">{res.fileName}</p>
                </div>
                {res.success && (
                  <Badge variant="outline" className="shrink-0 bg-green-500/10 text-green-400 border-green-500/20">
                    {res.grid?.length || 0} Champions Detected
                  </Badge>
                )}
              </CardHeader>
              <CardContent className="space-y-3 px-4 pb-4 sm:px-6 sm:pb-6">
                {res.success && res.debug && <Dialog>
                  <DialogTrigger asChild>
                    <button type="button" aria-label="Expand debug image" className="relative block w-full bg-slate-950 rounded-lg overflow-hidden border border-slate-800 group cursor-zoom-in">
                      <Image
                        src={`data:image/jpeg;base64,${res.debug}`}
                        alt={`Debug Output ${i}`}
                        width={0}
                        height={0}
                        unoptimized
                        className="w-full h-auto max-h-[600px] object-contain"
                      />
                      <div className="absolute right-2 bottom-2 pointer-events-none">
                        <div className="bg-black/70 p-2 rounded-full text-white">
                          <Maximize2 className="w-6 h-6" />
                        </div>
                      </div>
                    </button>
                  </DialogTrigger>
                  <DialogContent className="ph-no-capture max-w-[95vw] w-[1400px] max-h-[95dvh] h-[900px] overflow-hidden p-0 bg-slate-950 border-slate-800 flex items-center justify-center">
                    <DialogClose aria-label="Close debug image" className="absolute right-3 top-3 z-[110] rounded-full border border-white/30 bg-slate-950/90 p-3 text-white hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-sky-300">
                      <X className="h-5 w-5" />
                    </DialogClose>
                    <DialogTitle className="sr-only">Debug Image Full View</DialogTitle>
                    <DialogDescription className="sr-only">
                      Expanded view of the OCR debug output for {res.fileName}
                    </DialogDescription>
                    <div className="relative w-full h-full">
                      <TransformWrapper
                        initialScale={1}
                        minScale={0.1}
                        maxScale={4}
                        centerOnInit
                        wheel={{ step: 0.1 }}
                      >
                        {() => (
                          <>
                            <ZoomControls />
                            <TransformComponent
                              wrapperClass="!w-full !h-full flex items-center justify-center bg-slate-950"
                              contentStyle={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}
                            >
                              <Image fill unoptimized
                                src={`data:image/jpeg;base64,${res.debug}`}
                                alt={`Debug Full Output ${i}`}
                                className="max-w-full max-h-[85vh] object-contain"
                              />
                            </TransformComponent>
                          </>
                        )}
                      </TransformWrapper>
                    </div>
                  </DialogContent>
                </Dialog>}

                {res.grid && res.grid.length > 0 && (
                  <ul className="grid gap-x-4 sm:grid-cols-2 xl:grid-cols-3">
                    {res.grid.map((cell, idx) => (
                      <li key={idx} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-800 py-3 text-sm">
                        <span className="min-w-0 flex-[1_1_8rem] font-medium text-slate-100 [overflow-wrap:anywhere]">
                          {cell.championName || "Unknown champion"}
                          {cell.isAscended && <Zap aria-label="Ascended" className="ml-1 inline h-3.5 w-3.5 fill-yellow-400 text-yellow-400" />}
                        </span>
                        <span className="ml-auto flex items-center gap-2 text-xs font-semibold tabular-nums">
                          {cell.stars != null && <span className="text-amber-300">{cell.stars}★</span>}
                          {cell.rank != null && <span className="text-sky-300">R{cell.rank}</span>}
                          {cell.powerRating != null && <span className="min-w-12 text-right text-emerald-300">{cell.powerRating.toLocaleString()}</span>}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {res.error && (
                  <div className="bg-red-500/10 border border-red-500/20 text-red-500 p-4 rounded-lg flex items-center gap-3">
                    <X className="w-5 h-5" />
                    <p className="text-sm font-medium">{res.error}</p>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

