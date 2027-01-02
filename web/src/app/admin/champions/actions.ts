"use server"

import { audited, recordChange } from "@/lib/admin-audit"
import { prisma } from "@/lib/prisma"
import { AbilityLinkType, AttackType, ChampionClass, Prisma } from "@prisma/client"
import { revalidatePath, revalidateTag } from "next/cache"
import { clearCache } from "@/lib/cache"
import { ensureAdmin } from "../actions"

import { AdminChampionData } from "./champion-card"
import { ChampionImages } from "@/types/champion"
import { withActionContext } from "@/lib/with-request-context"
import { OpenRouterService } from "@cerebro/core/services/openRouterService"
import { generateAbilityDraft, saveAbilityDraft } from "@/lib/ability-draft-service"
import type { AbilityDraft } from "@/lib/ability-draft"
import { EFFECT_FORMS, EFFECT_DIRECTIONS, readAbilitySource, type EffectSourceMetadata } from "@cerebro/core/domain/ability-source"
export type { AbilityDraft } from "@/lib/ability-draft"
import {
  importMcocGameTags,
  parseMcocChampionTagsJson,
  parseMcocGameTagsJson,
  parseMcocHeroTiersJson,
  type McocGameTagsImportReport,
} from "@cerebro/core/services/mcocGameTagsImportService"
import { generateChampionSlug } from "@/lib/championHelper"
import { ChampionImportError } from "@cerebro/core/services/mcocImportValidation"

export type ModelOption = { id: string; name: string }

const DRAFT_MODEL_PROVIDERS = ['google/', 'anthropic/', 'openai/', 'meta-llama/', 'x-ai/', 'mistralai/']

function revalidateChampionData() {
    clearCache('all-champions-', true)
    revalidatePath('/admin/champions')
    revalidatePath('/champions/[slug]', 'page')
    revalidateTag('champion-details', 'default')
    revalidateTag('champion-details-shared', 'default')
}

// Module-level cache: valid for 10 minutes in long-running server process
let _modelCache: { data: ModelOption[]; expiresAt: number } | null = null

/**
 * Full abilities JSON payload.
 * Expected shape: { signature?: { name: string, ... }, abilities_breakdown?: { title?: string, description?: string }[], ... }
 * Runtime validation in updateChampionFullAbilities enforces the structure.
 */
type FullAbilitiesInput = Record<string, unknown>;

export const getChampions = withActionContext('getChampions', async (): Promise<AdminChampionData[]> => {
  await ensureAdmin("MANAGE_CHAMPIONS")
  const champions = await prisma.champion.findMany({
    select: {
      id: true,
      name: true,
      shortName: true,
      class: true,
      images: true,
      releaseDate: true,
      isPlayable: true,
      obtainable: true,
      fullAbilities: true,
      attacks: {
        include: {
            hits: true
        }
      },
      _count: {
        select: { abilities: true }
      },
      abilities: {
        include: {
            ability: true,
            synergyChampions: {
                include: {
                    champion: {
                        select: {
                            id: true,
                            name: true,
                            images: true
                        }
                    }
                }
            }
        }
    }
    },
    orderBy: {
      name: 'asc'
    }
  })
  
  return champions.map(c => ({
      ...c,
      images: c.images as unknown as ChampionImages,
      abilities: c.abilities.map(a => ({
          ...a,
          synergyChampions: a.synergyChampions.map(s => ({
              ...s,
              champion: {
                  ...s.champion,
                  images: s.champion.images as unknown as ChampionImages
              }
          }))
      }))
  }))
});

export const getAbilities = withActionContext('getAbilities', async () => {
  await ensureAdmin("MANAGE_CHAMPIONS")
  return await prisma.ability.findMany({
    orderBy: { name: 'asc' }
  })
});

export const updateChampionDetails = withActionContext('updateChampionDetails', async (
    id: number,
    data: {
        name: string
        shortName: string
        class: string
        releaseDate: Date | null
        obtainable: string[]
    }
) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")

    if (!Object.values(ChampionClass).includes(data.class as ChampionClass)) {
        throw new Error(`Invalid champion class: ${data.class}`)
    }
    const championClassValue = data.class as ChampionClass

    await audited(actor, "Champion", async tx => {
      const select = { id: true, name: true, slug: true, shortName: true, class: true, releaseDate: true, obtainable: true, isPlayable: true }
      const before = await tx.champion.findUnique({ where: { id }, select })
      if (!before) throw new Error("Champion not found")
      if (data.releaseDate === null && before.isPlayable) {
        throw new Error("Release date is required for playable champions")
      }
      if (data.releaseDate !== null && (!(data.releaseDate instanceof Date) || Number.isNaN(data.releaseDate.getTime()))) {
        throw new Error("Invalid release date")
      }
      const after = await tx.champion.update({
        select,
        where: { id },
        data: {
          name: data.name,
          slug: generateChampionSlug(data.name),
          shortName: data.shortName,
          class: championClassValue,
          releaseDate: data.releaseDate,
          obtainable: data.obtainable
        }
      })
      return { before, after }
    })
    revalidateChampionData()
});

export const updateChampionFullAbilities = withActionContext('updateChampionFullAbilities', async (id: number, fullAbilities: FullAbilitiesInput | undefined) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")

    if (fullAbilities) {
        const jsonString = JSON.stringify(fullAbilities);
        const MAX_JSON_SIZE = 50 * 1024; // 50KB max length
        if (jsonString.length > MAX_JSON_SIZE) {
            throw new Error(`JSON payload too large. Max allowed is ${MAX_JSON_SIZE / 1024}KB.`);
        }

        if (typeof fullAbilities !== 'object' || Array.isArray(fullAbilities)) {
            throw new Error("Root of fullAbilities must be an object.");
        }
        if (fullAbilities.signature && (typeof fullAbilities.signature !== 'object' || Array.isArray(fullAbilities.signature) || typeof (fullAbilities.signature as Record<string, unknown>).name !== 'string')) {
            throw new Error("Invalid signature format: must be an object with a 'name' string.");
        }
        if (fullAbilities.abilities_breakdown) {
            if (!Array.isArray(fullAbilities.abilities_breakdown)) {
                throw new Error("abilities_breakdown must be an array.");
            }
            
            for (let i = 0; i < fullAbilities.abilities_breakdown.length; i++) {
                const item = fullAbilities.abilities_breakdown[i];
                if (typeof item !== 'object' || Array.isArray(item) || item === null) {
                    throw new Error(`abilities_breakdown item at index ${i} must be an object.`);
                }
                if (item.title !== undefined && typeof item.title !== 'string') {
                    throw new Error(`abilities_breakdown item at index ${i} must have a string 'title' if provided.`);
                }
                if (item.description !== undefined && typeof item.description !== 'string') {
                    throw new Error(`abilities_breakdown item at index ${i} must have a string 'description' if provided.`);
                }
            }
        }
    }

    await audited(actor, "Ability text", async tx => {
      const before = await tx.champion.findUniqueOrThrow({ where: { id }, select: { id: true, name: true, fullAbilities: true } })
      const after = await tx.champion.update({
          select: { id: true, name: true, fullAbilities: true },
          where: { id },
          data: { fullAbilities: fullAbilities as Prisma.InputJsonValue }
      })
      return { before, after }
    })
    revalidateChampionData()
});

export const updateChampionAbility = withActionContext('updateChampionAbility', async (
    linkId: number | undefined,
    championId: number,
    abilityId: number,
    type: AbilityLinkType,
    source?: string,
    metadata?: EffectSourceMetadata
) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    if (metadata && (!EFFECT_FORMS.includes(metadata.effectForm) || !EFFECT_DIRECTIONS.includes(metadata.effectDirection))) {
        throw new Error("Invalid effect source tags.")
    }
    const normalized = readAbilitySource({ source, ...metadata })
    const sourceData = { source: normalized.condition || null, effectForm: normalized.effectForm,
        effectDirection: type === 'IMMUNITY' ? 'UNKNOWN' as const : normalized.effectDirection }
    if (linkId !== undefined) {
        await audited(actor, "Ability link", async tx => {
          const before = await tx.championAbilityLink.findUniqueOrThrow({ where: { id: linkId } })
          const after = await tx.championAbilityLink.update({
              where: { id: linkId },
              data: {
                  type,
                  ...sourceData
              }
          })
          return { before, after }
        })
    } else {
        // Check if a link already exists with these unique fields to avoid constraint error
        const existing = await prisma.championAbilityLink.findFirst({
            where: {
                championId,
                abilityId,
                type,
                ...sourceData
            }
        })

        if (!existing) {
            await audited(actor, "Ability link", async tx => {
              const after = await tx.championAbilityLink.create({
                  data: {
                      championId,
                      abilityId,
                      type,
                      ...sourceData
                  }
              })
              return { after }
            })
        }
    }
    revalidateChampionData()
});

export const removeChampionAbility = withActionContext('removeChampionAbility', async (linkId: number) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    await audited(actor, "Ability link", async tx => {
      const before = await tx.championAbilityLink.delete({
          where: { id: linkId }
      })
      return { before }
    })
    revalidateChampionData()
});

export const addSynergy = withActionContext('addSynergy', async (linkId: number, championId: number) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    await prisma.$transaction(async tx => {
        const [after] = await tx.championAbilitySynergy.createManyAndReturn({
            data: [{ championAbilityLinkId: linkId, championId }], skipDuplicates: true
        })
        if (after) await recordChange(tx, actor, "Synergy", { after })
    })
    revalidateChampionData()
});

export const removeSynergy = withActionContext('removeSynergy', async (linkId: number, championId: number) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    await prisma.$transaction(async tx => {
        const where = { championAbilityLinkId: linkId, championId }
        const before = await tx.championAbilitySynergy.findFirst({ where })
        if (before) {
            await tx.championAbilitySynergy.delete({ where: { id: before.id } })
            await recordChange(tx, actor, "Synergy", { before })
        }
    })
    revalidateChampionData()
});

export const saveChampionAttacks = withActionContext('saveChampionAttacks', async (
    championId: number,
    attackType: AttackType,
    hits: { properties: string[] }[]
) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")

    // Input Validation Limits
    const MAX_HITS = 100;
    const MAX_PROPS_PER_HIT = 20;
    const MAX_PROP_LENGTH = 50;

    if (!Array.isArray(hits)) {
        throw new Error("Invalid input: hits must be an array");
    }

    if (hits.length > MAX_HITS) {
        throw new Error(`Too many hits. Max allowed is ${MAX_HITS}.`);
    }

    for (const hit of hits) {
        if (!Array.isArray(hit.properties)) {
            throw new Error("Invalid input: hit properties must be an array");
        }
        if (hit.properties.length > MAX_PROPS_PER_HIT) {
            throw new Error(`Too many properties on a single hit. Max allowed is ${MAX_PROPS_PER_HIT}.`);
        }
        for (const prop of hit.properties) {
            if (typeof prop !== 'string' || prop.length > MAX_PROP_LENGTH) {
                throw new Error(`Invalid property value. Must be string under ${MAX_PROP_LENGTH} chars.`);
            }
        }
    }

    await prisma.$transaction(async (tx) => {
        const before = await tx.attack.findUnique({
            where: { championId_type: { championId, type: attackType } },
            include: { hits: { orderBy: { id: "asc" } } }
        })
        // 1. Upsert the Attack record
        const attack = await tx.attack.upsert({
            where: {
                championId_type: {
                    championId,
                    type: attackType
                }
            },
            create: {
                championId,
                type: attackType
            },
            update: {}
        });

        // 2. Delete existing hits
        await tx.hit.deleteMany({
            where: { attackId: attack.id }
        });

        // 3. Create new hits
        if (hits.length > 0) {
            await tx.hit.createMany({
                data: hits.map(h => ({
                    attackId: attack.id,
                    properties: h.properties
                }))
            });
        }
        await recordChange(tx, actor, "Attack", { before: before ?? undefined, after: { ...attack, hits } })
    }, { isolationLevel: "RepeatableRead" });

    revalidateChampionData();
});

export const fetchDraftModels = withActionContext('fetchDraftModels', async (): Promise<ModelOption[]> => {
    await ensureAdmin("MANAGE_CHAMPIONS")

    if (_modelCache && Date.now() < _modelCache.expiresAt) {
        return _modelCache.data
    }

    const apiKey = process.env.OPEN_ROUTER_API_KEY
    if (!apiKey) throw new Error("OpenRouter API Key not configured.")

    const res = await fetch('https://openrouter.ai/api/v1/models', {
        headers: { Authorization: `Bearer ${apiKey}` },
        next: { revalidate: 600 },
    })
    if (!res.ok) throw new Error(`Failed to fetch models from OpenRouter: ${res.status}`)

    const { data } = await res.json() as { data: Array<{ id: string; name: string }> }

    const filtered = data
        .filter(m => DRAFT_MODEL_PROVIDERS.some(p => m.id.startsWith(p)))
        .filter(m => !m.id.includes(':'))   // drop :free / :nitro / :extended variants
        .map(m => ({ id: m.id, name: m.name }))
        .sort((a, b) => a.id.localeCompare(b.id))

    _modelCache = { data: filtered, expiresAt: Date.now() + 10 * 60 * 1000 }
    return filtered
});

export const draftChampionAbilities = withActionContext('draftChampionAbilities', async (
    championId: number,
    model: string = "google/gemini-2.5-pro"
): Promise<{ draft: AbilityDraft }> => {
    await ensureAdmin("MANAGE_CHAMPIONS")

    const apiKey = process.env.OPEN_ROUTER_API_KEY
    if (!apiKey) throw new Error("OpenRouter API Key not configured on the server.")

    const draft = await generateAbilityDraft(prisma, new OpenRouterService(apiKey), championId, model)
    return { draft }
});

export const redraftChampionAbilities = withActionContext('redraftChampionAbilities', async (
    championId: number,
    originalDraft: AbilityDraft,
    suggestions: string,
    model: string = "google/gemini-2.5-pro"
): Promise<AbilityDraft> => {
    await ensureAdmin("MANAGE_CHAMPIONS")

    const apiKey = process.env.OPEN_ROUTER_API_KEY
    if (!apiKey) throw new Error("OpenRouter API Key not configured on the server.")

    return generateAbilityDraft(prisma, new OpenRouterService(apiKey), championId, model, {
        draft: originalDraft, suggestions,
    })
});

export type SyncTagsResult = McocGameTagsImportReport

export const syncTagsFromGameData = withActionContext('syncTagsFromGameData', async (
  formData: FormData
): Promise<SyncTagsResult | { error: string }> => {
  await ensureAdmin("MANAGE_CHAMPIONS")

  const championsFile = formData.get("champion_display")
  const tagsFile = formData.get("tags")
  const heroTiersFile = formData.get("hero_tiers")

  if (!(championsFile instanceof File) || !(tagsFile instanceof File) || !(heroTiersFile instanceof File)) {
    return { error: "champion_display.json, tags.json, and hero_tiers.json are required" }
  }

  let result: SyncTagsResult
  try {
    result = await importMcocGameTags(prisma, {
      champions: parseMcocChampionTagsJson(await championsFile.text()),
      tags: parseMcocGameTagsJson(await tagsFile.text()),
      heroTiers: parseMcocHeroTiersJson(await heroTiersFile.text()),
    }, { write: true, pruneUnusedTags: true })
  } catch (error) {
    if (error instanceof ChampionImportError) return { error: error.message }
    throw error
  }

  revalidateChampionData()
  return result
})

export const confirmAbilityDraft = withActionContext('confirmAbilityDraft', async (
    championId: number,
    draft: AbilityDraft
) => {
    await ensureAdmin("MANAGE_CHAMPIONS")

    await saveAbilityDraft(prisma, championId, draft)

    revalidateChampionData()
});
