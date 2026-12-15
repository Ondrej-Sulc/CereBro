"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { summarizeWarDeaths } from "@/lib/war-death-summary";
import { WarDeathSummaryDialog } from "./war-death-summary-dialog";
import { WarFight, War, WarStatus } from "@prisma/client";
import { Champion } from "@/types/champion";
import { cn } from "@/lib/utils";
import { PlayerWithRoster, SeasonBanWithChampion, WarBanWithChampion } from "@cerebro/core/data/war-planning/types";
import type { ActiveDefensePlan } from "@cerebro/core/data/war-planning/types";
import { useWarPlanning } from "./hooks/use-war-planning";
import { WarHeader } from "./details/war-header";
import { PublishMyWarDialog, type PublishTarget } from "./details/publish-my-war-dialog";
import { DefenderImportDialog } from "./details/defender-import-dialog";
import { DefenderImportUnlockDialog } from "./details/defender-import-unlock-dialog";
import { WarTabs } from "./details/war-tabs";
import { DesktopSidebar } from "./details/desktop-sidebar";
import { PlayerListPanel } from "./details/player-list-panel";
import { MobileSheet } from "./details/mobile-sheet";
import { CloseWarDialog } from "./close-war-dialog";
import { PlayerBriefingModal } from "./details/player-briefing-modal";
import { useToast } from "@/hooks/use-toast";
import { distributePlan, type WarMutationResult } from "@/app/planning/actions";
import { exportBattlegroupText, exportBattlegroupMarkdown } from "@/lib/war-plan-export";
import { PlayerColorProvider } from "./player-color-context";
import { PlayerPaletteStyle } from "@/lib/player-colors";
import { parseMissingDiscordChannelMessage } from "@/lib/discord-config-validation";
import { MissingDiscordConfigDialog } from "@/components/alliance/missing-discord-config-dialog";
import type { WarDefenseImportAccess } from "@/lib/war-defense-import-access";

interface WarDetailsClientProps {
  war: War;
  warId: string;
  updateWarFight: (updatedFight: Partial<WarFight> & { 
    prefightUpdates?: { championId: number; playerId?: string | null }[] 
  }) => Promise<{ success: boolean; error?: string }>;
  updateWarStatus: (warId: string, status: WarStatus) => Promise<WarMutationResult>;
  champions: Champion[];
  players: PlayerWithRoster[];
  seasonBans: SeasonBanWithChampion[];
  warBans: WarBanWithChampion[];
  defenderImportAccess: WarDefenseImportAccess | null;
  isOfficer?: boolean;
  canConfigureDiscord?: boolean;
  bgColors?: Record<number, string>;
  activeDefensePlan?: ActiveDefensePlan | null;
  userBattlegroup?: number | null;
  paletteStyle?: PlayerPaletteStyle;
  initialBattlegroup?: number;
  initialNodeNumber?: number;
  latestHistorySeason: number | null;
}

export default function WarDetailsClient(props: WarDetailsClientProps) {
  const { toast } = useToast();
  const isReadOnly = !props.isOfficer;
  const {
    // State
    rightPanelState,
    setRightPanelState,
    activeTab,
    setActiveTab,
    isFullscreen,
    setIsFullscreen,
    selectedNodeId,
    selectedFight,
    selectedPlayerId, 
    setSelectedPlayerId, 
    currentFights,
    extraChampions, 
    status,
    isUpdatingStatus,
    isCloseDialogOpen,
    setIsCloseDialogOpen,
    loadingFights,
    fightsReady,
    activeTactic,
    historyFilters,
    setHistoryFilters,
    historyCache,
    currentBattlegroup,
    validationError,
    warProgress,
    // Bans
    seasonBans,
    warBans,

    // Handlers
    handleToggleStatus,
    handleCloseSuccess,
    handleNodeClick,
    handleNavigateNode,
    handleEditorClose,
    toggleTools,
    handleSaveFight,
    handleAddExtra,
    handleRemoveExtra,
    handleAddWarBan,
    handleRemoveWarBan,
    fightsError,
    deathSummaryLoading,
    deathSummaryError,
    refreshFights,
  } = useWarPlanning(props);

  // A missing fight can only be treated as a new placement after this BG loads.
  const panelReadOnly = isReadOnly || (rightPanelState === "editor" && !selectedFight && !fightsReady);

  const deathSummaries = useMemo(() => summarizeWarDeaths([{ ...props.war, fights: currentFights.flatMap(f => [f, ...(f.attempts ?? [])]) }]), [props.war, currentFights]);

  const [isDesktop, setIsDesktop] = useState(true);
  const [publishTarget, setPublishTarget] = useState<PublishTarget | null>(null);
  const [isPlayerPanelOpen, setIsPlayerPanelOpen] = useState(true); // Default open
  const [highlightedPlayerId, setHighlightedPlayerId] = useState<string | null>(null);
  const [missingDiscordConfig, setMissingDiscordConfig] = useState<{
    missingBattlegroups: number[];
    context: "attack-plan";
  } | null>(null);
  const [pendingDistribution, setPendingDistribution] = useState<{
    battlegroup?: number;
    targetChannelId?: string;
    targetPlayerId?: string;
  } | null>(null);

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((prev: boolean) => !prev);
  }, [setIsFullscreen]);

  const handleTogglePlayerPanel = useCallback(() => {
    if (isDesktop) {
        setIsPlayerPanelOpen(prev => !prev);
    } else {
        setRightPanelState(prev => prev === 'roster' ? 'closed' : 'roster');
    }
  }, [isDesktop, setRightPanelState]);

  const handleCopyBgText = useCallback(async () => {
    const text = exportBattlegroupText(currentFights, props.war, currentBattlegroup);
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `BG${currentBattlegroup} Plan Copied`, description: "Text plan copied to clipboard." });
    } catch {
      toast({ title: "Copy Failed", description: "Could not write to clipboard.", variant: "destructive" });
    }
  }, [currentFights, props.war, currentBattlegroup, toast]);

  const handleCopyBgMarkdown = useCallback(async () => {
    const text = exportBattlegroupMarkdown(currentFights, props.war, currentBattlegroup);
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: `BG${currentBattlegroup} Plan Copied`, description: "Markdown plan copied to clipboard." });
    } catch {
      toast({ title: "Copy Failed", description: "Could not write to clipboard.", variant: "destructive" });
    }
  }, [currentFights, props.war, currentBattlegroup, toast]);

  const handleDistribute = useCallback(async (battlegroup?: number, targetChannelId?: string) => {
    try {
        const result = await distributePlan(props.warId, battlegroup, targetChannelId);
        if (!result.success) {
            const missing = parseMissingDiscordChannelMessage(result.error);
            if (missing && missing.context === "attack-plan") {
                setPendingDistribution({ battlegroup, targetChannelId });
                setMissingDiscordConfig({
                    missingBattlegroups: missing.missingBattlegroups,
                    context: "attack-plan",
                });
                return;
            }
            throw new Error(result.error);
        }
        toast({
            title: "Plan Distribution Started",
            description: `Distribution job queued for ${battlegroup ? `Battlegroup ${battlegroup}` : 'all battlegroups'}${targetChannelId ? ' to custom channel' : ''}.`,
        });
    } catch (e: unknown) {
        const error = e as Error;
        const missing = parseMissingDiscordChannelMessage(error.message);
        if (missing && missing.context === "attack-plan") {
            setPendingDistribution({ battlegroup, targetChannelId });
            setMissingDiscordConfig({
                missingBattlegroups: missing.missingBattlegroups,
                context: "attack-plan",
            });
            return;
        }
        toast({
            title: "Distribution Failed",
            description: error.message,
            variant: "destructive",
        });
    }
  }, [props.warId, toast]);

  const retryPendingDistribution = useCallback(async () => {
    if (!pendingDistribution) return;
    const request = pendingDistribution;

    try {
      const result = await distributePlan(props.warId, request.battlegroup, request.targetChannelId, request.targetPlayerId);
      if (!result.success) {
        const missing = parseMissingDiscordChannelMessage(result.error);
        if (missing && missing.context === "attack-plan") {
          setPendingDistribution(request);
          setMissingDiscordConfig({
            missingBattlegroups: missing.missingBattlegroups,
            context: "attack-plan",
          });
          return;
        }
        throw new Error(result.error);
      }
      setPendingDistribution(null);
      setMissingDiscordConfig(null);
      toast({
        title: "Plan Distribution Started",
        description: `Distribution job queued for ${request.battlegroup ? `Battlegroup ${request.battlegroup}` : 'all battlegroups'}.`,
      });
    } catch (e: unknown) {
      const error = e as Error;
      const missing = parseMissingDiscordChannelMessage(error.message);
      if (missing && missing.context === "attack-plan") {
        setPendingDistribution(request);
        setMissingDiscordConfig({
          missingBattlegroups: missing.missingBattlegroups,
          context: "attack-plan",
        });
        return;
      }
      toast({
        title: "Distribution Failed",
        description: error.message,
        variant: "destructive",
      });
    }
  }, [pendingDistribution, props.warId, toast]);

  const handleDistributePlayer = useCallback(async (playerId: string, battlegroup: number) => {
    try {
        const result = await distributePlan(props.warId, battlegroup, undefined, playerId);
        if (!result.success) {
            const missing = parseMissingDiscordChannelMessage(result.error);
            if (missing && missing.context === "attack-plan") {
                setPendingDistribution({ battlegroup, targetPlayerId: playerId });
                setMissingDiscordConfig({
                    missingBattlegroups: missing.missingBattlegroups,
                    context: "attack-plan",
                });
                return;
            }
            throw new Error(result.error);
        }
        toast({
            title: "Plan Distribution Started",
            description: `Distribution job queued for player's thread.`,
        });
    } catch (e: unknown) {
        const error = e as Error;
        const missing = parseMissingDiscordChannelMessage(error.message);
        if (missing && missing.context === "attack-plan") {
            setPendingDistribution({ battlegroup, targetPlayerId: playerId });
            setMissingDiscordConfig({
                missingBattlegroups: missing.missingBattlegroups,
                context: "attack-plan",
            });
            return;
        }
        toast({
            title: "Distribution Failed",
            description: error.message,
            variant: "destructive",
        });
    }
  }, [props.warId, toast]);

  const handleAddExtraWithToast = useCallback((playerId: string, championId: number, starLevel?: number) => {
      handleAddExtra(playerId, championId);
      
      const champ = props.champions.find(c => c.id === championId);
      const player = props.players.find(p => p.id === playerId);
      
      if (champ && player) {
           toast({
              title: "Champion Added",
              description: `Added ${champ.name} to ${player.ingameName}'s extra assignments.`,
          });
      }
  }, [handleAddExtra, props.champions, props.players, toast]);

  const isRosterVisible = isDesktop ? isPlayerPanelOpen : rightPanelState === 'roster';

  useEffect(() => {
    const checkDesktop = () => setIsDesktop(window.innerWidth >= 1024);
    checkDesktop();
    window.addEventListener('resize', checkDesktop);
    return () => window.removeEventListener('resize', checkDesktop);
  }, []);

  const selectedPlayer = props.players.find(p => p.id === selectedPlayerId) || null;

  return (
    <PlayerColorProvider players={props.players} paletteStyle={props.paletteStyle}>
      <div className={cn(
          "war-planner flex w-full overflow-hidden bg-slate-950",
          isFullscreen ? "fixed inset-0 z-[100] h-dvh" : "h-[calc(100dvh-var(--site-header-height))]",
          isDesktop ? "flex-row" : "flex-col"
      )}>
        {/* Briefing Modal */}
        <MissingDiscordConfigDialog
          open={!!missingDiscordConfig}
          onOpenChange={(open) => {
            if (!open) {
              setMissingDiscordConfig(null);
              setPendingDistribution(null);
            }
          }}
          missingBattlegroups={missingDiscordConfig?.missingBattlegroups ?? []}
          context="attack-plan"
          canConfigure={props.canConfigureDiscord ?? false}
          onConfigured={retryPendingDistribution}
        />

        {/* Briefing Modal */}
        <PlayerBriefingModal
            isOpen={!!selectedPlayerId}
            onOpenChange={(open) => !open && setSelectedPlayerId(null)}
            player={selectedPlayer}
            currentFights={currentFights}
            extraChampions={extraChampions}
            war={props.war}
            champions={props.champions}
            activeDefensePlan={props.activeDefensePlan}
            isReadOnly={isReadOnly}
            onAddExtra={handleAddExtraWithToast}
            onRemoveExtra={handleRemoveExtra}
            onDistributePlayer={handleDistributePlayer}
            onPublishPlayer={selectedPlayer && status === "PLANNING" ? () => setPublishTarget({
              battlegroup: currentBattlegroup, player: { id: selectedPlayer.id, name: selectedPlayer.ingameName },
            }) : undefined}
        />
        {!isReadOnly && status === "PLANNING" && publishTarget && (
          <PublishMyWarDialog warId={props.warId} target={publishTarget}
            onClose={() => setPublishTarget(null)} onPublished={refreshFights} />
        )}

        {/* Close War Dialog */}
        <CloseWarDialog 
          war={props.war}
          open={isCloseDialogOpen}
          onOpenChange={setIsCloseDialogOpen}
          onSuccess={handleCloseSuccess}
        />

        {/* Left Panel (Player Roster) - Desktop Only for now */}
        <PlayerListPanel 
          isOpen={isPlayerPanelOpen}
          onToggle={handleTogglePlayerPanel}
          players={props.players}
          currentFights={currentFights}
          extraChampions={extraChampions} 
          onAddExtra={handleAddExtraWithToast} 
          onRemoveExtra={handleRemoveExtra} 
          champions={props.champions} 
          highlightedPlayerId={highlightedPlayerId}
          onHighlightPlayer={setHighlightedPlayerId}
          onSelectPlayer={setSelectedPlayerId}
          isDesktop={isDesktop}
          currentBattlegroup={currentBattlegroup}
          war={props.war}
          isReadOnly={isReadOnly}
          activeDefensePlan={props.activeDefensePlan}
        />

        {/* Main Content Area (WarHeader + WarTabs/WarMap) */}
        <div className={cn(
            "flex-1 flex flex-col min-w-0 min-h-0",
        )}>
          <div className={cn(
              "flex-1 flex flex-col min-h-0",
              !isFullscreen && "p-3 sm:px-4 border-b border-slate-800"
          )}>
            <WarHeader 
              war={props.war}
              status={status}
              isUpdatingStatus={isUpdatingStatus}
              onToggleStatus={handleToggleStatus}
              rightPanelState={rightPanelState}
              onToggleTools={toggleTools}
              players={props.players}
              champions={props.champions}
              currentBattlegroup={currentBattlegroup}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              isFullscreen={isFullscreen}
              seasonBans={seasonBans}
              warBans={warBans}
              onAddWarBan={handleAddWarBan}
              onRemoveWarBan={handleRemoveWarBan}
              onAddExtra={handleAddExtraWithToast}
              onDistribute={handleDistribute}
              onPublish={() => setPublishTarget({ battlegroup: currentBattlegroup })}
              assignedChampions={currentFights
                  .filter(f => f.player?.id && f.attackerId)
                  .map(f => ({ playerId: f.player!.id, championId: f.attackerId! }))
              }
              activeTag={activeTactic?.attackTag}
              activeDefensePlan={props.activeDefensePlan}
              isReadOnly={isReadOnly}
              bgColors={props.bgColors}
              warProgress={warProgress}
              onCopyBgText={handleCopyBgText}
              onCopyBgMarkdown={handleCopyBgMarkdown}
              deathSummaryTrigger={<WarDeathSummaryDialog summary={deathSummaries[0]} battlegroup={currentBattlegroup} loading={deathSummaryLoading} error={deathSummaryError} onSelectNode={handleNodeClick} />}
              defenderImportTrigger={!isReadOnly && status === "PLANNING" && props.war.mapType === "STANDARD" && props.defenderImportAccess && (
                props.defenderImportAccess.mode !== "locked"
                  ? <DefenderImportDialog
                      key={`${props.warId}-${currentBattlegroup}`}
                      warId={props.warId}
                      battlegroup={currentBattlegroup}
                      accessMode={props.defenderImportAccess.mode}
                      champions={props.champions}
                      onSaved={refreshFights}
                    />
                  : <DefenderImportUnlockDialog allianceId={props.war.allianceId} support={props.defenderImportAccess.support} />
              )}
            />
            
            <WarTabs 
              activeTab={activeTab}
              onTabChange={setActiveTab}
              isFullscreen={isFullscreen}
              loadingFights={loadingFights}
              currentFights={currentFights}
              warId={props.warId}
              war={props.war}
              mapType={props.war.mapType}
              selectedNodeId={selectedNodeId}
              historyFilters={historyFilters}
              activeTactic={activeTactic}
              onNodeClick={handleNodeClick}
              onToggleFullscreen={handleToggleFullscreen}
              rightPanelState={rightPanelState}
              highlightedPlayerId={highlightedPlayerId}
              onTogglePlayerPanel={handleTogglePlayerPanel}
              isPlayerPanelOpen={isRosterVisible}
              hideTabsList={true}
              bgColors={props.bgColors}
              warProgress={warProgress}
            />
          </div>
        </div>

        {/* Conditional Sidebar / MobileSheet rendering */}
        {isDesktop ? (
          <DesktopSidebar 
            rightPanelState={rightPanelState}
            players={props.players}
            champions={props.champions}
            war={props.war}
            warId={props.warId}
            currentBattlegroup={currentBattlegroup}
            selectedNodeId={selectedNodeId}
            selectedFight={selectedFight}
            activeTactic={activeTactic}
            historyFilters={historyFilters}
            onHistoryFiltersChange={setHistoryFilters}
            historyCache={historyCache}
            onClose={handleEditorClose}
            onNavigate={handleNavigateNode}
            onSave={handleSaveFight}
            onAttemptsSaved={refreshFights}
            seasonBans={seasonBans}
            warBans={warBans}
            onAddExtra={handleAddExtraWithToast}
            currentFights={currentFights}
            extraChampions={extraChampions}
            isReadOnly={panelReadOnly}
            activeDefensePlan={props.activeDefensePlan}
            error={validationError || fightsError}
          />
        ) : (
          // MobileSheet now rendered directly within the flex-col layout
          <MobileSheet 
            isDesktop={isDesktop} 
            rightPanelState={rightPanelState}
            selectedNodeId={selectedNodeId}
            selectedFight={selectedFight}
            warId={props.warId}
            war={props.war}
            champions={props.champions}
            players={props.players}
            activeTactic={activeTactic}
            historyFilters={historyFilters}
            onHistoryFiltersChange={setHistoryFilters}
            historyCache={historyCache}
            onClose={handleEditorClose}
            onNavigate={handleNavigateNode}
            onSave={handleSaveFight}
            onAttemptsSaved={refreshFights}
            seasonBans={seasonBans}
            warBans={warBans}
            // Roster props
            currentFights={currentFights}
            highlightedPlayerId={highlightedPlayerId}
            onHighlightPlayer={setHighlightedPlayerId}
            selectedPlayerId={selectedPlayerId}
            onSelectPlayer={setSelectedPlayerId}
            currentBattlegroup={currentBattlegroup}
            extraChampions={extraChampions}
            onAddExtra={handleAddExtraWithToast}
            onRemoveExtra={handleRemoveExtra}
            isReadOnly={panelReadOnly}
            activeDefensePlan={props.activeDefensePlan}
            error={validationError || fightsError}
          />
        )}
      </div>
    </PlayerColorProvider>
  );
}
