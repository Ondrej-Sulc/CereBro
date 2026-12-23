// @vitest-environment jsdom
import { act, StrictMode, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guide, progress, source } from "@/lib/explorer-quest-runs/test-fixtures";
import type { ExplorerRun } from "@/lib/explorer-quest-runs/types";
import { progressOf, startDraft, type Draft } from "./planning/run-draft";
import type { PlanScreenProps } from "./planning/scene";
import { useRunRecovery } from "./planning/use-run-recovery";

const saved: ExplorerRun = {
  ...progress, title: "Original", id: "owned", revision: 3, updatedAt: "",
  shareToken: "secret-link", ref: source.ref, sourceVersion: source.version, scopeKey: guide.scopeKey,
};
const other = { ...guide, scopeKey: "objective:other" };
const props: PlanScreenProps = {
  source, scopeKey: "base", guides: [guide, other], location: {},
  scene: { kind: "tower", blockModifiers: [], floors: [] },
  workspace: { readOnly: false, signedIn: true, profileId: "owner", champions: [], runs: [], run: null },
};
const guest = { ...props, workspace: { ...props.workspace, profileId: null, signedIn: false } };
const fresh = startDraft(source, guide, []);
const owned = startDraft(source, guide, [], {}, saved);
const edits = { ...owned, title: "Private", dirty: true, focus: "boss" };
const unsaved = { ...edits, saved: null };

let root: Root;
let controls: ReturnType<typeof useRunRecovery>;
const empty = new Map<string, Draft>();
function Harness({ draft, options, others }: { draft: Draft; options: PlanScreenProps; others: Map<string, Draft> }) {
  const value = useRunRecovery(options, draft, others);
  useEffect(() => { controls = value; });
  return null;
}
async function render(draft: Draft, options = props, others = empty, key = "test") {
  await act(async () => root.render(<StrictMode>
    <Harness key={key} draft={draft} options={options} others={others}/>
  </StrictMode>));
}
async function restore() {
  let result: Draft | null = null;
  await act(async () => { result = controls.restoreRecovery(); });
  return result as Draft | null;
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.createElement("div"));
  sessionStorage.clear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("tab draft recovery", () => {
  it("offers a matching owned revision explicitly without serializing the run or token", async () => {
    await render(edits);
    expect(controls.recovery).toBeNull();
    expect(sessionStorage.length).toBe(1);
    expect(JSON.stringify(sessionStorage)).not.toMatch(/secret-link|shareToken|Original/);
    await render(owned, props, empty, "reload");
    expect(controls.recovery).toEqual({ title: "Private", asNew: false });
    const recovered = (await restore())!;
    expect(recovered).toMatchObject({ title: "Private", focus: "boss", dirty: true });
    expect(recovered.saved).toBe(saved);
    expect(progressOf(recovered)).toEqual(progressOf(edits));
    await render(recovered, props, empty, "reload");
    controls.clearRecovery(recovered);
    await render(startDraft(source, guide, [], {}, { ...saved, revision: 4 }));
    expect(controls.recovery).toBeNull();
  });

  it("restores revision conflicts as separate new drafts without replacing an earlier unsaved run", async () => {
    await render({ ...unsaved, title: "Independent" });
    await render(edits);
    await render(startDraft(source, guide, [], {}, { ...saved, revision: 4 }), props, empty, "reload");
    expect(controls.recovery?.asNew).toBe(true);
    const recovered = (await restore())!;
    expect(recovered.saved).toBeNull();
    expect(recovered.copyOf).toBeUndefined();
    await render(recovered, props, empty, "reload");
    controls.clearRecovery(recovered);
    await render(fresh, props, empty, "fresh");
    expect(controls.recovery?.title).toBe("Independent");
    await act(async () => controls.dismissRecovery());
    expect(sessionStorage.length).toBe(0);
  });

  it("keeps a private create retry and copy source through refresh and removes the first-save backup", async () => {
    const draft = { ...unsaved, createKey: crypto.randomUUID(), copyOf: { id: saved.id, revision: 3 } };
    await render(draft);
    await render(fresh, props, empty, "reload");
    const recovered = (await restore())!;
    expect(recovered).toMatchObject({ createKey: draft.createKey, copyOf: draft.copyOf });
    controls.clearRecovery(recovered);
    expect(sessionStorage.length).toBe(0);
  });

  it("never offers a draft to a different owner, map, version, guide, saved ID or shared view", async () => {
    await render(edits);
    const variants = [
      guest, { ...props, workspace: { ...props.workspace, profileId: "second" } },
      { ...props, source: { ...source, key: "another" } },
      { ...props, source: { ...source, version: "next" } },
      { ...props, workspace: { ...props.workspace, readOnly: true } },
      ...[{ share: "link" }, { legacy: "id" }, { resume: "nonce" }].map(location => ({ ...props, location })),
    ];
    for (const [index, options] of variants.entries()) {
      await render(owned, options, empty, "variant-" + index);
      expect(controls.recovery).toBeNull();
    }
    for (const draft of [fresh, { ...owned, guide: other }, { ...owned, saved: { ...saved, id: "second" } },
      { ...owned, guide: { ...guide, teamLimit: 99 } }]) {
      await render(draft);
      expect(controls.recovery).toBeNull();
    }
    await render({ ...edits, title: "Shared" }, { ...props, location: { share: "secret" } });
    await render(owned);
    expect(controls.recovery?.title).toBe(edits.title);
  });

  it("reuses the guest slot after a canceled login", async () => {
    await render(unsaved, guest);
    await render(unsaved, { ...guest, location: { resume: "nonce" } }, empty, "canceled");
    expect(sessionStorage.length).toBe(1);
    controls.clearRecovery(unsaved);
    expect(sessionStorage.length).toBe(0);
  });

  it("preserves guest edits across objectives and retires matching backups on explicit sign-in handoff", async () => {
    const second = { ...unsaved, guide: other, title: "Other" };
    await render(second, guest);
    await render(unsaved, guest, new Map([[other.scopeKey, second]]));
    await render(fresh, guest, empty, "guest");
    expect(controls.recovery?.title).toBe("Private");
    await render(unsaved, { ...props, location: { resume: "nonce" } }, new Map([[other.scopeKey, second]]), "resume");
    expect(controls.recovery).toBeNull();
    for (const item of [fresh, { ...fresh, guide: other }]) {
      await render(item, guest);
      expect(controls.recovery).toBeNull();
      await render(item);
      expect(controls.recovery?.title).toBe(item.guide === guide ? "Private" : "Other");
    }
  });

  it("rejects malformed, oversized, invalid route and expired data and leaves unrelated storage alone", async () => {
    await render(unsaved);
    const key = sessionStorage.key(0)!;
    const item = JSON.parse(sessionStorage.getItem(key)!);
    sessionStorage.setItem("other", "safe");
    const records = ["{", "x".repeat(1_000_001),
      ...[{ ...item, updated: Date.now() - 3 * 3600000 }, { ...item, state: { ...item.state, choices: {} } },
        { ...item, state: { ...item.state, synergyChampionIds: [-1] } },
        { ...item, state: { ...item.state, inactiveChoices: { bad: "node" } } },
      ].map(value => JSON.stringify(value))];
    for (const [index, raw] of records.entries()) {
      sessionStorage.setItem(key, raw);
      await render(fresh, props, empty, "invalid-" + index);
      expect(controls.recovery).toBeNull();
    }
    expect(sessionStorage.getItem("other")).toBe("safe");
  });

  it("refreshes expiry on edits and prunes old entries within its own namespace", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(10_000_000);
    await render(unsaved);
    now.mockReturnValue(16_000_000);
    await render({ ...unsaved, title: "Current" });
    now.mockReturnValue(21_000_000);
    await render(fresh, props, empty, "reload");
    expect(controls.recovery?.title).toBe("Current");
    for (let i = 0; i < 25; i++) {
      now.mockReturnValue(21_000_001 + i);
      await render({ ...edits, saved: { ...saved, id: "draft-" + i } });
    }
    expect(sessionStorage.length).toBe(24);
    now.mockReturnValue(31_000_000);
    await render(fresh);
    expect(sessionStorage.length).toBe(0);
  });

  it("keeps planning usable with storage blocked", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    await render(unsaved);
    await render(fresh);
    expect(controls.recovery).toBeNull();
  });
});
