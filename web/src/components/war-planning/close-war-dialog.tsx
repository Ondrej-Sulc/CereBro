"use client";

import { WarDialogHeader } from "./war-dialog-header";
import styles from "./planner-dialog.module.css";

import { useState, useEffect } from "react";
import { War, WarResult } from "@prisma/client";
import {
    Dialog,
    DialogContent,
    DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { updateWarStatus } from "@/app/planning/actions";
import { useToast } from "@/hooks/use-toast";
import { WarStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import { ResultSwitch, DeathCounter } from "./war-result-controls";
import { reportClientError } from "@/lib/observability/client";

interface CloseWarDialogProps {
  war: War;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export function CloseWarDialog({
  war,
  open,
  onOpenChange,
  onSuccess
}: CloseWarDialogProps) {
  const { toast } = useToast();
  const [isUpdating, setIsUpdating] = useState(false);
  const [data, setData] = useState({
      result: war.result || WarResult.UNKNOWN,
      enemyDeaths: war.enemyDeaths || 0
  });

  // Re-sync data when war changes or dialog opens
  useEffect(() => {
    if (open) {
        setData({
            result: war.result || WarResult.UNKNOWN,
            enemyDeaths: war.enemyDeaths || 0
        });
    }
  }, [war.id, war.result, war.enemyDeaths, open]);

  const handleCloseWar = async () => {
      setIsUpdating(true);

      try {
          // Update Status to FINISHED and record result/deaths in a single transaction
          const result = await updateWarStatus(war.id, WarStatus.FINISHED, {
              result: data.result,
              enemyDeaths: data.enemyDeaths
          });
          if (!result.success) {
              toast({ title: "Update Failed", description: result.error, variant: "destructive" });
              return;
          }

          toast({ title: "War Finished", description: "War has been closed and results recorded." });
          onOpenChange(false);
          if (onSuccess) onSuccess();
      } catch (error) {
          reportClientError("war_planning_close_war", error, { war_id: war.id });
          const message = error instanceof Error ? error.message : "Could not close war. Please try again.";
          toast({ title: "Update Failed", description: message, variant: "destructive" });
      } finally {
          setIsUpdating(false);
      }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className={styles.dialog}>
            <WarDialogHeader title="Finish war">
                Season {war.season} · {war.warNumber ? `War ${war.warNumber}` : "Offseason"} · {war.enemyAlliance || war.name}
            </WarDialogHeader>
            <div className={styles.fields}>
                <div className="space-y-4">
                    <Label>War result</Label>
                    <ResultSwitch value={data.result} onChange={(val) => setData({ ...data, result: val })} />
                </div>

                <div className="space-y-4">
                    <Label className="text-sm font-semibold text-slate-400 uppercase tracking-wider">Enemy deaths</Label>
                    <DeathCounter value={data.enemyDeaths} onChange={(val) => setData({ ...data, enemyDeaths: val })} />
                </div>
            </div>
            <DialogFooter className={styles.footer}>
                <Button variant="ghost" onClick={() => onOpenChange(false)} className="text-slate-400 hover:text-white hover:bg-slate-800">
                    Cancel
                </Button>
                <Button
                    onClick={handleCloseWar}
                    disabled={isUpdating}
                    className={cn(
                        "min-w-[140px] font-bold transition-all duration-300",
                        data.result === WarResult.WIN ? "bg-green-600 hover:bg-green-500 text-white shadow-[0_0_15px_rgba(22,163,74,0.3)]" :
                        data.result === WarResult.LOSS ? "bg-red-600 hover:bg-red-500 text-white shadow-[0_0_15px_rgba(220,38,38,0.3)]" :
                        "bg-slate-700 hover:bg-slate-600 text-white"
                    )}
                >
                    {isUpdating ? "Processing..." : "Finish war"}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
  );
}
