"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Upload, X, Bug, Clipboard, Maximize2, Hash, Award, Star, Zap, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import Image from "next/image";
import axios from "axios";
import { Dialog, DialogContent, DialogTrigger, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import type { GridCell } from "@cerebro/core/services/roster/types";
import { UpdatedChampionItem, ChampionData } from "./UpdatedChampionItem";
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
        className="p-1.5 hover:bg-white/20 rounded-full text-white/80 hover:text-white transition-colors"
        title="Zoom Out"
        aria-label="Zoom Out"
      >
        <ZoomOut className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => resetTransform()}
        className="p-1.5 hover:bg-white/20 rounded-full text-white/80 hover:text-white transition-colors"
        title="Reset Zoom"
        aria-label="Reset Zoom"
      >
        <RotateCcw className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => zoomIn()}
        className="p-1.5 hover:bg-white/20 rounded-full text-white/80 hover:text-white transition-colors"
        title="Zoom In"
        aria-label="Zoom In"
      >
        <ZoomIn className="w-4 h-4" />
      </button>
    </div>
  );
};

interface DebugGridCell extends GridCell {
  champion?: ChampionData;
  championName?: string;
  stars?: number;
  rank?: number;
  powerRating?: number;
  isAscended?: boolean;
  sigLevel?: number;
}

interface DebugRosterApiItem {
  fileName: string;
  debug: string;
  success: boolean;
  error?: string;
  grid?: DebugGridCell[];
}

export function DebugRosterForm({ shared = [] }: { shared?: DiagnosticSummary[] }) {
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<DebugRosterApiItem[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [statusMessage, setStatusMessage] = useState("");

  const activeUrls = useRef(new Set<string>());
  useEffect(() => {
    const urls = activeUrls.current;
    return () => urls.forEach(url => URL.revokeObjectURL(url));
  }, []);

  const clearFiles = () => {
    activeUrls.current.forEach(url => URL.revokeObjectURL(url));
    activeUrls.current.clear();
    setFiles([]);
    setPreviews([]);
  };

  const addFiles = useCallback((newFiles: File[]) => {
    if (loading) return;
    if (newFiles.some(file => !file.type.startsWith("image/"))) {
      setStatusMessage("Choose image files only.");
      return;
    }
    setStatusMessage("");
    setFiles(prev => [...prev, ...newFiles]);
    const newPreviews = newFiles.map(file => URL.createObjectURL(file));
    newPreviews.forEach(url => activeUrls.current.add(url));
    setPreviews(prev => [...prev, ...newPreviews]);
  }, [loading]);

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

  const removeFile = (index: number) => {
    setFiles(prev => prev.filter((_, i) => i !== index));
    URL.revokeObjectURL(previews[index]);
    activeUrls.current.delete(previews[index]);
    setPreviews(prev => prev.filter((_, i) => i !== index));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFiles(Array.from(e.target.files));
      e.target.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (files.length === 0) return;

    setLoading(true);
    setResults([]);
    setStatusMessage("Processing...");

    const formData = new FormData();
    files.forEach(file => {
      formData.append("images", file);
    });

    try {
      const response = await axios.post<{ results: DebugRosterApiItem[] }>("/api/admin/debug-roster", formData);
      setResults(response.data.results);
      clearFiles();
      setStatusMessage(`Processed ${response.data.results.filter(result => result.success).length} of ${files.length} screenshots.`);
    } catch (err: unknown) {
      console.error("Failed to process debug roster:", err);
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
      {!loading && <SharedRosterDiagnostics copies={shared} onLoad={file => addFiles([file])} />}
      <Card className="border-slate-800 bg-slate-900/50">
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Bug className="w-6 h-6 text-yellow-500" />
            Screenshot queue ({files.length})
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
                    disabled={loading}
                    multiple
                    accept="image/*"
                    onChange={handleFileChange}
                  />
                </label>

                <AnimatePresence>
                  {previews.map((src, index) => (
                    <motion.div
                      key={src}
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.5 }}
                      className="relative aspect-video rounded-lg overflow-hidden border border-slate-700 group"
                    >
                      <Image src={src} alt={`Preview ${index}`} fill className="object-cover" />
                      <button
                        type="button"
                        aria-label={`Remove ${files[index]?.name}`} disabled={loading} onClick={() => removeFile(index)}
                        className="absolute top-1 right-1 p-1 bg-black/60 hover:bg-red-500/80 rounded-full text-white opacity-90 hover:opacity-100 transition-all"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              {files.length > 0 && <Button variant="outline" type="button" disabled={loading} onClick={clearFiles}>Clear queue</Button>}
              <Button type="submit" disabled={loading || files.length === 0}>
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

          {statusMessage && (
            <p role="status" className="text-center text-slate-400 mt-4">{statusMessage}</p>
          )}
        </CardContent>
      </Card>

      {results.length > 0 && (
        <div className="space-y-8">
          {results.map((res, i) => (
            <Card key={i} className="border-slate-800 bg-slate-900/50 overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Result {i + 1}</CardTitle>
                  <p className="text-xs text-muted-foreground font-mono mt-1">{res.fileName}</p>
                </div>
                {res.success && (
                  <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20">
                    {res.grid?.length || 0} Champions Detected
                  </Badge>
                )}
              </CardHeader>
              <CardContent className="space-y-6">
                <Dialog>
                  <DialogTrigger asChild>
                    <div className="relative w-full h-[600px] bg-slate-950 rounded-lg overflow-hidden border border-slate-800 group cursor-zoom-in">
                      <Image
                        src={`data:image/jpeg;base64,${res.debug}`}
                        alt={`Debug Output ${i}`}
                        fill
                        className="object-contain transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-all flex items-center justify-center">
                        <div className="bg-black/60 p-3 rounded-full text-white opacity-90 hover:opacity-100 transform translate-y-4 group-hover:translate-y-0 transition-all">
                          <Maximize2 className="w-6 h-6" />
                        </div>
                      </div>
                    </div>
                  </DialogTrigger>
                  <DialogContent className="max-w-[95vw] w-[1400px] max-h-[95vh] h-[900px] p-0 bg-slate-950 border-slate-800 flex items-center justify-center">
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
                </Dialog>

                {res.grid && res.grid.length > 0 && (
                  <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 gap-2 sm:gap-4">
                    {res.grid.map((cell, idx) => {
                      if (cell.champion) {
                        return (
                          <UpdatedChampionItem
                            key={idx}
                            item={{
                              ...cell,
                              stars: cell.stars || 0,
                              rank: cell.rank || 0,
                              isAwakened: typeof cell.sigLevel === 'number',
                              sigLevel: cell.sigLevel,
                              champion: cell.champion
                            }}
                          />
                        );
                      }

                      return (
                        <div key={idx} className="bg-slate-950/50 border border-slate-800 rounded-lg p-3 flex flex-col gap-2 hover:border-cyan-400/30 transition-colors">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-100 truncate flex-1">{cell.championName || "Unknown Champion"}</span>
                            {cell.isAscended && <Zap className="w-3.5 h-3.5 text-yellow-500 fill-yellow-500" />}
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {cell.stars && (
                              <div className="flex items-center gap-1 bg-yellow-500/10 text-yellow-500 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border border-cyan-400/20">
                                <Star className="w-2.5 h-2.5 fill-yellow-500" />
                                {cell.stars}★
                              </div>
                            )}
                            {cell.rank && (
                              <div className="flex items-center gap-1 bg-blue-500/10 text-blue-500 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border border-blue-500/20">
                                <Award className="w-2.5 h-2.5" />
                                R{cell.rank}
                              </div>
                            )}
                            {cell.powerRating && (
                              <div className="flex items-center gap-1 bg-green-500/10 text-green-500 px-1.5 py-0.5 rounded text-[10px] font-bold uppercase border border-green-500/20">
                                <Hash className="w-2.5 h-2.5" />
                                {cell.powerRating.toLocaleString()}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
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

