"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, X } from "lucide-react";
import { CopyFundingLink, formatFundingAmount as format } from "@/components/alliance/alliance-funding";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { allianceSupportPath } from "@/lib/alliance-support-path";
import { captureClientEvent } from "@/lib/observability/client";
import { ProductEvents } from "@/lib/observability/events";
import type { TrialFunding, WarDefenseImportResult } from "@/lib/war-defense-import";

type Receipt = TrialFunding & { warId: string; allianceId: string; title: string };

// Keep a single dismissible receipt across all three battlegroup dialogs.
export function useDefenderImportFeedback(warId: string, officerAllianceId?: string) {
  const router = useRouter();
  const { toast } = useToast();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const dismissedWar = useRef<string | null>(null);
  const visible = receipt?.warId === warId && receipt.allianceId === officerAllianceId ? receipt : null;
  const allianceId = visible?.allianceId;

  useEffect(() => {
    if (!allianceId) return;
    // The member page opens separately. Access or membership may have changed there.
    const refresh = () => router.refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [allianceId, router]);

  useEffect(() => {
    if (!allianceId) return;
    try {
      captureClientEvent(ProductEvents.warDefenderImportTrialFundingShown, {
        alliance_id: allianceId, source: "alliance_support", location: "trial_save",
      });
    } catch {
      // The confirmation and link remain usable without analytics.
    }
  }, [allianceId, warId]);

  function showResult({ changed, trialFunding }: WarDefenseImportResult, battlegroup: number) {
    const title = changed ? `Saved ${changed} defender${changed === 1 ? "" : "s"} to BG ${battlegroup}` : "Selected defenders are already on the plan";
    if (changed > 0 && officerAllianceId && trialFunding && dismissedWar.current !== warId
      && trialFunding.currentMonthMinor < trialFunding.thresholdMinor) {
      setReceipt({ warId, allianceId: officerAllianceId, title, ...trialFunding });
    } else {
      setReceipt(null);
      toast({ title });
    }
  }

  const notice = visible && (
    <section aria-label="Free war import"
      className="ph-no-capture ph-mask relative flex max-h-[35dvh] flex-wrap items-center gap-x-4 gap-y-2 overflow-y-auto border-b border-indigo-400/30 bg-indigo-950/60 py-2 pl-3 pr-12 text-sm text-indigo-100 sm:pl-5">
      <div className="min-w-0 flex-auto" role="status">
        <p className="flex items-center gap-2 font-semibold text-emerald-300">
          <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />{visible.title}
        </p>
        <p className="mt-1 text-xs leading-5 sm:text-sm">
          This war stays free.{" "}
          <a className="font-medium text-cyan-200 underline underline-offset-2" href={allianceSupportPath(visible.allianceId)}
            target="_blank" rel="noopener noreferrer">Monthly goal for next war</a>
          {" · "}<strong className="tabular-nums">{format(visible.currentMonthMinor)} of {format(visible.thresholdMinor)}</strong> pooled at save
          {" · "}{format(visible.thresholdMinor - visible.currentMonthMinor)} to go
        </p>
      </div>
      <CopyFundingLink allianceId={visible.allianceId} location="trial_save" />
      <Button type="button" variant="ghost" size="icon" className="absolute right-1 top-1" aria-label="Dismiss funding summary"
        onClick={() => { dismissedWar.current = warId; setReceipt(null); }}>
        <X aria-hidden="true" />
      </Button>
    </section>
  );
  return { showResult, notice };
}
