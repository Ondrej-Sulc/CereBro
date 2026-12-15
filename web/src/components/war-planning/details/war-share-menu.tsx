import { useState } from "react";
import type { War, WarStatus } from "@prisma/client";
import { AlertTriangle, ChevronDown, Copy, Download, FileOutput, Hash, Loader2, Send, Share, Smartphone, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { WarProgress } from "../hooks/use-war-planning";
import styles from "./war-header.module.css";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getGuildChannels, DiscordChannel, getWarMapPng } from "@/app/planning/actions";

export interface WarShareProps {
  war: War;
  status: WarStatus;
  currentBattlegroup: number;
  warProgress?: WarProgress | null;
  onDistribute: (battlegroup?: number, targetChannelId?: string) => void;
  onPublish: () => void;
  onCopyBgText: () => void;
  onCopyBgMarkdown: () => void;
  fightsReady: boolean;
}

export function WarShareMenu({
  war, status, currentBattlegroup, warProgress, onDistribute, onPublish, onCopyBgText, onCopyBgMarkdown, fightsReady,
}: WarShareProps) {
  const { toast } = useToast();
  const publication = status === "PLANNING" && fightsReady ? warProgress?.[currentBattlegroup]?.publication : undefined;
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [channels, setChannels] = useState<DiscordChannel[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<string>("");
  const [isLoadingChannels, setIsLoadingChannels] = useState(false);

  const [isWarningDialogOpen, setIsWarningDialogOpen] = useState(false);
  const [pendingShare, setPendingShare] = useState<{ bg?: number, channelId?: string } | null>(null);


  const checkProgressAndShare = (bg?: number, channelId?: string) => {
    if (!fightsReady) return;
    const groups = bg ? [bg] : [1, 2, 3];
    if (groups.some(group => {
      const progress = warProgress?.[group];
      return !progress || progress.planned < progress.total;
    })) {
      setPendingShare({ bg, channelId });
      setIsWarningDialogOpen(true);
    } else {
      onDistribute(bg, channelId);
    }
  };

  const confirmShare = () => {
    if (pendingShare && fightsReady) onDistribute(pendingShare.bg, pendingShare.channelId);
    setIsWarningDialogOpen(false);
    setPendingShare(null);
  };

  const handleOpenShareDialog = async () => {
    setIsShareDialogOpen(true);
    setSelectedChannel("");

    if (channels.length === 0) {
      setIsLoadingChannels(true);
      try {
        const fetched = await getGuildChannels(war.allianceId);
        setChannels(fetched);
      } catch {
        toast({ title: "Failed to fetch channels", description: "Could not load Discord channels.", variant: "destructive" });
      } finally {
        setIsLoadingChannels(false);
      }
    }
  };

  const handleShareToChannel = () => {
    if (!selectedChannel) return;
    setIsShareDialogOpen(false);
    checkProgressAndShare(currentBattlegroup, selectedChannel);
  };

  const [isDownloading, setIsDownloading] = useState(false);

  const handleDownloadMap = async () => {
    try {
      setIsDownloading(true);
      const targetBg = currentBattlegroup;
      const base64 = await getWarMapPng(war.id, targetBg);

      const link = document.createElement('a');
      link.href = `data:image/png;base64,${base64}`;
      link.download = `war-map-bg${targetBg}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      toast({
        title: "Map Downloaded",
        description: `Battlegroup ${targetBg} overview map has been generated and downloaded.`,
      });
    } catch {
      toast({
        title: "Download Failed",
        description: "Could not generate map image.",
        variant: "destructive",
      });
    } finally {
      setIsDownloading(false);
    }
  };


  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={styles.share} aria-label="Share" title="Publish, share or export this plan">
            <span><Share size={16}/>Share<ChevronDown size={14}/></span>
            {publication && <small className={styles.mobileState}>{publication === "Unpublished changes" ? "Edits pending" : publication}</small>}
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={8} collisionPadding={10} className={styles.menu} aria-label="Share plan">
          {status === "PLANNING" && (
            <>
              <DropdownMenuItem disabled={!fightsReady} onSelect={onPublish} className={styles.publish}>
                <Smartphone size={19} />
                <span>Publish to My War<small>Website only · No Discord messages</small></span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuLabel><Send size={14}/>Discord</DropdownMenuLabel>
          {status === "PLANNING" && <p>Distributing to members also updates My War.</p>}
          <DropdownMenuItem disabled={!fightsReady} onSelect={() => checkProgressAndShare()}>
            <Users size={16} />Distribute to all members
          </DropdownMenuItem>
          {[1, 2, 3].map(bg => (
            <DropdownMenuItem disabled={!fightsReady} key={bg} onSelect={() => checkProgressAndShare(bg)}>
              <Send size={16} />Distribute to BG {bg}
              {bg === currentBattlegroup && <small className={styles.current}>Current</small>}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem disabled={!fightsReady} onSelect={handleOpenShareDialog}>
            <Hash size={16} />Post BG {currentBattlegroup} map to a channel…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuLabel><FileOutput size={14}/>Export BG {currentBattlegroup}</DropdownMenuLabel>
          <DropdownMenuItem disabled={!fightsReady} onSelect={onCopyBgText}><Copy size={16} />Copy as text</DropdownMenuItem>
          <DropdownMenuItem disabled={!fightsReady} onSelect={onCopyBgMarkdown}><Copy size={16} />Copy as Markdown</DropdownMenuItem>
          <DropdownMenuItem onSelect={handleDownloadMap} disabled={isDownloading}>
            {isDownloading ? <><Loader2 size={16} className="animate-spin" />Generating map…</> : <><Download size={16}/>Download map (PNG)</>}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={isWarningDialogOpen} onOpenChange={setIsWarningDialogOpen}>
        <DialogContent className={styles.dialog}>
            <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-amber-500">
                    <AlertTriangle className="h-5 w-5" />
                    Check before sharing
                </DialogTitle>
            </DialogHeader>
            <DialogDescription>Review the assignments before sending this plan to Discord.</DialogDescription>
            <ul className="space-y-2 text-sm text-slate-200">
              {(pendingShare?.bg ? [pendingShare.bg] : [1, 2, 3]).map(bg => {
                const progress = warProgress?.[bg];
                if (!progress) return <li key={bg}>Couldn’t verify BG {bg}.</li>;
                if (progress.planned >= progress.total) return null;
                return (
                  <li key={bg}>
                    <strong>BG {bg}</strong> · Missing assignments on nodes {progress.missingNodes.slice(0, 10).join(", ")}
                    {progress.missingNodes.length > 10 && "…"}
                  </li>
                );
              })}
            </ul>
            <DialogFooter>
                <Button variant="outline" onClick={() => setIsWarningDialogOpen(false)}>Cancel</Button>
                <Button variant="destructive" disabled={!fightsReady} onClick={confirmShare}>Distribute anyway</Button>
            </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isShareDialogOpen} onOpenChange={setIsShareDialogOpen}>
        <DialogContent className={styles.dialog}>
          <DialogHeader>
            <DialogTitle>Post BG {currentBattlegroup} to Discord</DialogTitle>
            <DialogDescription>
              Choose a channel for the map. This won’t change My War.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            {isLoadingChannels ? (
              <div className="flex items-center justify-center py-4 text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin mr-2" /> Loading channels...
              </div>
            ) : (
              <Select value={selectedChannel} onValueChange={setSelectedChannel}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a channel..." />
                </SelectTrigger>
                <SelectContent className="max-h-[300px]">
                  {channels.map(c => (
                    <SelectItem key={c.id} value={c.id}>#{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsShareDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleShareToChannel} disabled={!selectedChannel || isLoadingChannels || !fightsReady}>Share</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
