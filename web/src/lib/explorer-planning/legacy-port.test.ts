import { describe, expect, it } from "vitest";
import { localPortUrl, parsePortCommand } from "./legacy-port";

describe("local quest port entry point", () => {
  it("only applies with the exact switch and never combines review and apply", () => {
    expect(parsePortCommand([])).toEqual({ mode: "preview" });
    expect(parsePortCommand(["--dry-run"])).toEqual({ mode: "preview" });
    expect(parsePortCommand(["--apply"])).toEqual({ mode: "apply" });
    expect(parsePortCommand(["--template", "old", "--quest", "variant"])).toEqual({
      mode: "template", questPlanId: "old", ref: { kind: "quest", questId: "variant" },
    });
    expect(parsePortCommand(["--template", "old", "--tower", "t", "--block", "17"])).toEqual({
      mode: "template", questPlanId: "old", ref: { kind: "tower", towerId: "t", blockNumber: 17 },
    });
    for (const args of [
      ["--apply", "--dry-run"], ["--write"], ["--apply", "--apply"], ["--template", "id", "--quest", "--apply"],
      ["--template", "old", "--tower", "t", "--block", "0"], ["--template", "old", "--tower", "t"],
    ]) expect(parsePortCommand(args)).toBeNull();
  });

  it("never falls back to ambient DB settings or allows remote, forwarded or ordinary DB URLs", () => {
    const local = "postgresql://fixture@127.0.0.1:50001/explorer_port_test";
    expect(localPortUrl(local)).toBe(local);
    expect(localPortUrl(local + "_isolated")).toBe(local + "_isolated");
    for (const unsafe of [
      undefined, "", ":/", "postgresql://db.example.org:5432/explorer_port_test",
      "postgresql://localhost.example.org/explorer_port_test", "postgresql://127.0.0.1/cerebro",
      local + "?host=example.org", local + "?schema=public", local + "#ignore",
      local.replace("127.0.0.1", "127.0.0.1@example.org"), local.replace("postgresql:", "http:"),
    ]) expect(localPortUrl(unsafe)).toBeNull();
  });
});
