// Bootstrap only a disposable local database, preserving deployed migration checksums.
const { bootstrap } = require('./bootstrap-database.cjs');
const postgres = require('postgres');

async function main() {
  const databaseUrl = process.env.WAR_RECORDINGS_TEST_DATABASE_URL;
  if (!databaseUrl) throw new Error('Set WAR_RECORDINGS_TEST_DATABASE_URL to a disposable local recordings_test database');
  const url = new URL(databaseUrl);
  if (!['localhost', '127.0.0.1', 'postgres'].includes(url.hostname) || !url.pathname.includes('recordings_test')) {
    throw new Error('Only a local recordings_test database may be initialized');
  }
  if (process.argv.includes('--create-database')) {
    const databaseName = decodeURIComponent(url.pathname.slice(1));
    const adminUrl = new URL(databaseUrl);
    adminUrl.pathname = '/postgres';
    const admin = postgres(adminUrl.toString(), { max: 1 });
    try {
      const existing = await admin`SELECT 1 FROM pg_database WHERE datname = ${databaseName}`;
      if (!existing.length) await admin.unsafe(`CREATE DATABASE "${databaseName.replaceAll('"', '""')}"`);
    } finally {
      await admin.end();
    }
  }
  await bootstrap(databaseUrl);

}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
