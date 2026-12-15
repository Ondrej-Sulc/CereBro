import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { Skull, Swords, Trophy, TrendingUp, ChevronDown, ChevronRight, Video, Shield } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { getChampionClassColors } from "@/lib/championClassHelper";
import { PlayerStats } from "../types";

interface CombatHistoryDialogProps {
  player: PlayerStats | null;
  onClose: () => void;
}

export function CombatHistoryDialog({ player, onClose }: CombatHistoryDialogProps) {
  const [expandedWars, setExpandedWars] = useState<Record<string, boolean>>({});

  const toggleWar = (warId: string) => {
    const isCurrentlyExpanded = expandedWars[warId] ?? true;
    setExpandedWars(prev => ({
      ...prev,
      [warId]: !isCurrentlyExpanded
    }));
  };

  // Reset expanded wars when player changes (though the dialog remounts usually, this is safe)
  if (!player) return null;

  return (
    <Dialog
        open={!!player}
        onOpenChange={(open) => !open && onClose()}
      >
        <DialogContent className="bg-slate-950/95 border-slate-800 text-slate-200 max-w-2xl max-h-[90vh] flex flex-col backdrop-blur-xl shadow-[0_0_50px_rgba(0,0,0,0.5)] p-0 gap-0 overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-32 bg-gradient-to-b from-slate-900/50 via-transparent to-transparent pointer-events-none" />
          
          <DialogHeader className="p-3 sm:p-6 sm:pb-4 border-b border-slate-800/60 relative z-10 bg-slate-900/40 shrink-0">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-4">
                    <>
                    <div className="relative">
                        <Avatar className="h-16 w-16 border-none shadow-2xl ring-2 ring-slate-800 bg-slate-900">
                            <AvatarImage src={player.avatar || undefined} />
                            <AvatarFallback className="text-xl bg-slate-800 text-slate-400 font-black">
                            {player.playerName.substring(0, 2).toUpperCase()}
                            </AvatarFallback>
                        </Avatar>
                        <div className="absolute -bottom-1 -right-1 bg-slate-950 border border-slate-800 rounded-full p-1 shadow-lg">
                            <TrendingUp className="w-4 h-4 text-emerald-400" />
                        </div>
                    </div>
                    <div className="flex min-w-0 flex-col">
                        <DialogTitle className="truncate text-2xl sm:text-3xl font-black uppercase italic tracking-tighter text-white">
                            <Link href={`/player/${player.playerId}`} onClick={onClose} className="hover:text-sky-400 hover:underline underline-offset-4 transition-colors">
                                {player.playerName}
                            </Link>
                        </DialogTitle>
                        <DialogDescription className="text-sm text-slate-500 font-black uppercase tracking-[0.2em] flex items-center gap-2">
                            <span className="text-amber-500">Combat History</span>
                            <span className="opacity-30">|</span>
                            <span>BG {player.battlegroup}</span>
                        </DialogDescription>
                    </div>
                    </>
                </div>
                
                <div className="grid grid-cols-3 items-stretch gap-2 sm:flex sm:items-center sm:gap-4">
                    <div className={cn(
                        "text-center border rounded-lg px-1 sm:px-4 py-2 min-w-0 sm:min-w-[80px]",
                        player.grade === 'S' ? "bg-yellow-950/30 border-yellow-500/40" : player.grade === 'A' ? "bg-emerald-950/30 border-emerald-500/40" : player.grade === 'B' ? "bg-sky-950/30 border-sky-500/40" : "bg-slate-950/50 border-slate-800/60"
                    )}>
                        <div className="text-xs font-black text-slate-500 uppercase mb-0.5">Rating</div>
                        <div className={cn(
                            "text-lg font-black italic font-mono",
                            player.grade === 'S' ? "text-yellow-400" : player.grade === 'A' ? "text-emerald-400" : player.grade === 'B' ? "text-sky-400" : player.grade === 'C' ? "text-slate-300" : "text-red-400"
                        )}>
                            {player.grade} {player.normalizedRating.toFixed(0)}
                        </div>
                    </div>
                    <div className="text-center bg-slate-950/50 border border-slate-800/60 rounded-lg px-1 sm:px-4 py-2 min-w-0 sm:min-w-[100px]">
                        <div className="text-xs font-black text-slate-500 uppercase mb-0.5">Solo rate</div>
                        <div className="text-lg font-black italic text-emerald-400 font-mono">
                            {Math.max(0, ((player.fights - (player.nonSolos ?? player.deaths)) / (player.fights || 1)) * 100).toFixed(0)}%
                        </div>
                    </div>
                    <div className="text-center bg-slate-950/50 border border-slate-800/60 rounded-lg px-1 sm:px-4 py-2 min-w-0 sm:min-w-[100px]">
                        <div className="text-xs font-black text-slate-500 uppercase mb-0.5">Fights / Deaths</div>
                        <div className="text-lg font-black italic font-mono">
                            <span className="text-slate-200">{player.fights}</span>
                            <span className="text-slate-600 mx-1">/</span>
                            <span className="text-red-400">{player.deaths}</span>
                        </div>
                    </div>
                </div>
            </div>
          </DialogHeader>

          <div className="p-3 sm:p-6 relative z-10 min-h-0 overflow-y-auto flex-1 custom-scrollbar">
            {!!player.sharedFights && <div className="mb-4 rounded-lg border border-sky-900 bg-sky-950/30 p-3 text-sm text-sky-100">
              <strong>{!!player.estimatedFights && "≈"}{Number((player.fightCredit ?? 0).toFixed(2))} fight credit</strong> · {player.sharedFights} shared · {player.cleanups ?? 0} {player.cleanups === 1 ? 'cleanup' : 'cleanups'}
              {!!player.estimatedFights && <p className="mt-1 text-xs text-slate-300">≈ includes estimated equal splits</p>}
            </div>}
            <div className="space-y-4">
            {player.warStats
                .sort((a, b) => b.warNumber - a.warNumber)
                .map((war) => {
                    const isExpanded = expandedWars[war.warId] ?? true;
                    return (
                        <Card
                            key={war.warId}
                            className="bg-slate-950/40 border-slate-800/60 overflow-hidden shadow-lg group/war hover:border-slate-700 transition-colors"
                        >
                            <CardHeader 
                                className="py-3 px-4 border-b border-slate-800/40 bg-slate-900/40 group-hover/war:bg-slate-900/60 transition-colors cursor-pointer"
                                onClick={() => toggleWar(war.warId)}
                            >
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2 text-left">
                                    <div className="size-8 sm:size-10 shrink-0 rounded bg-slate-950 border border-slate-800 flex items-center justify-center font-mono font-black text-sm text-amber-500">
                                        {war.warNumber}
                                    </div>
                                    <div className="flex min-w-0 flex-col">
                                        <span className="text-xs font-bold text-slate-400 uppercase">Opponent</span>
                                        <span className="truncate text-sm sm:text-base font-black uppercase italic text-slate-200 tracking-tight">
                                            {war.opponent || "Unknown"}
                                        </span>
                                    </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-2 sm:gap-6">
                                    <div className="hidden sm:flex flex-col items-end">
                                        <span className="text-xs font-black text-slate-500 uppercase">Fights</span>
                                        <span className="text-base font-mono font-black italic text-slate-300">
                                            {war.fights}
                                        </span>
                                    </div>
                                    <div className="flex flex-col items-end">
                                        <span className="text-xs font-black text-slate-500 uppercase">War Result</span>
                                        <div className={cn(
                                            "text-sm sm:text-base font-mono font-black italic flex items-center gap-1.5",
                                            war.deaths === 0 ? "text-emerald-400" : "text-red-400"
                                        )}>
                                            {war.deaths > 0 && <Skull className="w-4 h-4" />}
                                            {war.deaths === 0 ? (war.fightDetails.some(f => f.attempt) ? "NO DEATHS" : "SOLO") : `${war.deaths} DEATH${war.deaths > 1 ? "S" : ""}`}
                                        </div>
                                    </div>
                                    {isExpanded ? <ChevronDown className="w-5 h-5 text-slate-600" /> : <ChevronRight className="w-5 h-5 text-slate-600" />}
                                </div>
                            </div>
                            </CardHeader>
                            {isExpanded && (
                                <CardContent className="p-0 animate-in slide-in-from-top-2 duration-300">
                                    <div className="divide-y divide-slate-800/30">
                                        {war.fightDetails.map((fight, idx) => (
                                        <div
                                            key={idx}
                                            className="flex flex-wrap items-center justify-between gap-2 py-3 px-3 sm:px-4 hover:bg-slate-800/20 transition-colors"
                                        >
                                            <div className="flex min-w-0 max-w-full items-center gap-2 sm:gap-5">
                                            <div className="size-9 sm:size-11 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-center font-mono font-black text-base text-slate-500 shrink-0">
                                                {fight.nodeNumber}
                                            </div>

                                            <div className="flex min-w-0 items-center gap-4">
                                                <div className="flex min-w-0 items-center bg-slate-900/80 rounded-full pl-1.5 pr-3 sm:pr-5 py-1.5 border border-slate-800 shadow-inner group/pill">
                                                    <div className="relative shrink-0">
                                                        <div className={cn("absolute inset-0 rounded-full blur-sm opacity-40", getChampionClassColors(fight.attackerClass).bg)} />
                                                        <Avatar className={cn("h-10 w-10 border-none bg-slate-950 shadow-md relative", getChampionClassColors(fight.attackerClass).border)}>
                                                            <AvatarImage src={fight.attackerImageUrl} />
                                                            <AvatarFallback className="text-xs font-black">
                                                                {fight.attackerName.substring(0, 2).toUpperCase()}
                                                            </AvatarFallback>
                                                        </Avatar>
                                                        {fight.isAttackerTactic && (
                                                            <div className="absolute -top-1 -left-1 bg-emerald-950/90 rounded-full border border-emerald-500 flex items-center justify-center w-4 h-4 shadow-lg shadow-black z-10">
                                                                <Swords className="w-2 h-2 text-emerald-400" />
                                                            </div>
                                                        )}
                                                    </div>
                                                    
                                                    <div className="mx-3 flex flex-col items-center">
                                                        <span className="text-[10px] font-black text-slate-600 uppercase">VS</span>
                                                    </div>

                                                    <div className="flex items-center gap-3">
                                                        <div className="relative shrink-0">
                                                            <div className={cn("absolute inset-0 rounded-full blur-sm opacity-40", getChampionClassColors(fight.defenderClass).bg)} />
                                                            <Avatar className={cn("h-10 w-10 border-none bg-slate-950 shadow-md relative", getChampionClassColors(fight.defenderClass).border)}>
                                                                <AvatarImage src={fight.defenderImageUrl} />
                                                                <AvatarFallback className="text-xs font-black">
                                                                    {fight.defenderName.substring(0, 2).toUpperCase()}
                                                                </AvatarFallback>
                                                            </Avatar>
                                                            {fight.isDefenderTactic && (
                                                                <div className="absolute -top-1 -left-1 bg-red-950/90 rounded-full border border-red-500 flex items-center justify-center w-4 h-4 shadow-lg shadow-black z-10">
                                                                    <Shield className="w-2 h-2 text-red-400" />
                                                                </div>
                                                            )}
                                                        </div>
                                                        <span className={cn(
                                                            "min-w-0 break-words text-sm font-black uppercase italic tracking-tighter pr-1",
                                                            getChampionClassColors(fight.defenderClass).text
                                                        )}>
                                                            {fight.defenderName}
                                                        </span>
                                                    </div>
                                                </div>
                                            </div>
                                            </div>
                                            
                                            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:gap-4">
                                                <div className="flex flex-wrap items-center gap-3">
                                                    <span className={cn(
                                                        "text-xs font-mono font-black min-w-[40px] text-right",
                                                        fight.fightScore > 0 ? "text-emerald-500" : fight.fightScore < 0 ? "text-red-400" : "text-slate-500"
                                                    )} title={`Node: ${fight.nodeDifficulty.toFixed(2)} × Def: ${fight.defenderDifficulty.toFixed(2)} × Type: ${fight.nodeTypeMultiplier.toFixed(2)}`}>
                                                        {fight.fightScore >= 0 ? '+' : ''}{fight.fightScore.toFixed(2)}
                                                    </span>
                                                    {fight.attempt && <span className="text-xs font-semibold text-sky-200">{fight.attempt} · {fight.share}</span>}
                                                    {fight.deaths > 0 ? (
                                                        <div className="flex items-center gap-1.5 text-red-400 text-sm font-black uppercase italic tracking-tighter">
                                                            <Skull className="w-3.5 h-3.5" />
                                                            {fight.deaths} Death{fight.deaths > 1 ? "s" : ""}
                                                        </div>
                                                    ) : (
                                                        fight.attempt ? null : <div className="flex items-center gap-2 text-emerald-500 text-sm font-black uppercase italic tracking-tighter">
                                                            <Trophy className="w-3.5 h-3.5" />
                                                            Solo
                                                        </div>
                                                    )}
                                                </div>
                                                
                                                {(fight.videoIds || (fight.videoId ? [fight.videoId] : [])).map((id, index) => (
                                                    <Link 
                                                        key={id} href={`/war-videos/${id}`}
                                                        target="_blank" 
                                                        rel="noopener noreferrer"
                                                        className="p-2 ml-2 bg-sky-600/20 border border-sky-600/50 rounded-full hover:bg-sky-600 text-sky-300 hover:text-white transition-all duration-300 group/video shadow-md shadow-sky-500/10 hover:shadow-sky-500/30"
                                                        title={`Watch fight video ${index + 1}`} aria-label={`Watch fight video ${index + 1}`}
                                                        onClick={(e) => e.stopPropagation()}
                                                    >
                                                        <Video className="w-4 h-4 group-hover/video:scale-110 transition-transform" />
                                                    </Link>
                                                ))}
                                            </div>
                                        </div>
                                        ))}
                                    </div>
                                </CardContent>
                            )}
                        </Card>
                    );
                })}
            </div>
          </div>
          
          <div className="px-3 sm:px-6 py-3 border-t border-slate-800/60 bg-slate-900/30 relative z-10 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-1 text-xs font-mono">
                <div className="flex flex-wrap items-center gap-2 sm:gap-4">
                    <span className="hidden sm:inline text-slate-500 font-black uppercase tracking-wider">Breakdown</span>
                    <span className="text-slate-400">Fights: <span className="text-slate-300 font-black">{player.ratingBreakdown.baseFightScore.toFixed(2)}</span></span>
                    <span className="text-slate-400">Solo Bonus: <span className={cn("font-black", player.ratingBreakdown.soloBonus >= 0 ? "text-emerald-400" : "text-red-400")}>{player.ratingBreakdown.soloBonus >= 0 ? '+' : ''}{player.ratingBreakdown.soloBonus.toFixed(2)}</span></span>
                </div>
                <span className="text-slate-400">Per Fight: <span className="text-white font-black">{player.ratingBreakdown.ratingPerFight.toFixed(2)}</span></span>
            </div>
          </div>

          <div className="p-2 sm:p-4 border-t border-slate-800/60 bg-slate-950 relative z-50 shrink-0 flex justify-end">
            <DialogClose asChild>
                <button 
                    className="bg-slate-900 hover:bg-slate-800 border border-slate-800 px-6 py-2 rounded-lg text-sm font-black uppercase tracking-[0.2em] text-slate-400 transition-all hover:text-white"
                >
                    Close Log
                </button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
  );
}
