# Mastery presets and comparison

**First decision to test** — Can a player see which ranks to change before switching from a questing setup to war defense? Can an officer identify a consequential difference without asking for three screenshots?

Start with private, named presets and a **Changes only** comparison. [Kabam’s loadout guides](https://forums.playcontestofchampions.com/en/discussion/365789/mastery-loadout-guides) already organize builds by scenario. CereBro can show the difference between two setups and let a player ask for advice on exactly those changes. All edits stay in CereBro.

## First prototype

1. Open **Masteries** from the personal profile near **Full roster**. Load the editor on demand. The mobile roster already has four tabs. Show the active profile, saved builds and last edit date.
2. Create **Questing**, enter a few relevant ranks and save a partial build. Group searchable rows by the in-game trees. Each row has a name, rank and accessible decrease/increase controls. An empty rank means **Unknown**. Tapping **0** explicitly records no investment. Keep **Save preset** visible above the mobile keyboard.
3. Duplicate it as **War defense**, adjust ranks and select **Compare with Questing**. Show a short list grouped by tree. Each row reads left to right, for example **Limber 1 → 3 (+2)**. Include rank decreases and a separate **Missing ranks** group when either side is unknown. Show unchanged rows on request. Switching sides reverses the deltas.
4. Save both versions independently. Allow renaming and deletion. Display a complete point total only after the catalog, point costs and every rank are known. With partial input, show completion and the number of comparable changes.

Test with a small hand-checked set of nodes first. Use a labeled sample build to demonstrate officer review without exposing anyone’s private data.

## Data and implementation

- **Catalog.** The [Academy Mastery Builder](https://playcontestofchampions.com/academy/masteries/) supplies 55 selectable nodes across three trees. See the [catalog snapshot and icon sources](./mastery-catalog.md) for node IDs, rank limits and coordinates.
- **Before validating builds.** Check each selectable node against current in-game screens. Maintain a versioned catalog with stable IDs, tree, order, localized name, maximum rank and evidence. Verify prerequisites, point costs and account limits independently before claiming a build is legal. Keep retired nodes visible in old builds with a review flag. Never infer a player’s allocation from roster PI.
- **Persistence.** Follow the active-profile checks in `web/src/app/api/profile/roster/collectives/route.ts`. Store multiple presets per `Player` with name, catalog version, sparse ranks keyed by node ID, update time and revision. Reject invalid ranks and stale edits server-side. Scope all reads and writes to the authenticated active player. Keep presets out of public profiles, roster payloads and shared caches.
- **Ratings.** Leave `web/src/lib/strongest-team/model.ts` unchanged. Recorded solo PI may already include account bonuses. Before estimating any adjustment, compare the same champion before and after a single verified rank change with relics, boosts, collectives and team held constant.

## Local export evidence, 26 December 2026

The offline exports describe the data structure. The later [public builder data](https://playcontestofchampions.com/wp-json/kabam/v1/masteries?lang=en) supplied the missing rank limits and includes cost and prerequisite fields. The manual editor uses the limits and checks the paths, spending thresholds and player-selected point budget described in the [catalog](mastery-catalog.md). Currency costs still need comparison with in-game examples.

- The December 11 export’s `metadata-attributed/Fuse.Runtime.dll` defines `EB.Sparx.SkillTreeNode.levels`. Each `SkillTreeNodeLevel` carries `nodeId`, `nodeLevel`, `reqLevel`, `reqNodes`, `reqClassSpend`, `unlockCost` and `cost`. The separate `SkillTree` and `LoadoutSchema` types track respec and activation costs. Its `protobuf-schema.json` contains six related enums and no matching node-level record type.
- The English `masteries` file under `temp/crystal-openings/words` has 170 strings, including 68 HUD labels. In the archived `game-only/sources/bcg-*.bin`, all 132 records matching `masteries`, `willpower` or `double_edge` fall in buff, HUD, hero-stat or ability-panel fields per `champions/parse_bcg.py`. I found no populated skill-tree table in the exports reviewed. Existing quest tests cover the `sp` reward and map exploration.
- **Next check.** Verify one node from each tree, including a paid unlock, against dated screenshots before enabling cost estimates. Check all prerequisite references and point restrictions before enforcing them.

## Validation and follow-up

- Ask three players to record and duplicate a build on mobile and identify the changed ranks unaided. Ask two officers which actual assignment or recommendation a sample comparison would change. Record entry time, errors and any confusion between zero and missing ranks.
- Verify 320 px layouts, keyboard operation, save/reload, copy isolation, reversed comparisons, retired nodes, conflicting edits, profile switches and denied cross-player reads.
- If officers have a concrete use, add revocable, read-only sharing for one saved revision with the current alliance’s officers. Recheck both membership and officer status on every read. A new edit stays private until shared again.
- If entry is the obstacle, evaluate screenshot import on consented examples across languages and device sizes. Measure exact ranks, false zeroes and correction time. Require review before saving.
- Later, attach a suggested preset to a war assignment. Players can compare and copy it without granting officers write access.
