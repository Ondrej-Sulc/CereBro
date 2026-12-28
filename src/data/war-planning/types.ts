import { Player, WarFight, WarNode, WarNodeAllocation, NodeModifier, ChampionClass, SeasonBan, WarBan, WarDefensePlacement } from "@prisma/client";
import { ChampionImages } from "../../utils/championHelper";

export type ActiveDefensePlan = {
  placements: Pick<WarDefensePlacement, "defenderId" | "playerId" | "starLevel">[];
};

export type PlayerWithRoster = Player & {
  attackPreferences?: { championId: number }[];
  roster: {
    id: string;
    championId: number;
    stars: number;
    rank: number;
    isAscended: boolean;
    ascensionLevel: number;
    isAwakened: boolean;
    sigLevel: number;
    reservedForAttack?: boolean;
  }[];
};

export type SeasonBanWithChampion = SeasonBan & {
  champion: { id: number; name: string; images: ChampionImages };
};

export type WarBanWithChampion = WarBan & {
  champion: { id: number; name: string; images: ChampionImages };
};

export type MasteryRequirement = {
  id: string;
  rank: number;
  mode: "required" | "recommended" | "disabled";
};

export interface FightWithNode extends Omit<WarFight, "masteryRequirements"> {
  masteryRequirements?: MasteryRequirement[];
  type: "attack"; // Discriminator
  attempts?: FightWithNode[];
  videoIds?: string[];
  node: WarNode & {
      allocations: (WarNodeAllocation & { nodeModifier: NodeModifier })[];
  };
  attacker: { id: number; name: string; images: ChampionImages; class: ChampionClass; tags: { name: string }[] } | null;
  defender: { id: number; name: string; images: ChampionImages; class: ChampionClass; tags: { name: string }[] } | null;
  player: { id: string; ingameName: string; avatar: string | null } | null;
  prefightChampions?: { 
      id: number; // Champion ID
      name: string; 
      images: ChampionImages;
      fightPrefightId?: string;
      player?: { id: string; ingameName: string; avatar: string | null } | null;
  }[];
}

export interface PlacementWithNode extends WarDefensePlacement {
  type: "defense"; // Discriminator
  node: WarNode & {
      allocations: (WarNodeAllocation & { nodeModifier: NodeModifier })[];
  };
  defender: { id: number; name: string; images: ChampionImages; class: ChampionClass; tags: { name: string }[] } | null;
  player: { id: string; ingameName: string; avatar: string | null } | null;
  // Attack-specific fields are missing or null
  attacker?: null;
  attackerId?: null;
  prefightChampions?: never[];
  death?: 0;
  notes?: null;
}

export type WarPlacement = FightWithNode | PlacementWithNode;

