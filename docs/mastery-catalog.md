# Mastery catalog

The 26 December 2026 snapshot uses [Kabam’s Academy Mastery Builder](https://playcontestofchampions.com/academy/masteries/) and its [English node definitions](https://playcontestofchampions.com/wp-json/kabam/v1/masteries?lang=en). The app reads a local catalog. It makes no requests to Kabam when editing a preset.

The builder has 20 Offense, 16 Defense and 19 Proficiencies nodes. Its data key for Proficiencies is `utility`. Each name uses title case. Coordinates are zero-based, relative to the upper left of each tree. The highest contiguous level starting at 1 supplies the rank cap. An explicit rank of zero means uninvested. Omitted nodes remain unknown.

The editor checks the recorded ranks against the builder’s prerequisite paths and first-rank tree spending requirements. Extended Fury requires 4 Offense points. The later Offense and Defense branches require 15 points in their respective trees. The Proficiencies specialization branches require 11 points. Only reachable earlier branches contribute to an unlock. Points behind the same threshold cannot unlock one another.

The point budget defaults to 61 based on the observed screenshots. Players can set a lower budget for all three setups of a profile in this browser. Unknown ranks contribute no points. The editor checks the merged draft after an import, flags missing prerequisites and overspending, and lets players save unfinished plans.

## First-time unlocks

The nine 40px unlock icons in `web/public/masteries/resources` come from the [Academy builder stylesheet](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/styles/app.05e28ded8ef808b9c455.css). The silver key maps to the Carbonadium core (the source filename spells it `carbodanium`) and the stone key maps to Stony. The other resources use the matching class or Units icon. Keep these local WebP files aligned with the resource keys.

The selected mastery shows the total one-time cost through its current rank, or rank 1 for an empty or unknown rank. Expand Unlock costs to preview a different target without editing the setup. Cost breakdown lists every rank through that target and rank 1 of each prerequisite. The summoner level is the highest requirement on that path. The earlier tree spending threshold is shown separately because the player chooses how to reach it. Point allocation, loadout switches and optional earlier purchases are excluded.

The default estimate starts from scratch. Players can credit the highest rank recorded for each mastery across their profile’s three saved setups. This assumption is optional because a saved plan may be hypothetical and an unallocated mastery may already be unlocked. Draft changes and preview controls never change each other. CereBro does not have the account’s purchase history or inventory.

The local price table uses the 27 December 2026 English Kabam builder data linked above. Match nodes by name, then read each level’s `reqLvl` and `unlock` quantities in ascending rank order. An empty unlock list is free. The separate `cost` list describes point allocation. Preserve explicit free rows and check all 55 rank caps against the editor catalog on refresh.

## Profile setups

Each player profile has three numbered slots. Saving a new setup uses the selected slot. Deleting a setup frees only its own slot. Duplicating copies the draft ranks to the first free slot and leaves the defense marker behind. Saving with “Use for defense” moves the marker from any previous setup on the same profile. Turning it off and saving clears the marker. This designation lives in CereBro and does not change anything in game.

Members can view each other’s saved setups from the alliance member list or a player profile. The viewer opens the AW defense setup first, falling back to the first saved slot. Each request checks that the active profile and target profile both belong to the same alliance. Setup names, saved ranks, defense selection and save dates are visible. Drafts and source screenshots stay out of this view. Only the owner can edit.

In My Alliance, the Masteries view compares only saved setups marked for AW defense. Members without one still appear. Saves at least 30 days old are highlighted for review. Each tree total sums recorded ranks only. A dash indicates missing data, including trees with no recorded ranks. Members can choose up to six comparison columns. The browser remembers those column IDs locally.

## War assignments

The planner and Discord bot use the same mastery catalog and rank checks. Personal plan threads, fallback DMs and `/aw details` list each fight’s required, disabled and recommended masteries. A plus sign marks a minimum rank. A fraction such as 5/5 means the maximum is needed. Disabled means rank zero. Players can open My War to check their saved setups. The bot sends only the planner’s instructions.

## Visual editor

The browser keeps a local draft per profile and slot, including changes to ranks, name and defense selection. Returning to the editor opens the most recently edited draft. Saving updates the account and clears that draft. Discarding drops only the local edits. When a saved version changes, the editor asks before overwriting it with an older draft. Browser recovery skips drafts tied to a different setup ID or catalog version. If local storage is unavailable, the editor warns before leaving. Images and undo history stay out of storage.

The setup tabs show recorded Offense, Defense and Proficiencies points. The shield identifies AW defense. Select a node and tap it again to add a point in the manual editor. Current and next effects highlight benefits and costs. Resetting a tree lists the invested ranks to be cleared and offers Undo. It preserves unknown ranks and other trees.

The tree uses the builder’s grid positions and three frame styles. The 33 visible paths come from the game screenshots linked below. A path lights up when both endpoints have points. Independent nodes remain visible and editable. Tree and preset totals count recorded points only.

Raising a rank manually adds one point to each missing or zero prerequisite along the connected path. Undo reverses the whole allocation, including further adjustments to the same mastery.

Reducing an invested mastery to zero prompts for confirmation if any dependent masteries have points. The refund includes the selected mastery and all invested descendants. Undo restores those ranks together before another rank edit or save. Partial decreases and marking a rank unknown leave other ranks alone. Screenshot imports preserve the reviewed values.

Select a node or use search to jump to it. On a focused node, arrow keys move the selection, numbers set an exact rank, and plus or minus adjusts it. The rank menu can also restore an unknown value. For zero or unknown ranks, the effect text previews rank 1. Summaries use the same local snapshot as the catalog.

## Screenshot import

The locked import button opens an example for free players. In a supporter’s review, each rank is compared to the destination draft or saved setup. The scanner separately reads the total in parentheses on the highlighted tab. A discrepancy with the selected ranks prompts a check of the original image. Uncertain tab totals display a question mark. Matching totals cannot rule out individual errors that cancel each other out.

Screenshot import requires an active personal monthly subscription at any tier. The editor and each upload check for a successful payment with a linked subscription whose status is `active`. As a transition, anyone with a successful personal contribution recorded before 15:48 on December 26, 2026 (Prague time) can also import through March 26, 2027 (Prague time). Later one-time contributions cannot grant or extend this access. Manual editing, saving and comparison stay free. Roster quotas and coverage recommendations keep their own rules.

Players with import access can review up to three full landscape screenshots, one per tree. The server processes each file in memory. It identifies the selected blue tab and scales the catalog grid to the game screen. The tree can sit to one side even when the tabs are centered. The scanner uses the slash in each rank label to estimate a shared horizontal offset and requires a majority of matching labels before shifting the grid. It then checks each visible rank against its expected cap. A readable zero is a value. Locked and unreadable nodes are skipped. The review shows one tab for each accepted tree. Select a node to correct its rank, skip it to keep the draft value, or restore the scanned value. Original opens the source screenshot for that tree. Point totals include only the selected ranks, so a partial import can show fewer points than the resulting draft. Only saving the preset writes the changes.

The review suggests a destination from the blue numbered button and reads the AW Defense Default checkbox separately. The gold corner can mark a different active setup, as in [this in-game example](https://forums.playcontestofchampions.com/en/discussion/365659/is-this-a-issue-in-aw-defense-mastery-loadout). Scans with a different detected setup number are skipped. Missing setup numbers fall back to the open slot when none are recognized. An unreadable or disputed defense setting defaults to keeping the destination’s current value. Choosing another destination also defaults to keeping its defense setting. Both choices can be corrected before applying the ranks to a draft.

The reader targets the current widescreen layout with aspect ratios from 1.6 to 2.6. Cropped screens, older interfaces and other layouts may fail recognition. The reader requires at least two legible ranks per screenshot. Manual editing is available for every tree.

During calibration, all 60 visible rank labels agreed with manual inspection across seven images from [three mastery trees](https://forums.playcontestofchampions.com/en/discussion/390912/help-mastery-setup), [another Offense build](https://forums.playcontestofchampions.com/en/discussion/387714/mastery-set-up-help) and [three more trees](https://forums.playcontestofchampions.com/en/discussion/411549/masteries). This is a calibration check, not an accuracy estimate for other devices. A separate check of three 2000 × 896 screenshots with a left-shifted tree recovered all 45 visible ranks (32 Offense, 21 Defense and 8 Proficiencies points) and skipped ten locked nodes. The automated tests use synthetic images.

## Refresh checks

1. Compare the English definitions against the builder, matching records by the builder IDs below. Retain stable CereBro IDs for saved presets even if a display name changes.
2. Verify contiguous ranks and unique grid positions in each tree. Review removed nodes before changing the version or discarding a saved rank.
3. Check each node’s frame and rank effects against the definitions and the paths against the game. Update the version, tests and provenance together. Run `pnpm exec vitest run web/src/lib/masteries web/src/app/profile/masteries` from the repository root.

## Icon provenance

The [builder stylesheet](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/styles/app.05e28ded8ef808b9c455.css) maps each builder ID to a white icon. Inline selectors use hyphens in place of underscores. The other entries link directly to the SVG files. The 55 local files in `web/public/masteries` use the corresponding CereBro ID. Some nodes intentionally share a symbol. Only numeric SVG path geometry and path commands were retained in a fixed 40 × 40 SVG wrapper. Every sanitized icon rendered identically to its source at native resolution in Sharp.

| CereBro ID | Builder ID | Icon source |
| --- | --- | --- |
| strength | atk_flt | Inline `icon-atk-flt` |
| greater-strength | atk_pct | Inline `icon-atk-pct` |
| courage | atk9 | Inline `icon-atk9` |
| pierce | cp | Inline `icon-cp` |
| lesser-cruelty | cd | Inline `icon-cd` |
| lesser-precision | cr2 | Inline `icon-cr2` |
| cruelty | cd2 | Inline `icon-cd2` |
| precision | cr | Inline `icon-cr` |
| extended-fury | ex_fury | Inline `icon-ex-fury` |
| enhanced-fury | en_fury | Inline `icon-en-fury` |
| pure-skill | ski | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-ski.svg) |
| mutagenesis | mut | Inline `icon-mut` |
| glass-cannon | o1 | Inline `icon-o1` |
| recoil | o2 | Inline `icon-o2` |
| liquid-courage | o3 | Inline `icon-o3` |
| double-edge | o4 | Inline `icon-o4` |
| despair | desp | Inline `icon-desp` |
| deep-wounds | dw | Inline `icon-dw` |
| unfazed | unph | Inline `icon-unph` |
| assassin | sin | Inline `icon-sin` |
| vitality | hp_flt | Inline `icon-hp-flt` |
| greater-vitality | hp_pct | Inline `icon-hp-pct` |
| block-proficiency | blk_pr | Inline `icon-blk-pr` |
| perfect-block | blk_pe | Inline `icon-blk-pe` |
| energy-resistance | rst_nrg | Inline `icon-rst-nrg` |
| physical-resistance | rst_phs | Inline `icon-rst-phs` |
| stand-your-ground | bbrk2 | Inline `icon-bbrk2` |
| salve | heal1 | Inline `icon-heal1` |
| recovery | en_heal | Inline `icon-en-heal` |
| collar-tech | tec | Inline `icon-tec` |
| serum-science | sci | Inline `icon-sci` |
| willpower | d1 | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-d1.svg) |
| coagulate | d2 | Inline `icon-d2` |
| suture | d3 | Inline `icon-d3` |
| inequity | d4 | Inline `icon-d4` |
| resonate | d5 | Inline `icon-d5` |
| wisdom | xp1 | Inline `icon-xp1` |
| intelligence | xp2 | Inline `icon-xp2` |
| pittance | sc1 | Inline `icon-sc1` |
| prosperity | sc2 | Inline `icon-sc2` |
| limber | pur3 | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-pur3.svg) |
| dexterity | dex | Inline `icon-dex` |
| parry | parry2 | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-parry2.svg) |
| petrify | stn4 | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-stn4.svg) |
| pacify | stn5 | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-stn5.svg) |
| stupefy | stn1 | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-stn1.svg) |
| mystic-dispersion | mys_ii | Inline `icon-mys-ii` |
| cosmic-awareness | cos | Inline `icon-cos` |
| detect-cosmic | rcos | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-rcos.svg) |
| detect-skill | rski | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-rski.svg) |
| detect-mutant | rmut | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-rmut.svg) |
| detect-tech | rtec | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-rtec.svg) |
| detect-science | rsci | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-rsci.svg) |
| detect-mystic | rmys | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-rmys.svg) |
| scouter-lens | rev1 | [SVG](https://playcontestofchampions.com/wp-content/themes/mcoc/dist/assets/icon-mastery-rev1.svg) |
