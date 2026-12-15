# Champion prestige projection

## Formula and rounding contract

`web/src/lib/mcoc-prestige.ts` is the shared projection boundary. It resolves a
champion's **base, ascension-free** prestige for the selected rarity, rank and
signature, then applies seven-star ascension once:

```text
seven-star display prestige = round10(basePrestige(sig) × 1.08^ascensionLevel)
other rarities              = round10(basePrestige(sig))
round10(x)                  = Math.round(x / 10) × 10 for positive x, else 0
```

Signature 0, 1 and maximum signature use their stored endpoints when available.
Intermediate signatures use the champion's rating curve at that rarity and round
the interpolated base to an integer **before** ascension. Rank endpoints describe
the standard maximum champion level at that rank.

There is no rounding between ascension steps. Do not multiply the **displayed**
A1 value to obtain A2. Keep the base endpoint/curve and apply the whole power,
then round to tens once. The gameplay reference below rules out intermediate
rounding to tens. It does not distinguish integer rounding at each step from
one final rounding; final-only rounding retains the established application
contract, rather than claiming universal server integer parity. For example,
the synthetic base 11,030 produces 12,870 with final-only rounding versus
12,860 with intermediate integer rounding. This is a contract test, not another
observed game build.

## Precision of intermediate signatures

The game exports an integer hero rating for display and separate health and
attack rating components. `ChampionPrestige.prestige` keeps the observed hero
rating. `ratingSum` holds the sum of those two components when both are
positive integers and the sum is within five points of the hero rating.
The signature importer retains this information. An import without component
data clears the optional sum on the rows it replaces.

For intermediate signatures, use the two sums together only when both belong
to the selected rank, agree with their respective endpoints and increase from
signature 1 to maximum. Otherwise use the existing endpoint calculation.
For the standard 200-sig curve with these sums, use the 0.66 exponent directly
to avoid introducing rounding from the fitted rarity table. Clamp the result
to the displayed endpoints. Always return the original endpoint at sig 1 or
maximum, even if a component sum would round differently.

Examples from the December Juggernaut reports, all seven stars at A0, are
covered by the direct, chart and roster projection tests.

| Rank | Sig | Sig 1 sum | Sig 200 sum | Interpolated integer | Observed display |
| --- | --- | --- | --- | --- | --- |
| 3 | 60 | 19,694 | 26,487 | 24,943 | 24,940 |
| 4 | 120 | 24,042 | 32,335 | 31,535 | 31,540 |
| 4 | 140 | 24,042 | 32,335 | 31,777 | 31,780 |

The individual components are integers too. Their sum recovers precision lost
by the displayed endpoints but cannot guarantee every in-game rounding tie.

## Champion curves and the December 2026 audit

Use the champion's stable game ID in every projection. For indexed roster
lookups and the curve API, include the related champion via
`prestigeProjectionSelect`. A missing identity falls back to the rarity curve.
The table in `mcoc-prestige.ts` records exceptions for the December game build.

To refresh this list, follow each tier's signature ability IDs through panel
components to the secondary rating curve (ability field 20) and its exponent
(curve field 5). Inspect the 99-sig and 200-sig tiers separately. Some components
only have a secondary curve, so a display-only ability export can miss them.
Compare against several observed intermediate signatures before assigning a
shape. With maximum signature M, the fraction of progress from sig 1 to M for
a power curve is `(sig^e - 1) / (M^e - 1)`.

- The 200-sig split curve uses e = 0.535. Domino and Iron Man (Infinity War)
  use 0.65. Juggernaut, Iron Fist and New Xavier School Cyclops follow
  `ln(sig) / ln(M)`. At 7-star R5, Juggernaut has sig 1 and 200 values of
  28,520 and 38,330. Sig 100 displays 37,050, up from the generic 34,620.
- Some 99-sig tiers use the 0.66 power curve. Kitty Pryde's low-rarity
  interpolation is an empirical fit of 89.2% power and 10.8% logarithmic
  progress to the nine intermediate 4-star R5 samples, including 4,605
  at sig 50. Rounded source endpoints can produce a difference of one
  display increment.
- When sig 1 is missing, estimate it from sig 20 and maximum only if the
  sample lies strictly between sig 0 and maximum. Preserve a valid maximum
  even without sig 1. Reject mixed 99/200-sig data when the lower tier has
  no valid maximum. Historical samples can cross tiers or drop with
  increasing signatures, so never substitute the whole stored series.
- Conflicting duplicate signature imports must be resolved at source before
  retrying. Thor (Ragnarok)'s July capture assigned different builds to the
  same rank. Match the captured health and attack to the rank and check the
  resulting endpoints independently before correcting a record.

## Gameplay reproduction and cause

On 7 November 2026 the user supplied the in-game Prestige modal showing
**Infamous Iron Man, seven stars, A2, 39,730**, and separately confirmed **rank 4,
signature 200**. Exact identity: `ironman_infamous`, not `doctordoom`. Champion
level is not visible; the comparison uses standard rank/max-level semantics.

The archived July 16 capture has R4 maximum level 55 and base signature
endpoints 25,360 (sig0), 25,940 (sig1), and **34,060 (sig200)**. The minimized
numeric fixture and source hashes/row references are in
`src/tests/fixtures/champion-prestige-ascension.json`. It contains no account
identifiers or screenshot copy. Only the sig200 A2 value is the independently
observed ascended fixture; A0/A1 projections are labeled accordingly.

```text
R4 sig200 A0 endpoint:                           34,060
A1 projection, unchanged: round10(34,060 × 1.08)  36,780
Old A2 additive projection:                      39,510
Fixed A2: round10(34,060 × 1.08²)                 39,730  (observed)
Rounding A1 to tens before the second multiplier:39,720  (wrong)
```

The confirmed cause is stale additive calibration in
`ascensionPrestigeMultiplierForRarity`: `1 + level * 0.08`. A1 cannot distinguish
additive from compounded scaling, while A2 can. The prior tests used synthetic
endpoints and explicitly expected additive results, so they passed despite the
game mismatch. New regression coverage uses the confirmed gameplay value at
direct, curve, indexed, roster aggregate, global-list and actual detail/prototype
render seams.

Kabam (Osaurus) Rex's [Ascension Stat Scaling Bug Fix — Now Live](https://forums.playcontestofchampions.com/en/discussion/418740/ascension-stat-scaling-bug-fix-now-live)
states that A2 bonuses compound on A1 and specifically reports an approximate
half-percent A2 **Prestige** increase. The post says the change was planned for
the September build, went live earlier, and was retained. An exact publication
day and integer rounding algorithm were not exposed by the fetched article.

History is distinct from the current report: commit
`fb4498ed40a2457d7942bc6e65bd242ff4859594` (7 May 2026, “Fix 7-star ascension
prestige scaling”) deliberately replaced `Math.pow(1.08, level)` with additive
scaling. Current acquisition/eligibility work retained that prestige policy;
there is no demonstrated recent reversion of a compound fix. The later publisher
correction supports game-rule drift as the explanation for stale calibration.
See [the independent history audit](prestige-ascension-history-audit.md).

## Base values, observations and normalization

- `calculateMcocPrestige` and `expandMcocPrestigeCurve` return ascension-free
  values. The curve API `/api/profile/champion-prestige` deliberately returns
  base curves. `projectMcocPrestigeFromCurve` applies ascension exactly once to
  the selected base point. Repeated projections do not mutate endpoints/curves.
- `ChampionStats.prestige`, `ChampionPrestige` endpoints and projector fallback
  prestige retain their existing **base** meaning. This correction changes no
  saved values and requires no dataset regeneration or migration.
- There is no observed-A1/A2-to-base prestige normalization API in the inspected
  import/projection chain. The exporter passes captured `heroRating` integers;
  its normalization adjusts **signature labels**, not ascension. AD captures
  have no explicit ascension dimension. Do not infer inverse normalization from
  the name “normalized” or feed an observed ascended rating into a base endpoint.
- A rounded observed A1/A2 rating cannot recover an exact base by division.
  For example, 39,730 / 1.08² is approximately 34,062.07, not the recorded 34,060.
  Preserve observations as observations, and use independently captured base
  endpoints for projection. No inverse conversion, observed-value rewrite or
  second growth application is introduced by this fix.
- `normalizeRosterAscensionState` normalizes **owned levels**, preserving a
  positive observed integer and mapping the legacy boolean to A1/A0. It neither
  normalizes prestige nor erases owned levels beyond a newer catalog cap.
  Recorded account/profile prestige and relic components remain separate from
  champion build projections.

## Eligibility and combat boundaries

The prestige multiplier accepts historical seven-star levels through A6 and
follows the recorded seven-star cap when it exceeds A6. New builds use the
recorded champion and star-level rules. The December snapshot includes Lumatrix
at A6 and Carina at A1. Global prestige targets use each champion's recorded cap,
and owned projections use the saved level within the prestige multiplier's range.

Combat uses the separate `applyAscensionToStatValue` and exact recorded tier
modifiers. The subsequent [combat follow-up](champion-combat-ascension.md) derives
independent Health/Attack multipliers by compounding the incremental bonuses,
then retains one final **integer** rounding. CR/Might remain additive. This is
separate from prestige's fixed 8% calibration and nearest-ten display rule.
Raw dataset values, caps and the deliberately empty generic seven-star combat
fallback remain unchanged. The publisher correction establishes the combat
scaling policy; exact intermediate server rounding is still unproven.

## Consumer trace and corrected bypasses

The common correction reaches Champion Details/build controls, the development
prototype, roster edit previews, indexed roster insights, rank/signature
simulations, Top30 averages and the global prestige list/calculator. The finder
base map explicitly requests A0. Server roster projections load the same
indexed projector; normal account/alliance averages consume recorded account
totals. No manual account totals are rewritten by this local change.

Two display bypasses were separate from the A1-correct/A2-low formula bug and
were also corrected, with failing regressions at their actual calling seams:

- `web/src/app/player/[id]/page.tsx` Top Champions previously selected the last
  raw endpoint below the owned signature. It now uses the shared projector with
  the normalized owned level, including legacy boolean-only A1 observations.
- `web/src/app/profile/roster/roster-view.tsx` intentionally fetches an A0 curve.
  `prestige-chart-modal.tsx` now projects a fresh display array for the selected
  recommendation using `applyAscensionToPrestige`. The API/cache and input array
  remain base values, including across repeated renders. The regression follows
  the real curve API response through the real modal/chart to the external chart
  library's data boundary.

An additional editor mismatch was reproduced with `isAscended=true` and numeric
level 0: its control showed A1 while its fetched prestige preview used A0.
`edit-champion-modal.tsx` now uses `normalizeRosterAscensionState` for projection
as it already did for its controls and save behavior. Unchanged legacy fields
remain omitted from unrelated save requests. No stored observation is rewritten.

## Deterministic checks

```powershell
pnpm exec vitest run web/src/lib/prestige-ascension-regression.test.ts web/src/lib/mcoc-prestige.test.ts web/src/lib/global-prestige-list.test.ts web/src/lib/roster-recommendation-service.test.ts web/src/lib/roster-recommendation-service-adapter.test.ts 'web/src/app/champions/[slug]/champion-ascension-interaction.test.tsx' 'web/src/app/player/[id]/page.prestige.test.tsx' web/src/app/profile/roster/components/modals/prestige-chart-modal.test.tsx web/src/app/profile/roster/components/modals/ascension-controls.test.tsx --maxWorkers=1
```

The new suites are included in CI's existing explicit “Verify game-backed
ascension rules and roster updates” command, preserving its prior coverage.
The fixture checks the gameplay reference, base-input immutability, selected
signature/rank isolation, final rounding boundaries, mixed-roster averages,
legacy owned state, exact caps and lower-star invariance. No live account,
database or browser session is required.

Validation on 7 November 2026: the full existing ascension/roster CI command with
the added suites passed **161 tests in 22 files**, single worker. Scoped web
TypeScript (including the affected consumers, tests and NextAuth declarations)
passed with `--noEmit --incremental false`. Scoped ESLint passed with zero errors;
eight warnings on unchanged existing lines remain. `git diff --check` passed for
the touched tracked files. The scoped configuration, exact suite list, successful
JSON report and test log are retained in ignored `temp/prestige-ascension-fix/`.
No full web build or live/database operation was used.
