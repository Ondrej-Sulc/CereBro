import { expect, it } from "vitest";
import { getDiscordAvatarUrl } from "./discord-profile-sync";
import { questAvatarUrl, withQuestVideoCredits } from "./quest-avatars";

const id = "777203030301010101";
const account = getDiscordAvatarUrl({ id, avatar: "abcd".repeat(8) }, null)!;

it("drops account avatars, including animated, legacy and nested links", () => {
  for (const avatar of [
    account,
    getDiscordAvatarUrl({ id, avatar: "a_" + "abcd".repeat(8) }, null),
    `https://media.discordapp.net/avatars/${id}/old.webp`,
    `/image?url=${encodeURIComponent(account)}`,
    `/image?url=${encodeURIComponent(encodeURIComponent(account))}`,
    "javascript:alert(0)",
    "//media.invalid/icon",
    "https://example.invalid/%zz",
    `/icons/profile.png?user=${id}`,
    null,
  ]) expect(questAvatarUrl(avatar)).toBeNull();
});

it("retains safe local, champion and generic Discord icons", () => {
  const generic = getDiscordAvatarUrl({ id, avatar: null }, null)!;
  expect(generic).not.toContain(id);
  for (const avatar of [generic, "/assets/icons/Tech.png", "https://storage.googleapis.com/champion-images/portrait.webp"]) {
    expect(questAvatarUrl(avatar)).toBe(avatar);
  }
});

it("preserves video author names, local IDs and anonymous credits without changing the source", () => {
  const source = { videos: [
    { playerId: "local", player: { ingameName: "Fixture", avatar: account } },
    { playerId: null, player: null },
  ] };
  expect(withQuestVideoCredits(source).videos).toEqual([
    { playerId: "local", player: { ingameName: "Fixture", avatar: null } },
    { playerId: null, player: null },
  ]);
  expect(source.videos[0].player?.avatar).toBe(account);
});
