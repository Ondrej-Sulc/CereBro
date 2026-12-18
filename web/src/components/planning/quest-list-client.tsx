"use client";

import { useState, useMemo, memo } from "react";
import Image from "next/image";
import Link from "next/link";
import type { QuestSummary } from "@/types/quests";
import { Card, CardContent, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
    BookOpen, Map as MapIcon, MapPinned, ArrowRight, ChevronRight, Image as ImageIcon,
    Youtube, Swords, Users, Tag as TagIcon, Star, Folder, Repeat2, CheckCircle2
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

const UNCATEGORIZED = "UNCATEGORIZED";

type CategoryWithThumb = Pick<NonNullable<QuestSummary["category"]>, "id" | "name" | "order" | "parentId" | "thumbnailUrl">;

type ClassicGuide = Pick<QuestSummary,
    "title" | "categoryId" | "teamLimit" | "bannerUrl" | "bannerFit" | "bannerPosition" |
    "creator" | "creators" | "featuredPlayers" | "personalProgress" | "minStarLevel" | "maxStarLevel" | "requiredClasses"
> & {
    classicHref: string;
    mapHref: string | null;
    hasVideo: boolean;
    fightCount: number;
    playerCount: number;
    requiredTags: { id: number; name: string }[];
};

type CategoryNode = CategoryWithThumb & { children: CategoryNode[] };

function buildCategoryTree(cats: CategoryWithThumb[]): CategoryNode[] {
    const nodeMap = new Map<string, CategoryNode>();
    for (const cat of cats) nodeMap.set(cat.id, { ...cat, children: [] });
    const roots: CategoryNode[] = [];
    for (const node of nodeMap.values()) {
        if (node.parentId && nodeMap.has(node.parentId)) {
            nodeMap.get(node.parentId)!.children.push(node);
        } else {
            roots.push(node);
        }
    }
    const sortNodes = (nodes: CategoryNode[]) => {
        nodes.sort((a, b) => a.order - b.order);
        for (const n of nodes) sortNodes(n.children);
    };
    sortNodes(roots);
    return roots;
}

// Precompute subtree quest counts for all nodes into a memo map
function computeSubtreeCounts(
    nodes: CategoryNode[],
    directCountMap: Map<string, number>,
    memo: Map<string, number> = new Map()
): Map<string, number> {
    for (const node of nodes) {
        computeSubtreeCounts(node.children, directCountMap, memo);
        const direct = directCountMap.get(node.id) ?? 0;
        const nested = node.children.reduce((sum, child) => sum + (memo.get(child.id) ?? 0), 0);
        memo.set(node.id, direct + nested);
    }
    return memo;
}

function formatStarRestriction(min?: number | null, max?: number | null): string {
    if (min != null && max != null) return `${min}–${max}★`;
    if (min != null) return `${min}★+`;
    if (max != null) return `Up to ${max}★`;
    return "";
}

interface Props {
    initialQuests: ClassicGuide[];
    categories: CategoryWithThumb[];
}

export default function QuestListClient({ initialQuests, categories }: Props) {
    // navStack is an array of category IDs representing the current breadcrumb path.
    // Empty = root level.
    const [navStack, setNavStack] = useState<string[]>([]);

    const tree = useMemo(() => buildCategoryTree(categories), [categories]);

    // Direct quest count per category (quests with that categoryId exactly)
    const directCountMap = useMemo(() => {
        const map = new Map<string, number>();
        for (const q of initialQuests) {
            const key = q.categoryId ?? UNCATEGORIZED;
            map.set(key, (map.get(key) ?? 0) + 1);
        }
        return map;
    }, [initialQuests]);

    // Precomputed subtree totals keyed by node.id
    const subtreeCountMap = useMemo(
        () => computeSubtreeCounts(tree, directCountMap),
        [tree, directCountMap]
    );

    // Flat lookup map for category nodes
    const nodeMap = useMemo(() => {
        const map = new Map<string, CategoryNode>();
        const walk = (nodes: CategoryNode[]) => {
            for (const n of nodes) { map.set(n.id, n); walk(n.children); }
        };
        walk(tree);
        return map;
    }, [tree]);

    const currentCategoryId = navStack.length > 0 ? navStack[navStack.length - 1] : null;
    const currentNode = currentCategoryId ? nodeMap.get(currentCategoryId) ?? null : null;

    // Sub-folders to display at current level
    const visibleFolders: CategoryNode[] = currentCategoryId === null ? tree : currentNode?.children ?? [];

    // Quests directly in the current category (null = uncategorized at root)
    const directQuests = useMemo(() => {
        if (navStack.length === 0) return [];
        if (currentCategoryId === UNCATEGORIZED) return initialQuests.filter(q => q.categoryId === null);
        return initialQuests.filter(q => q.categoryId === currentCategoryId);
    }, [initialQuests, navStack, currentCategoryId]);

    const uncategorizedCount = directCountMap.get(UNCATEGORIZED) ?? 0;

    const navigateTo = (id: string) => setNavStack(prev => [...prev, id]);
    const navigateToIndex = (index: number) => setNavStack(prev => prev.slice(0, index + 1));
    const navigateToRoot = () => setNavStack([]);

    const isRoot = navStack.length === 0;

    return (
        <TooltipProvider>
            <div className="space-y-6">
                {/* Breadcrumb */}
                {!isRoot && (
                    <div className="flex items-center gap-1 flex-wrap">
                        <button
                            onClick={navigateToRoot}
                            className="text-[11px] font-bold text-slate-500 hover:text-sky-400 uppercase tracking-wider transition-colors"
                        >
                            All Quests
                        </button>
                        {navStack.map((id, i) => {
                            const node = id === UNCATEGORIZED ? null : nodeMap.get(id);
                            const label = id === UNCATEGORIZED ? "Uncategorized" : (node?.name ?? id);
                            const isLast = i === navStack.length - 1;
                            return (
                                <span key={id} className="flex items-center gap-1">
                                    <ChevronRight className="w-3 h-3 text-slate-700" />
                                    {isLast ? (
                                        <span className="text-[11px] font-bold text-slate-200 uppercase tracking-wider">{label}</span>
                                    ) : (
                                        <button
                                            onClick={() => navigateToIndex(i)}
                                            className="text-[11px] font-bold text-slate-500 hover:text-sky-400 uppercase tracking-wider transition-colors"
                                        >
                                            {label}
                                        </button>
                                    )}
                                </span>
                            );
                        })}
                    </div>
                )}

                {/* Category header (when inside a folder) */}
                {currentNode && (
                    <div className="flex items-center gap-4">
                        {currentNode.thumbnailUrl && (
                            <div className="relative w-12 h-12 rounded-lg overflow-hidden border border-slate-700 shrink-0">
                                <Image src={currentNode.thumbnailUrl} alt={currentNode.name} fill className="object-cover" />
                            </div>
                        )}
                        <div>
                            <h2 className="text-2xl font-black uppercase tracking-tight text-slate-100">{currentNode.name}</h2>
                            <p className="text-[11px] text-slate-500 font-bold uppercase tracking-wider">
                                {subtreeCountMap.get(currentNode.id) ?? 0} Quests
                            </p>
                        </div>
                    </div>
                )}

                {/* Sub-folders grid */}
                {(visibleFolders.length > 0 || (isRoot && uncategorizedCount > 0)) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 md:gap-5">
                        {visibleFolders.map(cat => {
                            const count = subtreeCountMap.get(cat.id) ?? 0;
                            return (
                                <button
                                    key={cat.id}
                                    onClick={() => navigateTo(cat.id)}
                                    className="group relative rounded-2xl overflow-hidden bg-slate-950 text-left transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500
                                        border border-slate-800
                                        hover:border-sky-500/60
                                        hover:shadow-[0_0_0_1px_rgba(14,165,233,0.3),0_0_40px_rgba(14,165,233,0.15)]
                                        hover:-translate-y-0.5"
                                >
                                    <div className="relative aspect-[16/9] w-full bg-slate-900 overflow-hidden">
                                        {cat.thumbnailUrl ? (
                                            <Image
                                                src={cat.thumbnailUrl}
                                                alt={cat.name}
                                                fill
                                                sizes="(max-width: 768px) 50vw, 33vw"
                                                className="object-cover transition-transform duration-700 group-hover:scale-105"
                                            />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950">
                                                <Folder className="w-14 h-14 text-slate-700 group-hover:text-sky-700 transition-colors duration-300" />
                                            </div>
                                        )}
                                        {/* Quest count badge — bottom right */}
                                        <div className="absolute bottom-3 right-3 bg-black/65 backdrop-blur-sm px-3 py-1.5 rounded-full border border-white/10 flex items-center gap-2">
                                            <MapIcon className="w-3.5 h-3.5 text-sky-400" />
                                            <span className="text-xs font-black text-slate-200 uppercase tracking-wider">
                                                {count} {count === 1 ? "Quest" : "Quests"}
                                            </span>
                                        </div>
                                        {/* Sub-category badge — bottom left */}
                                        {cat.children.length > 0 && (
                                            <div className="absolute bottom-3 left-3 bg-black/65 backdrop-blur-sm px-2.5 py-1 rounded-full border border-white/10">
                                                <span className="text-[10px] font-black text-slate-300 uppercase tracking-wider">
                                                    {cat.children.length} {cat.children.length === 1 ? "Sub-category" : "Sub-categories"}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                </button>
                            );
                        })}

                        {/* Uncategorized — root only */}
                        {isRoot && uncategorizedCount > 0 && (
                            <button
                                onClick={() => navigateTo(UNCATEGORIZED)}
                                className="group relative rounded-2xl overflow-hidden bg-slate-950 text-left transition-all duration-300
                                    border border-slate-800
                                    hover:border-slate-600
                                    hover:shadow-[0_0_30px_rgba(100,116,139,0.1)]
                                    hover:-translate-y-0.5"
                            >
                                <div className="relative aspect-[16/9] w-full bg-slate-900 overflow-hidden flex items-center justify-center">
                                    <Folder className="w-14 h-14 text-slate-700 group-hover:text-slate-500 transition-colors duration-300" />
                                    <div className="absolute bottom-3 right-3 bg-black/65 backdrop-blur-sm px-3 py-1.5 rounded-full border border-white/10 flex items-center gap-2">
                                        <MapIcon className="w-3.5 h-3.5 text-slate-400" />
                                        <span className="text-xs font-black text-slate-300 uppercase tracking-wider">
                                            {uncategorizedCount} {uncategorizedCount === 1 ? "Quest" : "Quests"}
                                        </span>
                                    </div>
                                    <p className="absolute bottom-3 left-3 font-black uppercase tracking-tight text-slate-400 group-hover:text-slate-300 transition-colors duration-200 text-sm">
                                        Uncategorized
                                    </p>
                                </div>
                            </button>
                        )}
                    </div>
                )}

                {/* Empty root state */}
                {isRoot && visibleFolders.length === 0 && uncategorizedCount === 0 && (
                    <div className="text-center py-20 bg-slate-950/50 rounded-xl border border-slate-800 border-dashed">
                        <MapIcon className="h-12 w-12 mx-auto text-slate-600 mb-4" />
                        <h3 className="text-xl font-medium text-slate-300">No quests found</h3>
                        <p className="text-slate-500 mt-2">Check back later for new content.</p>
                    </div>
                )}

                {/* Direct quests in current folder */}
                {directQuests.length > 0 && (
                    <>
                        {visibleFolders.length > 0 && (
                            <div className="flex items-center gap-3">
                                <div className="h-px flex-1 bg-slate-800/60" />
                                <span className="text-[10px] font-bold text-slate-600 uppercase tracking-widest">
                                    Quests in this category
                                </span>
                                <div className="h-px flex-1 bg-slate-800/60" />
                            </div>
                        )}
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-8">
                            {directQuests.map(quest => (
                                <QuestCard key={quest.classicHref} quest={quest} />
                            ))}
                        </div>
                    </>
                )}

                {/* Empty folder state */}
                {!isRoot && directQuests.length === 0 && visibleFolders.length === 0 && (
                    <div className="text-center py-20 bg-slate-950/50 rounded-xl border border-slate-800 border-dashed">
                        <MapIcon className="h-12 w-12 mx-auto text-slate-600 mb-4" />
                        <h3 className="text-xl font-medium text-slate-300">No quests in this category</h3>
                        <p className="text-slate-500 mt-2">Check back later for new content.</p>
                    </div>
                )}
            </div>
        </TooltipProvider>
    );
}

const QuestCard = memo(function QuestCard({ quest }: { quest: ClassicGuide }) {
    const picked = quest.personalProgress ?? 0;
    const isCompleted = picked >= quest.fightCount && quest.fightCount > 0;
    const progress = isCompleted ? "Completed" : picked > 0 ? `${picked} / ${quest.fightCount} picked` : null;
    const classicLabel = quest.mapHref ? "Open classic plan" : "Open Plan";

    return (
        <Card className={cn(
            "bg-gradient-to-b from-slate-900 to-[#05090f] transition-all overflow-hidden flex flex-col h-full relative before:pointer-events-none before:absolute before:inset-0 before:bg-gradient-to-b before:to-transparent before:opacity-0 hover:before:opacity-100 before:transition-opacity",
            isCompleted
                ? "border-emerald-800/50 hover:border-emerald-700/50 hover:shadow-[0_0_30px_rgba(52,211,153,0.08)] before:from-emerald-500/5"
                : "border-slate-800 hover:border-sky-700/50 hover:shadow-[0_0_30px_rgba(2,132,199,0.1)] before:from-sky-500/5"
        )}>
            <Link href={quest.classicHref}
                aria-label={`${classicLabel} for ${quest.title}${progress ? `, ${progress}` : ""}`}
                className="group flex flex-1 flex-col focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-cyan-300">
                {/* Banner */}
                <div className="relative aspect-[21/9] w-full overflow-hidden bg-slate-900 border-b border-slate-800">
                    {quest.bannerUrl ? (
                        <Image
                            src={quest.bannerUrl.replace(/#/g, '%23')}
                            alt={quest.title}
                            fill
                            sizes="(max-width: 768px) 100vw, 33vw"
                            className={cn(
                                "transition-transform duration-700 group-hover:scale-105",
                                quest.bannerFit === "contain" ? "object-contain" : "object-cover",
                                quest.bannerPosition === "top" ? "object-top" : quest.bannerPosition === "bottom" ? "object-bottom" : "object-center"
                            )}
                        />
                    ) : (
                        <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-slate-900 to-slate-950">
                            <ImageIcon className="w-12 h-12 text-slate-800 opacity-30" />
                        </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/80 via-black/40 to-transparent opacity-90" />

                    {/* Completion badge */}
                    {isCompleted && (
                        <div className="absolute top-2 left-2 z-10 flex items-center gap-1.5 bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-full border border-emerald-500/60 shadow-xl">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-[10px] font-black text-emerald-400 uppercase tracking-tight">Completed</span>
                        </div>
                    )}

                    <div className="absolute bottom-2.5 right-4 flex items-center gap-2 z-10">
                        {quest.teamLimit !== null ? (
                            <div className="flex items-center gap-1.5 text-white bg-black/40 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10 shadow-xl">
                                <Users className="w-3.5 h-3.5 text-sky-400" />
                                <span className="text-xs font-black uppercase tracking-tight">Team of {quest.teamLimit}</span>
                            </div>
                        ) : (
                            <div className="flex items-center gap-1.5 text-white bg-black/40 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10 shadow-xl">
                                <Repeat2 className="w-3.5 h-3.5 text-sky-400" />
                                <span className="text-xs font-black uppercase tracking-tight">Swap</span>
                            </div>
                        )}
                        <div className="flex items-center gap-1.5 text-white bg-black/40 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10 shadow-xl">
                            <Swords className="w-4 h-4 text-red-500 drop-shadow-[0_0_8px_rgba(239,68,68,0.5)]" />
                            <span className="text-xs font-black uppercase tracking-tight">{quest.fightCount} Fights</span>
                        </div>
                    </div>
                </div>

                {/* Content */}
                <CardContent className={cn("p-6 flex flex-col flex-1 gap-5", quest.mapHref && "px-4 pb-2 sm:px-6")}>
                    <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                            <CardTitle className="text-xl md:text-2xl font-black group-hover:text-sky-400 transition-colors line-clamp-2 uppercase tracking-tight leading-none">
                                {quest.title}
                            </CardTitle>
                            {quest.hasVideo && <Youtube className="w-6 h-6 text-red-600 shrink-0" />}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1">
                            {quest.creators && quest.creators.length > 0 ? (
                                <div className="flex items-center gap-2">
                                    <div className="flex -space-x-2">
                                        {quest.creators.map(c => (
                                            <Tooltip key={c.id} delayDuration={0}>
                                                <TooltipTrigger asChild>
                                                    <div className="relative w-7 h-7 rounded-full border-2 border-slate-950 overflow-hidden shadow-md bg-slate-800 hover:z-20 hover:scale-110 hover:border-sky-500 transition-all cursor-help">
                                                        {c.image ? (
                                                            <Image src={c.image} alt={c.name} fill className="object-cover" />
                                                        ) : (
                                                            <div className="w-full h-full flex items-center justify-center text-[8px] font-black text-white uppercase">
                                                                {c.name?.trim() ? c.name.trim().charAt(0) : '?'}
                                                            </div>
                                                        )}
                                                    </div>
                                                </TooltipTrigger>
                                                <TooltipContent className="bg-slate-950 border-sky-800/50 text-white p-2">
                                                    <div className="flex flex-col gap-0.5">
                                                        <span className="text-xs font-black uppercase tracking-wider">{c.name}</span>
                                                        {c.allianceTag && <span className="text-[10px] font-bold text-sky-400">{c.allianceTag}</span>}
                                                    </div>
                                                </TooltipContent>
                                            </Tooltip>
                                        ))}
                                    </div>
                                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                        {quest.creators.length === 1 ? quest.creators[0].name : `${quest.creators.length} Creators`}
                                    </span>
                                </div>
                            ) : (
                                <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                    By {quest.creator?.ingameName || "Cerebro Admin"}
                                </p>
                            )}
                            {quest.playerCount > 0 && (
                                <div className="flex items-center gap-2 text-slate-300 bg-slate-900 border border-slate-800 px-3 py-1 rounded-full shadow-lg">
                                    <Users className="w-4 h-4 text-sky-500" />
                                    <span className="text-xs font-black">{quest.playerCount}</span>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Featured players */}
                    {quest.featuredPlayers && quest.featuredPlayers.length > 0 && (
                        <div className="flex items-center gap-2">
                            <span className="text-[9px] font-bold text-slate-600 uppercase tracking-widest shrink-0">Featured</span>
                            <div className="flex -space-x-1.5">
                                {quest.featuredPlayers.slice(0, 6).map(p => (
                                    <Tooltip key={p.id} delayDuration={0}>
                                        <TooltipTrigger asChild>
                                            <div className="relative w-6 h-6 rounded-full border-2 border-slate-950 overflow-hidden bg-slate-800 cursor-help hover:z-20 hover:scale-110 transition-all">
                                                {p.avatar ? (
                                                    <Image src={p.avatar} alt={p.ingameName} fill unoptimized className="object-cover" />
                                                ) : (
                                                    <div className="w-full h-full flex items-center justify-center text-[8px] font-black text-white uppercase">
                                                        {p.ingameName.charAt(0)}
                                                    </div>
                                                )}
                                            </div>
                                        </TooltipTrigger>
                                        <TooltipContent side="top" className="text-xs font-bold">
                                            {p.ingameName}
                                        </TooltipContent>
                                    </Tooltip>
                                ))}
                                {quest.featuredPlayers.length > 6 && (
                                    <div className="relative w-6 h-6 rounded-full border-2 border-slate-950 bg-slate-800 flex items-center justify-center">
                                        <span className="text-[8px] font-black text-slate-400">+{quest.featuredPlayers.length - 6}</span>
                                    </div>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Restrictions */}
                    {(quest.minStarLevel || quest.maxStarLevel || (quest.requiredClasses && quest.requiredClasses.length > 0) || quest.requiredTags.length > 0) && (
                        <div className="space-y-1.5">
                            <span className="text-[9px] font-bold text-slate-600 uppercase tracking-widest">Restrictions</span>
                            <div className="flex flex-wrap gap-1.5 items-center">
                                {(quest.minStarLevel || quest.maxStarLevel) && (
                                    <div className="flex items-center gap-1.5 bg-amber-500/10 border border-amber-500/20 rounded-full px-2.5 py-1">
                                        <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                                        <span className="text-[11px] font-black text-amber-400 leading-none">
                                            {formatStarRestriction(quest.minStarLevel, quest.maxStarLevel)}
                                        </span>
                                    </div>
                                )}
                                {quest.requiredClasses && quest.requiredClasses.length > 0 && (
                                    <div className="flex items-center gap-1.5 bg-sky-500/10 border border-sky-500/20 rounded-full px-2.5 py-1">
                                        {quest.requiredClasses.map(cls => (
                                            <Tooltip key={cls} delayDuration={0}>
                                                <TooltipTrigger asChild>
                                                    <div className="relative w-5 h-5 cursor-help shrink-0">
                                                        <Image
                                                            src={`/assets/icons/${cls.charAt(0).toUpperCase() + cls.slice(1).toLowerCase()}.png`}
                                                            alt={cls}
                                                            fill
                                                            className="object-contain"
                                                        />
                                                    </div>
                                                </TooltipTrigger>
                                                <TooltipContent side="top" className="text-xs capitalize">
                                                    {cls.charAt(0).toUpperCase() + cls.slice(1).toLowerCase()}
                                                </TooltipContent>
                                            </Tooltip>
                                        ))}
                                    </div>
                                )}
                                {quest.requiredTags.slice(0, 3).map(tag => (
                                    <div key={tag.id} className="flex items-center gap-1 bg-slate-900 border border-slate-700/50 rounded-full px-2.5 py-1">
                                        <TagIcon className="w-2.5 h-2.5 text-slate-500 shrink-0" />
                                        <span className="text-[10px] font-black text-slate-400 uppercase leading-none">{tag.name}</span>
                                    </div>
                                ))}
                                {quest.requiredTags.length > 3 && (
                                    <span className="text-[10px] text-slate-600 font-bold">+{quest.requiredTags.length - 3}</span>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Footer */}
                    <div className="mt-auto pt-4 border-t border-slate-900/50 flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                            {quest.mapHref ? (
                                <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-200 group-hover:text-sky-300">
                                    <BookOpen className="size-4" aria-hidden="true" /> {classicLabel}
                                </span>
                            ) : (
                                <div className="flex items-center gap-2 text-slate-500 group-hover:text-sky-500 group-hover:translate-x-1 transition-all">
                                    <MapIcon className="w-4 h-4" aria-hidden="true" />
                                    <span className="text-[10px] font-black uppercase tracking-[0.2em]">{classicLabel}</span>
                                </div>
                            )}
                            {progress && (
                                isCompleted ? (
                                    <Badge className="text-[10px] h-5 bg-emerald-950/30 border border-emerald-500/30 text-emerald-400 font-black uppercase tracking-wider px-2">
                                        ✓ {progress}
                                    </Badge>
                                ) : (
                                    <Badge variant="secondary" className="text-[10px] h-5 bg-sky-950/30 border border-sky-900/50 text-sky-400 font-bold px-2">
                                        {progress}
                                    </Badge>
                                )
                            )}
                        </div>
                        <div className="h-9 w-9 shrink-0 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center group-hover:bg-sky-600 group-hover:border-sky-500 group-hover:scale-110 transition-all shadow-inner group-hover:shadow-[0_0_15px_rgba(2,132,199,0.5)]">
                            <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-white" />
                        </div>
                    </div>
                </CardContent>
            </Link>
            {quest.mapHref && (
                <Link href={quest.mapHref} prefetch={false}
                    aria-label={`Plan on map for ${quest.title} (new draft)`}
                    className="mx-4 mb-4 flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-cyan-800/60 bg-cyan-300/10 px-3 py-2 text-cyan-200 transition-colors hover:border-cyan-400/70 hover:bg-cyan-300/20 focus-visible:outline focus-visible:outline-offset-2 focus-visible:outline-cyan-300 sm:mx-6 sm:mb-6">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold">
                        <MapPinned className="size-4" aria-hidden="true" /> Plan on map
                    </span>
                    <span className="text-xs text-cyan-100/80">New draft</span>
                </Link>
            )}
        </Card>
    );
});
