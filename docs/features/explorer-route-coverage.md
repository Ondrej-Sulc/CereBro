# Planning from the Quest Explorer map

Every public quest variant is its own planning source. A tower plan covers the current block, whose floors already have a fixed order. The existing Explorer readers decide which sources are available. No editor record, challenge, or counter recommendation is needed to start a plan.

## Data boundary

- The quest page passes the selected quest, loaded map, portraits and spawn regions to `projectQuestSource`. The tower page passes its current block to `projectTowerSource`. Server actions can use `loadPlanSource` to resolve the same public source by ID. The client receives one projected layout with its encounters and choice metadata.
- A quest key uses the exact variant ID. A tower key includes the tower ID and block number. The version digest covers the recorded source, connections, placement identities, team limits and champion restrictions. A roster portrait or translated title can change without rewriting personal choices.
- Every junction key is its coordinate pair. The value is the next coordinate on the chosen outgoing edge. The planner includes directed portals, merges identical destinations, and keeps junctions with similar-looking defenders distinct. Gate labels and confirmed swap locations accompany the route. Gate access and the player's in-game progression are unknown.
- Counter assignments refer to individual placement, region or floor IDs. A defender shown for a spawn region is a possible encounter. The planner records the region once, at the first traversed member tile, even if its display marker sits on another branch. Additional unplaced defender previews stay outside the walk.

## Team size and swaps

The native maximum team size (`simultaneousTeamLimit`) applies at one time. The planner enforces a run-wide maximum (`teamLimit`) only where the swap overlay confirms a fixed team. Necropolis has a verified five-person team. A specific challenge can impose further restrictions.

The four Crucible and three Wheel of Fate maps each specify one champion at a time. Acceptance specifies three. These eight maps have incomplete swap evidence. Players can assign different attackers to different fights, with a warning to check swap rules in the game. A generic choice tile cannot establish a swap location. The 96 maps with confirmed swaps currently have no recorded simultaneous cap.

## Choosing a route

The planner reconstructs a connected walk through the selected node, edge or encounter. In a map with no loops, it visits the graph in topological order and then in reverse. The forward and reverse passes eliminate branches unable to include every mandatory transition before the finish. One best continuation per node preserves compatible earlier and later choices, with recommendations breaking ties. A locked click returns an explanation. The UI can keep its current route until a valid click arrives.

An early challenge endpoint must identify a fixed encounter. Recommendations stay selectable alternatives. Strict writes require the exact active set of junction decisions, including mandatory decisions. Inactive branch choices and assignments can be remembered separately. A recorded Explorer path is a starting point for the walk. Its source index is retained only when the complete walk still matches that exact example.

The recorded Act 6.1.3 map includes a loop. The planner considers the possible entries to a strongly connected component and cuts internal edges that would revisit its first position. This preserves all 26 simple walks on that map. The number of passes is bounded for future overlapping loops. Ambiguous starts or exits and layouts exceeding the loop budget require review. The current public maps each have one start and one finish.

## Example from the original Necropolis planner

The original draft's Left, Path 1, Path 3 combination travels from Titania through Psycho-Man, Silver Surfer, Nova and the Nameless Grandmaster. It has 15 encounters. Its junction decisions are `27,26 → 26,27`, `24,29 → 24,30`, and `24,23 → 23,23`. The matching Explorer example has index 2. Choosing a different first path can keep the Silver Surfer section after the merge. The seven recorded examples cover only part of the 18 combinations.

Verified player-facing labels for that layout are attached to the recorded Necropolis version only. The choice engine uses the edges with or without those labels. Other junctions use the next defender, gate or a local path or portal number. Challenge rules belong to the separate guide layer.

## Offline verification

Run from the repository root with the pinned dependencies installed.

```powershell
pnpm exec vitest run web/src/lib/explorer-planning/route.test.ts web/src/lib/explorer-planning/graph.test.ts
pnpm exec tsx web/src/lib/explorer-planning/source-coverage.ts
```

The coverage check uses the checked-in game data and does not require player data, a database, or network access. The current snapshots yielded these results on 17 December 2026.

| Source or behavior | Verified |
| --- | ---: |
| Public Story and Special quest maps | 184 + 50 |
| Single-route and branching maps | 43 + 191 |
| Map positions on some complete walk | 51,333 |
| Recorded paths replayed and reopened with exact coordinates | 1,501 |
| Outgoing branch choices selected directly | 2,055 |
| Fixed placements selected directly | 6,027 |
| Fixed placements without a frozen playable identity | 436 |
| Confirmed team limits for a whole run | 7 |
| Simultaneous limits with unverified swaps | 8 |
| Maps with confirmed swap locations | 96 maps, 154 locations |
| Selectable encounter regions in Abyss and Labyrinth | 62 + 23 |
| Class, challenge and event towers | 6 + 1 + 2 |
| Captured tower blocks and ordered floors | 900 blocks, 9,743 floors |

These checks establish connectivity and source coverage. They make no claim about active event availability, gate eligibility, or whether the game will spawn a particular defender at a specific tile.
