import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LegacyBinding, LegacyBindingEntry } from "@/lib/explorer-planning/legacy-bindings";
import type { PlanSource, PlanSourceRef } from "@/lib/explorer-planning/route-types";
import type { Prisma } from "@prisma/client";

// Run only against an empty, disposable loopback database with the local schema.
const session = vi.hoisted(() => ({ signedIn: true, binding: null as LegacyBinding | null, stale: false }));
vi.mock("@/lib/prisma", async () => {
    const { PrismaClient } = await import("@prisma/client");
    const url = new URL(process.env.LEGACY_LINK_TEST_DATABASE_URL ??
        "postgresql://unused@127.0.0.1:1/cerebro_test_legacy_links");
    if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || !url.port ||
        url.pathname !== "/cerebro_test_legacy_links" || url.search || url.hash) {
        throw new Error("Use a disposable loopback cerebro_test_legacy_links database.");
    }
    return { prisma: new PrismaClient({ datasourceUrl: url.href }) };
});
vi.mock("@/lib/gcs", () => ({}));
vi.mock("@/lib/logger", () => ({ default: { error: vi.fn() } }));
vi.mock("@/auth", () => ({ auth: () => session.signedIn ? { user: { id: "fixture-user" } } : null }));
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_key: string, handler: unknown) => handler }));
vi.mock("next/cache", () => ({ unstable_cache: (f: unknown) => f, revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/explorer-planning/source", () => ({
    loadPlanSource: async (ref: PlanSourceRef) => ref.kind === "quest" && ref.questId === "variant"
        ? (session.stale ? { ...source, version: "stale" } : source) : null,
}));
vi.mock("@/lib/explorer-planning/legacy-bindings", async original => {
    const actual = await original<typeof import("@/lib/explorer-planning/legacy-bindings")>();
    return {
        ...actual,
        getLegacyBinding(target: PlanSource, entries?: readonly LegacyBindingEntry[]) {
            return actual.getLegacyBinding(target, entries ?? (session.binding ? [{ ref: source.ref, binding: session.binding }] : []));
        },
    };
});

import { prisma } from "@/lib/prisma";
import { getUserPlayerWithAlliance } from "@/lib/auth-helpers";
import { legacyDefinitionDigest } from "@/lib/explorer-planning/legacy-bindings";
import { loadBoundPlanGuides } from "@/lib/explorer-planning/guides";
import { legacyPlayerSelect, projectLegacyRun } from "@/lib/explorer-planning/legacy-progress";
import { getMyExplorerRunSnapshot, getRunWorkspace, listMyArchivedExplorerRuns } from "@/lib/explorer-quest-runs/server";
import { importExplorerRun, saveRun, setRunShared } from "@/lib/explorer-quest-runs/store";
import { source, progress } from "@/lib/explorer-quest-runs/test-fixtures";
import { getQuestPlans, getQuestPlanById, getEncounterFeaturedPicks, getEncounterAlliancePicks } from "./quest-catalog";
import { getPlayerQuestPlanForViewing, getPlayerQuestPlansForProfile, getProfileQuestPlanForViewing, getShareablePlanId } from "./quest-plan-sharing";
import { clearAllQuestCounters, savePlayerQuestCounter, savePlayerQuestEncounterRevives, savePlayerQuestRouteChoice, savePlayerQuestSynergy } from "./player-quest-progress";
import { deleteQuestEncounter, updateQuestEncounter } from "./quest-encounters";
import { deleteQuestObjective, upsertQuestObjective } from "./quest-objectives";
import { deleteQuestPlan } from "./quest-plan-admin";
import { deleteQuestRoutePath, deleteQuestRouteSection } from "./quest-routes";
import { revokeExplorerRunShare } from "./explorer-quest-runs";
import QuestsPage from "../planning/quests/page";
import QuestTimelinePage from "../planning/quests/[id]/page";
import SavedPlanPage from "../planning/quests/saved/[id]/page";
import SharedPlanPage from "../planning/quests/shared/[planId]/page";
import PlayerQuestViewPage from "../player/[id]/quests/[questId]/page";

const owner = "test-owner";
const account = "123456789012345678";
const avatar = `https://cdn.discordapp.com/avatars/${account}/avatar.png`;
const questId = "legacy";
const base = { profileId: owner, savedPlanId: "old-base", objectiveSlug: null, scopeKey: "base" };
const challenge = { ...base, savedPlanId: "old-challenge", objectiveSlug: "hard-mode", scopeKey: "objective:challenge" };
const personalPage = (objective?: string | string[]) =>
    QuestTimelinePage({ params: Promise.resolve({ id: questId }), searchParams: Promise.resolve({ objective }) });
const profilePage = (plan?: string | string[]) =>
    PlayerQuestViewPage({ params: Promise.resolve({ id: owner, questId }), searchParams: Promise.resolve({ plan }) });
const sharedPage = (planId: string) => SharedPlanPage({ params: Promise.resolve({ planId }) });
const unavailable = { digest: expect.stringMatching(/^NEXT_HTTP_ERROR_FALLBACK;404|^NEXT_NOT_FOUND/) };
const redirected = (to: string) => ({ digest: expect.stringContaining(`;${to};`) });

async function prepareFixture(tx: Prisma.TransactionClient, planId: string) {
    const plan = await tx.playerQuestPlan.findUniqueOrThrow({ where: { id: planId }, select: legacyPlayerSelect });
    const binding: LegacyBinding = {
        schemaVersion: 1, sourceKey: source.key, sourceVersion: source.version, questPlanId: questId,
        definitionDigest: legacyDefinitionDigest(plan.questPlan),
        encounters: { "old-fight": "boss" }, paths: { section: { path: {} } }, fixedChoices: progress.choices,
    };
    session.binding = binding;
    const guides = await loadBoundPlanGuides(source, binding, tx);
    const guide = guides?.find(g => g.scopeKey === plan.scopeKey);
    if (!guide || !guides) throw new Error("Fixture guide is invalid.");
    return { input: projectLegacyRun(source, binding, plan, guide), guides, binding };
}

async function migrate(tx: Prisma.TransactionClient, planId: string) {
    const { input, guides, binding } = await prepareFixture(tx, planId);
    return importExplorerRun(tx, input, guides, binding);
}

describe.skipIf(!process.env.LEGACY_LINK_TEST_DATABASE_URL)("Classic plan compatibility on PostgreSQL", () => {
    let initialized = false;
    beforeAll(async () => {
        if (await prisma.player.count() || await prisma.questPlan.count() || await prisma.champion.count() ||
            await prisma.tag.count() || await prisma.alliance.count() || await prisma.user.count() || await prisma.botUser.count() || await prisma.explorerQuestRun.count()) {
            throw new Error("Use an empty, disposable database.");
        }
        initialized = true;
        await prisma.user.create({ data: {
            id: "fixture-user", name: "Creator", image: avatar, email: "private@invalid.test",
            accounts: { create: { provider: "discord", providerAccountId: account, type: "oauth" } },
        } });
        await prisma.tag.create({ data: { id: 33, name: "Restricted", category: "Fixture" } });
        await prisma.alliance.create({ data: { id: "fixture-alliance", name: "Team" } });
        await prisma.botUser.create({ data: {
            id: "fixture-bot-user", discordId: account, activeProfileId: owner,
            profiles: { create: [owner, "other"].map(id => ({
                id, discordId: account, ingameName: id, allianceId: "fixture-alliance", avatar, timezone: "private-zone", isActive: id === "other",
            })) },
        } });
        await prisma.champion.createMany({ data: [1, 2].map(id => ({
            id, name: "Champ " + id, shortName: String(id), gameId: "fixture-" + id, class: "TECH" as const,
            obtainable: ["6*", "7*"], images: {}, fullAbilities: {}, isPlayable: true,
        })) });
        await prisma.roster.create({ data: {
            id: "private-roster", playerId: owner, championId: 1, stars: 7, rank: 3, sigLevel: 199, isAwakened: true,
        } });
    });
    beforeEach(async () => {
        session.signedIn = true;
        session.stale = false;
        session.binding = null;
        await prisma.explorerQuestRun.deleteMany({ where: { playerId: { in: [owner, "other"] } } });
        await prisma.questPlan.deleteMany({ where: { id: questId } });
        await prisma.botUser.update({ where: { discordId: account }, data: { activeProfileId: owner, permissions: [] } });
        await prisma.questPlan.create({ data: {
            id: questId, title: "Test quest", teamLimit: 2, requiredClasses: [], status: "VISIBLE",
            creatorId: owner, creators: { connect: { id: "fixture-bot-user" } },
            encounters: { create: {
                id: "old-fight", sequence: 1, recommendedTags: [], requiredClasses: [],
                videos: { create: { videoUrl: "https://youtu.be/dQw4w9WgXcQ", playerId: owner } },
            } },
            routeSections: { create: {
                id: "section", title: "First section", order: 1,
                paths: { create: { id: "path", title: "Saved route", order: 1 } },
            } },
            objectives: { create: [
                { id: "challenge", title: "Exact objective", slug: challenge.objectiveSlug, order: 1, requiredClasses: [] },
                { id: "hidden", title: "Hidden objective", slug: "hidden", order: 2, requiredClasses: [], isVisible: false },
            ] },
        } });
        for (const scope of [base, challenge]) {
            await prisma.playerQuestPlan.create({ data: {
                id: scope.savedPlanId, questPlanId: questId, playerId: owner, scopeKey: scope.scopeKey, isFeatured: true,
                questObjectiveId: scope.objectiveSlug ? "challenge" : null,
                encounters: { create: {
                    questEncounterId: "old-fight", selectedChampionId: 1, selectedChampionStars: 6, revivesUsed: 2,
                } },
                routeChoices: { create: { questRouteSectionId: "section", questRoutePathId: "path" } },
                synergyChampions: { create: { championId: 2 } },
            } });
        }
    });
    afterAll(async () => {
        if (initialized) {
            await prisma.explorerQuestRun.deleteMany({ where: { playerId: { in: [owner, "other"] } } });
            await prisma.questPlan.deleteMany({ where: { id: questId } });
            await prisma.adminAuditEvent.deleteMany({ where: { actorId: owner } });
            await prisma.botUser.deleteMany({ where: { discordId: account } });
            await prisma.tag.deleteMany({ where: { id: 33 } });
            await prisma.alliance.deleteMany({ where: { id: "fixture-alliance" } });
            await prisma.user.deleteMany({ where: { id: "fixture-user" } });
            await prisma.champion.deleteMany({ where: { id: { in: [1, 2] } } });
        }
        await prisma.$disconnect();
    });

    it("keeps an unlinked challenge private, selects the active profile and doesn't project account or roster data", async () => {
        expect((await getUserPlayerWithAlliance())?.id).toBe(owner);
        expect(await getShareablePlanId(questId, base)).toBe(base.savedPlanId);
        await expect(getShareablePlanId(questId, challenge)).rejects.toThrow("private");
        const visible = await getPlayerQuestPlansForProfile(owner);
        expect(visible.map(p => p.id)).toEqual([base.savedPlanId]);
        expect(await getPlayerQuestPlanForViewing(challenge.savedPlanId)).toBeNull();
        expect(await getProfileQuestPlanForViewing(owner, questId, challenge.savedPlanId)).toBeNull();
        expect(await getEncounterFeaturedPicks(questId, challenge.scopeKey)).toEqual({});
        expect(await getEncounterAlliancePicks(questId, "guessed-alliance")).toEqual({});
        await expect(getQuestPlans(undefined, "VISIBLE", "other")).rejects.toThrow("Unauthorized");
        await expect(getQuestPlans()).rejects.toThrow("Unauthorized");
        await expect(getQuestPlanById(questId, true)).rejects.toThrow("Unauthorized");
        const original = await getPlayerQuestPlanForViewing(base.savedPlanId);
        expect(original).toMatchObject({
            kind: "classic", player: { ingameName: owner, avatar: null },
            rosterMap: { "old-fight": { championId: 1, stars: 6, rank: 0 } },
            synergyChampions: [{ championId: 2 }],
        });
        expect(await getProfileQuestPlanForViewing(owner, questId)).toEqual(original);
        const rendered = renderToStaticMarkup(await sharedPage(base.savedPlanId));
        expect(rendered).toContain("Champ 1");
        expect(rendered).toContain("Champ 2");
        expect(rendered).not.toMatch(/123456789012345678|private-roster|R0\b|0★|R3\b|S199\b|Share Plan|Clear Plan/);
        const quest = await getQuestPlanById(questId);
        const catalog = await getQuestPlans(undefined, "VISIBLE", owner);
        const featured = await getEncounterFeaturedPicks(questId);
        expect(catalog[0].personalProgress).toBe(1);
        expect(quest?.objectives.map(o => o.id)).toEqual(["challenge"]);
        expect(featured["old-fight"][0].pickedBy?.[0].avatar).toBeNull();
        expect(JSON.stringify([original, visible, featured, quest, catalog]))
            .not.toMatch(/123456789012345678|fixture-bot-user|private-zone|private@|discordId|botUserId|private-roster|isFeatured|sigLevel|Hidden objective|shareToken/);
        expect(JSON.stringify(original)).not.toMatch(/playerId|playerQuestPlanId|questObjectiveId|originalId|old-base|rosterEntries/);
        expect(await personalPage(challenge.objectiveSlug)).toBeDefined();
        await expect(personalPage("hidden")).rejects.toMatchObject(unavailable);
        await expect(personalPage(["hard-mode", "hidden"])).rejects.toMatchObject(unavailable);
        await expect(personalPage("")).rejects.toMatchObject(unavailable);
    });

    it("hides inactive branch picks from classic shares and both named recommendation feeds", async () => {
        await prisma.questRoutePath.create({ data: { id: "path-b", sectionId: "section", order: 2, title: "B" } });
        await prisma.questEncounter.update({ where: { id: "old-fight" }, data: { routePathId: "path" } });
        await prisma.questEncounter.create({ data: {
            id: "b-fight", questPlanId: questId, routePathId: "path-b", sequence: 2, recommendedTags: [], requiredClasses: [],
        } });
        await savePlayerQuestRouteChoice(questId, "section", "path-b", base);
        await savePlayerQuestCounter(questId, "b-fight", 1, 7, base);

        for (const [path, visible, hidden] of [["path", "old-fight", "b-fight"], ["path-b", "b-fight", "old-fight"]]) {
            await savePlayerQuestRouteChoice(questId, "section", path, base);
            await prisma.botUser.update({ where: { discordId: account }, data: { activeProfileId: "other" } });
            const shared = await getPlayerQuestPlanForViewing(base.savedPlanId);
            if (shared?.kind !== "classic") throw new Error("Missing test share");
            expect(shared.encounters.map(e => e.questEncounterId)).toEqual([visible]);
            expect(Object.keys(shared.rosterMap)).toEqual([visible]);
            for (const picks of [
                await getEncounterFeaturedPicks(questId),
                await getEncounterAlliancePicks(questId, "fixture-alliance", "other"),
            ]) {
                expect(picks[visible][0].pickedBy).toEqual([{ id: owner, name: owner, avatar: null }]);
                expect(picks[hidden]).toBeUndefined();
                expect(picks.SYNERGY[0].championId).toBe(2);
            }
            await prisma.botUser.update({ where: { discordId: account }, data: { activeProfileId: owner } });
        }
        expect(await prisma.playerQuestEncounter.count({ where: { playerQuestPlanId: base.savedPlanId } })).toBe(2);
    });

    it("retains the exact owner URL through login, including the objective slug", async () => {
        session.signedIn = false;
        const path = "/planning/quests/legacy?objective=hard-mode";
        await expect(personalPage(challenge.objectiveSlug)).rejects.toMatchObject(
            redirected("/api/auth/discord-login?redirectTo=" + encodeURIComponent(path))
        );
        await expect(getShareablePlanId(questId, base)).rejects.toThrow("Unauthorized");
    });

    it("redirects original grants only and never exposes a challenge through a new direct share", async () => {
        const first = await prisma.$transaction(tx => migrate(tx, base.savedPlanId));
        const other = await prisma.$transaction(tx => migrate(tx, challenge.savedPlanId));
        const root = "/quests/variant?plan=1&";
        await expect(personalPage()).rejects.toMatchObject(redirected(root + "run=" + first.id));
        await expect(personalPage(challenge.objectiveSlug)).rejects.toMatchObject(redirected(root + "run=" + other.id));
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(redirected(root + "legacy=old-base"));
        await expect(profilePage()).rejects.toMatchObject(redirected(root + "legacy=old-base"));
        await expect(profilePage(challenge.savedPlanId)).rejects.toMatchObject(unavailable);
        await expect(sharedPage(challenge.savedPlanId)).rejects.toMatchObject(unavailable);
        expect((await getPlayerQuestPlansForProfile(owner)).map(p => p.id)).toEqual([base.savedPlanId]);
        const published = await setRunShared(prisma, owner, { id: other.id, revision: 1, shared: true });
        expect(published.shareToken).toBeTruthy();
        const publicLink = await getPlayerQuestPlanForViewing(challenge.savedPlanId);
        expect(publicLink).toBeNull();
        expect((await getRunWorkspace(source, { share: published.shareToken! }))?.run?.scopeKey).toBe(challenge.scopeKey);
        await expect(sharedPage(challenge.savedPlanId)).rejects.toMatchObject(unavailable);
        await expect(profilePage(challenge.savedPlanId)).rejects.toMatchObject(unavailable);
        await expect(profilePage()).rejects.toMatchObject(redirected(root + "legacy=old-base"));
        const list = await getPlayerQuestPlansForProfile(owner);
        expect(list.map(p => p.id)).toEqual([base.savedPlanId]);
        expect(list[0]).toMatchObject({ picked: null, fightCount: null });
        expect(await getProfileQuestPlanForViewing(owner, questId, undefined, challenge.objectiveSlug)).toBeNull();
        expect(await getEncounterFeaturedPicks(questId, challenge.scopeKey)).toEqual({});
        expect(await getEncounterAlliancePicks(questId, "fixture-alliance", undefined, challenge.scopeKey)).toEqual({});
        expect(JSON.stringify([publicLink, list])).not.toContain(published.shareToken!);
        expect(JSON.stringify([publicLink, list])).not.toContain(other.id);
        await expect(profilePage([base.savedPlanId, challenge.savedPlanId])).rejects.toMatchObject(unavailable);
        expect(await getProfileQuestPlanForViewing("other", questId, base.savedPlanId)).toBeNull();
        expect(await getProfileQuestPlanForViewing(owner, "another-quest", base.savedPlanId)).toBeNull();
        expect(await getProfileQuestPlanForViewing(owner, questId, challenge.savedPlanId, "other-objective")).toBeNull();
        await setRunShared(prisma, owner, { id: first.id, revision: 1, shared: false });
        await setRunShared(prisma, owner, { id: other.id, revision: published.revision, shared: false });
        await expect(profilePage()).rejects.toMatchObject(unavailable);
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(unavailable);
        await expect(sharedPage(challenge.savedPlanId)).rejects.toMatchObject(unavailable);
        expect(await getPlayerQuestPlansForProfile(owner)).toEqual([]);
        expect(await getEncounterFeaturedPicks(questId)).toEqual({});
        await expect(personalPage()).rejects.toMatchObject(redirected(root + "run=" + first.id));
        await expect(personalPage(challenge.objectiveSlug)).rejects.toMatchObject(redirected(root + "run=" + other.id));
    });

    it("keeps an archived import discoverable only by its owner and never revives a revoked legacy grant", async () => {
        const first = await prisma.$transaction(tx => migrate(tx, base.savedPlanId));
        const active = await getMyExplorerRunSnapshot(first.id);
        if (!active) throw new Error("Missing test snapshot");
        await prisma.questPlan.update({
            where: { id: questId }, data: { status: "ARCHIVED", title: "Hidden guide text" },
        });
        const archived = await listMyArchivedExplorerRuns();
        expect(archived).toEqual([{
            id: first.id, title: active.title, revision: active.revision, updatedAt: active.updatedAt, shareEnabled: true,
        }]);
        const library = renderToStaticMarkup(await QuestsPage({}));
        expect(library).toContain(`href="/planning/quests/saved/${first.id}"`);
        expect(library).not.toMatch(/Hidden guide text|Exact objective|old-base|run=|legacy=/);
        const snapshot = () => SavedPlanPage({ params: Promise.resolve({ id: first.id }) });
        expect(renderToStaticMarkup(await snapshot())).toContain("Stop sharing");
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(unavailable);
        await prisma.botUser.update({ where: { discordId: account }, data: { activeProfileId: "other" } });
        expect(await listMyArchivedExplorerRuns()).toEqual([]);
        expect(await revokeExplorerRunShare({ id: first.id, revision: active.revision })).toMatchObject({ ok: false });
        await expect(snapshot()).rejects.toMatchObject(unavailable);
        await prisma.botUser.update({ where: { discordId: account }, data: { activeProfileId: owner } });
        const revoked = await revokeExplorerRunShare({ id: first.id, revision: active.revision });
        expect(revoked).toEqual({ ok: true, revision: active.revision + 1 });
        expect(renderToStaticMarkup(await snapshot())).not.toContain("Stop sharing");
        expect((await listMyArchivedExplorerRuns())[0].shareEnabled).toBe(false);
        await prisma.questPlan.update({ where: { id: questId }, data: { status: "VISIBLE", title: "Test quest" } });
        const direct = await setRunShared(prisma, owner, { id: first.id, revision: active.revision + 1, shared: true });
        expect(direct.shareToken).toBeTruthy();
        expect((await getRunWorkspace(source, { share: direct.shareToken! }))?.run?.title).toBe(active.title);
        expect(await getRunWorkspace(source, { legacy: base.savedPlanId })).toBeNull();
        await expect(profilePage()).rejects.toMatchObject(unavailable);
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(unavailable);
        expect(await getPlayerQuestPlansForProfile(owner)).toEqual([]);
        await expect(personalPage()).rejects.toMatchObject(redirected("/quests/variant?plan=1&run=" + first.id));
    });

    it("keeps a private imported challenge accessible when its original objective is hidden", async () => {
        const run = await prisma.$transaction(tx => migrate(tx, challenge.savedPlanId));
        await prisma.questObjective.update({
            where: { id: "challenge" }, data: { isVisible: false, title: "Hidden challenge text" },
        });
        expect(await listMyArchivedExplorerRuns()).toMatchObject([{ id: run.id, shareEnabled: false }]);
        const library = renderToStaticMarkup(await QuestsPage({}));
        expect(library).toContain(`href="/planning/quests/saved/${run.id}"`);
        expect(library).not.toContain("Hidden challenge text");
        await expect(personalPage(challenge.objectiveSlug)).rejects.toMatchObject(unavailable);
        await expect(sharedPage(challenge.savedPlanId)).rejects.toMatchObject(unavailable);
        await prisma.explorerQuestRun.update({ where: { id: run.id }, data: { playerId: "other" } });
        await prisma.botUser.update({ where: { discordId: account }, data: { activeProfileId: "other" } });
        expect(await listMyArchivedExplorerRuns()).toEqual([]);
        expect(await getMyExplorerRunSnapshot(run.id)).toBeNull();
    });

    it("keeps a route-only imported base plan accessible by its old share ID without adding it to profile discovery", async () => {
        await prisma.playerQuestEncounter.deleteMany({ where: { playerQuestPlanId: base.savedPlanId } });
        await prisma.playerQuestSynergyChampion.deleteMany({ where: { playerQuestPlanId: base.savedPlanId } });
        expect(await getPlayerQuestPlansForProfile(owner)).toEqual([]);
        await prisma.$transaction(tx => migrate(tx, base.savedPlanId));
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(redirected("/quests/variant?plan=1&legacy=old-base"));
        await expect(profilePage(base.savedPlanId)).rejects.toMatchObject(unavailable);
        expect(await getPlayerQuestPlansForProfile(owner)).toEqual([]);
    });

    it("fails closed on a changed map, stale digest, owner mismatch, invisible objective and archived quest", async () => {
        const imported = await prisma.$transaction(tx => migrate(tx, base.savedPlanId));
        session.stale = true;
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(unavailable);
        expect(await getPlayerQuestPlansForProfile(owner)).toEqual([]);
        session.stale = false;
        await prisma.playerQuestEncounter.updateMany({ where: { playerQuestPlanId: base.savedPlanId }, data: { revivesUsed: 7 } });
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(unavailable);
        await prisma.explorerQuestRun.update({ where: { id: imported.id }, data: { playerId: "other" } });
        await expect(personalPage()).rejects.toMatchObject(unavailable);
        await expect(profilePage()).rejects.toMatchObject(unavailable);
        await prisma.questObjective.update({ where: { id: "challenge" }, data: { isVisible: false } });
        await expect(personalPage(challenge.objectiveSlug)).rejects.toMatchObject(unavailable);
        await expect(clearAllQuestCounters(questId, challenge)).rejects.toThrow("objective");
        await expect(savePlayerQuestSynergy(questId, 2, true, challenge)).rejects.toThrow("objective");
        await prisma.questPlan.update({ where: { id: questId }, data: { status: "ARCHIVED" } });
        await expect(personalPage()).rejects.toMatchObject(unavailable);
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(unavailable);
        await expect(getShareablePlanId(questId, base)).rejects.toThrow();
        await expect(clearAllQuestCounters(questId, base)).rejects.toThrow();
        await expect(savePlayerQuestSynergy(questId, 2, true, base)).rejects.toThrow();
        expect(await getQuestPlanById(questId)).toBeNull();
        expect(await getQuestPlans(undefined, "VISIBLE")).toEqual([]);
    });

    it("writes only to the initial active profile and does not retarget a saved objective", async () => {
        await savePlayerQuestEncounterRevives(questId, "old-fight", 4, challenge);
        await savePlayerQuestCounter(questId, "old-fight", 1, 7, base);
        await savePlayerQuestSynergy(questId, 2, true, challenge);
        expect(await prisma.playerQuestEncounter.findFirst({ where: { playerQuestPlanId: base.savedPlanId } }))
            .toMatchObject({ revivesUsed: 2, selectedChampionStars: 7 });
        expect(await prisma.playerQuestEncounter.findFirst({ where: { playerQuestPlanId: challenge.savedPlanId } }))
            .toMatchObject({ revivesUsed: 4, selectedChampionStars: 6 });
        expect(await prisma.playerQuestSynergyChampion.count({ where: { playerQuestPlanId: base.savedPlanId } })).toBe(1);
        await prisma.questObjective.update({ where: { id: "challenge" }, data: { slug: "changed" } });
        await expect(clearAllQuestCounters(questId, challenge)).rejects.toThrow("objective");
        await prisma.botUser.update({ where: { discordId: account }, data: { activeProfileId: "other" } });
        await expect(savePlayerQuestSynergy(questId, 2, true, base)).rejects.toThrow("profile");
        await expect(clearAllQuestCounters(questId, base)).rejects.toThrow("profile");
        await expect(getShareablePlanId(questId, base)).rejects.toThrow("profile");
        expect(await prisma.playerQuestPlan.count({ where: { playerId: "other" } })).toBe(0);
    });

    it("recovers only the owner's latest saved revision after map and digest drift", async () => {
        const imported = await prisma.$transaction(tx => migrate(tx, base.savedPlanId));
        const snapshot = await getMyExplorerRunSnapshot(imported.id);
        if (!snapshot) throw new Error("Missing test snapshot");
        const latest = await saveRun(prisma, owner, {
            profileId: owner, id: imported.id, revision: snapshot.revision,
            ref: source.ref, sourceVersion: source.version, scopeKey: "base", title: "Revised team",
            choices: snapshot.choices, inactiveChoices: snapshot.inactiveChoices,
            selections: { boss: { ...snapshot.selections.boss, revivesUsed: 8 } },
            synergyChampionIds: snapshot.synergyChampionIds,
        });
        const details = () => SavedPlanPage({ params: Promise.resolve({ id: imported.id }) });
        session.stale = true;
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(unavailable);
        const html = renderToStaticMarkup(await details());
        expect(html).toContain("Revised team");
        expect(html).toContain("Champ 1 · 6★");
        expect(html).toContain("Champ 2");
        expect(html).toContain(">8<");
        expect(html).not.toContain(latest.shareToken!);
        expect(html).toContain("Stop sharing");
        expect(html).not.toMatch(/Create link|Copy link|old-base|test-owner|private-|fixture-user|legacy=|share=/);
        session.stale = false;
        await prisma.playerQuestEncounter.updateMany({ where: { playerQuestPlanId: base.savedPlanId }, data: { revivesUsed: 1 } });
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(unavailable);
        expect(renderToStaticMarkup(await details())).toEqual(html);
        await expect(clearAllQuestCounters(questId, base)).rejects.toThrow("unavailable");
        await prisma.botUser.update({ where: { discordId: account }, data: { activeProfileId: "other" } });
        await expect(details()).rejects.toMatchObject(unavailable);
        session.signedIn = false;
        await expect(details()).rejects.toMatchObject(unavailable);
    });

    async function raceImport(start: () => Promise<unknown>, planId = base.savedPlanId) {
        let pending: Promise<unknown> | undefined;
        await prisma.$transaction(async tx => {
            await migrate(tx, planId);
            const [backend] = await tx.$queryRaw<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
            pending = start().catch(error => error);
            // Confirm real lock contention before allowing the migration to commit.
            await vi.waitFor(async () => {
                const [result] = await prisma.$queryRaw<{ blocked: boolean }[]>`
                    SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE ${backend.pid}::int = ANY(pg_blocking_pids(pid))) AS blocked`;
                expect(result.blocked).toBe(true);
            }, { interval: 20, timeout: 5000 });
        }, { timeout: 10000 });
        return pending;
    }

    it("rechecks the import after waiting for its row lock before applying a destructive clear", async () => {
        const error = await raceImport(() => clearAllQuestCounters(questId, base));
        expect(error).toBeInstanceOf(Error);
        expect(String(error)).toContain("unavailable");
        await expect(savePlayerQuestSynergy(questId, 2, true, base)).rejects.toThrow("unavailable");
        await expect(getShareablePlanId(questId, base)).rejects.toThrow("unavailable");
        expect(await prisma.playerQuestEncounter.findFirst({ where: { playerQuestPlanId: base.savedPlanId } }))
            .toMatchObject({ selectedChampionId: 1, selectedChampionStars: 6 });
        expect(await prisma.playerQuestSynergyChampion.count({ where: { playerQuestPlanId: base.savedPlanId } })).toBe(1);
    }, 15000);

    async function allowQuestAdmin() {
        await prisma.botUser.update({ where: { discordId: account }, data: { permissions: ["MANAGE_QUESTS"] } });
    }

    it("serializes encounter tag-only edits with import and makes a changed rule fail closed", async () => {
        await allowQuestAdmin();
        const result = await raceImport(() => updateQuestEncounter({
            questPlanId: questId, id: "old-fight", requiredTagIds: [33],
        }));
        expect(result).toEqual({ success: true });
        const encounter = await prisma.questEncounter.findUniqueOrThrow({
            where: { id: "old-fight" }, select: { requiredTags: { select: { id: true } } },
        });
        expect(encounter.requiredTags).toEqual([{ id: 33 }]);
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(unavailable);
        const row = await prisma.explorerQuestRun.findUniqueOrThrow({ where: { importedFromId: base.savedPlanId } });
        expect((await getMyExplorerRunSnapshot(row.id))?.selections.boss.counter).toEqual({ championId: 1, stars: 6 });
    }, 15000);

    it("serializes objective endpoint and required-path replacement with an exact challenge import", async () => {
        await allowQuestAdmin();
        const result = await raceImport(() => upsertQuestObjective({
            id: "challenge", questPlanId: questId, slug: challenge.objectiveSlug, order: 1, title: "Exact objective",
            endpointEncounterId: "old-fight", routeChoices: [{
                questRouteSectionId: "section", questRoutePathId: "path", isLocked: true,
            }],
        }), challenge.savedPlanId);
        expect(result).toEqual({ success: true, objectiveId: "challenge" });
        const row = await prisma.explorerQuestRun.findUniqueOrThrow({
            where: { importedFromId: challenge.savedPlanId }, select: { id: true },
        });
        expect(await getRunWorkspace(source, { run: row.id })).toBeNull();
        expect((await getMyExplorerRunSnapshot(row.id))?.selections.boss.counter).toEqual({ championId: 1, stars: 6 });
        await expect(savePlayerQuestSynergy(questId, 2, true, challenge)).rejects.toThrow("unavailable");
    }, 15000);

    it("rejects a stale projection if an eligibility edit commits first", async () => {
        await allowQuestAdmin();
        const prior = await prisma.$transaction(tx => prepareFixture(tx, base.savedPlanId));
        await updateQuestEncounter({ questPlanId: questId, id: "old-fight", requiredTagIds: [33] });
        await expect(prisma.$transaction(tx => importExplorerRun(tx, prior.input, prior.guides, prior.binding)))
            .rejects.toMatchObject({ code: "stale" });
        expect(await prisma.explorerQuestRun.count({ where: { importedFromId: base.savedPlanId } })).toBe(0);
        expect(await prisma.playerQuestEncounter.findFirst({ where: { playerQuestPlanId: base.savedPlanId } }))
            .toMatchObject({ selectedChampionId: 1, selectedChampionStars: 6 });
    });

    it("protects the retained baseline when a definition deletion races a confirmed import", async () => {
        await allowQuestAdmin();
        const error = await raceImport(() => deleteQuestEncounter(questId, "old-fight"));
        expect(error).toBeInstanceOf(Error);
        expect(String(error)).toContain("imported runs");
        await expect(deleteQuestEncounter(questId, "old-fight")).rejects.toThrow("imported runs");
        await expect(deleteQuestRoutePath(questId, "path")).rejects.toThrow("imported runs");
        await expect(deleteQuestRouteSection(questId, "section")).rejects.toThrow("imported runs");
        await expect(deleteQuestObjective(questId, "challenge")).rejects.toThrow("imported runs");
        await expect(deleteQuestPlan(questId)).rejects.toThrow("imported runs");
        expect(await prisma.adminAuditEvent.count({ where: { actorId: owner, action: "delete" } })).toBe(0);
        const plan = await prisma.playerQuestPlan.findUniqueOrThrow({ where: { id: base.savedPlanId }, select: legacyPlayerSelect });
        expect(plan.routeChoices).toEqual([{ questRouteSectionId: "section", questRoutePathId: "path" }]);
        expect(plan.encounters).toMatchObject([{ selectedChampionId: 1, selectedChampionStars: 6, revivesUsed: 2 }]);
        expect(plan.synergyChampions).toEqual([{ championId: 2 }]);
        expect(legacyDefinitionDigest(plan.questPlan)).toEqual(session.binding?.definitionDigest);
        await updateQuestEncounter({ id: "old-fight", questPlanId: questId, tips: "New tip" });
        await expect(sharedPage(base.savedPlanId)).rejects.toMatchObject(redirected("/quests/variant?plan=1&legacy=old-base"));
    }, 15000);

    it("allows normal definition deletion on quests without imports and keeps the existing audit history", async () => {
        await allowQuestAdmin();
        await deleteQuestEncounter(questId, "old-fight");
        await deleteQuestRoutePath(questId, "path");
        await deleteQuestRouteSection(questId, "section");
        await deleteQuestObjective(questId, "challenge");
        await deleteQuestPlan(questId);
        expect(await prisma.questPlan.count({ where: { id: questId } })).toBe(0);
        expect(await prisma.adminAuditEvent.count({ where: { actorId: owner, action: "delete" } })).toBe(2);
    });
});
