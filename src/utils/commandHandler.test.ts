import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { it } from "vitest";

it.each(["ts", "js"])("registers complete .%s commands only and retries failed discovery", extension => {
  // Exercise native imports in both startup modes, with no bot login.
  const dir = mkdtempSync(join(__dirname, "..", "..", ".command-test-"));
  try {
    for (const name of ["utils", "services", "commands"]) mkdirSync(join(dir, name));
    const source = readFileSync(join(__dirname, "commandHandler.ts"), "utf8");
    const compiled = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.NodeNext, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    writeFileSync(join(dir, "utils", `commandHandler.${extension}`), extension === "ts" ? source : compiled.outputText);
    writeFileSync(join(dir, "services", "loggerService.js"), "module.exports = { info() {} };");
    const script = `
      const assert = require("node:assert/strict");
      const fs = require("node:fs");
      const { registerGlobalCommands, commands } = require("./utils/commandHandler.${extension}");
      const sets = [];
      const client = { application: { commands: { set: data => sets.push(data) } } };
      const install = (name, code) => {
        fs.mkdirSync("commands/" + name);
        fs.writeFileSync("commands/" + name + "/index.${extension}", code);
      };
      (async () => {
        await assert.rejects(registerGlobalCommands(client), /No slash commands/);
        install("first", 'exports.command = { access: 0, data: { name: "first", toJSON: () => ({ name: "first" }) }, execute() {} };');
        install("second", 'throw new Error("broken import")');
        await assert.rejects(registerGlobalCommands(client), /broken import/);
        assert.equal(commands.size, 0);
        assert.equal(sets.length, 0);
        fs.writeFileSync("commands/second/index.${extension}",
          'exports.command = { access: 0, data: { name: "second", toJSON: () => ({ name: "second" }) }, execute() {} };');
        await registerGlobalCommands(client);
        assert.deepEqual(sets.flat().map(entry => entry.name).sort(), ["first", "second"]);
        assert.equal(commands.size, 2);
      })().catch(error => { console.error(error); process.exitCode = 1; });
    `;
    const args = extension === "ts" ? ["--import", "tsx"] : [];
    execFileSync(process.execPath, [...args, "-e", script], {
      cwd: dir, encoding: "utf8", env: { ...process.env, TS_MODE_ENABLED: "" },
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 20000);
