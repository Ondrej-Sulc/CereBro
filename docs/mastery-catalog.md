# Mastery catalog

The 26 December 2026 snapshot uses [Kabam’s Academy Mastery Builder](https://playcontestofchampions.com/academy/masteries/) and its [English node definitions](https://playcontestofchampions.com/wp-json/kabam/v1/masteries?lang=en). The app reads a local catalog. It makes no requests to Kabam when editing a preset.

The builder has 20 Offense, 16 Defense and 19 Proficiencies nodes. Its data key for Proficiencies is `utility`. Each name uses title case. Coordinates are zero-based, relative to the upper left of each tree. The highest contiguous level starting at 1 supplies the rank cap. An explicit rank of zero means uninvested. Omitted nodes remain unknown.

The catalog supports recording ranks. It does not validate prerequisite paths, currency costs or a profile’s point budget. The builder’s coordinates need calibration against the game before use for screenshot recognition.

## Refresh checks

1. Compare the English definitions against the builder, matching records by the builder IDs below. Retain stable CereBro IDs for saved presets even if a display name changes.
2. Verify contiguous ranks and unique grid positions in each tree. Review removed nodes before changing the version or discarding a saved rank.
3. Update the version, tests and provenance together. Run `pnpm exec vitest run web/src/lib/masteries/catalog.test.ts` from the repository root.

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
