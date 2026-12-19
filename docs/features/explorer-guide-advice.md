# Published guides in Quest Explorer

The planner reads published Classic guides from the current environment. Authors can update tips, counters, tags and video chapters in Classic. A guide can add advice without changing a player's route, picks or eligibility. [Player migration](explorer-plan-migration.md) requires its own mapping and review.

Switching between Hero and Villain advice changes the recommendations. Either guide still lets you pick any eligible copy, including one marked **Outside guide**. **Suggested** filters the list to champions the author recommends. Quest, route and objective rules still apply. For example, [Wheel of Fate's 7★ and fight-specific tag requirements](quest-explorer.md#choosing-an-eligible-counter) apply even if no guide is published.

## Reviewed coverage

These are relative links for a fresh plan. In paired guides, change `guide=hero` to `guide=villain` for the other variant. An environment can show only the variants it has published.

| Explorer quest | Example address | Guided fights per variant |
| --- | --- | --- |
| Epoch of Pain, True Olympian | `/quests/me_pain2024_fin_ques2?plan=1&guide=hero` | 25, Hero and Villain |
| Abyss of Legends | `/quests/realm3?plan=1&path=13&guide=hero` | 20, Hero and Villain |
| The Crucible, Act 8 Legendary | `/quests/me_crucible_ch02_q02?plan=1` | 64 |
| The Ordeal | `/quests/me_grandmastergauntlet_2?plan=1&guide=hero` | 21, Hero and Villain |
| Wheel of Fate, What Goes Around | `/quests/me_wheelfate2025_1?plan=1` | 13 |
| Wheel of Fate, Comes Around | `/quests/me_wheelfate2025_2?plan=1` | 13 |
| Wheel of Fate, It Is Inevitable | `/quests/me_wheelfate2025_3?plan=1` | 13 |

The Abyss guide opens recorded route index 13. Only one of 61 complete walks visits all 19 matching EX defender regions in order before the Collector. Ordinary Explorer opens an 18-fight route with only the final boss in common. A region identifies a possible encounter area, never a precise spawn tile.

God of War and Crucible Normal have shorter paths than the authored sequences. The three Wheel maps share a defender order but have different challenge tags, so each uses its own guide.

The [registry](../../web/src/lib/explorer-planning/guide-advice-bindings.ts) pins every variant by encounter ID. The Abyss pins pair individual Classic defenders with their exact EX region. The Crucible pins Emma Frost to her Legacy version at fight 56, where all six authored modifiers match the game map. Both Ordeal guides use a Deathless Thanos catalog entry for the final Nameless boss. The ordered route and the boss phase advice establish that specific placement after Void and Nick Fury. These pairings apply only to those fights. The map keeps its native defenders.

## Review a new guide or update a mapping

1. Read the published definition with [`adviceSelect`](../../web/src/lib/explorer-planning/guide-advice.ts) and `status: "VISIBLE"`. Keep editorial text, video links, account information and player records out of the registry.
2. Use `projectQuestSource` with the current map and spawn regions. Compare the ordered Classic encounters against the actual directed routes, including portals, repeated opponents and the finish. Check the quest variant separately. Leave unverified fights out.
3. Record the source key, source version, `adviceDefinitionDigest`, and the reviewed Classic encounter ID to native placement ID pairs. Pin any verified game ID difference individually in `defenderPairs`. Give overlapping guides distinct public slugs. Set `pathIndex` only when a guide needs a particular recorded route.
4. Run `pnpm exec vitest run --config scripts/game-quests/vitest.config.mts web/src/lib/explorer-planning/guide-advice-bindings.test.ts web/src/lib/explorer-planning/guide-advice.test.ts`. Check the guide link, an ordinary Explorer visit, and a route away from the reviewed fights. Verify that unpublished or changed definitions leave the planner usable.

If publication is withdrawn or the source version or definition digest changes, advice for that binding disappears. Removing a registry entry also withdraws the link without affecting any saved plan.
