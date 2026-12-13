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

## Verify the next website-only rollout

Start the probe before a website-only deployment with a new commit SHA.

```sh
node scripts/verify-website-rollout.mjs https://dev.cerebro-bot.com "$(git rev-parse HEAD)"
```

The probe makes one pair of requests per second. It samples
`/api/ready` and `/api/version` without retries or caching until the new
version has been serving for at least 30 seconds. It fails on
any non-200, timeout, connection failure or missing switch. Check the Railway HTTP logs for 5xx
responses, client disconnects and upstream dial timeouts over the same window,
including the 15 seconds after the switch. Confirm the artwork service did
not redeploy. A local handoff test cannot verify the Railway routing change.

## Rollback

If the private service fails, check its versioned root and volume attachment
first. To restore local serving, stop the private service, detach the volume
from it and reattach it to the original website at the recorded path. Restore
the original root, unset `GAME_ARTWORK_ORIGIN`, and redeploy the compatible
website revision. Verify the recorded search and file hashes again. This
restores the original deployment interruption until the volume is separated.
