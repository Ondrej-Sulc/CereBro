import type { Client } from "discord.js";
import { describe, expect, it, vi } from "vitest";
import { createEmojiLookup, createEmojiResolver, createMarkupResolver } from "./emojiResolver";

vi.mock("../services/applicationEmojiService", () => ({
  getApplicationEmojiMarkupByName: (name: string) => name === "App" ? "<a:App:99>" : null,
}));

function emoji(name: string, id: number, animated = false) {
  return { name, toString: () => `<${animated ? "a" : ""}:${name}:${id}>` };
}

function fixture() {
  const cache = [emoji("First", 2, true), emoji("First", 3), emoji("App", 4)];
  const guilds = [
    { available: false, emojis: { cache: [emoji("First", 1), emoji("Hidden", 8)] } },
    { available: true, emojis: { cache } },
    { available: true, emojis: { cache: [emoji("First", 5), emoji("Other", 6)] } },
  ];
  const values = vi.fn(() => guilds.values());
  const client = { guilds: { cache: { values } } } as unknown as Client;
  return { client, cache, values };
}

describe("createEmojiResolver", () => {
  it("skips guilds for application hits and plain text", () => {
    const { client, values } = fixture();
    expect(createEmojiResolver(client)("First <:App:1> <a:App:2>")).toBe("First <a:App:99> <a:App:99>");
    expect(values).not.toHaveBeenCalled();
  });

  it("indexes available guilds once in order and preserves application priority", () => {
    const { client, values } = fixture();
    const resolve = createEmojiResolver(client);
    expect(resolve("<:First:9> <a:Other:9> <:App:9>")).toBe("<a:First:2> <:Other:6> <a:App:99>");
    expect(resolve("<:Hidden:9> <:first:9>")).toBe("<:Hidden:9> <:first:9>");
    expect(values).toHaveBeenCalledOnce();
  });

  it("keeps the existing repeated miss behavior local to one resolver", () => {
    const { client } = fixture();
    const resolve = createEmojiResolver(client);
    expect(resolve("<:Unknown:1>|<a:Unknown:2>")).toBe("<:Unknown:1>|");
    expect(resolve("<:Unknown:3>")).toBe("");
    expect(createEmojiResolver(client)("<:Unknown:3>")).toBe("<:Unknown:3>");
  });

  it("sees removed and added emoji in the next response on the same client", () => {
    const { client, cache } = fixture();
    const text = "<:First:9> <:New:9>";
    expect(createEmojiResolver(client)(text)).toBe("<a:First:2> <:New:9>");
    cache.splice(0, 2, emoji("New", 7));
    expect(createEmojiResolver(client)(text)).toBe("<:First:5> <:New:7>");
  });

  it("can refresh guilds between debug follow-ups without resetting markup history", () => {
    const { client, cache } = fixture();
    const resolve = createMarkupResolver();
    expect(resolve("<:Missing:1>", createEmojiLookup(client))).toBe("<:Missing:1>");
    cache.push(emoji("Added", 8));
    expect(resolve("<:Missing:1>|<:Added:9>", createEmojiLookup(client))).toBe("|<:Added:8>");
  });
});
