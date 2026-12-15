"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Smartphone } from "lucide-react";
import { publishMyWar, type PublicationReview } from "@/app/planning/publish-my-war";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

export type PublishTarget = { battlegroup: number; player?: { id: string; name: string } };

export function PublishMyWarDialog({ warId, target, onClose, onPublished }: {
  warId: string; target: PublishTarget; onClose: () => void; onPublished: () => void;
}) {
  const { toast } = useToast();
  const [bg, setBg] = useState<number | "all">(target.battlegroup);
  const [review, setReview] = useState<PublicationReview>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const playerId = target.player?.id;
  const audience = target.player?.name ?? (bg === "all" ? "all battlegroups" : `BG${bg}`);

  useEffect(() => {
    let active = true;
    publishMyWar({ warId, battlegroup: bg, playerId }).then(result => {
      if (!active) return;
      if ("review" in result) setReview(result.review);
      if ("error" in result) setMessage(result.error);
    }).catch(() => {
      if (active) setMessage("Could not load saved assignments. Close this window and try again.");
    });
    return () => { active = false; };
  }, [warId, bg, playerId]);

  async function publish() {
    if (!review || busy) return;
    setBusy(true);
    try {
      const result = await publishMyWar({ warId, battlegroup: bg, playerId, confirmation: review.confirmation });
      if ("published" in result) {
        toast({ title: "My War updated", description: `Updated for ${audience}. No Discord messages were sent.` });
        onPublished();
        onClose();
      } else if ("review" in result) {
        setReview(result.review);
        setMessage("The plan changed. Review the updated assignments before confirming again.");
      } else {
        setReview(undefined);
        setMessage(result.error);
      }
    } catch {
      setMessage("Could not confirm publication. Check the planner status before trying again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
      <DialogContent className="z-[120] w-[94vw] max-w-md max-h-[90dvh] overflow-y-auto rounded-xl border-slate-700 bg-slate-950 p-5 text-slate-100">
        <DialogHeader className="space-y-2 text-left">
          <DialogTitle className="flex items-center gap-2"><Smartphone className="h-5 w-5 text-sky-300" />Publish to My War</DialogTitle>
          <DialogDescription className="text-sm text-slate-300">
            Players will see the latest saved assignments on CereBro. No Discord messages will be sent.
          </DialogDescription>
        </DialogHeader>
        {target.player ? <p className="text-sm font-semibold">Only {target.player.name} · BG{bg}</p> : (
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-900 p-1" role="group" aria-label="Battlegroups to publish">
            {([1, 2, 3, "all"] as const).map(value => (
              <button type="button" key={value} aria-pressed={bg === value} disabled={busy}
                onClick={() => {
                  if (value === bg) return;
                  setReview(undefined);
                  setMessage("");
                  setBg(value);
                }}
                className={cn("min-h-11 rounded-lg text-sm font-semibold", bg === value
                  ? "bg-sky-400/20 text-sky-200 ring-1 ring-inset ring-sky-400/50" : "text-slate-400 hover:bg-slate-800")}>
                {value === "all" ? "All BGs" : `BG${value}`}
              </button>
            ))}
          </div>
        )}
        <div aria-live="polite" className="space-y-3 text-sm">
          {message && <p className="text-amber-200">{message}</p>}
          {!review && !message && <p className="flex items-center gap-2 text-slate-400"><Loader2 size={16} className="animate-spin" />Checking saved assignments…</p>}
          {review && (
            <>
              <p className="font-semibold">{review.players} {review.players === 1 ? "player" : "players"} · {review.fights} {review.fights === 1 ? "fight" : "fights"}</p>
              {review.removed > 0 && <p className="text-amber-200">This will remove {review.removed} previously published {review.removed === 1 ? "briefing" : "briefings"} for players who no longer have assignments.</p>}
              {review.missing.length > 0 && (
                <div className="space-y-1 rounded-lg border border-amber-400/30 bg-amber-400/10 p-3 text-amber-100">
                  <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} />Incomplete fights</p>
                  {review.missing.map(({ bg, nodes }) => (
                    <p key={bg}>BG{bg} · {nodes.length} incomplete on {nodes.length === 1 ? "node" : "nodes"} {nodes.slice(0, 8).join(", ")}{nodes.length > 8 && "…"}</p>
                  ))}
                </div>
              )}
              <p className="text-slate-400">Later edits stay in the planner until you publish or distribute again.</p>
            </>
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button className="min-h-11 bg-sky-400 text-slate-950 hover:bg-sky-300" disabled={!review || busy} onClick={publish}>
            {busy ? "Publishing…" : review?.players === 0 ? "Remove briefings" : review?.missing.length ? "Publish anyway" :
              target.player ? "Publish for player" : bg === "all" ? "Publish all battlegroups" : `Publish BG${bg}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
