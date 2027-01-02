# Deployment & Infrastructure

## Hosting
*   **Platform:** [Railway](https://railway.app/)
*   **Pipeline:** Continuous deployment from `main` branch.
*   **Beta:** `dev` deploys to https://dev.cerebro-bot.com/. Main-to-dev synchronization is fast-forward only; beta-only commits are preserved. When histories diverge, review and merge main into dev explicitly.

## Beta catalog release prerequisites

* The web image uses Node 24, including the built-in SQLite reader required by `/assets`.
* Apply pending Prisma migrations to the beta database with `prisma migrate deploy` before deploying matching web/bot clients. The node-icon change adds nullable `NodeModifier.iconKey`; it does not assign icons to existing curated records.
* Apply `20270102100000_support_subscription_state` immediately before switching web workers. Keep the updated webhook handler on rollback. Older workers reject recurring payment writes so [Stripe can retry](https://docs.stripe.com/webhooks#automatic-retries), including cancellations that match zero receipts. One-time payments stay available. Check failed deliveries after the switch.
* The webhook needs [subscription read access](https://docs.stripe.com/api/subscriptions/retrieve) to verify conflicting status events generated before the upgrade. A failed look-up returns 503 for retry. The database marker in `resolveSubscriptionStatus` is transaction-local and belongs after the plan lock. For signed delivery tests, bootstrap an empty local `cerebro_test_support` with `node scripts/bootstrap-database.cjs` so Postgres runs the migration triggers.
* The artwork library is provisioned separately from Git and the Docker build. Follow the [website rollout and artwork migration guide](website-rollout.md) to move the mount off the website. Keep the checked-in search projection matched to the catalog hash. Verify SQLite read-only access as the runtime user, including required WAL sidecars, before switching the configured snapshot.
* Audit beta public data before testing glossary/champion pages. A refresh must preserve beta accounts, rosters, plans, configuration and duel review state. Back up the affected public tables, check source identities and incoming references, rehearse the complete transaction with rollback, then verify imported semantic hashes and protected records. Retain legacy tag memberships required by existing plans/tactics.
* Portable feature tests run explicitly in CI. Source-reproduction tests needing ignored local captures are kept separate; never use broad Python discovery patterns that can import live acquisition readers.

## Optional roster screenshot diagnostics

The web service stores opt-in screenshots in a dedicated [private Railway bucket](https://docs.railway.com/storage-buckets). Apply the roster diagnostics migration before starting the matching web service. Normal imports work with the bucket variables unset and omit the sharing prompt.

1. Create a bucket named `roster-diagnostics` in the web service's region. Configure each environment separately.
2. In the bucket settings, add a **Delete old files** rule for the prefix `roster-diagnostics/` after **7 days**. This catches abandoned files even during a service outage. Railway processes rules at midnight UTC.
3. Give only the web service these server-side Railway variable references. Use the actual bucket display name in the references.

```dotenv
ROSTER_DIAGNOSTICS_BUCKET=${{roster-diagnostics.BUCKET}}
ROSTER_DIAGNOSTICS_ENDPOINT=${{roster-diagnostics.ENDPOINT}}
ROSTER_DIAGNOSTICS_REGION=${{roster-diagnostics.REGION}}
ROSTER_DIAGNOSTICS_ACCESS_KEY_ID=${{roster-diagnostics.ACCESS_KEY_ID}}
ROSTER_DIAGNOSTICS_SECRET_ACCESS_KEY=${{roster-diagnostics.SECRET_ACCESS_KEY}}
```

4. In beta, opt in with a test screenshot. Verify a single `roster-diagnostics/<uuid>.webp` appears, only a full admin can load it through the debugger, and deleting the copy removes the object. Keep credentials and objects out of browser configuration, telemetry and public URLs.

PostgreSQL tracks consent and cleanup state. The web service checks access on every read, revokes it at seven days or on withdrawal, and retries outstanding deletions at startup and once a minute. Keep the bucket connected while any copies remain. If the bucket is unavailable, restore the same bucket and credentials so pending cleanup can finish.

## Docker Strategy
We use separate, optimized `Dockerfile`s for the Bot and Web services.

### Web Service (`web.Dockerfile`)
*   **No Pruning:** `pnpm prune` is **omitted** to avoid Prisma generation/dependency bugs.
*   **Stages:** `dependencies` (installs all including devDeps) -> `production` (copies all, runs build).
*   **Production permissions:** Source/build directories are copied with `--chown=node:node`. Prisma generation runs as root in the root-owned dependency tree; Next build and runtime use `node`. Do not recursively chown all dependencies, which forces an expensive overlay filesystem copy-up.
*   **Permissions:** `docker-entrypoint.sh` runs as root to `chown` `.next` and `node_modules` before switching to `node` user (fixes local dev permission issues).
*   **Deployment Identity:** Next.js uses deployment metadata (`APP_VERSION`, `RAILWAY_GIT_COMMIT_SHA`, `RAILWAY_DEPLOYMENT_ID`, etc.) as the build id and response version so clients can detect stale deployments.
*   **PostHog source maps:** Upload is disabled in the Railway Docker build, whose builder rejects secret mounts. The optional Next.js integration requires a separate CI build with a build-only write credential; see [error tracking setup](error-tracking-fixes.md#private-source-maps).
*   **Server Actions:** Self-hosted deploys must provide a stable `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` at build time, or provide `AUTH_SECRET`/`NEXTAUTH_SECRET` at build time so the build can derive one. This prevents Server Action id mismatches across instances.
*   **CI build memory:** The GitHub Actions web-build step and the Railway Docker build both use `NODE_OPTIONS=--max-old-space-size=6144`. Next.js compilation and TypeScript checks can exceed smaller heap limits.
*   **Google API imports:** Import the used clients and auth helpers from `googleapis/build/src/apis/youtube` or `googleapis/build/src/apis/sheets`. The package root pulls every API's declarations into TypeScript, which exhausted the 4GB build heap with the release catalogs. CI checks the resolved application dependency graph to prevent that fan-out; keep the full typecheck enabled.

### Bot Service (`Dockerfile`)
*   **Manual Packaging:** `pnpm deploy` is avoided because it ignored the `dist` folder.
*   **Build:** `production-builder` stage runs `pnpm run build` and manually copies `dist`, `package.json`, `assets`, and `node_modules`.

## Local Development
*   **`docker-compose.yaml`:** Mirrors production but uses `development` targets.
*   **Volumes:** Anonymous volumes for `node_modules` and `.next` prevent host contamination.
