# Public effect glossary

The read-only `/glossary` and `/glossary/[id]` pages are available under Explore on desktop and mobile. The public catalog uses the shared ability categories.

## Effect guides

The glossary links to the searchable library at `/effect-guides`. Individual effects link to their matching guides when available. The reader keeps the original search, sort order and guide type when switching guides. “Sources and rarities” opens the selected champion's glossary entry in the matching direction. Champions with both immunity and resistance have separate links to each set of sources. Editing the name restores ordinary search, including teammates.

The website serves a reviewed snapshot. Each poster shows one primary source per playable champion. The interactive details also show other sources, with one required pick from each teammate group. Unconfirmed resistance values read “See kit”. Omit a counter poster if no playable counter remains. Keep self-protection such as Death Immunity separate from effects that counter an opponent.

On wide screens, selecting a portrait updates a reader beside the poster. On smaller screens it opens a dialog with the same conditions. The champion strip uses the 1080 × 1920 poster and its hit boxes for thumbnails. A guide can have over 200 entries, so avoid fetching a separate image for every choice. Previous, Next, arrow keys, Home and End move through the choices and respect the highlighted form. Posters and downloads stay unchanged.

After generating and reviewing a full batch in the CereBro HQ infographic generator, run `node scripts/import-effect-guides.mjs "<generator directory>"` in the repository root. The importer reads the catalog, roster snapshot and PNGs. Commit `web/public/effect-guides` and `web/src/lib/data/effect-guides.json` together so the portrait targets match the pictures. Run `pnpm exec vitest run web/src/app/glossary` before publishing.

For Inflicts and Gains, run `node scripts/import-effect-guides.mjs "<Ability-Guides directory>" --abilities` using the matching catalog, snapshot, gallery PNGs and cached effect SVGs listed in `assets.json`. The app and poster generator share the form colors and symbols. A white ring indicates a buff or debuff. Passives have no ring. The smallest portrait markers omit the inner image, while the key retains it. Instant effects use a gold spark. Unconfirmed forms have no marker. Keep `ability-guides.json` and the ability posters together.

### Counter categories

The Unblockable, Auto-Block, Evade, Miss and Unstoppable guides group champions by how they handle a fight mechanic. The category name connects the glossary to a guide. For example, Evasion Counters opens Evade. The category count measures effects, while the guide counts distinct playable champions. A champion with several answers appears in one poster section and keeps each ability's conditions, teammates and exact glossary link in the reader.

Each portrait shows the effect or effects the champion uses. A gold ring marks an effect that always needs a synergy for that champion. Small portraits show teammate choices. The **Counter icons** menu samples each symbol from the same infographic, counts each champion once per effect and highlights every match. Choosing a symbol or section also brings the matching condition to the top of the reader.

Review individual ability applications before including a champion. Check the target, direction, required attack, restrictions and synergy groups. A shared tag alone is insufficient. For example, instant damage from Coldsnap does not establish ongoing Evade prevention. Auto-Block links out to the full Unblockable Gains guide. Unblockable separates Fear from direct blocks and removal because it can reduce the chance of activation. Deathless She-Hulk has both removal and Fear, so both section filters include her and the poster shows her once. Section totals can therefore exceed the number of unique champions.

Run `node generate.cjs "<repository root>" --write` from the CereBro HQ `Mechanic-Counters` directory. Commit `web/src/lib/data/mechanic-guides.json` with its matching WebPs. The portrait size controls the thumbnail crop independently of the wider interactive target for a caption or teammate strip. Refresh these separately from the other two batches above. Test with `pnpm exec vitest run web/src/app/glossary web/src/app/effect-guides`.

The links below each of these posters use the exact category name. The catalog resolves the name from its existing query, then uses its local numeric category ID for filters, detail links and return navigation.

The `20270102064500_unblockable_counters` data migration adds a category and six links using effect names. The following `20270102065000_counter_definitions` migration fills three empty descriptions only on records with no bound game term. Existing definitions and manual descriptions are preserved. When refreshing an empty database from a catalog snapshot, include those memberships and definitions in the snapshot.

## Category-first browsing (12 November 2026)

All actual effect categories are exposed as compact, counted navigation tiles above secondary search on phones and desktop. Neutral icons and a task-based order keep related control categories together; Self and Opponent appear as secondary labels. Canonical category IDs, names and membership counts remain intact. All effects is a tile in the same grid. Category links reset pagination, retain the current search, and jump to the results. All effects removes only the category, and Clear search retains it. Counts remain full-catalog membership counts (which can overlap), while the result total reflects both active filters. No category, definition, palette or champion-source data is inferred or changed.

The native keyboard-accessible category disclosure starts expanded on the initial all-effects page and collapsed on a selected-category URL. Choosing any tile closes it, including All effects or the current category; the summary reopens it. Category and search scope remain in the URL for bookmarks and Back/Forward navigation, while disclosure state stays local to the picker. A selected summary shows its category and full membership count once; a search additionally shows the filtered result count. The shorter browse header leaves more space for navigation and results.

Search uses a compact native GET form below the chosen category, preserving its category in an enabled hidden field. Its small client wrapper restores the text from the URL after pageshow, Back/Forward and in-app navigation, preventing a restored typed draft from contradicting the actual results. The existing effect details, source/partner semantics, bounded readers and links remain unchanged.

Effect cards carry the originating browse category, search and exact `#effect-<id>` anchor in a canonical local `returnTo` URL. Returning from a detail page restores focus to that card, including cards beyond the initial batch. Direct effect links retain the unfiltered glossary fallback. Return destinations accept only `/glossary` browse parameters, excluding external destinations, nested return URLs and champion filters.

## Effect cards

The results area fits two columns when it has room and a single column on narrow screens. Each card is one link. Below the definition, up to three portraits in name order illustrate the distinct champion total for the first available group on the detail page. Champions with the effect take priority, including those who need a synergy. If only protections are available, the card explicitly labels the immune or resistant group. Effects without recorded playable sources omit the portrait row.

Browse and detail share the same public source checks. The server caches a compact index of counts and sample portraits across searches and categories for five minutes, with champion data invalidation tags. Only matching previews reach the results list. Autocomplete receives just the effect search fields.

## Identity and reading

- URLs use the existing positive PostgreSQL `Ability.id` (for example `/glossary/706`, Bleed). IDs survive name edits and avoid normalized-name collisions without new slugs. Noncanonical numeric forms, text slugs, unsafe integers and missing records show the glossary's not-found state. Ability names are currently unique in Prisma; the projection still matches IDs, never names.
- Browse uses `Ability` and its actual `AbilityCategory` relations. Definition and artwork fallback only to the explicitly bound `gameGlossaryTerm`, never a name-derived game ID. Missing definitions/artwork get neutral fallbacks. Imported colors use the existing `getGameEffectColors` convention. Icons are direct Next Image SVGs, avoiding CSS-mask cross-origin failures observed in Preview.
- Search covers effect names and recorded definitions. Category totals cover the full catalog and can overlap. Result totals cover the active search and category. GET parameters preserve bookmark and back behavior. The list shares its ranked data with search and initially renders up to 48 cards. Scrolling or focusing the last link reveals more.
- Detail queries only links whose ability ID or recorded incoming resistance target is this effect. It selects compact public champion identities, source metadata, required partners, overview receipts and resistance receipts. It reads only referenced resistance evidence, then calls shared `projectChampionEffects` for classification. It does not import Discord command/rendering code.
- That shared projection validates overview source hashes (including form, direction and partner IDs) and resistance source/evidence hashes. Drift suppresses stale metadata. Ordinary applications remain ordinary; a current classified resistance replaces the corresponding ordinary mitigation entry just as in roster/Kit/search readers. A 100% resistance remains Resistant.
- Counts use distinct champions in each group. A champion can appear in more than one group. The card’s source count includes all matching applications, even when equivalent synergy levels share one description.
- Source form and direction filter the **same** ability application. They do not filter immunity/resistance sources. Champion name, class and obtainable stars filter all three counts. Immunity is always accompanied by source conditions, including conditional or synergy requirements.
- Public rarity selection uses shared `getObtainableStarLevels`, not roster ownership or imported stat-template availability. Each application must also have at least one obtainable owner star at which shared `isChampionKitSourceAvailableAtRarity` permits it. Selecting a star applies both checks. The champion identity shows its name and class, without a general rarity list. A selected rarity appears once in active filter context and stays on champion/source navigation; material synergy owner/partner stars remain printed at that exact source.
- A single continuous list shows all matching champion cards. The server validates the effect’s scoped applications before counting. Selecting a card requests its ability records and synergies for the current filters. Switching cards cancels the previous request.

## Source navigation and presentation

`findChampionKitAbilityTarget` reuses Kit's native passage matching and yields existing `?tab=abilities&ability=...&chapter=...#ability-record-...` destinations. The target effect name is tried first for resistances, then the original mitigation ability. Missing matches link to Full abilities instead of inventing a record ID.

For each individual synergy application, `buildChampionKitOverviewEffects` and `groupChampionKitSources` reuse Kit's canonical header parser. Owner stars, complete partner-star alternatives and non-stacking requirements remain correlated. Partner names link inline to their exact champion pages. `buildChampionSynergyView` and Kit's matching resolve an exact `?tab=synergies&synergy=...#champion-synergy-...` destination when unique. Ambiguous all-star variants link to the full Synergies tab; choosing a matching star can resolve the exact card. No header is parsed independently by glossary rules.

Opening a glossary card keeps the portrait, name and form visible above its conditions. A repeated preview gives way to the full sentence. Escape and the close button restore focus to the card. Champion pages and the roster preview use a shared panel beneath the selected row of effects. They retain the original ability and synergy links and link back to the matching glossary group.

Only a current reviewed summary can select a shorter editorial caption from `effect-detail-copy.ts`. If it changes, the full condition takes precedence. Unparseable legacy synergy headers retain the full requirements. Internal notes and unresolved placeholders stay out of public glossary copy.

`champion-effect-facts.ts` matches a named effect to its game paragraph and checks the corresponding application. Keep class exceptions paired with the regular duration. Public signature previews use the endpoints for the selected rarity. A roster build uses the owned signature level and omits signature values while unawakened. A synergy chance must match the bonus for that recipient. Each level keeps its own rarity and destination. Ambiguous values fall back to the condition and source. Guides use only their reviewed snapshot.

Routes include loading, empty, unmatched, invalid/missing and retryable-error states. Champion search stays inline with a native Filters disclosure on phones and desktop. Advanced class/star/form/direction controls expand only on request; applied filters stay visible outside the disclosure, and search/Apply use the same native GET form. Form controls are keyed by URL scope to reset correctly on in-app navigation. Group caveats are native info disclosures; individual source conditions and parsed owner/partner requirements remain visible. Phone effect cards use compact rows; category navigation is a responsive card grid at every width, with the full effect grid below it. Components and CSS are local to the glossary.

## Focused validation

Five glossary suites are registered in the existing CI command **Verify champion data, UI and Discord rendering**, alongside the existing Discord glossary suite. All preexisting CI coverage, including both attack releases, is retained:

- `web/src/lib/effect-glossary.test.ts`
- `web/src/lib/data/effect-glossary.test.ts`
- `web/src/app/glossary/glossary-views.test.tsx`
- `web/src/app/glossary/glossary-category-picker.test.tsx`
- `web/src/app/glossary/glossary-search-form.test.tsx`

Run from the checkout root:

```powershell
pnpm exec vitest run web/src/lib/effect-glossary.test.ts web/src/lib/data/effect-glossary.test.ts web/src/app/glossary/glossary-views.test.tsx web/src/app/glossary/glossary-category-picker.test.tsx web/src/app/glossary/glossary-search-form.test.tsx --maxWorkers=1
```

These cover canonical/invalid IDs, duplicate-name isolation, same-source form/direction matching, separate applications/partners, current vs stale overview and resistance receipts, 100% resistance, conditional immunity, owner-star filtering, public identities, bounded browse reads, count/pagination scope, visible-page text reads, exact synergy navigation, labeled GET forms and unmatched recovery.

Related shared suites also exercised:

```powershell
pnpm exec vitest run web/src/lib/champion-resistance.test.ts web/src/lib/data/champion-resistances.test.ts web/src/lib/champion-kit-source-display.test.ts --maxWorkers=1
```

Scoped lint from `web`:

```powershell
pnpm exec eslint src/app/glossary src/lib/effect-glossary.ts src/lib/effect-glossary.test.ts src/lib/data/effect-glossary.ts src/lib/data/effect-glossary.test.ts --max-warnings=0
```

Scoped TypeScript uses the review-only `temp/effect-glossary/tsconfig.json`, extending `web/tsconfig.json` with incremental disabled and only glossary routes, projections and suites as entrypoints:

```powershell
pnpm exec tsc --project temp/effect-glossary/tsconfig.json --noEmit
git diff --check
```

Full integration preparation also runs `pnpm exec tsc --project web/tsconfig.json --noEmit --incremental false` and the native production `next build --webpack` in this checkout's `web` directory, with own dev server stopped. The ignored local launcher supplies only existing local database/auth configuration; it performs no migrations, imports, source-map publication or release actions. Exact results, local commit/base/main identities and environmental limits are recorded in the preparation handoff under `temp/effect-glossary/preparation/`. Database-write tests are outside this read-only feature's preparation. Root remains responsible for release.

## Local review

Dev server: `http://localhost:3012`, started in this prepared checkout with `node temp/effect-glossary/start.cjs`. The ignored launcher reads the existing local web environment, passes only database/auth provider settings, and does not run migrations, log in or start a game session. Keep that server available for parent review.

Useful URLs:

- `/glossary` — all recorded effects
- `/glossary?category=50` — the real Damage Over Time category
- `/glossary?category=50&page=2` — category-preserving pagination
- `/glossary?q=Bleed` — name/definition search
- `/glossary/706` — Bleed, all source groups
- `/glossary/706?group=RESISTANCE&q=Bastion` — recorded 100% resistance
- `/glossary/706?group=IMMUNITY&q=Black` — Claire's conditional immunity
- `/glossary/837?group=IMMUNITY&q=Absorbing&stars=6` — Poison synergy, exact source navigation
- `/glossary/837?group=IMMUNITY&q=Absorbing&stars=5` — obtainable champion, inapplicable source, empty result
- `/glossary/not-an-id` and `/glossary/2147483647` — invalid and missing records

Actual PNGs and compact screenshot selectors are saved under ignored `temp/effect-glossary/`. The parent handoffs there record exact inspected images, routes, viewport widths and validation results. Browse and representative details were reviewed at 320, 375, 390, 768 and 1280 CSS pixels. Preview is attempted first for each requested browser review; a permitted headless fallback and its exact current failures are recorded when needed. No synthetic screenshots or native browser/game window is used. Data is the existing local public catalog; missing coverage is not proof a champion cannot have an effect.

## Parent integration

Effect glossary discovery is implemented in the actual shared Header, with exact-route/current-state regressions in `web/src/components/Header.test.tsx`. The existing `isCurrent` segment matching highlights `/glossary` and `/glossary/{Ability.id}`, without matching similarly prefixed unrelated routes. Guest access, Account behavior, alliance gates and remembered collection intent are unchanged. Optional future integration can link existing champion Kit effect definitions to `/glossary/{Ability.id}` when that identity is available. Node/game modifier and quest effect IDs are unrelated to these Ability IDs; no unpublished `/nodes` or `/quests` links are added.

Feature files are this document, `web/src/lib/effect-glossary{,.test}.ts`, `web/src/lib/data/effect-glossary{,.test}.ts`, the new `web/src/app/glossary/` route/component/style/test files, `web/src/components/Header{,.test}.tsx`, `docs/ux/site-header.md` and the three suite registrations in `.github/workflows/ci.yml`. All release actions remain with the parent.

## Product layout refinement

The browse header now contains one title, one description and catalog totals. Missing-definition cards use a quiet concise label. Category-count explanations live in About this catalog. Detail removes the repeated group heading and permanent caveat paragraph, places compact champion search and Filters directly after the group controls, and shows a small result count plus an optional About sources/immunity/resistance disclosure. Canonical parsed synergy requirements render owner stars and individual partner alternatives on separate readable lines, retaining every exact star token and OR/AND connector. No projection, database reader, source identity, count or source destination changed in this refinement.

Fresh actual viewport captures and a single-image case selector are under `temp/effect-glossary/refinement/`. The selector keeps phone captures readable at their native widths and lets reviewers pan desktop captures instead of shrinking a whole page into a gallery.

## Canonical color and compact champion polish

The view reuses `getGameEffectColors` on the explicitly bound `GameGlossaryTerm.raw`. The audited local catalog records primary/secondary palettes such as Bleed and Poison `#f71817` / `#fbc6c6`, Fury `#fc9335` / `#ffc3b3`, and Regeneration `#00e13f` / `#cbffd8`. `AbilityCategory` has no color/icon fields, and the Discord command's category/effect colors are container themes. Category membership therefore receives neutral text labels rather than a newly invented palette. Missing effect colors keep the shared neutral fallback, including when another effect with a similar name has colors.

Imported primary colors accent effect artwork frames, browse names/rules and selected detail source-group controls. The secondary palette adds a restrained inner artwork frame; neutral surfaces and lightened primary-derived text keep the interface readable. Shared form/direction/protection labels remain explicit and color-independent. No ability form, direction, polarity or protection is inferred from color. Existing bound artwork is preserved.

Generic obtainable rarity lists are removed from every champion header, including accessibility text. Rarity eligibility and filters still use the complete public domain data. Selected stars appear once in active scope and remain on exact links. Actual synergy owner-star and partner-star conditions stay visible and separate; those are material source requirements and are not converted into guessed ranges. Champion headers now emphasize portrait, name, class and source count; source paragraphs have larger readable type.

Current proof and portable preview: `temp/effect-glossary/color-polish/`. The HTML embeds actual PNG data with inline CSS/JS and offers one native-size viewport at a time. Preview was attempted first; two current snapshot attempts failed with `Preview snapshot failed: Preview automation snapshot timed out after 15000ms.` before the permitted headless Chromium fallback. No native browser window opened. Fresh screenshots cover browse/detail, conditional immunity and resistance at desktop/phone sizes, plus imported Fury color, exact Poison requirements, filters and empty recovery. All owned Preview tabs and headless browser contexts were closed. Full checks and exact current files are recorded in that directory's handoff.
