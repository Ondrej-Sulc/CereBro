"use client";

import { Lock } from "lucide-react";
import { AllianceFunding } from "@/components/alliance/alliance-funding";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents } from "@/lib/observability/events";
import type { AllianceScreenshotUnlockStatus } from "@/lib/support-status";

const euros = new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR", minimumFractionDigits: 0 });

export function DefenderImportUnlockDialog({ allianceId, support }: { allianceId: string; support: AllianceScreenshotUnlockStatus }) {
  const goal = euros.format(support.thresholdMinor / 100);

  return (
    <Dialog onOpenChange={open => {
      if (open) captureClientEvent(ProductEvents.warDefenderImportUnlockOpened, { alliance_id: allianceId });
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="gap-2" aria-label="Import enemy defenders (alliance support required)">
          <Lock aria-hidden="true" className="h-4 w-4 text-amber-300" />
          <span className="hidden sm:inline">Import defenders</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] w-[calc(100%-1rem)] overflow-y-auto rounded-xl border-slate-700 bg-slate-950 text-slate-100">
        <DialogHeader className="text-left">
          <DialogTitle>Unlock defender screenshot import</DialogTitle>
          <DialogDescription className="text-slate-400">
            Your alliance has used its one free war. To import defenders for this war, meet the shared <strong className="font-semibold text-slate-200">{goal} monthly support goal</strong>. Contributions linked to alliance members count toward the goal.
          </DialogDescription>
        </DialogHeader>
        <AllianceFunding allianceId={allianceId} support={support} location="war_planner" />
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="ghost">Close</Button></DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
