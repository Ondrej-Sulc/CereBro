# Website rollouts on Railway

The website needs to keep serving requests until the replacement answers HTTP.
[Railway allows only one deployment to mount a volume at a time](https://docs.railway.com/deployments/healthchecks#services-with-attached-volumes).
Mounting the artwork library on Next.js therefore creates a gap even with a
health check. Keep the volume on a small private service that only changes when
its code or catalog changes. Existing public URLs stay under `/api/game-artwork`.

## One-time migration per environment

Rehearse on beta first. The initial move can briefly interrupt the website
and artwork. Ordinary website releases after the move do not move the volume.

1. Record the environment, current service settings, volume ID, region, mount
   path and exact `GAME_ARTWORK_LIBRARY_ROOT`. The latter points into a versioned
   snapshot beneath `/game-artwork/versions/`. Take a volume backup. Record a
   representative search result as a global bot admin, library total, discovery status, original
   SHA-256 and preview for comparison.
2. Deploy the new web code with the existing local mount and no
   `GAME_ARTWORK_ORIGIN`. Check `GET /api/ready` returns 200. This is the
   backwards-compatible rollback version.
3. Create a private service in the same environment and region. Use the same
   Git branch as the website, repository root, `/artwork.Dockerfile`, and
   `PORT=8080`. Set `GAME_ARTWORK_LIBRARY_ROOT` to the **exact** saved value.
   The image includes the discovery index. It needs no public domain, web
   credentials, Discord token or database connection. Limit its watch paths to
   `/artwork.Dockerfile` and `/web/src/lib/game-artwork/**` so regular website
   releases leave it running.
4. Move the existing volume from the website to this service in the same
   environment, keeping its mount path. Detach and reattach it without deleting
   or reinitializing it. Deploy the private service with health check `/ready`.
   Check its catalog, search, preview and original from inside the private
   network. Confirm the snapshot is readable by the image's `node` user.
5. On the website, set `GAME_ARTWORK_ORIGIN` to the private HTTP origin
   (for example `http://artwork.railway.internal:8080`). Keep the original root
   recorded for rollback. Ensure **no volumes** are attached. Set the website
   health check to `/api/ready` with a 120-second timeout. Set
   [deployment overlap and draining](https://docs.railway.com/deployments/deployment-teardown)
   to 30 and 90 seconds respectively. The former covers the observed 15-second
   proxy retry window. The latter lets Next.js finish in-flight requests,
   including the 60-second roster upload route. Leave the start command unset
   so the Docker command delivers SIGTERM directly to Next.js. Keep the
   Discord bot's deployment settings unchanged.
6. As a global bot admin, verify `/assets`, search, detail, a preview, original download, HEAD and
   conditional GET against the recorded baseline. Verify the website still
   serves `/api/ready` when the artwork service is unavailable. Only the artwork
   routes should return 503 in that case. Signed-out and non-admin requests
   must still redirect home for the page and return 403 for every API route.

## Website readiness and cache warm-up

The website Docker image sets `WEBSITE_WARMUP=1` after the build. Keep the
Railway health check on `/api/ready` with its 120-second timeout. The first
probe starts a single pass in the replacement Next.js process. It returns
503 with `warming` until the pass succeeds. Later probes return 200 with
`ready` without doing further work.

The process requests the champion API, champion catalog, crystal catalog,
crystal comparison, relics and home page in sequence on its own loopback
port. Requests carry no cookies or credentials and never follow redirects.
Each response must finish with status 200. No private artwork or player
session is needed. A request has 15 seconds and the pass has 60 seconds.
After a failure, a probe can resume from that route after five seconds.
Check the replacement's logs for `Website route warmed`, `Website warm-up
failed` and `Website warm-up complete`. If a route remains unhealthy, keep
the current deployment serving and investigate the failed route. To disable
warm-up for a recovery deployment, override `WEBSITE_WARMUP=0` on the website.

To compare fresh local processes, build the website and set `DATABASE_URL`
to a seeded local PostgreSQL database. Run these separately from the repo root.

```sh
node scripts/benchmark-website-startup.mjs --cold
node scripts/benchmark-website-startup.mjs
```

`firstReadyMs` measures time from the first readiness request. The timed
nine-request workload starts after readiness in both modes.

## Verify the next website-only rollout

Start the probe before a website-only deployment with a new commit SHA.

```sh
node scripts/verify-website-rollout.mjs https://dev.cerebro-bot.com "$(git rev-parse HEAD)"
```

The probe makes one pair of requests per second. It samples
`/api/ready` and `/api/version` without retries or caching until the new
version has been serving for at least three minutes. It reports the 95th
percentile and maximum duration of successful pairs on the new version. It fails on
any non-200, timeout, connection failure or missing switch. Check the Railway HTTP logs for 5xx
responses, client disconnects and upstream dial timeouts over the same window,
including the 15 seconds after the switch. Confirm the artwork service did
not redeploy. A local handoff test cannot verify the Railway routing change.

## Background tabs and deployment latency

The version checker runs every two minutes while a tab is visible. It checks
again when a tab becomes visible and restarts the interval. A version header
or poll result arriving while hidden must not trigger a page load. Actual
stale chunk and Server Action errors keep their separate recovery path.

On the first deployment of a client change, existing tabs still run the old
checker. Assess the effect on the **following** deployment, after clients have
picked up the new code. Beta can verify behavior, but it has too few open tabs
to measure the production effect.

Compare the first 120 seconds of traffic with an equal window before cutover.
Count browser requests to `/api/version`, page loads on `/champions` and
`/planning`, and war-planning GETs taking at least three seconds. Compare
latency with `/api/ready`, which performs no session or database lookup after
warm-up. Keep monitor traffic out of browser counts. A successful handoff can
still have high latency when many open tabs refresh their pages together.

## Rollback

If the private service fails, check its versioned root and volume attachment
first. To restore local serving, stop the private service, detach the volume
from it and reattach it to the original website at the recorded path. Restore
the original root, unset `GAME_ARTWORK_ORIGIN`, and redeploy the compatible
website revision. Verify the recorded search and file hashes again. This
restores the original deployment interruption until the volume is separated.
