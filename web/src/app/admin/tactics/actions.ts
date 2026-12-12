'use server';

import { audited } from "@/lib/admin-audit"
import { validateRange } from "@/components/admin/war-range";
import { revalidatePath } from "next/cache";
import { requireBotAdmin } from "@/lib/auth-helpers";
import { withActionContext } from "@/lib/with-request-context";

export const addTactic = withActionContext('addTactic', async (season: number, minTier: number | undefined, maxTier: number | undefined, attackTag: string, defenseTag: string, name: string) => {
    const error = validateRange(season, minTier, maxTier);
    if (error) throw new Error(error);
    if (!attackTag || !attackTag.trim()) {
        throw new Error("Attack Tag cannot be empty.");
    }
    if (!defenseTag || !defenseTag.trim()) {
        throw new Error("Defense Tag cannot be empty.");
    }
    if (!name || !name.trim()) {
        throw new Error("Name cannot be empty.");
    }

    const actor = await requireBotAdmin("MANAGE_WAR_CONFIG");

    await audited(actor, "Tactic", async tx => {
        let attackTagId: number | null = null;
        if (attackTag) {
            const tag = await tx.tag.upsert({
                where: { 
                    name_category: {
                        name: attackTag,
                        category: 'Alliance Wars'
                    }
                },
                update: {},
                create: { name: attackTag, category: 'Alliance Wars' }
            });
            attackTagId = tag.id;
        }

        let defenseTagId: number | null = null;
        if (defenseTag) {
            const tag = await tx.tag.upsert({
                where: { 
                    name_category: {
                        name: defenseTag,
                        category: 'Alliance Wars'
                    }
                },
                update: {},
                create: { name: defenseTag, category: 'Alliance Wars' }
            });
            defenseTagId = tag.id;
        }

        const after = await tx.warTactic.create({
            data: {
                season,
                minTier,
                maxTier,
                attackTagId,
                defenseTagId,
                name: name || null
            }
        });
        return { after }
    });

    revalidatePath('/admin/tactics');
});

export const deleteTactic = withActionContext('deleteTactic', async (id: string) => {
    const actor = await requireBotAdmin("MANAGE_WAR_CONFIG");

    await audited(actor, "Tactic", async tx => {
      const before = await tx.warTactic.delete({
          where: { id }
      })
      return { before }
    })

    revalidatePath('/admin/tactics');
});
