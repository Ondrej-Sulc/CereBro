"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { WarMapType } from "@prisma/client";
import { ArrowRight, Check, Grid3x3, Map, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createWar, type CreateWarResult } from "@/app/planning/actions";
import { useToast } from "@/hooks/use-toast";
import { reportClientError } from "@/lib/observability/client";
import { WarDialogHeader } from "./war-dialog-header";
import styles from "./planner-dialog.module.css";

type CreateWarFieldErrors = Extract<CreateWarResult, { success: false }>["fieldErrors"];

interface CreateWarDialogProps {
  defaultSeason: number;
  defaultWarNumber: number;
  defaultTier: number;
  defaultMapType: WarMapType;
}

const maps = [
  { type: WarMapType.STANDARD, name: "Standard", count: 50, Icon: Map },
  { type: WarMapType.BIG_THING, name: "Big Thing", count: 10, Icon: Grid3x3 },
];

export function CreateWarDialog({ defaultSeason, defaultWarNumber, defaultTier, defaultMapType }: CreateWarDialogProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isOffSeason, setIsOffSeason] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createFieldErrors, setCreateFieldErrors] = useState<CreateWarFieldErrors>();
  const [isCreatePending, startCreateTransition] = useTransition();

  const clearCreateErrors = () => {
    setCreateError(null);
    setCreateFieldErrors(undefined);
  };

  const handleCreateOpenChange = (open: boolean) => {
    setIsCreateOpen(open);
    if (!open) {
      clearCreateErrors();
    }
  };

  const handleOffSeasonChange = (checked: boolean) => {
    setIsOffSeason(checked);
    if (createFieldErrors?.warNumber) {
      setCreateFieldErrors({ ...createFieldErrors, warNumber: undefined });
      setCreateError(null);
    }
  };

  const handleCreateWarSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    clearCreateErrors();

    startCreateTransition(async () => {
      try {
        const result = await createWar(formData);

        if (result.success) {
          setIsCreateOpen(false);
          clearCreateErrors();
          router.push(`/planning/${result.warId}`);
          return;
        }

        setCreateError(result.error);
        setCreateFieldErrors(result.fieldErrors);
      } catch (error) {
        reportClientError("war_planning_create_war", error);
        toast({
          title: "Could not create war",
          description: "Could not create the war plan. Please try again.",
          variant: "destructive",
        });
      }
    });
  };

  return (
    <Dialog open={isCreateOpen} onOpenChange={handleCreateOpenChange}>
      <DialogTrigger asChild>
        <Button className={styles.primary}><Plus size={18} />New war</Button>
      </DialogTrigger>
      <DialogContent className={styles.dialog}>
        <WarDialogHeader title="New war">Set up the map for all three battlegroups.</WarDialogHeader>
        <form onSubmit={handleCreateWarSubmit} className={styles.form}>
          <input type="hidden" name="isOffSeason" value={isOffSeason ? "true" : "false"} />
          <div className={styles.fields}>
            <div className="space-y-2">
              <Label htmlFor="opponent">Opponent alliance</Label>
              <Input id="opponent" name="opponent" required placeholder="[TAG] Alliance name"
                aria-invalid={!!createFieldErrors?.opponent} />
              {createFieldErrors?.opponent && <p role="alert">{createFieldErrors.opponent}</p>}
            </div>
            <div className="grid grid-cols-3 gap-3">
              {([
                ["season", "Season", defaultSeason],
                ["warNumber", "War #", defaultWarNumber],
                ["tier", "Tier", defaultTier],
              ] as const).map(([field, label, initial]) => (
                <div className="space-y-2" key={field}>
                  <Label htmlFor={field}>{label}</Label>
                  <Input id={field} name={field} type="number" defaultValue={initial} className="no-spin-buttons"
                    disabled={field === "warNumber" && isOffSeason} required={field !== "warNumber" || !isOffSeason}
                    onFocus={event => event.target.select()} aria-invalid={!!createFieldErrors?.[field]} />
                  {createFieldErrors?.[field] && <p role="alert">{createFieldErrors[field]}</p>}
                </div>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Checkbox id="isOffSeason" checked={isOffSeason}
                onCheckedChange={checked => handleOffSeasonChange(checked === true)} />
              <Label htmlFor="isOffSeason" className="cursor-pointer">Offseason war</Label>
            </div>
            <fieldset>
              <legend>Map</legend>
              <div className={styles.maps}>
                {maps.map(({ type, name, count, Icon }) => (
                  <label key={type}>
                    <input type="radio" name="mapType" value={type} className="sr-only"
                      defaultChecked={defaultMapType === type} aria-describedby={createFieldErrors?.mapType ? "map-error" : undefined} />
                    <Icon size={18} />
                    <span>{name}<small>{count} nodes</small></span>
                    <Check size={16} />
                  </label>
                ))}
              </div>
              {createFieldErrors?.mapType && <p id="map-error" role="alert">{createFieldErrors.mapType}</p>}
            </fieldset>
            {createError && <p role="alert">{createError}</p>}
          </div>
          <div className={styles.footer}>
            <Button type="submit" disabled={isCreatePending} className={styles.primary}>
              {isCreatePending ? "Creating…" : "Create war plan"}<ArrowRight size={17} />
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
