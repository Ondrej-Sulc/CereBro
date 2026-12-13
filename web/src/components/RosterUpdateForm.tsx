"use client";

import { useState, useEffect, useCallback, forwardRef, HTMLAttributes, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Upload, X, Check, ImagePlus, Cpu } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { motion, AnimatePresence } from "framer-motion";
import Image from "next/image";
import { ChampionImages } from "@/types/champion";
import { ChampionClass } from "@prisma/client";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { VirtuosoGrid } from "react-virtuoso";
import axios from "axios";
import Link from "next/link";
import { UpdatedChampionItem, RosterWithChampion } from "@/components/UpdatedChampionItem";
import { RosterScreenshotLimit, trackRosterUpload, type CheckoutMode } from "./roster-screenshot-limit";
import { reportClientError } from "@/lib/observability/client";
import { getRosterUpdateErrorState } from "@/lib/roster-update-errors";
import {
    ROSTER_IMAGE_FORMAT, ROSTER_IMAGE_UNREADABLE, rosterImageContrastIssue, rosterImageSizeIssue,
} from "@/lib/roster-image-quality";
import { normalizeRosterAscensionState } from "@cerebro/core/domain/roster-ascension-state";
import { RosterAscensionControl } from "@/components/roster-ascension-control";

// Define local types matching what the API returns


interface UpdateResult {
    success: number;
    added: RosterWithChampion[];
    errors: string[];
    emptyImport?: boolean;
}

export interface RosterScreenshotQuotaSummary {
    limit: number;
    used: number;
    remaining: number;
    resetAt: string;
    supportUrl: string;
    personalLifetimeMinor?: number;
    lifetimeThresholdMinor?: number;
    lifetimeCheckoutMinor?: number | null;
    checkoutPreviewOnly?: boolean;
    unlimitedReason?: "personal_supporter" | "personal_lifetime_supporter" | "alliance_unlocked";
}

interface RosterApiItem extends Omit<RosterWithChampion, 'champion'> {
    champion: {
        id: number;
        name: string;
        class: string;
        images: ChampionImages;
    }
}

const GridList = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(({ style, children, ...props }, ref) => (
    <div
        ref={ref}
        {...props}
        style={style}
        className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 gap-2 sm:gap-4"
    >
        {children}
    </div>
));
GridList.displayName = "GridList";



interface RosterUpdateFormProps {
    targetPlayerId?: string;
    /** When true, strips the outer Card/max-w wrapper for embedding inside another container */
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
    const [result, setResult] = useState<UpdateResult | null>(null);
    const [latest, setLatest] = useState<{
        initialQuota: RosterScreenshotQuotaSummary | null;
        quota: RosterScreenshotQuotaSummary;
        checkout?: CheckoutMode;
    } | null>(null);
    const quota = latest?.initialQuota === initialQuota ? latest.quota : initialQuota;
    const updateQuota = useCallback((quota: RosterScreenshotQuotaSummary, checkout?: CheckoutMode) => {
        setLatest({ initialQuota, quota, checkout: quota.unlimitedReason ? checkout : undefined });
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
    }, [addFiles]);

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
        setPreviews(prev => prev.filter((_, i) => i !== index));
    };

    const clearFiles = () => {
        previews.forEach(url => URL.revokeObjectURL(url));
        previewUrlsRef.current = [];
        setFiles([]);
        setPreviews([]);
        setImageIssues({});
    };

    const reduceBatch = () => {
        if (!quota) return;
        setResult(null);
        previews.slice(quota.remaining).forEach(url => URL.revokeObjectURL(url));
        setPreviews(previews.slice(0, quota.remaining));
        setFiles(files.slice(0, quota.remaining));
    };

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files.length > 0) {
            addFiles(Array.from(e.target.files));
            e.target.value = "";
        }
    };

    const compressImage = (file: File): Promise<Blob> => {
        return new Promise((resolve, reject) => {
            const img = document.createElement("img");
            const reader = new FileReader();
            reader.onload = (e) => {
                img.onload = () => {
                    const canvas = document.createElement("canvas");
                    let width = img.width;
                    let height = img.height;

                    // Max dimension 2560px (good balance for OCR)
                    const MAX_DIMENSION = 2560;
                    if (width > height) {
                        if (width > MAX_DIMENSION) {
                            height *= MAX_DIMENSION / width;
                            width = MAX_DIMENSION;
                        }
                    } else {
                        if (height > MAX_DIMENSION) {
                            width *= MAX_DIMENSION / height;
                            height = MAX_DIMENSION;
                        }
                    }

                    canvas.width = width;
                    canvas.height = height;
                    const ctx = canvas.getContext("2d");
                    if (!ctx) {
                        reject(new Error("Could not get canvas context"));
                        return;
                    }
                    ctx.drawImage(img, 0, 0, width, height);
                    canvas.toBlob((blob) => {
                        if (blob) resolve(blob);
                        else reject(new Error("Compression failed"));
                    }, "image/jpeg", 0.85); // 0.85 quality JPEG
                };
                img.onerror = () => reject(new Error(ROSTER_IMAGE_UNREADABLE));
                img.src = e.target?.result as string;
            };
            reader.onerror = () => reject(new Error(ROSTER_IMAGE_UNREADABLE));
            reader.readAsDataURL(file);
        });
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (files.length === 0 || overLimit || issues.length || loading) return;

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
            quota?: RosterScreenshotQuotaSummary;
        }

        try {
            // Compress/Convert all images
            for (let i = 0; i < files.length; i++) {
                setStatusMessage(`Processing image ${i + 1} of ${files.length}...`);
                const compressedBlob = await compressImage(files[i]);
                formData.append("images", compressedBlob, files[i].name.replace(/\.[^/.]+$/, "") + ".jpg");
            }

            setStatusMessage("Uploading...");

            const response = await axios.post<RosterUpdateResponse>("/api/profile/roster/update", formData, {
                onUploadProgress: (progressEvent) => {
                    const percentCompleted = Math.round((progressEvent.loaded * 100) / (progressEvent.total || 1));
                    setUploadProgress(percentCompleted);
                    if (percentCompleted === 100) {
                        setStatusMessage("Analyzing roster... (this may take a moment)");
                    }
                },
            });

            const data = response.data;

            setResult({
                success: data.count,
                added: (data.added || []).map((item: RosterApiItem) => ({
                    ...item,
                    champion: {
                        ...item.champion,
                        championClass: item.champion.class as ChampionClass
                    }
                })),
                errors: data.errors?.length ? data.errors : data.count ? [] : ["Check the selected view and try a clear, uncropped screenshot."],
                emptyImport: data.count === 0,
            });
            if (data.quota) updateQuota(data.quota);

            // Clear files on success
            if (data.count > 0) {
                if (latest?.initialQuota === initialQuota && latest.checkout) {
                    trackRosterUpload("rosterScreenshotUploadResumed", files.length, latest.quota.remaining, !!targetPlayerId, latest.checkout);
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
        <Alert className="border-sky-900/50 bg-sky-950/20 text-sky-100">
            <AlertTitle>
                {quota.unlimitedReason ? "Screenshot Uploads Unlocked" : "Monthly Screenshot Limit"}
            </AlertTitle>
            <AlertDescription>
                {quota.unlimitedReason ? (
                    <p className="mt-1 text-sm text-sky-200/80">
                        {quota.unlimitedReason === "alliance_unlocked"
                            ? "Your alliance has unlocked roster screenshot uploads from support in the last 30 days."
                            : quota.unlimitedReason === "personal_lifetime_supporter"
                                ? "Your lifetime support unlocks roster screenshot uploads."
                                : "Your supporter status unlocks roster screenshot uploads."}
                    </p>
                ) : (
                    <div className="mt-1 space-y-1 text-sm text-sky-200/80">
                        <p>
                            You have used {quota.used}/{quota.limit} screenshots this month, with {quota.remaining} remaining.
                        </p>
                        <p>
                            Resets{quota.resetAt ? ` on ${new Date(quota.resetAt).toLocaleDateString()}` : ""}.
                            {quota.checkoutPreviewOnly ? " Live screenshot checkout is disabled on beta." : (
                                <>
                                    {" "}
                                    <Link href={quota.supportUrl} target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4">
                                        Support CereBro
                                    </Link>
                                    {" "}A contribution unlocks uploads this month. €10 in lifetime support unlocks them permanently. Alliance members can also share the €25 support goal.
                                </>
                            )}
                        </p>
                    </div>
                )}
            </AlertDescription>
        </Alert>
    ) : null;

    const formContent = (
                    <form onSubmit={handleSubmit} className="space-y-6">
                        {quotaStatus}

                        <Tabs
                            value={mode}
                            onValueChange={(v) => {
                                if (v === 'stats-view' || v === 'grid-view') {
                                    setMode(v);
                                }
                            }}
                            className="w-full"
                        >
                            <TabsList className="grid w-full grid-cols-1 sm:grid-cols-2 gap-1 sm:gap-0 bg-slate-950 p-1 border border-slate-800 rounded-lg h-auto">
                                <TabsTrigger
                                    value="stats-view"
                                    className="data-[state=active]:bg-sky-600 data-[state=active]:text-white data-[state=active]:shadow-lg data-[state=active]:shadow-sky-900/20 py-2.5 transition-all duration-300 text-sm sm:text-base whitespace-normal h-auto"
                                >
                                    Battlegrounds View (Battle Deck)
                                </TabsTrigger>
                                <TabsTrigger
                                    value="grid-view"
                                    className="data-[state=active]:bg-sky-600 data-[state=active]:text-white data-[state=active]:shadow-lg data-[state=active]:shadow-sky-900/20 py-2.5 transition-all duration-300 text-sm sm:text-base whitespace-normal h-auto"
                                >
                                    Champions View (My Champions)
                                </TabsTrigger>
                            </TabsList>

                            <div className="bg-slate-950/30 rounded-b-lg border-x border-b border-slate-800/50 p-4 space-y-4">
                                <TabsContent value="stats-view" className="space-y-4 mt-0">
                                    <div className="bg-sky-950/20 border border-sky-900/30 rounded-md p-3">
                                        <p className="text-sm text-sky-200/80">
                                            <strong>Recommended:</strong> Go to Battlegrounds → Deck → Clear Deck (so no champions are greyed out).
                                            Take screenshots of the grid showing clearly the stats and profile pictures of each champion.
                                            Everything is detected automatically!
                                        </p>
                                    </div>
                                </TabsContent>

                                <TabsContent value="grid-view" className="space-y-4 mt-0">
                                    <div className="bg-slate-900/50 rounded-md p-3 mb-4">
                                        <p className="text-sm text-slate-400">
                                            Use this for standard &quot;My Champions&quot; screen. Since you can only see champion names and rating in this view,
                                            you must manually specify the Star Level and Rank for all champions in the screenshots and submit each rank separately. It will detect if champion is awakened, but you have to specify sig level manually if you want it to be added to the roster. This method is more time consuming, but can be used as a fallback if the Battlegrounds view doesn&apos;t work for some reason.
                                        </p>
                                    </div>
                                    <div className="flex flex-col sm:flex-row gap-4">
                                        <div className="flex-1 space-y-2">
                                            <Label htmlFor="stars">Star Level</Label>
                                            <Select value={stars} onValueChange={setStars}>
                                                <SelectTrigger id="stars" className="bg-slate-900 border-slate-700">
                                                    <SelectValue placeholder="Select Stars" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {[1, 2, 3, 4, 5, 6, 7].map((s) => (
                                                        <SelectItem key={s} value={String(s)}>{s}-Star</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="flex-1 space-y-2">
                                            <Label htmlFor="rank">Rank</Label>
                                            <Select value={rank} onValueChange={setRank}>
                                                <SelectTrigger id="rank" className="bg-slate-900 border-slate-700">
                                                    <SelectValue placeholder="Select Rank" />
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {[1, 2, 3, 4, 5, 6].map((r) => (
                                                        <SelectItem key={r} value={String(r)}>Rank {r}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                        <div className="flex items-center space-x-2 pt-8 sm:pt-0">
                                            <RosterAscensionControl value={{ isAscended, ascensionLevel: Number(ascensionLevel) }} onChange={state => { setIsAscended(state.isAscended); setAscensionLevel(String(state.ascensionLevel)); }} />
                                        </div>
                                    </div>
                                </TabsContent>
                            </div>
                        </Tabs>

                        {/* Dropzone & Preview Area */}
                        <div className="space-y-4">
                            <div className="flex items-center justify-between">
                                <Label>Screenshots</Label>
                                <span className="text-[10px] uppercase tracking-wider text-amber-500/80 font-bold bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                                    English Language Only
                                </span>
                            </div>

                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                {/* Upload Button/Dropzone */}
                                <label
                                    htmlFor="dropzone-file"
                                    className="col-span-2 md:col-span-2 flex flex-col items-center justify-center w-full h-48 border-2 border-slate-700 border-dashed rounded-lg cursor-pointer bg-slate-950/30 hover:bg-slate-900/50 hover:border-sky-500/50 transition-all group"
                                >
                                    <div className="flex flex-col items-center justify-center pt-5 pb-6 text-center px-4">
                                        <Upload className="w-10 h-10 mb-3 text-slate-500 group-hover:text-sky-400 transition-colors" />
                                        <p className="mb-2 text-sm text-slate-400">
                                            <span className="font-semibold text-sky-400">Click to upload</span> or paste (Ctrl+V)
                                        </p>
                                        <p className="text-xs text-slate-500">Supported formats: PNG, JPG, WebP</p>
                                    </div>
                                    <Input
                                        id="dropzone-file"
                                        type="file"
                                        className="hidden"
                                        multiple
                                        accept="image/png,image/jpeg,image/webp"
                                        onChange={handleFileChange}
                                    />
                                </label>

                                {/* Image Previews */}
                                <AnimatePresence>
                                    {previews.slice(0, 11).map((src, index) => (
                                        <motion.div
                                            key={src}
                                            initial={{ opacity: 0, scale: 0.8 }}
                                            animate={{ opacity: 1, scale: 1 }}
                                            exit={{ opacity: 0, scale: 0.5 }}
                                            className="relative aspect-video rounded-lg overflow-hidden border border-slate-700 group"
                                        >
                                            <Image src={src} alt={`Preview ${index + 1}`} fill className="object-cover"
                                                onLoad={event => {
                                                    const issue = inspectPreview(event.currentTarget);
                                                    if (issue) setImageIssues(old => ({ ...old, [src]: issue }));
                                                }}
                                                onError={() => setImageIssues(old => ({ ...old, [src]: ROSTER_IMAGE_UNREADABLE }))}
                                            />
                                            <button
                                                type="button"
                                                aria-label={`Remove screenshot ${index + 1}`}
                                                onClick={() => removeFile(index)}
                                                className="absolute top-1 right-1 p-1 bg-black/60 hover:bg-red-500/80 rounded-full text-white md:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all"
                                            >
                                                <X className="w-4 h-4" />
                                            </button>
                                        </motion.div>
                                    ))}
                                    {previews.length > 11 && (
                                        <div className="relative aspect-video rounded-lg overflow-hidden border border-slate-700 border-dashed bg-slate-900/50 flex flex-col items-center justify-center text-slate-500">
                                            <span className="text-xl font-bold">+{previews.length - 11}</span>
                                            <span className="text-xs">more images</span>
                                        </div>
                                    )}
                                </AnimatePresence>
                            </div>

                            {files.length > 0 && (
                                <p className="text-sm text-slate-400 text-right">
                                    {files.length} image{files.length !== 1 ? 's' : ''} selected
                                </p>
                            )}
                        </div>

                        {(issues.length > 0 || result?.emptyImport) && (
                            <Alert className="border-amber-800/60 bg-amber-950/20 text-amber-100">
                                <AlertTitle>{issues.length ? "Check your screenshots" : "No champions imported"}</AlertTitle>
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

                        <div className="flex flex-wrap justify-end gap-3 pt-4">
                            <Button type="button" variant="ghost" onClick={() => router.push('/profile')}>
                                Cancel
                            </Button>
                            <Button type="submit" className="bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white shadow-lg shadow-sky-500/20 border-0 min-w-[160px]" disabled={loading || files.length === 0 || !!overLimit || !!issues.length}>
                                {loading ? (
                                    <div className="flex items-center">
                                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                        Processing...
                                    </div>
                                ) : (
                                    "Upload & Process"
                                )}
                            </Button>
                        </div>
                    </form>
    );

    return (
        <div className={compact ? "space-y-6" : "max-w-4xl mx-auto space-y-8"}>
            {compact ? formContent : (
                <Card className="border-slate-800 bg-slate-900/50">
                    <CardHeader>
                        <CardTitle className="text-2xl flex items-center gap-2">
                            <ImagePlus className="w-6 h-6 text-sky-400" />
                            Upload Roster Screenshots
                        </CardTitle>
                    </CardHeader>
                    <CardContent>{formContent}</CardContent>
                </Card>
            )}

            {/* Processing Animation / Results */}
            <AnimatePresence>
                {loading && (
                    <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/80 backdrop-blur-sm p-4"
                    >
                        <div className="relative w-28 h-28 mb-8">
                            {/* Base Glow */}
                            <div className="absolute inset-0 bg-sky-500/20 blur-2xl rounded-full" />

                            {/* Outer Ring 1 */}
                            <motion.div
                                className="absolute inset-0 border-2 border-sky-500/30 rounded-full border-t-sky-400"
                                animate={{ rotate: 360 }}
                                transition={{ duration: 2, repeat: Infinity, ease: "linear" }}
                            />

                            {/* Outer Ring 2 (Counter) */}
                            <motion.div
                                className="absolute inset-2 border-2 border-indigo-500/30 rounded-full border-b-indigo-400"
                                animate={{ rotate: -360 }}
                                transition={{ duration: 3, repeat: Infinity, ease: "linear" }}
                            />

                            {/* Center Tech */}
                            <div className="absolute inset-0 flex items-center justify-center">
                                <motion.div
                                    animate={{ scale: [1, 1.1, 1], opacity: [0.8, 1, 0.8] }}
                                    transition={{ duration: 2, repeat: Infinity }}
                                    className="bg-slate-900 rounded-full p-4 border border-sky-500/50 shadow-[0_0_15px_rgba(14,165,233,0.3)]"
                                >
                                    <Cpu className="w-8 h-8 text-sky-400" />
                                </motion.div>
                            </div>
                        </div>
                        <h3 className="text-2xl font-bold text-white mb-2 text-center">{statusMessage}</h3>

                        {/* Progress Bar */}
                        <div className="w-full max-w-sm mt-4">
                            <Progress value={uploadProgress} className="h-2" />
                            <p className="text-slate-400 text-sm text-center mt-2">{uploadProgress}%</p>
                        </div>

                    </motion.div>
                )}

                {result && !result.emptyImport && (
                    <motion.div
                        initial={{ opacity: 0, y: 50 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="space-y-6"
                    >
                        {/* Success Summary */}
                        {result.success > 0 && (
                            <Card className="border-green-900/50 bg-green-950/10 overflow-hidden">
                                <CardHeader className="pb-3 flex flex-row items-center justify-between space-y-0">
                                    <CardTitle className="text-green-400 flex items-center gap-2 text-xl">
                                        <Check className="w-5 h-5" />
                                        Updated {result.success} Champions
                                    </CardTitle>
                                    <Button asChild variant="outline" size="sm" className="bg-green-950/20 border-green-500/30 text-green-400 hover:bg-green-500 hover:text-white transition-all">
                                        <Link href={targetPlayerId ? `/player/${targetPlayerId}/roster` : "/profile/roster"}>
                                            View Full Roster
                                        </Link>
                                    </Button>
                                </CardHeader>
                                <CardContent className="p-4">
                                    <VirtuosoGrid
                                        useWindowScroll
                                        totalCount={result.added.length}
                                        overscan={200}
                                        computeItemKey={(index) => `${result.added[index].champion.id}-${index}`}
                                        components={{ List: GridList }}
                                        itemContent={(index) => (
                                            <UpdatedChampionItem item={result.added[index]} />
                                        )}
                                    />
                                </CardContent>
                            </Card>
                        )}

                        {/* Error Summary */}
                        {result.errors.length > 0 && (
                            <Alert variant="destructive" className="border-red-900 bg-red-950/20">
                                <AlertTitle>Issues Found</AlertTitle>
                                <AlertDescription>
                                    <ul className="list-disc pl-4 space-y-1 mt-2 text-sm text-red-200/80">
                                        {result.errors.map((err, i) => (
                                            <li key={i}>{err}</li>
                                        ))}
                                    </ul>
                                </AlertDescription>
                            </Alert>
                        )}
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}

