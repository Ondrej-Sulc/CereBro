import type { ModalSubmitInteraction } from "discord.js";

// Discord collects modal submissions across the client. Match this click and user.
export function modalSubmission(userId: string, customId: string) {
  return {
    time: 60_000,
    filter: (reply: Pick<ModalSubmitInteraction, "user" | "customId">) =>
      reply.user.id === userId && reply.customId === customId,
  };
}
