"use server"

import { getGameEffectColors } from "@/lib/champion-kit"
import { audited } from "@/lib/admin-audit"
import { prisma } from "@/lib/prisma"
import { revalidatePath, updateTag } from "next/cache"
import { effectIconChoice, effectIconKey, effectIconTag, effectId, readEffectIconChoice } from "@/lib/effect-icon-overrides"
import { isOfficialEffectIcon } from "@/lib/game-icon-url"
import { ensureAdmin } from "../actions"
import { withActionContext } from "@/lib/with-request-context"

export const getAbilityCategories = withActionContext('getAbilityCategories', async () => {
    await ensureAdmin("MANAGE_CHAMPIONS")
    return await prisma.abilityCategory.findMany({
        orderBy: { name: 'asc' },
        include: { _count: { select: { abilities: true } } }
    })
});

export const createAbilityCategory = withActionContext('createAbilityCategory', async (name: string, description: string) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    await audited(actor, "Ability category", async tx => {
      const after = await tx.abilityCategory.create({
          data: { name, description }
      })
      return { after }
    })
    revalidatePath("/admin/abilities")
});

export const updateAbilityCategory = withActionContext('updateAbilityCategory', async (id: number, name: string, description: string) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    await audited(actor, "Ability category", async tx => {
      const before = await tx.abilityCategory.findUniqueOrThrow({ where: { id } })
      const after = await tx.abilityCategory.update({
          where: { id },
          data: { name, description }
      })
      return { before, after }
    })
    revalidatePath("/admin/abilities")
});

export const deleteAbilityCategory = withActionContext('deleteAbilityCategory', async (id: number) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    await audited(actor, "Ability category", async tx => {
      const before = await tx.abilityCategory.delete({
          where: { id }
      })
      return { before }
    })
    revalidatePath("/admin/abilities")
});

export const getAbilities = withActionContext('getAbilities', async () => {
    await ensureAdmin("MANAGE_CHAMPIONS")
    const abilities = await prisma.ability.findMany({
        orderBy: { name: 'asc' },
        include: {
            gameGlossaryTerm: { select: { raw: true } },
            categories: {
                select: { id: true, name: true }
            },
            _count: { select: { champions: true } }
        }
    })
    return abilities.map(({ gameGlossaryTerm, ...ability }) => ({
        ...ability, color: getGameEffectColors(gameGlossaryTerm?.raw).color,
    }))
});

export const createAbility = withActionContext('createAbility', async (name: string, description: string | null, emoji: string | null, categoryIds: number[]) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    await audited(actor, "Ability", async tx => {
      const after = await tx.ability.create({
          include: { categories: { select: { id: true } } },
          data: {
              name,
              description,
              emoji,
              categories: {
                  connect: categoryIds.map(id => ({ id }))
              }
          }
      })
      return { after }
    })
    revalidatePath("/admin/abilities")
});

export const updateAbility = withActionContext('updateAbility', async (id: number, name: string, description: string | null, emoji: string | null, categoryIds: number[]) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    await audited(actor, "Ability", async tx => {
      const before = await tx.ability.findUniqueOrThrow({ where: { id }, include: { categories: { select: { id: true } } } })
      const after = await tx.ability.update({
          include: { categories: { select: { id: true } } },
          where: { id },
          data: {
              name,
              description,
              emoji,
              categories: {
                  set: categoryIds.map(categoryId => ({ id: categoryId }))
              }
          }
      })
      return { before, after }
    })
    updateTag(effectIconTag)
    revalidatePath("/admin/abilities")
});

export const deleteAbility = withActionContext('deleteAbility', async (id: number) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    await audited(actor, "Ability", async tx => {
      const before = await tx.ability.delete({
          include: { categories: { select: { id: true } } },
          where: { id }
      })
      await tx.systemConfig.deleteMany({ where: { key: effectIconKey(id) } })
      return { before }
    })
    updateTag(effectIconTag)
    revalidatePath("/admin/abilities")
});

type IconChoice = { symbol: string; modifier?: string } | { abilityId: number; modifier?: string }

export const saveEffectIconOverride = withActionContext("saveEffectIconOverride", async (id: number, choice: IconChoice | null) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    const parsed = effectIconChoice.nullable().safeParse(choice)
    if (!effectId.safeParse(id).success || !parsed.success) throw new Error("Invalid effect icon selection")
    const icon = parsed.data
    const key = effectIconKey(id)
    await audited(actor, "Ability icon", async tx => {
      // SystemConfig has no foreign key. Hold the ability until the edit commits.
      const [target] = await tx.$queryRaw<{ id: number; name: string }[]>`
        SELECT id, name FROM "Ability" WHERE id = ${id} FOR KEY SHARE`
      if (!target) throw new Error("Ability not found")
      if (icon && "abilityId" in icon) {
        const source = await tx.ability.findUnique({ where: { id: icon.abilityId }, select: { iconUrl: true } })
        if (!isOfficialEffectIcon(source?.iconUrl)) throw new Error("Official artwork unavailable")
      }
      const current = await tx.systemConfig.findUnique({ where: { key }, select: { value: true } })
      const before = current ? { ...target, ...readEffectIconChoice(current.value) } : undefined
      if (!icon) {
        if (current) await tx.systemConfig.delete({ where: { key } })
        return { before }
      }
      const value = JSON.stringify(icon)
      await tx.systemConfig.upsert({ where: { key }, create: { key, value }, update: { value } })
      return { before, after: { ...target, ...icon } }
    })
    updateTag(effectIconTag)
    revalidatePath("/admin/abilities")
})
