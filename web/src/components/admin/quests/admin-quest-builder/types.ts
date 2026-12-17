import type { FeaturedPlayerInfo, QuestWithRelations as BaseQuestWithRelations } from "@/types/quests";

export type QuestWithRelations = BaseQuestWithRelations & {
    featuredPlayers: FeaturedPlayerInfo[];
};

export type EncounterWithRelations = BaseQuestWithRelations["encounters"][0];

export type SelectedCreator = {
    id: string;
    name: string;
    avatar: string | null;
};

export type EncounterVideoFormValue = {
    videoUrl: string;
    playerId: string | null;
    playerName: string | null;
    playerAvatar: string | null;
};

export type EncounterWithVideos = EncounterWithRelations & {
    videos?: {
        videoUrl: string;
        playerId: string | null;
        player?: { ingameName: string | null; avatar: string | null } | null;
    }[];
};

export type ObjectiveRouteChoiceForm = Record<string, { pathId: string; isLocked: boolean }>;

export type ObjectiveRouteRecommendationForm = {
    id?: string;
    title: string;
    slug?: string;
    order: number;
    choices: Record<string, string>;
};

export type RoutePathOption = {
    id: string;
    label: string;
    sectionTitle: string;
    pathTitle: string;
};
