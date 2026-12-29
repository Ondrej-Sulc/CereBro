const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const postgres = require('postgres');

async function bootstrap(databaseUrl) {
  if (!databaseUrl) throw new Error('Set DATABASE_URL to a fresh PostgreSQL database');
  const url = new URL(databaseUrl);
  if (url.searchParams.has('schema') && url.searchParams.get('schema') !== 'public') {
    throw new Error('Only the public schema is supported');
  }
  url.searchParams.delete('schema');
  const run = (...args) => {
    const result = spawnSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', ...args], {
      env: { ...process.env, DATABASE_URL: databaseUrl }, stdio: 'inherit',
    });
    if (result.status !== 0) throw new Error(`Prisma migrate ${args[0]} failed`);
  };
  const db = postgres(url.toString(), { max: 1 });
  try {
    const [state] = await db`SELECT current_schema() AS name,
      to_regclass('public._prisma_migrations') IS NOT NULL AS managed,
      EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace) AS occupied`;
    if (state.name !== 'public') throw new Error('Expected the public schema');
    if (!state.managed) {
      if (state.occupied) throw new Error('Refusing to baseline a non-empty schema');
      // Preserve 0_init on disk for existing installations and Prisma checksums.
      const bytes = fs.readFileSync('prisma/migrations/0_init/migration.sql');
      const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf16le' : 'utf8';
      await db.begin(tx => tx.unsafe(bytes.toString(encoding).replace(/^\uFEFF/, '')));
      run('resolve', '--applied', '0_init');
    }
  } finally {
    await db.end();
  }
  run('deploy');
}

module.exports = { bootstrap };
if (require.main === module) bootstrap(process.env.DATABASE_URL).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
