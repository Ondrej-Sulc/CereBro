"use client";

import { useState, useMemo, useSyncExternalStore, type CSSProperties } from "react";
import { War, WarMapType, WarResult, WarStatus } from "@prisma/client";
import Link from "next/link";
import {
  ArrowRight, Ban, Calendar, ChevronRight, Ellipsis, History, Map as MapIcon, Pencil,
  Settings, Shield, Skull, Swords, Trash2, Trophy,
} from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { deleteWar } from "@/app/planning/actions";
import { useToast } from "@/hooks/use-toast";
import { reportClientError } from "@/lib/observability/client";
import { CreateWarDialog } from "./create-war-dialog";
import { EditWarDialog } from "./edit-war-dialog";
import { WarRouteArt } from "./my-war/summary";
import header from "./details/war-header.module.css";
import styles from "./war-planning-dashboard.module.css";

interface ExtendedWar extends War {
  fights?: { death: number }[];
}

interface WarPlanningDashboardProps {
  wars: ExtendedWar[];
  defaultSeason: number;
  defaultWarNumber: number;
  defaultTier: number;
  userTimezone: string | null;
  isBotAdmin: boolean;
  isOfficer: boolean;
  bgColors?: Record<number, string>;
}

const subscribeToLocale = () => () => {};

function useWarDateFormat(timeZone: string | null) {
  // Format in the player's locale and fall back to their device time zone after hydration.
  const client = useSyncExternalStore(subscribeToLocale, () => true, () => false);
  return useMemo(() => {
    if (!client) return null;
    const options = { day: "numeric", month: "short", year: "numeric" } as const;
    try {
      return new Intl.DateTimeFormat(undefined, { ...options, timeZone: timeZone || undefined });
    } catch {
      return new Intl.DateTimeFormat(undefined, options);
    }
  }, [client, timeZone]);
}

export default function WarPlanningDashboard({
  wars, defaultSeason, defaultWarNumber, defaultTier, userTimezone, isBotAdmin, isOfficer, bgColors,
}: WarPlanningDashboardProps) {
  const dateFormat = useWarDateFormat(userTimezone);
  const active = wars.filter(war => war.status === WarStatus.PLANNING);
  const archive = wars.filter(war => war.status === WarStatus.FINISHED);
  const seasons = new Map<number, ExtendedWar[]>();
  for (const war of archive) {
    if (!seasons.has(war.season)) seasons.set(war.season, []);
    seasons.get(war.season)!.push(war);
  }
  const sortedSeasons = [...seasons.entries()].sort(([a], [b]) => b - a);

  return (
    <div className={styles.dashboard}>
      <header className={styles.hero}>
        <WarRouteArt />
        <div>
          <span><Swords size={16}/>Alliance war</span>
          <h1>War planner</h1>
        </div>
        <div className={styles.actions}>
          {isBotAdmin && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className={styles.icon} aria-label="War administration" title="War administration">
                  <Settings size={18} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className={header.optionsMenu} align="end">
                <DropdownMenuItem asChild><Link href="/admin/nodes"><MapIcon size={16}/>Nodes</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link href="/admin/tactics"><Swords size={16}/>Tactics</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link href="/admin/bans"><Ban size={16}/>Bans</Link></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {isOfficer && <CreateWarDialog defaultSeason={defaultSeason} defaultWarNumber={defaultWarNumber}
            defaultTier={defaultTier} defaultMapType={wars[0]?.mapType ?? WarMapType.STANDARD} />}
        </div>
      </header>

      <section>
        <h2><Swords size={19}/>Active plans <span>{active.length}</span></h2>
        {!active.length && <p className={styles.empty}>
          {isOfficer ? "Start a new war to plan your next attack." : "Your alliance has no active plans."}
        </p>}
        {active.map(war => (
          <article key={war.id} className={styles.plan}>
            <Link href={`/planning/${war.id}`} className={styles.summary}>
              <strong>Season {war.season} · {war.warNumber ? `War ${war.warNumber}` : "Offseason"}</strong>
              <WarTitle war={war} />
              <WarMeta war={war} dateFormat={dateFormat} />
            </Link>
            <WarScore war={war} />
            <div className={styles.shortcuts}>
              {[1, 2, 3].map(bg => (
                <Link key={bg} href={`/planning/${war.id}?bg=${bg}`} prefetch={false}
                  style={{ "--group": bgColors?.[bg] } as CSSProperties}
                  aria-label={`Open BG ${bg} for ${war.name || war.enemyAlliance}`}>BG {bg}</Link>
              ))}
              <Link href={`/planning/${war.id}`}>Open plan <ArrowRight size={16}/></Link>
            </div>
            {isOfficer && <WarActions war={war}/>}
          </article>
        ))}
      </section>

      <section>
        <h2><History size={19}/>Past wars <span>{archive.length}</span></h2>
        {!archive.length ? <p className={styles.empty}>No finished wars yet.</p> : (
          <Accordion type="multiple" defaultValue={[String(sortedSeasons[0][0])]}>
            {sortedSeasons.map(([season, seasonWars]) => {
              const regular = seasonWars.filter(war => war.warNumber !== null).length;
              const offseason = seasonWars.length - regular;
              return (
                <AccordionItem key={season} value={String(season)} className={styles.season}>
                  <AccordionTrigger className={styles.seasonTitle}>
                    Season {season}
                    <span>{[regular ? `${regular} ${regular === 1 ? "war" : "wars"}` : "",
                      offseason ? `${offseason} offseason` : ""].filter(Boolean).join(" · ")}</span>
                  </AccordionTrigger>
                  <AccordionContent className="pb-0">
                    {seasonWars.sort((a, b) => (b.warNumber ?? 0) - (a.warNumber ?? 0)).map(war => (
                      <article key={war.id} className={styles.record}>
                        <Link href={`/planning/${war.id}`} prefetch={false}>
                          <span>{war.warNumber ? `War ${war.warNumber}` : "Offseason"}</span>
                          <WarTitle war={war} />
                          <WarMeta war={war} dateFormat={dateFormat} />
                          <WarScore war={war} />
                          <ChevronRight className={styles.arrow} size={17} />
                        </Link>
                        {isOfficer && <WarActions war={war} />}
                      </article>
                    ))}
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        )}
      </section>
    </div>
  );
}

function WarTitle({ war }: { war: ExtendedWar }) {
  const opponent = war.name && war.enemyAlliance && war.name !== war.enemyAlliance ? war.enemyAlliance : null;
  return <h3>{war.name || war.enemyAlliance || "Alliance war"}{opponent && <small> vs {opponent}</small>}</h3>;
}

function WarMeta({ war, dateFormat }: { war: War; dateFormat: Intl.DateTimeFormat | null }) {
  const created = war.createdAt ? dateFormat?.format(new Date(war.createdAt)) : null;
  return (
    <div className={styles.meta}>
      <span><Shield size={14} />Tier {war.warTier}</span>
      <span><MapIcon size={14} />{war.mapType === WarMapType.BIG_THING ? "Big Thing" : "Standard"}</span>
      {created && <span><Calendar size={14} />{created}</span>}
    </div>
  );
}

function WarScore({ war }: { war: ExtendedWar }) {
  const deaths = war.fights?.reduce((sum, fight) => sum + fight.death, 0) ?? 0;
  const finished = war.status === WarStatus.FINISHED;
  return (
    <div className={styles.score}>
      {finished && war.result === WarResult.WIN && <span data-result="WIN"><Trophy size={13} />Win</span>}
      {finished && war.result === WarResult.LOSS && <span data-result="LOSS">Loss</span>}
      {(deaths > 0 || (war.enemyDeaths ?? 0) > 0) && (
        <span title="Deaths · Your alliance / Opponent">
          <Skull size={15}/><span className="sr-only">Our deaths </span>{deaths}
          <span aria-hidden="true">/</span><span className="sr-only">Opponent deaths </span>{war.enemyDeaths ?? "—"}
        </span>
      )}
    </div>
  );
}

function WarActions({ war }: { war: War }) {
  const { toast } = useToast();
  const [dialog, setDialog] = useState<"edit" | "delete" | null>(null);
  const title = war.name || war.enemyAlliance;
  const remove = async () => {
    try {
      await deleteWar(war.id);
      toast({
        title: "War Deleted",
        description: `War against ${war.enemyAlliance || title} has been deleted.`
      });
    } catch (error) {
      reportClientError("war_planning_delete_war", error, { war_id: war.id });
      toast({
        title: "Delete Failed",
        description: "Could not delete the war plan. Please try again.",
        variant: "destructive"
      });
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className={styles.icon} aria-label={`Options for ${title}`}><Ellipsis size={19}/></button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className={header.optionsMenu} align="end">
          <DropdownMenuItem onSelect={() => setDialog("edit")}><Pencil size={16}/>Edit war details</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem className={styles.remove} onSelect={() => setDialog("delete")}>
            <Trash2 size={16}/>Delete war…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === "edit" && <EditWarDialog war={war} open isFinished={war.status === WarStatus.FINISHED}
        onOpenChange={open => setDialog(open ? "edit" : null)} />}
      <AlertDialog open={dialog === "delete"} onOpenChange={open => setDialog(open ? "delete" : null)}>
        <AlertDialogContent className="max-w-[min(420px,94vw)] rounded-2xl border-[#354965] bg-[#0c1629]">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {title}?</AlertDialogTitle>
            <AlertDialogDescription className="text-slate-300">
              This permanently deletes the war plan and all its fight data. You can’t undo this.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-slate-700 bg-slate-900">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-red-600 text-white hover:bg-red-700">Delete war</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
