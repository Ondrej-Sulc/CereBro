"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useEffect, useState } from "react";
import Image from "next/image";
import { getChampionImageUrlOrPlaceholder } from '@/lib/championHelper';
import { getChampionClassColors } from "@/lib/championClassHelper";
import { cn } from "@/lib/utils";
import { DeferredPrestigeCurveChart, PrestigeChartError } from "../../deferred-prestige-curve-chart";
import type { SigRecommendation, PrestigePoint } from "../../types";
import { applyAscensionToPrestige } from "@/lib/mcoc-prestige";

interface PrestigeChartModalProps {
    rec: SigRecommendation;
    onClose: () => void;
}

export function PrestigeChartModal({ rec, onClose }: PrestigeChartModalProps) {
    const url = `/api/profile/champion-prestige?championId=${rec.championId}&rarity=${rec.stars}&rank=${rec.rank}`;
    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto p-0 bg-slate-950 border-slate-800 text-slate-200 sm:max-w-[600px] shadow-2xl">
                <div className="relative h-32 w-full">
                    <Image
                        src={getChampionImageUrlOrPlaceholder(rec.championImage, 'full', 'hero')}
                        alt=""
                        fill
                        sizes="600px"
                        className="object-cover opacity-40 blur-sm scale-110 saturate-50"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/80 to-transparent" />
                    <div
                        className="absolute inset-x-0 bottom-0 h-px opacity-80"
                        style={{ backgroundColor: getChampionClassColors(rec.championClass).color }}
                    />

                    <DialogHeader className="absolute bottom-4 left-4 flex flex-row items-end gap-4 p-0">
                        <div className={cn("relative w-20 h-20 rounded-lg overflow-hidden border-2 shadow-2xl shrink-0 bg-slate-900", getChampionClassColors(rec.championClass).border)}>
                            <Image
                                src={getChampionImageUrlOrPlaceholder(rec.championImage, 'full')}
                                alt={rec.championName}
                                fill
                                sizes="80px"
                                className="object-cover"
                            />
                            <div className="absolute inset-0 ring-1 ring-inset ring-black/20 rounded-lg" />
                        </div>
                        <div className="flex flex-col gap-0 text-left pb-1">
                            <DialogTitle className="text-3xl font-black tracking-tight text-white drop-shadow-md">
                                {rec.championName}
                            </DialogTitle>
                            <DialogDescription className="text-slate-300 font-medium text-sm mt-1">
                                {rec.stars}-Star Rank {rec.rank} • Current Sig: {rec.fromSig}
                            </DialogDescription>
                        </div>
                    </DialogHeader>
                </div>
                <div className="p-6 pt-4">
                    <RosterPrestigeChart key={url} url={url} rec={rec} />
                </div>
            </DialogContent>
        </Dialog>
    );
}

function RosterPrestigeChart({ url, rec }: { url: string; rec: SigRecommendation }) {
    const [data, setData] = useState<PrestigePoint[] | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        if (failed) return;
        const controller = new AbortController();
        const { signal } = controller;

        async function load() {
            try {
                const response = await fetch(url, { signal });
                if (!response.ok) throw new Error("Failed to fetch prestige data");
                const points: PrestigePoint[] = await response.json();
                if (!Array.isArray(points) || !points.length || points.some(point => !Number.isFinite(point?.sig) || !Number.isFinite(point?.prestige))) {
                    throw new Error("Invalid prestige data");
                }
                if (!signal.aborted) setData(points);
            } catch {
                if (!signal.aborted) setFailed(true);
            }
        }

        void load();
        return () => controller.abort();
    }, [url, failed]);

    if (failed) return <PrestigeChartError onRetry={() => setFailed(false)} />;
    return (
        <DeferredPrestigeCurveChart data={data?.map(point => ({
            ...point,
            // The API holds A0 points. Project only this chart's display data.
            prestige: applyAscensionToPrestige(point.prestige, rec.stars, rec.ascensionLevel) ?? 0,
        })) ?? null} currentSig={rec.fromSig} championClass={rec.championClass} />
    );
}
