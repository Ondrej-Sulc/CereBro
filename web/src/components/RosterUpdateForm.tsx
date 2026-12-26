"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import * as Dialog from "@radix-ui/react-dialog";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { ChevronDown, ImagePlus, Images, Infinity as InfinityIcon, Languages, LayoutGrid, ScanLine, Swords, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { ScreenshotScanner } from "./screenshot-scanner";
import Image from "next/image";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import axios from "axios";
import Link from "next/link";
import { RosterScreenshotLimit, trackRosterUpload, unlimitedUploadOptions } from "./roster-screenshot-limit";
import { reportClientError } from "@/lib/observability/client";
import { getRosterUpdateErrorState } from "@/lib/roster-update-errors";
import {
    ROSTER_IMAGE_FORMAT, ROSTER_IMAGE_UNREADABLE, rosterImageContrastIssue, rosterImageSizeIssue,
} from "@/lib/roster-image-quality";
import { normalizeRosterAscensionState } from "@cerebro/core/domain/roster-ascension-state";
import { RosterAscensionControl } from "@/components/roster-ascension-control";
import { RosterImportResult, type ImportResult } from "./roster-import-result";
import type { RosterUploadReview, RosterApiItem } from "@/lib/roster-review";
import type { DiagnosticOffer } from "@/lib/roster-diagnostics";
import { ShareRosterDiagnostic } from "./roster-diagnostics";
import { LocalDate } from "./LocalDate";

export interface RosterScreenshotQuotaSummary {
    limit: number;
    used: number;
    remaining: number;
    resetAt: string;
    supportUrl: string;
    checkoutPreviewOnly?: boolean;
    subscriptionCheckoutAvailable?: boolean;
    unlimitedReason?: "personal_supporter" | "personal_grace" | "alliance_unlocked";
    graceExpiresAt?: string;
}

function unlimitedUploadMessage({ unlimitedReason, graceExpiresAt }: RosterScreenshotQuotaSummary) {
    switch (unlimitedReason) {
        case "personal_supporter":
            return "Your active personal subscription includes unlimited roster screenshots.";
        case "alliance_unlocked":
            return "Your alliance reached €25 in support over the last 30 days, unlocking unlimited roster screenshots for all members.";
        case "personal_grace": {
            // The deadline is the first instant outside the grace period, at midnight in Prague.
            const through = graceExpiresAt && new Date(Date.parse(graceExpiresAt) - 1)
                .toLocaleDateString("en-US", { dateStyle: "long", timeZone: "Europe/Prague" });
            const duration = through ? `through ${through} (Prague time)` : "during the grace period";
            return `Thanks for supporting CereBro! You have unlimited uploads ${duration}. To keep them after that, you’ll need ${unlimitedUploadOptions}.`;
        }
    }
}

interface RosterUpdateFormProps {
    targetPlayerId?: string;
    /** Use tighter spacing for embeds in a player roster. */
    compact?: boolean;
    quota?: RosterScreenshotQuotaSummary | null;
}

function inspectPreview(img: HTMLImageElement) {
    const size = rosterImageSizeIssue(img.naturalWidth, img.naturalHeight);
    if (size) return size;
    // Sample the already decoded thumbnail before displaying paid choices.
    // Browsers that disable canvas reads still have the server validation.
    try {
        const canvas = document.createElement("canvas");
        canvas.width = 64;
        canvas.height = 36;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0, 64, 36);
        return rosterImageContrastIssue(ctx.getImageData(0, 0, 64, 36).data, 4);
    } catch {
        return null;
    }
}

export function RosterUpdateForm({ targetPlayerId, compact = false, quota: initialQuota = null }: RosterUpdateFormProps = {}) {
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<ImportResult | null>(null);
    const [latest, setLatest] = useState<{
        initialQuota: RosterScreenshotQuotaSummary | null;
        quota: RosterScreenshotQuotaSummary;
        checkout: boolean;
    } | null>(null);
    const quota = latest?.initialQuota === initialQuota ? latest.quota : initialQuota;
    const updateQuota = useCallback((quota: RosterScreenshotQuotaSummary, checkout = false) => {
        setLatest({ initialQuota, quota, checkout: checkout && quota.unlimitedReason === "personal_supporter" });
    }, [initialQuota]);

    const [mode, setMode] = useState<"stats-view" | "grid-view">("stats-view");
    const [stars, setStars] = useState("6");
    const [rank, setRank] = useState("3");
    const [isAscended, setIsAscended] = useState(false);
    const [ascensionLevel, setAscensionLevel] = useState("0");
    const [files, setFiles] = useState<File[]>([]);
    const overLimit = quota && !quota.unlimitedReason && files.length > quota.remaining;
    const [previews, setPreviews] = useState<string[]>([]);
    const [imageIssues, setImageIssues] = useState<Record<string, string>>({});
    const issues = previews.flatMap((src, index) => {
        const file = files[index];
        const issue = !file.size ? ROSTER_IMAGE_UNREADABLE
            : file.type && !["image/png", "image/jpeg", "image/webp"].includes(file.type) ? ROSTER_IMAGE_FORMAT
            : imageIssues[src];
        return issue ? [`Image ${index + 1}: ${issue}`] : [];
    });

    const [previewIndex, setPreviewIndex] = useState(0);
    const [uploadProgress, setUploadProgress] = useState(0);
    const [statusMessage, setStatusMessage] = useState("");
    const previewUrlsRef = useRef<string[]>([]);

    useEffect(() => {
        setAscensionLevel("0");
        setIsAscended(false);
    }, [stars]);

    // Cleanup object URLs on unmount to avoid memory leaks
    useEffect(() => {
        const urls = previewUrlsRef.current;
        return () => {
            urls.forEach(url => URL.revokeObjectURL(url));
        };
    }, []);

    const addFiles = useCallback((newFiles: File[]) => {
        setResult(null);
        setFiles(prev => [...prev, ...newFiles]);
        const newPreviews = newFiles.map(file => {
            const url = URL.createObjectURL(file);
            previewUrlsRef.current.push(url);
            return url;
        });
        setPreviews(prev => [...prev, ...newPreviews]);
    }, []);

    const handlePaste = useCallback((e: ClipboardEvent) => {
        if (loading) return;
        const items = e.clipboardData?.items;
        if (!items) return;

        const newFiles: File[] = [];
        for (let i = 0; i < items.length; i++) {
            if (items[i].type.indexOf("image") !== -1) {
                const blob = items[i].getAsFile();
                if (blob) {
                    newFiles.push(blob);
                }
            }
        }

        if (newFiles.length > 0) {
            addFiles(newFiles);
        }
    }, [addFiles, loading]);

    useEffect(() => {
        window.addEventListener("paste", handlePaste);
        return () => {
            window.removeEventListener("paste", handlePaste);
        };
    }, [handlePaste]);

    const removeFile = (index: number) => {
        setResult(null);
        setFiles(prev => prev.filter((_, i) => i !== index));
        URL.revokeObjectURL(previews[index]);
        previewUrlsRef.current.splice(index, 1);
        setPreviews(prev => prev.filter((_, i) => i !== index));
    };

    const clearFiles = () => {
        previews.forEach(url => URL.revokeObjectURL(url));
        previewUrlsRef.current.length = 0;
        setFiles([]);
        setPreviews([]);
        setImageIssues({});
    };

    const reduceBatch = () => {
        if (!quota) return;
        setResult(null);
        previews.slice(quota.remaining).forEach(url => URL.revokeObjectURL(url));
        previewUrlsRef.current.splice(quota.remaining);
        setPreviews(previews.slice(0, quota.remaining));
        setFiles(files.slice(0, quota.remaining));
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            addFiles(Array.from(e.target.files));
            e.target.value = "";
        }
    };

    // Reuse the local preview URL instead of allocating a second base64 copy.
    const compressImage = (source: string): Promise<Blob> => {
        return new Promise((resolve, reject) => {
            const img = document.createElement("img");
            img.onload = () => {
                const canvas = document.createElement("canvas");
                const scale = Math.min(1, 2560 / Math.max(img.width, img.height));
                canvas.width = img.width * scale;
                canvas.height = img.height * scale;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    reject(new Error("Could not get canvas context"));
                    return;
                }
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                canvas.toBlob(blob => {
                    if (blob) resolve(blob);
                    else reject(new Error("Compression failed"));
                }, "image/jpeg", 0.85);
            };
            img.onerror = () => reject(new Error(ROSTER_IMAGE_UNREADABLE));
            img.src = source;
        });
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (files.length === 0 || overLimit || issues.length || loading) return;

        setPreviewIndex(0);
        setLoading(true);
        setResult(null);
        setUploadProgress(0);
        setStatusMessage("Preparing images...");

        const formData = new FormData();
        formData.append("mode", mode);
        formData.append("stars", stars);
        formData.append("rank", rank);
        
        const ascension = normalizeRosterAscensionState({ isAscended, ascensionLevel: Number(ascensionLevel) });
        
        formData.append("isAscended", String(ascension.isAscended));
        formData.append("ascensionLevel", String(ascension.ascensionLevel));
        if (targetPlayerId) {
            formData.append("targetPlayerId", targetPlayerId);
        }

        interface RosterUpdateResponse {
            count: number;
            added?: RosterApiItem[];
            errors?: string[];
            review?: RosterUploadReview;
            diagnostics?: DiagnosticOffer[];
            quota?: RosterScreenshotQuotaSummary;
        }

        try {
            // Compress/Convert all images
            for (let i = 0; i < files.length; i++) {
                setPreviewIndex(i);
                setStatusMessage(`Preparing screenshot ${i + 1} of ${files.length}...`);
                const compressedBlob = await compressImage(previews[i]);
                formData.append("images", compressedBlob, files[i].name.replace(/\.[^/.]+$/, "") + ".jpg");
            }

            setStatusMessage("Uploading screenshots…");

            const response = await axios.post<RosterUpdateResponse>("/api/profile/roster/update", formData, {
                onUploadProgress: (progressEvent) => {
                    const percentCompleted = Math.round((progressEvent.loaded * 100) / (progressEvent.total || 1));
                    setUploadProgress(percentCompleted);
                    if (percentCompleted === 100) {
                        setStatusMessage("Matching champions and reading their stats…");
                    }
                },
            });

            const data = response.data;
            const images = new Map<number, Blob>();
            const uploads = formData.getAll("images");
            if (data.review) {
                for (const { imageIndex } of data.review.slots) {
                    const image = uploads[imageIndex];
                    if (image instanceof Blob) images.set(imageIndex, image);
                }
            }

            setResult({
                success: data.count,
                review: data.review,
                diagnostics: data.diagnostics?.flatMap(offer => {
                    const file = uploads[offer.imageIndex];
                    return file instanceof Blob ? [{ offer, file }] : [];
                }),
                images,
                added: data.added ?? [],
                errors: data.errors?.length ? data.errors : data.count ? [] : ["Check the selected view and try a clear, uncropped screenshot."],
                emptyImport: data.count === 0,
            });
            if (data.quota) updateQuota(data.quota);

            // Clear files on success
            if (data.count > 0) {
                if (latest?.initialQuota === initialQuota && latest.checkout) {
                    trackRosterUpload("rosterScreenshotUploadResumed", files.length, latest.quota.remaining, !!targetPlayerId);
                }
                setLatest(null);
                clearFiles();
                router.refresh();
            }

        } catch (err: unknown) {
            const errorState = getRosterUpdateErrorState(err, files.length);
            if (errorState.quotaLimitError) {
                updateQuota(errorState.quotaLimitError);
                return;
            }
            if (errorState.shouldReportException) {
                reportClientError("roster_update_form_submit", err, {
                    mode,
                    file_count: files.length,
                });
            }
            setResult({
                success: 0,
                added: [],
                errors: [errorState.errorMessage],
            });
        } finally {
            setLoading(false);
        }
    };

    const quotaStatus = quota && !overLimit ? (
        <details className="group border-t border-slate-800 text-sm text-slate-400">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 pt-2 [&::-webkit-details-marker]:hidden">
                {quota.unlimitedReason ? (
                    <><InfinityIcon aria-hidden size={19} className="text-teal-300" /> Unlimited screenshots</>
                ) : (
                    <><Images aria-hidden size={16} /> {quota.remaining} of {quota.limit} free screenshots left this month</>
                )}
                <ChevronDown aria-hidden size={16} className="ml-auto shrink-0 group-open:rotate-180" />
            </summary>
            {quota.unlimitedReason ? (
                <p className="pb-2">{unlimitedUploadMessage(quota)}</p>
            ) : (
                <div className="space-y-1 pb-2">
                    <p>You’ve used {quota.used} of {quota.limit} free screenshots.
                        {quota.resetAt && <> Resets on <LocalDate value={quota.resetAt} />.</>}
                    </p>
                    <p>
                        Unlimited uploads require {unlimitedUploadOptions}.{" "}
                        {quota.checkoutPreviewOnly ? "Live screenshot checkout is disabled on beta." : (
                            <Link href={quota.supportUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-sky-300 underline underline-offset-4">
                                View support options
                            </Link>
                        )}
                    </p>
                </div>
            )}
        </details>
    ) : null;

    const tabStyle = "min-h-11 h-auto min-w-0 gap-2 rounded-lg px-1 text-[13px] text-slate-400 shadow-none transition-colors hover:text-white data-[state=active]:bg-[#193653] data-[state=active]:text-sky-100 data-[state=active]:shadow-none sm:text-sm";
    return (
        <div className={compact ? "space-y-4" : "space-y-5"}>
            <form onSubmit={handleSubmit} className="space-y-4" aria-busy={loading}>
                <Tabs value={mode} onValueChange={value => {
                    if (value === "stats-view" || value === "grid-view") setMode(value);
                }}>
                    <p className="mb-2 text-sm font-medium text-slate-300">Screenshot source</p>
                    <TabsList aria-label="Screenshot source" className="grid h-auto w-full grid-cols-2 gap-1 rounded-xl border border-slate-800 bg-slate-950/70 p-1">
                        <TabsTrigger value="stats-view" className={tabStyle}>
                            <Swords size={16} aria-hidden className="hidden min-[380px]:block" /> Battlegrounds
                        </TabsTrigger>
                        <TabsTrigger value="grid-view" className={tabStyle}>
                            <LayoutGrid size={16} aria-hidden className="hidden min-[380px]:block" /> My Champions
                        </TabsTrigger>
                    </TabsList>
                    <TabsContent value="stats-view" className="mt-3 text-sm leading-relaxed text-slate-300">
                        Open <strong>Battle Deck</strong> and tap <strong>Clear Deck</strong> so every champion is visible. Capture the full grid with stats.
                    </TabsContent>
                    <TabsContent value="grid-view" className="mt-3 space-y-3">
                        <p className="text-sm leading-relaxed text-slate-300">Use the same stars, rank and ascension for every champion in a batch. We detect awakening. Edit signature levels afterward.</p>
                        <div className="grid grid-cols-3 gap-2 sm:gap-3 [&_button]:px-2">
                            <div className="space-y-1">
                                <Label htmlFor="stars">Stars</Label>
                                <Select value={stars} onValueChange={setStars}>
                                    <SelectTrigger id="stars" className="h-11 border-slate-700 bg-slate-900">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {[1, 2, 3, 4, 5, 6, 7].map(s => (
                                            <SelectItem key={s} value={String(s)}>{s}-Star</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="space-y-1">
                                <Label htmlFor="rank">Rank</Label>
                                <Select value={rank} onValueChange={setRank}>
                                    <SelectTrigger id="rank" className="h-11 border-slate-700 bg-slate-900">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {[1, 2, 3, 4, 5, 6].map(r => (
                                            <SelectItem key={r} value={String(r)}>Rank {r}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                            <div className="min-w-0 [&>div]:space-y-1 [&_label]:text-sm [&_label]:font-medium [&_label]:normal-case [&_label]:tracking-normal [&_label]:text-slate-100 [&_input]:h-11 [&_p]:sr-only">
                                <RosterAscensionControl value={{ isAscended, ascensionLevel: Number(ascensionLevel) }} onChange={state => { setIsAscended(state.isAscended); setAscensionLevel(String(state.ascensionLevel)); }} />
                            </div>
                        </div>
                    </TabsContent>
                </Tabs>

                <div className="space-y-3">
                    <div className="flex items-center gap-2 text-sm text-slate-400">
                        <Languages size={16} aria-hidden className="shrink-0 text-sky-300" />
                        <span>Set the game language to <strong className="text-slate-200">English</strong>.</span>
                    </div>
                    <label className={`relative flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-sky-400/45 bg-sky-400/[.05] px-2 text-center hover:bg-sky-400/10 focus-within:ring-2 focus-within:ring-sky-300 ${files.length ? "py-1" : "py-5"}`}>
                        <span className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-bold ${files.length ? "text-sky-200" : "bg-sky-300 text-slate-950"}`}>
                            <ImagePlus size={18} aria-hidden /> {files.length ? "Add screenshots" : "Choose screenshots"}
                        </span>
                        {!files.length && <span className="text-xs text-slate-400">PNG, JPG or WebP<span className="hidden sm:inline"> · Drop files or paste from your clipboard</span></span>}
                        <input type="file" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" multiple
                            accept="image/png,image/jpeg,image/webp" disabled={loading} onChange={handleFileChange} />
                    </label>
                    {files.length > 0 && (
                        <>
                            <div className="flex items-center justify-between text-sm text-slate-300">
                                <span aria-live="polite">{files.length} image{files.length !== 1 ? "s" : ""} selected</span>
                                {!issues.length && !result?.emptyImport && (
                                    <button type="button" className="min-h-10 text-sky-300" disabled={loading} onClick={() => { clearFiles(); setResult(null); }}>Clear all</button>
                                )}
                            </div>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                {previews.map((src, index) => (
                                    <div key={src} className="relative aspect-video overflow-hidden rounded-lg border border-slate-700 bg-slate-950">
                                        <Image src={src} alt={`Preview ${index + 1}`} fill loading="lazy" className="object-contain"
                                            onLoad={event => {
                                                const issue = inspectPreview(event.currentTarget);
                                                if (issue) setImageIssues(old => ({ ...old, [src]: issue }));
                                            }}
                                            onError={() => setImageIssues(old => ({ ...old, [src]: ROSTER_IMAGE_UNREADABLE }))}
                                        />
                                        <button type="button" disabled={loading} aria-label={`Remove screenshot ${index + 1}`}
                                            onClick={() => removeFile(index)}
                                            className="absolute right-0 top-0 grid size-11 place-items-center text-white">
                                            <X className="size-7 rounded-full bg-slate-950/90 p-1.5" />
                                        </button>
                                    </div>
                                ))}
                            </div>
                        </>
                    )}
                </div>
                {(issues.length > 0 || result?.emptyImport) && (
                    <Alert className="border-amber-800/60 bg-amber-950/20 text-amber-100">
                        <AlertTitle>{issues.length ? "Check your screenshots" : result?.manualCount ? "No automatic matches" : "No champions imported"}</AlertTitle>
                        <AlertDescription className="space-y-2 pt-1">
                            <ul className="list-disc space-y-1 pl-4">
                                {(issues.length ? issues : result?.errors ?? []).map((issue, i) => <li key={i}>{issue}</li>)}
                            </ul>
                            {issues.length ? (
                                <p>Remove the affected images before uploading. No allowance has been used for this selection.</p>
                            ) : quota && !quota.unlimitedReason && (
                                <p>One screenshot is credited back after the first empty import each month. You have {quota.remaining} free {quota.remaining === 1 ? "screenshot" : "screenshots"} left.</p>
                            )}
                            <div className="flex flex-wrap gap-2">
                                {result?.emptyImport && !issues.length && overLimit && quota.remaining > 0 && (
                                    <Button type="button" variant="outline" onClick={reduceBatch}>
                                        {quota.remaining === 1 ? "Keep first image only" : `Keep first ${quota.remaining} images only`}
                                    </Button>
                                )}
                                <Button type="button" variant="outline" onClick={() => { clearFiles(); setResult(null); }}>
                                    Clear selection
                                </Button>
                            </div>
                        </AlertDescription>
                    </Alert>
                )}
                {overLimit && !issues.length && !result?.emptyImport && (
                    <RosterScreenshotLimit
                        quota={quota}
                        requested={files.length}
                        targetPlayerId={targetPlayerId}
                        onReduce={reduceBatch}
                        onRefresh={updateQuota}
                    />
                )}
                {quota?.unlimitedReason && latest?.checkout && files.length > 0 && !issues.length && !result?.emptyImport && (
                    <p role="status" className="text-sm text-emerald-300">
                        Uploads unlocked. Your screenshots are ready to process.
                    </p>
                )}


                {files.length > 0 && (
                    <div className="flex items-center justify-between gap-2">
                        <Button type="button" variant="ghost" className="h-11 px-2 text-slate-400" onClick={() => router.push("/profile")}>Cancel</Button>
                        <Button type="submit" className="h-11 rounded-lg bg-sky-300 font-bold text-slate-950 hover:bg-sky-200"
                            disabled={loading || !!overLimit || !!issues.length}>
                            Upload &amp; Process
                        </Button>
                    </div>
                )}
                {quotaStatus}
            </form>

            <Dialog.Root open={loading}>
                <Dialog.Portal>
                    <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/85" />
                    <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-2xl border border-slate-700 bg-[#0b1425] p-5 text-slate-100">
                        <Dialog.Title className="flex items-center gap-2 text-lg font-semibold">
                            <ScanLine className="text-sky-300" size={20} /> Updating roster
                        </Dialog.Title>
                        <ScreenshotScanner kind="roster" source={previews[previewIndex]} />
                        <Dialog.Description role="status" className="text-sm text-slate-300">{statusMessage}</Dialog.Description>
                        {uploadProgress > 0 && uploadProgress < 100 && <Progress aria-label="Uploading screenshots" value={uploadProgress} className="h-1" />}
                    </Dialog.Content>
                </Dialog.Portal>
            </Dialog.Root>
            {result && (!result.emptyImport || result.review || result.manualCount || result.diagnostics?.length) && (
                <div className="space-y-6">
                    {(result.success > 0 || result.review || !!result.manualCount) && (
                        <RosterImportResult
                            result={result}
                            rosterHref={targetPlayerId ? `/player/${targetPlayerId}/roster` : "/profile/roster"}
                            onChange={next => setResult(previous => previous === result ? next : previous)}
                        />
                    )}
                    {!!result.diagnostics?.length && <ShareRosterDiagnostic
                        key={result.diagnostics[0].offer.uploadId}
                        candidates={result.diagnostics}
                        onDismiss={() => setResult(previous => previous?.diagnostics === result.diagnostics && previous
                            ? { ...previous, diagnostics: undefined } : previous)}
                    />}
                    {!result.emptyImport && result.errors.length > 0 && (
                        <Alert className="border-amber-900 bg-amber-950/20 text-amber-200">
                            <AlertTitle>{result.success ? "Some updates couldn’t be saved" : "Upload unsuccessful"}</AlertTitle>
                            <AlertDescription>
                                <ul className="list-disc pl-4 space-y-1 mt-2 text-sm">
                                    {result.errors.map((err, i) => (
                                        <li key={i}>{err}</li>
                                    ))}
                                </ul>
                            </AlertDescription>
                        </Alert>
                    )}
                </div>
            )}
        </div>
    );
}

