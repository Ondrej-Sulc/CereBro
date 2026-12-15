"use client";

import { WarDialogHeader } from "./war-dialog-header";
import styles from "./planner-dialog.module.css";

import { useState } from "react";
import { War, WarResult } from "@prisma/client";
import {
    Dialog,
    DialogContent,
    DialogFooter,
    DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { updateWarDetails } from "@/app/planning/actions";
import { useToast } from "@/hooks/use-toast";
import { ResultSwitch, DeathCounter } from "./war-result-controls";
import { reportClientError } from "@/lib/observability/client";

interface EditWarDialogProps {
  war: War;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  isFinished?: boolean;
}

export function EditWarDialog({
  war,
  trigger,
  open: controlledOpen,
  onOpenChange: setControlledOpen,
  isFinished = false
}: EditWarDialogProps) {
  const { toast } = useToast();
  const [internalOpen, setInternalOpen] = useState(false);

  const isControlled = controlledOpen !== undefined;
  const isOpen = isControlled ? controlledOpen : internalOpen;
  const onOpenChange = isControlled ? setControlledOpen : setInternalOpen;

  const [isEditing, setIsEditing] = useState(false);
  const [isOffSeasonEdit, setIsOffSeasonEdit] = useState(war.warNumber === null);
  const [editData, setEditData] = useState<{
      name: string;
      enemyAlliance: string;
      season: number | "";
      warNumber: number;
      warTier: number;
      result: WarResult;
      enemyDeaths: number | "";
  }>({
      name: war.name || "",
      enemyAlliance: war.enemyAlliance || "",
      season: war.season,
      warNumber: war.warNumber || 1,
      warTier: war.warTier,
      result: war.result,
      enemyDeaths: war.enemyDeaths || 0
  });

  const handleUpdateWar = async () => {
      setIsEditing(true);
      try {
          await updateWarDetails(war.id, {
              ...editData,
              season: editData.season === "" ? war.season : editData.season,
              enemyDeaths: editData.enemyDeaths === "" ? 0 : editData.enemyDeaths,
              warNumber: isOffSeasonEdit ? null : editData.warNumber
          });
          toast({ title: "War Updated", description: "Details have been successfully updated." });
          if (onOpenChange) onOpenChange(false);
      } catch (error) {
          reportClientError("war_planning_update_war_details", error, { war_id: war.id });
          toast({ title: "Update Failed", description: "Could not update war details.", variant: "destructive" });
      } finally {
          setIsEditing(false);
      }
  };

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
        {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
        <DialogContent className={styles.dialog}>
            <WarDialogHeader title="Edit war details">
                Season {war.season} · {war.warNumber ? `War ${war.warNumber}` : "Offseason"} · {war.enemyAlliance || war.name}
            </WarDialogHeader>
            <div className={styles.fields}>
                <div className="space-y-2">
                    <Label htmlFor="edit-name">War name (optional)</Label>
                    <Input
                        id="edit-name"
                        value={editData.name}
                        onChange={(e) => setEditData({ ...editData, name: e.target.value })}
                        placeholder="e.g. Tough War"
                        className="bg-slate-900 border-slate-800"
                    />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="edit-opponent">Opponent alliance</Label>
                    <Input
                        id="edit-opponent"
                        value={editData.enemyAlliance}
                        onChange={(e) => setEditData({ ...editData, enemyAlliance: e.target.value })}
                        required
                        className="bg-slate-900 border-slate-800"
                    />
                </div>

                <div className="flex items-center space-x-2 py-1">
                    <Checkbox
                        id="edit-isOffSeason"
                        checked={isOffSeasonEdit}
                        onCheckedChange={(checked) => setIsOffSeasonEdit(checked as boolean)}
                    />
                    <Label
                        htmlFor="edit-isOffSeason"
                        className="text-sm font-medium leading-none cursor-pointer"
                    >
                        Offseason war
                    </Label>
                </div>

                <div className="grid grid-cols-3 gap-3">
                    <div className="space-y-2">
                        <Label htmlFor="edit-season">Season</Label>
                        <Input
                            id="edit-season"
                            type="number"
                            value={editData.season}
                            onChange={(e) => {
                                const val = e.target.value;
                                setEditData({ ...editData, season: val === "" ? "" : parseInt(val) });
                            }}
                            onFocus={(e) => e.target.select()}
                            className="bg-slate-900 border-slate-800 no-spin-buttons"
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="edit-warNumber">War #</Label>
                        {isOffSeasonEdit ? (
                             <Input
                                id="edit-warNumber"
                                disabled
                                value="Off-Season"
                                className="bg-slate-900 border-slate-800 opacity-50"
                             />
                        ) : (
                            <Select
                                value={String(editData.warNumber)}
                                onValueChange={(val) => setEditData({ ...editData, warNumber: parseInt(val) })}
                            >
                                <SelectTrigger id="edit-warNumber" className="bg-slate-900 border-slate-800">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="bg-slate-950 border-slate-800">
                                    {Array.from({ length: 15 }, (_, i) => i + 1).map(n => (
                                        <SelectItem key={n} value={String(n)}>War {n}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        )}
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="edit-tier">Tier</Label>
                        <Select
                            value={String(editData.warTier)}
                            onValueChange={(val) => setEditData({ ...editData, warTier: parseInt(val) })}
                        >
                            <SelectTrigger id="edit-tier" className="bg-slate-900 border-slate-800">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent className="bg-slate-950 border-slate-800">
                                {Array.from({ length: 20 }, (_, i) => i + 1).map(n => (
                                    <SelectItem key={n} value={String(n)}>Tier {n}</SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </div>
                </div>
                <div className="grid grid-cols-1 gap-4">
                    <div className="space-y-3">
                        <Label htmlFor="edit-enemyDeaths" className="text-sm font-semibold text-slate-400 uppercase tracking-wider">Enemy deaths</Label>
                        <DeathCounter
                            id="edit-enemyDeaths"
                            value={typeof editData.enemyDeaths === 'number' ? editData.enemyDeaths : 0}
                            onChange={(val) => setEditData({ ...editData, enemyDeaths: val })}
                        />
                    </div>
                    {isFinished && (
                        <div className="space-y-3">
                            <Label htmlFor="edit-result" className="text-sm font-semibold text-slate-400 uppercase tracking-wider">War result</Label>
                            <ResultSwitch
                                id="edit-result"
                                value={editData.result}
                                onChange={(val) => setEditData({ ...editData, result: val })}
                            />
                        </div>
                    )}
                </div>
            </div>
            <DialogFooter className={styles.footer}>
                <Button variant="outline" onClick={() => onOpenChange && onOpenChange(false)} className="bg-slate-900 border-slate-800 hover:bg-slate-800 hover:text-white">
                    Cancel
                </Button>
                <Button onClick={handleUpdateWar} disabled={isEditing} className={styles.primary}>
                    {isEditing ? "Updating..." : "Save changes"}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
  );
}
