"use client";

import React, { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Download, X, Plus, Loader2, Copy, Share, Smartphone, Send } from "lucide-react";
import Link from "next/link";
import { PlayerWithRoster, FightWithNode } from "@cerebro/core/data/war-planning/types";
import type { War } from "@prisma/client";
import type { ExtraChampion } from "../hooks/use-war-planning";
import type { MatchVideo } from "@/lib/data/my-war";
import { briefingTeam, fightRoute, type Matchup } from "@/lib/war-briefing";
import { useWarMasteries } from "../mastery-context";
import { WarBriefing } from "../my-war/briefing";
import { WarRouteArt } from "../my-war/summary";
import styles from "../my-war/briefing.module.css";
import { getActiveModifiers } from "@/lib/node-modifier-utils";
import { getBriefingVideos, getWarMapPng } from "@/app/planning/actions";
import { exportPlayerText, exportPlayerMarkdown } from "@/lib/war-plan-export";
import { useToast } from "@/hooks/use-toast";
import { usePlayerColor } from "../player-color-context";
import type { WarPlannerChampion } from "@/types/champion";
import { ChampionCombobox } from "@/components/comboboxes/ChampionCombobox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface PlayerBriefingModalProps {
    isOpen: boolean;
    onOpenChange: (open: boolean) => void;
    player: PlayerWithRoster | null;
    currentFights: FightWithNode[];
    extraChampions: ExtraChampion[];
    war: War;
    champions: WarPlannerChampion[];
    activeDefensePlan?: { placements: { defenderId: number | null; playerId: string | null }[] } | null;
    isReadOnly?: boolean;
    onAddExtra?: (playerId: string, championId: number) => void;
    onRemoveExtra?: (extraId: string) => void;
    onDistributePlayer?: (playerId: string, battlegroup: number) => void;
    onPublishPlayer?: () => void;
}

// Polling the planner replaces fight objects even when the matchups haven't changed.
function useBriefingVideos(fights: FightWithNode[], tier: number, open: boolean) {
    const key = open ? JSON.stringify(fights.flatMap(({ id, nodeId, attackerId, defenderId }) =>
        attackerId && defenderId ? [{ id, nodeId, attackerId, defenderId }] : []
    )) : "[]";
    const [result, setResult] = useState<{ key: string; tier: number; videos: Map<string, MatchVideo[]> | "error" }>();

    useEffect(() => {
        if (key === "[]") return;
        let active = true;
        getBriefingVideos(tier, JSON.parse(key) as Matchup[]).then(
            videos => { if (active) setResult({ key, tier, videos }); },
            () => { if (active) setResult({ key, tier, videos: "error" }); }
        );
        return () => { active = false; };
    }, [key, tier]);

    return result?.key === key && result.tier === tier ? result.videos : "loading";
}

export const PlayerBriefingModal = ({
    isOpen,
    onOpenChange,
    player,
    currentFights,
    extraChampions,
    war,
    champions,
    activeDefensePlan,
    isReadOnly = false,
    onAddExtra,
    onRemoveExtra,
    onDistributePlayer,
    onPublishPlayer,
}: PlayerBriefingModalProps) => {
    const { toast } = useToast();
    const { getPlayerColor } = usePlayerColor();
    const [isDownloading, setIsDownloading] = useState(false);
    const checkMasteries = useWarMasteries();

    const playerFights = useMemo(() => {
        if (!player) return [];
        const fights = currentFights.filter(f => f.player?.id === player.id);
        return fights.sort((a, b) => (a.node?.nodeNumber || 0) - (b.node?.nodeNumber || 0));
    }, [currentFights, player]);

    const prefightTasks = useMemo(() => {
        if (!player) return [];
        const tasks = currentFights.filter(f => f.prefightChampions?.some(pf => pf.player?.id === player.id));
        return tasks.sort((a, b) => (a.node?.nodeNumber || 0) - (b.node?.nodeNumber || 0));
    }, [currentFights, player]);

    const videos = useBriefingVideos(playerFights, war.warTier, isOpen);
    const tasks = prefightTasks.flatMap(f => (f.prefightChampions ?? []).flatMap(pf => {
        if (!player || pf.player?.id !== player.id) return [];
        const champion = champions.find(c => c.id === pf.id);
        return champion ? [{
            champion, node: f.node.nodeNumber, battlegroup: f.battlegroup,
            target: f.player?.id === player.id ? "self" : f.player?.ingameName ?? null,
        }] : [];
    }));
    const extras = extraChampions.flatMap(ex => {
        if (!player || ex.playerId !== player.id || ex.battlegroup !== player.battlegroup) return [];
        const champion = champions.find(c => c.id === ex.championId);
        return champion ? [{ champion, extraId: ex.id }] : [];
    });
    const assignedChampions = briefingTeam(playerFights, tasks, extras);

    const handleDownloadMyMap = async () => {
        if (!player || player.battlegroup === null) return;
        try {
            setIsDownloading(true);
            const base64 = await getWarMapPng(war.id, player.battlegroup, player.id);

            const link = document.createElement('a');
            link.href = `data:image/png;base64,${base64}`;
            link.download = `war-map-${player.ingameName}.png`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);

            toast({
                title: "Personal Map Downloaded",
                description: "Your personalized attack map has been generated.",
            });
        } catch {
            toast({
                title: "Download Failed",
                description: "Could not generate personal map image.",
                variant: "destructive",
            });
        } finally {
            setIsDownloading(false);
        }
    };

    const handleCopyPlan = async () => {
        if (!player) return;
        const text = exportPlayerText(player, playerFights, prefightTasks, assignedChampions, war);
        try {
            await navigator.clipboard.writeText(text);
            toast({ title: "Plan Copied", description: `${player.ingameName}'s briefing copied to clipboard.` });
        } catch {
            toast({ title: "Copy Failed", description: "Could not write to clipboard.", variant: "destructive" });
        }
    };

    const handleCopyMarkdown = async () => {
        if (!player) return;
        const text = exportPlayerMarkdown(player, playerFights, prefightTasks, assignedChampions, war);
        try {
            await navigator.clipboard.writeText(text);
            toast({ title: "Markdown Copied", description: `${player.ingameName}'s briefing copied as Markdown.` });
        } catch {
            toast({ title: "Copy Failed", description: "Could not write to clipboard.", variant: "destructive" });
        }
    };

    if (!player) return null;

    const playerColor = getPlayerColor(player.id);
    const conflicts = assignedChampions.filter(champ => activeDefensePlan?.placements.some(
        p => p.defenderId === champ.id && p.playerId === player.id
    ));
    const fights = playerFights.map(f => ({
        id: f.id, battlegroup: f.battlegroup, node: f.node.nodeNumber,
        route: fightRoute(f.node.nodeNumber, war.mapType),
        attacker: f.attacker, defender: f.defender, notes: f.notes, masteryRequirements: f.masteryRequirements,
        modifiers: getActiveModifiers(f.node.allocations, war),
        prefights: (f.prefightChampions ?? []).map(pf => ({
            name: pf.name, provider: pf.player?.ingameName ?? null,
        })),
    }));

    return (
        <Dialog open={isOpen} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[92dvh] w-[96vw] max-w-[1080px] flex-col gap-0 overflow-hidden rounded-2xl border-slate-700 bg-[#070f1e] p-0 sm:rounded-2xl">
                <div className={styles.dialogHeader}>
                    <WarRouteArt />
                    <Avatar className="size-10 shrink-0 border-2 sm:size-12" style={{ borderColor: playerColor }}>
                        <AvatarImage src={player.avatar || undefined} />
                        <AvatarFallback className="bg-slate-900">{player.ingameName.substring(0, 2).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                        <DialogTitle className="truncate text-lg font-bold text-white sm:text-2xl">
                            <Link href={`/player/${player.id}`} onClick={() => onOpenChange(false)} className="hover:underline">
                                {player.ingameName}
                            </Link>
                        </DialogTitle>
                        <DialogDescription className="mt-1 text-xs text-sky-100 sm:text-sm">
                            Briefing · BG {player.battlegroup} · Tier {war.warTier}
                        </DialogDescription>
                    </div>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-10 gap-2 border-slate-600 bg-slate-950/60 px-3 hover:bg-slate-800"
                                aria-label="Share player briefing"
                            >
                                <Share className="h-3 w-3 sm:h-4 sm:w-4 text-indigo-400" />
                                <span className="hidden sm:inline">Share</span>
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56 bg-slate-950 border-slate-800 text-slate-200 z-[110]">
                            {!isReadOnly && onPublishPlayer && (
                                <DropdownMenuItem onSelect={onPublishPlayer} className="min-h-12 gap-2">
                                    <Smartphone className="h-4 w-4 text-sky-400" />
                                    <span>Publish to My War…<span className="block text-xs text-slate-400">Only this player · No Discord</span></span>
                                </DropdownMenuItem>
                            )}
                            {!isReadOnly && onDistributePlayer && player.battlegroup && (
                                <DropdownMenuItem
                                    onClick={() => onDistributePlayer(player.id, player.battlegroup!)}
                                    className="cursor-pointer focus:bg-slate-900 focus:text-white"
                                >
                                    <Send className="h-4 w-4 mr-2 text-indigo-400" />
                                    Send to Discord Thread
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onClick={handleCopyPlan} className="cursor-pointer focus:bg-slate-900 focus:text-white">
                                <Copy className="h-4 w-4 mr-2 text-emerald-400" />
                                Copy Text
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={handleCopyMarkdown} className="cursor-pointer focus:bg-slate-900 focus:text-white">
                                <Copy className="h-4 w-4 mr-2 text-sky-400" />
                                Copy Markdown
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={handleDownloadMyMap} disabled={isDownloading} className="cursor-pointer focus:bg-slate-900 focus:text-white">
                                {isDownloading ? <Loader2 className="animate-spin h-4 w-4 mr-2 text-amber-400" /> : <Download className="h-4 w-4 mr-2 text-amber-400" />}
                                Download Map
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Button variant="ghost" size="icon" aria-label="Close briefing" onClick={() => onOpenChange(false)}
                        className="size-10 shrink-0 rounded-lg bg-slate-950/40 text-slate-200 hover:bg-slate-800">
                        <X size={18} />
                    </Button>
                </div>
                <div className={styles.scroller}>
                    <WarBriefing planner fights={fights} team={assignedChampions} prefights={tasks} roster={player.roster}
                        masteryCheck={checkMasteries(player.id)}
                        videos={videos} conflicts={conflicts} teamLimit={war.mapType === "BIG_THING" ? 2 : 3}
                        onRemoveExtra={isReadOnly ? undefined : onRemoveExtra}>
                        {!isReadOnly && onAddExtra && (
                            <div className={styles.add}>
                                <span><Plus size={15} />Add synergy / extra</span>
                                <ChampionCombobox champions={champions} value=""
                                    onSelect={id => onAddExtra(player.id, Number(id))}
                                    placeholder="Select champion..."
                                    className="h-10 border-slate-700 bg-slate-950 text-sm hover:bg-slate-800" />
                            </div>
                        )}
                    </WarBriefing>
                </div>
                <p className={styles.disclaimer}>
                    {war.status === "PLANNING" ? "Current plan · May include unpublished changes" : "Final war assignments"}
                </p>
            </DialogContent>
        </Dialog>
    );
};
