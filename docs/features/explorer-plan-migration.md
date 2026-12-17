# Moving saved quest plans into Explorer

A player can start a new Explorer run without a legacy quest, guide or account. A reviewed binding adds published authoring for one exact source. A separate local tool can copy existing progress into independent runs. **No bindings are installed by default.** The original plans and all their child rows stay in place.

## Prepare a disposable database

Use an empty PostgreSQL database on `127.0.0.1` or `[::1]`, named `explorer_port_test` or `explorer_port_test_<suffix>`. Set `EXPLORER_PORT_TEST_DATABASE_URL` explicitly. The tool rejects production mode, remote hosts, connection query parameters and other database names. It checks the connected server address and database name before accessing quest records. It never uses the application's ambient database URL as a fallback.

These PowerShell commands assume an isolated local cluster and a freshly created database. Use the actual local port and user. Run from the repository root.

```powershell
$env:EXPLORER_PORT_TEST_DATABASE_URL = 'postgresql://fixture@127.0.0.1:55432/explorer_port_test'
$env:DATABASE_URL = $env:EXPLORER_PORT_TEST_DATABASE_URL
pnpm prisma:generate
pnpm exec prisma db push --skip-generate --schema prisma/schema.prisma
pnpm exec vitest run web/src/lib/explorer-planning/legacy-port.postgres.test.ts
```

The opt-in PostgreSQL test requires empty player, champion, quest and run tables. It creates synthetic fixtures, injects a failure at commit and cleans up its own test rows. Use a disposable database with schema creation privileges. Keep production credentials and private exports out of this workflow.

## Review a binding

Use a synthetic or authorized local definition marked `VISIBLE`. Supply the original `QuestPlan.id` and the exact Explorer quest ID or tower and block. The template command reads the public definition only. It prints a JSON `entry` and a separate `reference` with old IDs, path parents, defender references, native placements and branch edges. It omits creator details, players, picks, tips and video attribution.

```powershell
pnpm exec tsx --tsconfig web/tsconfig.json web/scripts/port-quest-plans.ts --template OLD_PLAN_ID --quest me_necropolis_quest
pnpm exec tsx --tsconfig web/tsconfig.json web/scripts/port-quest-plans.ts --template OLD_PLAN_ID --tower TOWER_ID --block 1
```

Complete and review the `entry` in [legacy-bindings.ts](../../web/src/lib/explorer-planning/legacy-bindings.ts). Add only the reviewed entry to `reviewedLegacyBindings`. The app and importer both use that registry. Keep the reference output local. A `cerebro.questPlan` admin export can include Discord identities and generated sequence keys, so it cannot serve as this manifest.

| Field | What to verify |
| --- | --- |
| `ref`, `sourceKey`, `sourceVersion` | Exact public source, including the variant or tower block. Preserve the projected version returned by the tool. |
| `schemaVersion`, `questPlanId`, `definitionDigest` | Version 1, the original quest ID and the fingerprint of the original section, path, parent, encounter and defender relationships. |
| `encounters[oldEncounterId]` | One stable native occurrence ID for every original encounter. A repeated defender can have distinct occurrences. |
| `paths[oldSectionId][oldPathId]` | Map each actual junction ID to its outgoing destination ID. One old path can require several native decisions. |
| `fixedChoices` | Optional reviewed decisions common to every legacy route. Use a path's own map for decisions specific to one branch. These only set the imported walk. |
| `aliases[placementId]` | Optional exact set of mutually exclusive old copies of the same forced fight. Review the safeguards below. |

Use the map and original path context for review. Path numbers, labels, display order and champion names cannot establish identity. For example, Necropolis has two recorded Titania starts. Both take `27,26 → 26,27` and `24,29 → 24,30`. Silver Surfer requires `24,23 → 23,23` while Guardian requires `24,23 → 24,22`. See the [real-map fixture](../../web/src/lib/explorer-planning/legacy-progress.test.ts) for a complete example using synthetic old IDs.

A shared corridor or boss with exactly one legacy path may explicitly map to `{}`. Its placements must occur on every walk under its parent. At real forks every pair of alternatives must disagree at a junction. The validator checks branch and sibling reachability, including inactive branches. A missing decision on the imported walk blocks the copy.

By default, two old encounters cannot point to the same placement. An alias requires exactly one copy on every sibling path of one section, the same defender and a proven shared placement. Every published scope must have identical projected guides and objective overrides for all copies. A copy cannot serve as an objective endpoint. Every player's counter, counter stars, prefight, prefight stars and revives must agree across the copies, including missing rows. Conflicting plans stay in the original planner. Never turn one old encounter into several new picks.

## Preview and apply locally

```powershell
pnpm exec tsx --tsconfig web/tsconfig.json web/scripts/port-quest-plans.ts
pnpm exec tsx --tsconfig web/tsconfig.json web/scripts/port-quest-plans.ts --apply
```

The default and `--dry-run` use read-only validation. Only `--apply` writes. Reports contain aggregate counts without player IDs, run IDs, links or selections.

| Count | Meaning |
| --- | --- |
| `scanned`, `ready`, `created`, `unchanged` | Original rows examined, eligible new copies in preview, new copies committed, or exact reruns skipped. |
| `unmapped`, `stale`, `binding` | No registration, missing or changed layout, or invalid or ambiguous mapping. Review source identity and regenerate the template if needed. |
| `unavailable`, `scope`, `guide` | Hidden or missing source record, inconsistent or hidden objective, or failed published guide validation. Recheck visibility, definition fingerprint, branch contexts, aliases and guide restrictions. |
| `route`, `collision`, `assignment`, `invalid` | Incomplete or conflicting walk, differing copies, malformed selections or failed run validation. Preserve the original and investigate the definition. |
| `swapModeConflict` | The old definition requests Unlimited Swaps on a map with a verified fixed team. The original stays in place. |
| `conflict` | A linked run already exists with a different baseline. The port never overwrites it. |

Each apply locks the parent `QuestPlan` and then the original `PlayerQuestPlan` before rereading the definition and progress and computing the SHA-256 digest. The same lock order protects old writes and destructive definition edits. Storage independently reprojects the original, checks ownership and scope, and compares every keyed choice and assignment. Each original is one transaction. A database failure rolls back the current original and stops the command. An exact rerun safely skips earlier commits and preserves later Explorer edits and revocations.

The importer preserves the owning profile ID even if another profile is active. It keeps `base` or `objective:<original id>`, saved and inactive branches, continuation picks, unknown historical star levels, synergies and revives. Unset legacy choices follow the old planner's defaults before translation. An objective's first recommendation applies only when no choices were saved. A contradictory saved lock blocks import.

Unlimited Swaps requires an explicit null team limit on a reviewed original, with no numeric objective override or conflicting native cap. An unknown native cap alone cannot enable it. In this mode a prefight must match the counter and its rarity, and the same champion rarity can be consumed only once on an active route.

The digest covers original progress, the relevant binding, the projected result and enforced rules. Cosmetic changes and later edits to the new run leave that baseline intact. A stale baseline or hidden source blocks linked access. Existing base links follow the storage layer's visibility and revocation checks. Objective imports start private. No preview or import publishes an export or sends anyone a link.
