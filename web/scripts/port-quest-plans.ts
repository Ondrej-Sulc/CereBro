import { PrismaClient } from "@prisma/client";
import { localPortUrl, parsePortCommand, portLegacyPlans, reviewLegacyPlan } from "../src/lib/explorer-planning/legacy-port";

const usage = `pnpm exec tsx --tsconfig web/tsconfig.json web/scripts/port-quest-plans.ts
  [--dry-run | --apply | --template OLD_PLAN_ID (--quest QUEST_ID | --tower TOWER_ID --block NUMBER)]

Defaults to a read-only aggregate preview. Set EXPLORER_PORT_TEST_DATABASE_URL to
a dedicated loopback PostgreSQL database named explorer_port_test or explorer_port_test_*.`;

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const command = parsePortCommand(args);
  const url = localPortUrl(process.env.EXPLORER_PORT_TEST_DATABASE_URL);
  if (!command || !url || process.env.NODE_ENV === "production") {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  // The standard source reader also loads public portraits. Bind its lazy Prisma
  // singleton to this exact disposable database before loading the first source.
  process.env.DATABASE_URL = url;
  const db = new PrismaClient({ datasourceUrl: url, log: [] });
  globalThis.prisma = db;
  try {
    const result = command.mode === "template"
      ? await reviewLegacyPlan(db, command.questPlanId, command.ref)
      : await portLegacyPlans(db, { apply: command.mode === "apply" });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await db.$disconnect();
  }
}

main().catch(() => {
  // Prisma errors may contain SQL parameters or connection details.
  console.error("Quest plan port stopped. Check the local test database, schema and reviewed source.");
  process.exitCode = 1;
});
