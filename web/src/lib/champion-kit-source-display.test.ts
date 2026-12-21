import { describe, expect, it } from "vitest"
import { formatSynergyStars, groupSynergySourceDisplay, synergyPartners, synergySourcePresentation } from "./champion-kit-source-display"
import type { ChampionKitEffect, ChampionKitPartnerSources, ChampionKitSourceGroup } from "./champion-kit"

const partner = { name: "Gentle", slug: "gentle", images: null }
const row = (stars: number[], owner = [2, 3, 4, 5, 6, 7], label = "Massive Gains"): ChampionKitPartnerSources => ({
  key: `${owner}:${stars}:${label}`, champions: [partner], unique: true, partnerRarities: stars,
  partnerRequirement: `Gentle (${stars.map(star => `${star}★`).join("/")})`,
  links: [{ key: `${owner}:${stars}`, label, synergyId: `card_${owner}_${stars}`, rarities: owner, conditions: ["Gain a Heavy Attack Stun Charge outside Harvest."] }],
})

const effect: ChampionKitEffect = { name: "Fury", type: "ABILITY", sources: [], description: null, iconUrl: null, color: "", secondaryColor: "" }
function present(synergies: ChampionKitPartnerSources[], sources: ChampionKitEffect["sources"] = []) {
  const group: ChampionKitSourceGroup = { key: "BUFF:GAIN", effectDirection: "GAIN", effectForm: "BUFF", nativeSources: [], synergies }
  return synergySourcePresentation(groupSynergySourceDisplay(synergies)[0], group, { ...effect, sources })
}

describe("synergy activation", () => {
  it("keeps every gap when compacting unordered duplicate stars", () => {
    expect(formatSynergyStars([7, 1, 3, 5, 6, 3, 2])).toBe("1–3★, 5–7★")
    expect(formatSynergyStars([3, 7])).toBe("3★, 7★")
    expect(formatSynergyStars()).toBe("")
  })

  it("matches complete names independently of list order and retains the champion identity", () => {
    const champions = [partner, { ...partner, name: "Mr. Fantastic" }, { ...partner, name: "Iron Man (Infinity War)" }]
    const requirement = "Mr. Fantastic (2★/4★) AND Iron Man (Infinity War) (6★) AND Gentle (5★)"
    const { mode, partners } = synergyPartners(champions, requirement)
    expect(mode).toBe("AND")
    expect(partners.map(p => p.stars)).toEqual(["5★", "2★, 4★", "6★"])
    expect(partners[2].shortName).toBeUndefined()
    expect(synergyPartners(champions, requirement.toUpperCase()).mode).toBe("AND")
    expect(synergyPartners(champions, "audit: {0}").fallbackRequirement).toBeUndefined()
    for (const invalid of [requirement.replace("AND", "OR"), requirement.replace("Gentle", "Mr. Fantastic"), requirement.replace("Gentle", "Other")]) {
      expect(synergyPartners(champions, invalid)).toMatchObject({ mode: "UNKNOWN", fallbackRequirement: invalid })
    }
    expect(synergyPartners(champions).mode).toBe("UNKNOWN")
  })

  it("merges only the independent star choices for a single partner", () => {
    const first = row([3], [6])
    expect(present([first, row([5, 6], [6])])).toMatchObject({ mode: "SINGLE", partners: [{ stars: "3★, 5–6★" }] })
    expect(present([first, row([5], [7])]).partners[0].stars).toBeUndefined()
    const levels = [1, 2].map(n => row([n], [7], `Example Lv. ${n}`))
    expect(present(levels).partners[0].stars).toBeUndefined()
    const rows = [1, 2].map(n => ({ ...row([n]), partnerRarities: undefined,
      champions: [partner, { ...partner, name: "Galan", slug: "galan" }], partnerRequirement: `Gentle (${n}★) OR Galan (${3 - n}★)` }))
    expect(present(rows).partners.map(p => p.stars)).toEqual([undefined, undefined])
  })

  it("separates a non-stacking synergy from a non-stacking effect", () => {
    const entry = row([5])
    entry.links[0].conditions = ["This non-stacking synergy grants non-stacking Fury."]
    expect(present([entry])).toMatchObject({ nonStacking: true, conditions: ["This synergy grants non-stacking Fury."] })
    entry.unique = false
    expect(present([entry])).toMatchObject({ nonStacking: false, conditions: entry.links[0].conditions })
  })
})

describe("reviewed synergy conditions", () => {
  const champions = ["Ms. Marvel (Kamala Khan)", "She-Hulk", "Spider-Man (Miles Morales)"].map(name => ({ name, slug: null, images: null }))
  const partnerRequirement = "Ms. Marvel (Kamala Khan) (2★/3★/4★/5★/6★) OR She-Hulk (2★/3★/4★/5★/6★/7★) OR Spider-Man (Miles Morales) (2★/3★/4★/5★/6★)"
  const rawLabel = `Synergy: ALL FIRED UP! (4★/5★/6★/7★) with ${partnerRequirement}; does not stack: Robbie starts each fight with +15% Fury for 10 seconds, refreshed when Shifting Gears.`
  const condition = "Robbie starts each fight with temporary Fury refreshed when Shifting Gears"
  const overviewSummary = `${condition}; this synergy does not stack.`
  const item: ChampionKitEffect["sources"][number] = { label: "Synergy", effectForm: "BUFF", effectDirection: "GAIN", champions, overviewSummary, rawLabel }
  const entry = { champions, partnerRequirement, unique: true, key: "row",
    links: [{ key: "link", label: "All Fired Up!", rarities: [4, 5, 6, 7], conditions: [overviewSummary] }] }

  it("restores only the matching recipient's exact duration and magnitude", () => {
    expect(present([entry], [item])).toMatchObject({
      mode: "OR", nonStacking: true,
      partners: [{ name: champions[0].name, shortName: "Kamala Khan", stars: "2–6★" },
        { name: "She-Hulk", stars: "2–7★" }, { shortName: "Miles Morales", stars: "2–6★" }],
      conditions: ["Robbie starts each fight with +15% Fury for 10s. Shifting Gears refreshes it."],
    })
  })

  it("supports other temporary effect clauses without relying on fixed values", () => {
    const another = row([5], [6], "Duo")
    const summary = "While attacking, gain temporary Fury."
    another.links[0].conditions = [summary]
    const source = { ...item, champions: another.champions, overviewSummary: summary,
      rawLabel: "Synergy: DUO (6★) with Gentle (5★); does not stack: While attacking, gain +6.5% Fury for 3.5 seconds." }
    expect(present([another], [source]).conditions).toEqual(["While attacking, gain +6.5% Fury for 3.5s."])
  })

  it("keeps reviewed copy when the binding, recipient, effect, trigger or values are ambiguous", () => {
    for (const [from, to] of [["ALL FIRED UP!", "OTHER"], ["4★/5★", "5★"], ["She-Hulk", "Other"], ["Robbie", "Other champions"],
      ["Fury", "Precision"], ["Shifting Gears", "activating a Special"], ["15%", "{0}%"], ["10 seconds", "10 seconds (audit)"]]) {
      expect(present([entry], [{ ...item, rawLabel: rawLabel.replace(from, to) }]).conditions).toEqual([`${condition}.`])
    }
    expect(present([entry], [item, { ...item, rawLabel: rawLabel.replace("10 seconds", "20 seconds") }]).conditions).toEqual([`${condition}.`])
    expect(present([entry], [{ ...item, effectDirection: "INFLICT" }]).conditions).toEqual([`${condition}.`])
  })
})

describe("shared synergy text", () => {
  it("combines same-name star variants while retaining every correlated requirement and destination", () => {
    const rows = [row([5], [2]), row([6], [3]), row([7], [4])]
    const original = structuredClone(rows)
    const display = groupSynergySourceDisplay(rows)
    expect(display).toHaveLength(1)
    expect(display[0].references.map(reference => ({ owner: reference.rarities, partner: reference.partnerRarities, id: reference.synergyId })))
      .toEqual(rows.map(row => ({ owner: row.links[0].rarities, partner: row.partnerRarities, id: row.links[0].synergyId })))
    expect(display[0].references.map(reference => reference.details?.map(detail => detail.text).join(" "))).toEqual(["Champion 2★", "Champion 3★", "Champion 4★"])
    expect(rows).toEqual(original)
  })

  it("supports level names without a dash and keeps the star context with each level", () => {
    const display = groupSynergySourceDisplay([row([5], [7], "Thunderbolts Lv. 1"), row([6], [7], "Thunderbolts Lv. 2")])
    expect(display).toHaveLength(1)
    expect(display[0].family).toBe("Thunderbolts")
    expect(display[0].references.map(reference => reference.variantLabel)).toEqual(["Lv. 1", "Lv. 2"])
  })

  it("keeps a shared level in the heading when only its partner rarity changes", () => {
    const display = groupSynergySourceDisplay([row([5], [7], "Thunderbolts Lv. 3"), row([6, 7], [7], "Thunderbolts Lv. 3")])
    expect(display).toHaveLength(1)
    expect(display[0].family).toBe("Thunderbolts Lv. 3")
    expect(display[0].references.map(reference => reference.variantLabel)).toEqual(["5★", "6★/7★"])
  })

  it("preserves full multi-partner combinations instead of unioning their stars", () => {
    const first = row([5], [7])
    first.champions.push({ name: "Galan", slug: "galan", images: null })
    first.partnerRarities = undefined
    first.partnerRequirement = "Gentle (5★) OR Galan (6★)"
    const second = structuredClone(first)
    second.key = "other-combination"
    second.links[0].synergyId = "other-card"
    second.partnerRequirement = "Gentle (6★) OR Galan (5★)"
    const display = groupSynergySourceDisplay([first, second])
    expect(display).toHaveLength(1)
    expect(display[0].references.map(reference => reference.variantLabel)).toEqual([first.partnerRequirement, second.partnerRequirement])
  })

  it("leaves ambiguous or incomplete partner requirements separate", () => {
    const first = row([5])
    first.champions.push({ name: "Galan", slug: "galan", images: null })
    const second = structuredClone(first)
    second.key = "second"
    expect(groupSynergySourceDisplay([first, second])).toHaveLength(2)
  })

  it("uses the complete synergies view when otherwise indistinguishable variants have different card IDs", () => {
    const first = row([5])
    const second = structuredClone(first)
    second.key = "other"
    second.links[0].synergyId = "other-card"
    const display = groupSynergySourceDisplay([first, second])
    expect(display).toHaveLength(1)
    expect(display[0].references).toHaveLength(1)
    expect(display[0].references[0].synergyId).toBeUndefined()
    expect(second.links[0].synergyId).toBe("other-card")
  })
})
