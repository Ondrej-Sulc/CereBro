"use client";

import Link from "next/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents } from "@/lib/observability/events";
import type { AllianceScreenshotUnlockStatus } from "@/lib/support-status";

const euros = new Intl.NumberFormat("en-US", { style: "currency", currency: "EUR", minimumFractionDigits: 0 });

export function DefenderImportUnlockDialog({ allianceId, support }: { allianceId: string; support: AllianceScreenshotUnlockStatus }) {
  const progress = Math.min(100, Math.max(0, support.currentMonthMinor * 100 / support.thresholdMinor));
  const funded = euros.format(support.currentMonthMinor / 100);
  const goal = euros.format(support.thresholdMinor / 100);
  const remaining = euros.format(Math.max(0, support.thresholdMinor - support.currentMonthMinor) / 100);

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
        <div className="space-y-2 rounded-lg border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex flex-wrap justify-between gap-2 text-sm">
            <span className="text-slate-300">Monthly alliance support</span>
            <span className="font-semibold tabular-nums">{funded} of {goal}</span>
          </div>
          <Progress value={progress} aria-label="Monthly alliance support progress" aria-valuetext={`${funded} of ${goal}`} indicatorClassName="bg-indigo-400" />
          <p className="text-sm text-slate-300">{remaining} more to unlock</p>
        </div>
        <div className="space-y-1 text-sm text-slate-400">
          <p className="font-medium text-slate-200">How monthly support is counted</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>One-time donations count in a rolling {support.windowDays}-day window.</li>
            <li>Each monthly plan counts once at its latest paid amount while active or for {support.windowDays} days after that payment.</li>
          </ul>
        </div>
        <DialogFooter>
          <DialogClose asChild><Button type="button" variant="ghost">Close</Button></DialogClose>
          <Button asChild className="bg-indigo-600 text-white hover:bg-indigo-500">
            <Link href="/support" onClick={() => captureClientEvent(ProductEvents.warDefenderImportSupportClicked, { alliance_id: allianceId })}>
              Support CereBro
            </Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
