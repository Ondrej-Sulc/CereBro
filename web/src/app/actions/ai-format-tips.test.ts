import { expect, it, vi } from "vitest";
import { autoFormatTipsAction } from "./ai-format-tips";

const m = vi.hoisted(() => ({ authorize: vi.fn(), chat: vi.fn() }));
vi.mock("@/lib/auth-helpers", () => ({ requireBotAdmin: m.authorize }));
vi.mock("@/lib/with-request-context", () => ({ withActionContext: (_key: string, fn: unknown) => fn }));
vi.mock("@cerebro/core/services/openRouterService", () => ({ OpenRouterService: class { chat = m.chat; } }));

it("requires quest management before reading provider settings or formatting tips", async () => {
  m.authorize.mockRejectedValueOnce(new Error("Forbidden"));
  await expect(autoFormatTipsAction("Tip")).rejects.toThrow("Forbidden");
  expect(m.authorize).toHaveBeenCalledWith("MANAGE_QUESTS");
  expect(m.chat).not.toHaveBeenCalled();
});
