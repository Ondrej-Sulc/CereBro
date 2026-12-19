# Classic counter evidence on beta

The beta planner can show a dated preview of public Classic counter usage and Featured champions for the [reviewed base guides](explorer-guide-advice.md). The UTC date beside a fight identifies its source. The date comes from the source database transaction. A capture expires **72 hours** later. The server checks its age and the current guide on every plan load. Reload an open page to see withdrawals or refreshes.

Each percentage counts distinct accounts choosing that champion divided by distinct accounts who selected a playable counter for that active fight. Profiles and repeated picks by the same account count once. An account can try several champions, so percentages can add up to more than 100%. The preview applies Explorer's threshold of three accounts per champion. The older Classic popularity list uses a separate threshold based on the number of plans.

Usage combines reviewed public variants at the same native placement. A Featured flag comes only from an administrator-designated Classic plan on the displayed variant. A champion can be Featured with no published count. The preview excludes hidden guides, inactive branches, objective picks, imported plans and all Explorer runs.

On beta, a dated fight uses the captured figures and flags together, even if it has only Featured evidence. Fights without captured evidence and all other scopes keep the live local calculation. No counts are added across environments. A malformed, future, expired or incompatible capture falls back to local evidence. Replacing a guide, changing its reviewed mapping or withdrawing a paired guide on beta invalidates that map's preview. A change in the source database after capture requires refresh or withdrawal.

## Refresh and withdrawal

The [operator library](../../web/scripts/explorer-classic-snapshots.ts) accepts separately scoped Prisma transactions. It has no connection setup or public endpoint. Run it from a trusted operator environment with the reviewed code. Keep the source credential out of beta. Verify both database identities independently before opening a write transaction. Having the Explorer schema alone does not establish a database's identity.

1. In a read-only source transaction, set `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY` first. Call `collectClassicSnapshots(tx)`. Keep the batch in memory. Report only `batch.coverage`. The current registry covers seven maps, ten variants and 235 fights counted per variant.
2. In a read-only beta transaction, call `previewClassicSnapshots(tx, batch)`. Compare the returned coverage with the source. Check the reserved keys before a first installation. Preserve existing configuration outside this namespace.
3. Rehearse `applyClassicSnapshots(tx, batch)` and `inspectClassicSnapshots(tx)` together on beta and roll back. After verifying coverage, repeat in a fresh beta transaction and commit. Check the committed result with `inspectClassicSnapshots(tx)` and reload the planner. The same procedure refreshes the capture.
4. To withdraw immediately, run `revokeClassicSnapshots(tx)` in a verified beta transaction and check for zero maps with `inspectClassicSnapshots(tx)`. This removes only the keys belonging to the reviewed sources. If a guide is withdrawn at the source, revoke before refreshing. Expiry stops display even if the rows remain.

## Stored fields and environment boundaries

Only the Railway environment named `beta` with the beta deployment tier can read the preview. Conflicting production settings and the main branch disable it. Production continues to calculate live statistics. A production-mode Next.js build of beta is supported.

Each reviewed map has one `SystemConfig` key under `explorer:beta:classic:v1:base:`. The [format](../../web/src/lib/explorer-planning/classic-snapshot.ts) contains the original UTC timestamp, reviewed variant and placement keys, public counts, and fingerprints of playable game IDs. A checksum binds that payload to the exact source version and complete reviewed mapping. The checksum detects accidental changes. Write access to the target database remains trusted. Player identities, names, share tokens, individual selections, rosters and guide text stay out of the payload.

The general static game-data sync includes `SystemConfig`. A normal production-to-beta upsert leaves beta-only keys in place when absent at the source. An export from beta would include these public aggregates as well as unrelated configuration that can be sensitive. Keep broad exports private and use the scoped operator for this feature. Copying an old value cannot extend its validity, and production ignores these keys even if they are copied there.
