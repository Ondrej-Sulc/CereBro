"use client";

import { useMemo, type ComponentProps } from "react";
import { RosterView } from "../profile/roster/roster-view";
import { decodeRosterCollection, type RosterSnapshot } from "./roster-transport";

type Props = Omit<ComponentProps<typeof RosterView>,
  "initialRoster" | "allChampions" | "initialTags" | "initialAbilityCategories" | "initialAbilities" | "initialImmunities"
> & { collection: RosterSnapshot };

export function RosterCollectionView({ collection, ...props }: Props) {
  // RosterView syncs edits by reference. Decode once per server snapshot,
  // including when a refresh produces identical JSON.
  const { roster, allChampions, tags, abilityCategories, abilities, immunities } =
    useMemo(() => decodeRosterCollection(collection), [collection]);
  return (
    <RosterView
      {...props}
      initialRoster={roster}
      allChampions={allChampions}
      initialTags={tags}
      initialAbilityCategories={abilityCategories}
      initialAbilities={abilities}
      initialImmunities={immunities}
    />
  );
}
