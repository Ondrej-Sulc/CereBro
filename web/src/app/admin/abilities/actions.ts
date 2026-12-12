"use server"

import { audited } from "@/lib/admin-audit"
import { prisma } from "@/lib/prisma"
import { revalidatePath } from "next/cache"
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
    return await prisma.ability.findMany({
        orderBy: { name: 'asc' },
        include: {
            categories: {
                select: { id: true, name: true }
            },
            _count: { select: { champions: true } }
        }
    })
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
    revalidatePath("/admin/abilities")
});

export const deleteAbility = withActionContext('deleteAbility', async (id: number) => {
    const actor = await ensureAdmin("MANAGE_CHAMPIONS")
    await audited(actor, "Ability", async tx => {
      const before = await tx.ability.delete({
          include: { categories: { select: { id: true } } },
          where: { id }
      })
      return { before }
    })
    revalidatePath("/admin/abilities")
});
