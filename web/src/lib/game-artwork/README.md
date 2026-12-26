# Game artwork finder

The enhanced finder uses a deterministic server-only discovery projection for
friendly lookup, ranked results and overlapping browse families. See
[DISCOVERY.md](./DISCOVERY.md) for its exact evidence/DTO/build contract and
deployment sidecar prerequisite. The native FTS search described below remains
the fallback when this optional projection is missing or mismatched. File serving,
including the independently reviewed PNG-under-`.bin` handling, is preserved.

## Curated catalog and release switch

The website defaults to admin preview. Set the server-only website variable
`GAME_ARTWORK_PUBLIC=1` to publish the curated view at `/assets`. Unset it
to restore admin preview. Keep the artwork service private in both modes.
Admins browse the full index in the same gallery at `/assets`. The legacy
`/assets/library` URL redirects there, mapping its family filter to usage.
The redirect and every `/api/game-artwork` request always require a
linked Discord account with the global `BotUser.isBotAdmin` flag.

Admin searches use paginated private results with reviewed names where available.
Favorites store IDs only. Private favorites are resolved through the admin API
in batches of up to 48 when the Favorites tab opens.

For public visitors the website passes only the reviewed records in `curated.json`. Search, filters, counts, favorites and detail links operate locally on
those records. The only image route for this view is
`/api/asset-catalog/[id]/[variant]`. Every GET and HEAD request checks the
same list before opening a file or contacting the private reader. Previews are PNG. Originals must match
the PNG or JPEG format declared by the catalog. An unknown ID never falls back to the
internal catalog. Removing a record from the list removes its download, too.

Creator assets are a separate opt-in collection at `/assets?family=creator`.
Give each reviewed piece the family `creator` and a `part` from `creatorParts`.
Keep these out of public main catalog searches and popular search suggestions.
Saved favorites and direct links work across both collections. The same
access check applies to both, including when a user knows the asset ID.

Review new IDs individually against the frozen library before adding them.
Check the thumbnail, original, display name and intended category. Include
only the ID, public title, family, dimensions, byte count and image metadata.
The default is a transparent PNG. Set `format` to `"JPEG"` for opaque JPEGs
and `transparent` to `false` for opaque PNGs. Keep materials,
unreleased art, paths, alias metadata and extraction evidence out. The
curated tests check public fields and the frozen projection. Verify files
against the deployed snapshot before enabling access.

Featured collections use named thumbnails from the catalog. Suggested
searches give way to popular catalog names after five successful opens from
search over seven UTC days. The per-worker counters reset on restart. They
store catalog names and counts only. Favorites live in the current browser
and fall back to memory if storage is unavailable. Original downloads preserve the source encoding.
Clipboard copies use PNG, including for JPEG sources. Smaller PNGs keep the original proportions and
transparency. Copy needs browser image clipboard support and a secure context.

## Full library storage and runtime

For a stateless website set **server-only** `GAME_ARTWORK_ORIGIN` to the private
artwork service origin. Its HTTP listener only serves the read-only artwork
routes and a readiness probe. See the [Railway migration guide](../../../../docs/website-rollout.md).
The web routes keep their existing local behavior when this variable is unset.

On the artwork service, or for local access without a separate service,
set **server-only** `GAME_ARTWORK_LIBRARY_ROOT` to an absolute, trusted directory
containing the completed extractor's schema-v1 `catalog.sqlite`, `originals/`
and `previews/`. This is an explicit local filesystem adapter, not a folder
discovery service. Keep this directory outside Git, Next assets and `web/public`.
No client configuration, absolute source directories or SQLite/provenance JSON
are bundled. Search results contain catalog metadata; aliases are loaded only
when inspecting an asset. Source paths are relative provenance, never file URLs.

The adapter requires **Node >=22.13 with `node:sqlite` available**, tested on
Node **24.4.0**. `node:sqlite` is experimental in that runtime. It is resolved
lazily with `process.getBuiltinModule`, using structural TypeScript types because
the web project currently has Node 20 declarations. Routes use Next's **Node**
runtime. Both Dockerfiles use Node 24. If artwork storage is unavailable, the
artwork API returns a 503 without making the website fail its readiness check.

The dataset is an immutable, trusted server snapshot while the finder runs.
Provision it read-only to the app and restart workers after replacing it.
One database connection per process is opened with `readOnly:true` and
`query_only=ON`; no migration, catalog write, scan, extraction or Python process
runs in requests. Cache is bounded to 64 MiB plus a 64 MiB mapped window per
connection. SQL values are parameterized. The local complete dataset is 54 MiB
of catalog metadata and 7.3 GB of artwork outside the checkout.

## API / DTO contract

All endpoints are read-only GETs; image routes also support HEAD.

* `/api/game-artwork?q=&kind=&background=&source=&category=&minWidth=&maxWidth=&minHeight=&maxHeight=&page=&pageSize=`
  returns `ArtworkSearch`: `{items,total,libraryTotal,page,pageSize,sources,categories}`.
  Cards are `{id,kind,name,width,height,format,transparent,aliasCount}`. Types in
  `contract.ts` are the authoritative DTOs. `aliasCount` on a filtered card counts
  matching aliases; detail counts every active alias.
* `/api/game-artwork/[id]` returns `ArtworkDetail`: card fields plus
  `{bytes,pixelSha256,blobSha256,aliases}`. Alias fields are
  `{name,path,category,evidence,source,sourcePath,sourceSha256,objectId}`.
  Detail is capped at 200 aliases, with the total retained for disclosure.
* `/api/game-artwork/[id]/preview` streams a native extractor thumbnail.
* `/api/game-artwork/[id]/original[?download=1]` streams the representative
  catalog blob: original loose encoding or native decoded PNG for Unity art.
  Other original encodings retained by the extractor are not alternate downloads
  in this first slice.

Search uses up to 24 literal Unicode word-prefix tokens, ANDed within a single
native alias. FTS operators/punctuation are not executable syntax. Query length
is at most 160 characters. Kind, source and lexical category combine with native
minimum/maximum width/height. Dimension limits are 0–32768 (maxima start at 1).
Default page size is 48, capped at 96; pages are clamped to the last existing
page (1 for an empty result). The UI canonicalizes an excessive page URL.
Unknown/duplicate query keys and malformed filters return 400. Unknown well-formed
source/category filters yield an empty result. Queries group by asset ID, so
aliases match without duplicating cards. Readable native names and images at
least 32×32 sort ahead of anonymous/tiny entries, with ID as stable tie breaker.
Absent/stale source aliases are excluded.

File endpoints accept a 64-character lowercase catalog ID and a fixed variant;
no client file path is accepted. Catalog paths must match content-addressed
raster names in `originals/` or `previews/`. `realpath` containment rejects
directory-junction/symlink escapes. A retained `.bin` original is served only when
the catalog declares PNG and its eight-byte PNG signature agrees; MIME and the
safe download filename use PNG while original bytes remain unchanged. The trusted root must not be writable by
untrusted concurrent actors. Files are checked with the opened handle and streamed
in 64 KiB chunks with a byte-counted 64 KiB Web-stream queue; cancellation awaits
the underlying file close before returning capacity. Originals are capped at 64 MiB, previews at 8 MiB, with at most
32 active streams per worker. No SVG/HTML is served. Original byte length must
agree with the catalog. Missing, invalid or escaped files return clean 404 JSON.
MIME, nosniff and ID-based safe download filenames are set. Original ETags use
the encoded byte SHA-256; preview ETags use pixel hash plus file size/mtime.
Conditional GET/HEAD supports strong/weak validators and `*` after authorization.
The website sets `Cache-Control: private, no-store` on all artwork responses.
Range requests are not implemented; these bounded images return full 200 bodies.

## Interaction

Search updates after a 320 ms pause. Enter applies the form immediately.
Background filters use the original alpha channel (transparent means at least
one pixel below full opacity). The filter works with both readers. Apply
collapses the panel and leaves each active filter individually removable.
Previous/next and the left/right keys step through the current page in the
inspector, replacing its URL so one Back still returns to the gallery. `/assets?...&asset=[id]` recovers an inspector
on reload, even when that asset is outside the current results. Radix modal
focus trapping and Escape are used. Closing an opened card goes Back to its
result URL and restores card focus; closing a recovered link removes only
`asset` and focuses search. Reset clears filters/page, collapses advanced controls
and focuses search. Browser Back restores search inputs, result pages and selection.
The image inspector provides no-upscale fit, 100% native and 200% zoom; large
images scroll within the preview. Checkerboard/light/dark backgrounds and image
retry are independent of the source disclosure. Lexical categories never assert
verified champion/quest/effect identity.

## Checks

From the repository root, with dependencies installed and Node 24.4:

```powershell
pnpm exec vitest run web/src/lib/game-artwork/storage.test.ts --maxWorkers=1
pnpm --dir web exec eslint src/app/assets src/app/api/game-artwork src/lib/game-artwork src/components/game-artwork
pnpm exec tsc -p web/tsconfig.json --noEmit --incremental false
```

Tests create small disposable SQLite fixtures outside the real dataset. They
exercise alias deduplication and stale-source exclusion, combined filters,
pagination, input/FTS injection boundaries, unknown IDs, missing/corrupt metadata,
traversal and real directory-junction escapes, read-only enforcement, exact
stream bytes, safe disposition, MIME, HEAD, 304, oversized files, slow-stream
capacity/cancellation recovery and sanitized unavailable errors.
Browser evidence and the full-catalog page-union audit are in the ignored
`temp/game-artwork-page/` directory of the implementation checkout. No production
deployment or physical-device touch validation was performed.
