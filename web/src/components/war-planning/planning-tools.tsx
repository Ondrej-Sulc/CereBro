import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Wrench } from "lucide-react";
import PlanningToolsPanel from "./planning-tools-panel";
import type { ActiveDefensePlan } from "@cerebro/core/data/war-planning/types";
import { Player, Tag } from "@prisma/client";
import type { WarPlannerChampion } from "@/types/champion";


interface PlanningToolsProps {
  players: Player[];
  champions: WarPlannerChampion[];
  allianceId: string;
  currentBattlegroup?: number;
  onAddExtra?: (playerId: string, championId: number) => void;
  assignedChampions?: { playerId: string; championId: number }[];
  activeTag?: Tag | null;
  activeDefensePlan?: ActiveDefensePlan | null;
  isReadOnly?: boolean;
}

export default function PlanningTools({ 
  players, 
  champions, 
  allianceId, 
  currentBattlegroup, 
  onAddExtra,
  assignedChampions = [],
  activeTag,
  activeDefensePlan,
  isReadOnly = false
}: PlanningToolsProps) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline" className="gap-2" aria-label="Planning tools" title="Planning tools">
          <Wrench className="h-4 w-4" />
          <span>Tools</span>
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="p-0 w-full sm:w-[400px] border-l border-[#2a4161] bg-[#0a1325] [&>button]:top-2.5 [&>button]:right-2.5 [&>button]:grid [&>button]:size-9 [&>button]:place-items-center [&>button]:rounded-full [&>button]:bg-[#0b1b34cf] [&>button]:text-sky-100 [&>button]:opacity-100">
        <div className="sr-only">
            <SheetTitle>Planning Tools</SheetTitle>
            <SheetDescription>Search rosters and champions</SheetDescription>
        </div>
        <PlanningToolsPanel 
            players={players} 
            champions={champions} 
            allianceId={allianceId} 
            currentBattlegroup={currentBattlegroup} 
            onAddExtra={onAddExtra}
            assignedChampions={assignedChampions}
            activeTag={activeTag}
            activeDefensePlan={activeDefensePlan}
            isReadOnly={isReadOnly}
        />
      </SheetContent>
    </Sheet>
  );
}
