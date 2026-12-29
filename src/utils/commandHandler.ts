import { readdirSync } from "node:fs";
import { extname, join } from "node:path";
import { type Client, Collection } from "discord.js";
import type { Command } from "../types/command";
import logger from "../services/loggerService";

export const commands = new Collection<string, Command>();
let commandLoadPromise: Promise<void> | null = null;

async function loadCommands() {
  const dir = join(__dirname, "..", "commands");
  const extension = extname(__filename);
  const loaded = new Collection<string, Command>();

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // Every command directory must have its entrypoint. A missing build
    // artifact must not silently remove the command from Discord.
    const path = join(dir, entry.name);
    if (!entry.isDirectory() && (!entry.name.endsWith(extension) ||
        entry.name === `index${extension}` || /\.(test|spec|d)\.[jt]s$/.test(entry.name))) {
      continue;
    }
    const file = entry.isDirectory() ? join(path, `index${extension}`) : path;
    // Both tsx and dist run CommonJS. require drops failed loads from its
    // cache so the next interaction can retry the same entrypoint.
    const module = require(file);
    const command: Command = module.command ?? module.default;
    if (!command?.data?.name || typeof command.execute !== "function" ||
        typeof command.data.toJSON !== "function" || typeof command.access !== "number") {
      throw new Error(`Invalid command module: ${file}`);
    }
    const { name } = command.data.toJSON();
    if (name !== command.data.name || loaded.has(name)) {
      throw new Error(`Invalid or duplicate command name: ${name}`);
    }
    loaded.set(name, command);
  }
  if (!loaded.size) throw new Error("No slash commands discovered");

  // Keep the Collection identity shared with the client and scheduler.
  commands.clear();
  for (const [name, command] of loaded) commands.set(name, command);
}

export async function ensureCommandsLoaded() {
  commandLoadPromise ??= loadCommands().catch(error => {
    commandLoadPromise = null;
    throw error;
  });
  await commandLoadPromise;
}

export async function registerGlobalCommands(client: Client<true>) {
  await ensureCommandsLoaded();
  const data = commands.map(command => command.data.toJSON());
  if (!data.length) throw new Error("Refusing to clear global commands");
  await client.application.commands.set(data);
  logger.info(`Registered ${data.length} global slash commands.`);
}
