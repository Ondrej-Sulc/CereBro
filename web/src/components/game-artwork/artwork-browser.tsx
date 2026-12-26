"use client";
/* eslint-disable @next/next/no-img-element -- Native catalog images must bypass image optimization. */
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import * as Dialog from "@radix-ui/react-dialog";
import { ArrowDownToLine, ChevronDown, ChevronLeft, ChevronRight, Heart, Images, Layers3, ImageIcon, Search, SlidersHorizontal, X } from "lucide-react";
import type { ArtworkCard, ArtworkDetail, ArtworkSearch } from "@/lib/game-artwork/contract";
import Link from "next/link";
import { collections, creatorParts, prepareCatalog, type CatalogItem } from "@/lib/game-artwork/curated";
import { CreatorTools, Highlights, SaveButton, useCatalogTools } from "./catalog-tools";
import styles from "./artwork.module.css";

const filterKeys = ["q", "family", "evidence", "kind", "background", "source", "category", "minWidth", "minHeight", "maxWidth", "maxHeight", "page", "pageSize"];
const basisLabels = { registry: "Registry use", "native-id": "Native ID", hint: "Usage hint", native: "Native alias" };
const familyLabels: Record<string,string> = { portraits:"Champions & portraits",crystals:"Crystals & banners",items:"Items & rewards",currencies:"Currencies",catalysts:"Catalysts & ISO",combat:"Effects & node UI",quests:"Quest & Tower",backgrounds:"Backgrounds",interface:"UI elements",materials:"Textures & VFX",unclassified:"Unclassified" };
function FacetSelect({ name, initialValue, options, emptyLabel }: { name: string; initialValue: string; options: string[]; emptyLabel: string }) {
  // The URL-keyed parent form remounts on navigation. Keep draft edits locally,
  // while controlling the value as asynchronously loaded facet options arrive.
  const [value, setValue] = useState(initialValue);
  return <select name={name} value={value} onChange={event => setValue(event.target.value)}>
    <option value="">{emptyLabel}</option>
    {value && !options.includes(value) && <option value={value}>{value}</option>}
    {options.map(option => <option key={option} value={option}>{option}</option>)}
  </select>;
}
function MatchInfo({asset}: {asset: ArtworkCard}) {
  return asset.match ? <span className={styles.match} data-basis={asset.match.basis} title={asset.match.label}>{basisLabels[asset.match.basis]} · {asset.match.label}</span> : asset.families?.length ? <span className={styles.match} data-basis="hint">{asset.families[0] === "unclassified" ? "Unclassified · native aliases only" : `Usage hint · ${asset.families.map(f=>familyLabels[f]).slice(0,2).join(" / ")}`}</span> : null;
}
function formatBytes(bytes: number) { return bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1048576).toFixed(1)} MB`; }
async function readJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "The artwork library is temporarily unavailable.");
  return data;
}
function NativeImage({ id, fromSearch, curated, fullPreview, original = false, name, zoom = "fit" }: { id: string; fromSearch?: boolean; curated?: boolean; fullPreview?: boolean; original?: boolean; name: string; zoom?: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  return <>
    {status === "loading" && <span className={styles.imageStatus} role="status">Loading image…</span>}
    {status === "error" ? <span className={styles.imageStatus}><ImageIcon size={22} /><span>Image unavailable</span>{original && <button onClick={() => { setStatus("loading"); setAttempt(n => n + 1); }}>Retry image</button>}</span> :
      <img key={attempt} referrerPolicy="no-referrer" src={`/api/${curated ? "asset-catalog" : "game-artwork"}/${id}/${original || fullPreview ? "original" : "preview"}${attempt ? `?retry=${attempt}` : fromSearch ? "?fromSearch=1" : ""}`} alt={name} loading={original ? "eager" : "lazy"} decoding="async" onLoad={() => setStatus("ready")} onError={() => setStatus("error")}
        className={`${styles.nativeImage} ${original ? styles.original : ""}`} style={{ opacity: status === "ready" ? 1 : 0, ...(original && zoom !== "fit" ? { maxWidth: "none", maxHeight: "none", width: `${Number(zoom)}%` } : {}) }} />}
  </>;
}
// A narrow icon still belongs in a regular cell. Reserve larger spans for artwork
// with enough pixels to benefit from the extra space, including mixed searches.
function thumbnailLayout(card: CatalogItem & { transparent: boolean }) {
  const { width, height, bytes, transparent } = card;
  const longEdge = Math.max(width, height);
  if (longEdge <= 128 || (transparent && longEdge <= 256)) {
    return { shape: "icon", aspectRatio: 1.22, fullPreview: false };
  }
  const ratio = width / height;
  const shape = ratio < 0.78 ? "portrait" : ratio >= 1.55 ? "landscape" : "square";
  // Previews stop at 128px on the long edge. Load modest originals lazily
  // so a portrait doesn't have to be stretched from a 64px-wide preview.
  const limit = shape === "portrait" ? 448 : 192;
  const fullPreview = (!transparent || shape !== "square") && bytes <= limit * 1024 && longEdge <= 1024;
  return { shape, aspectRatio: Math.max(0.5, Math.min(4, ratio)), fullPreview };
}

function galleryItems(items: ArtworkCard[], catalog?: ReturnType<typeof prepareCatalog>) {
  // In two columns a portrait takes two rows on one side. Fill the open
  // side in reading order before allowing another full-width landscape.
  let openRows = 0;
  return items.map(asset => {
    const card = catalog?.byId.get(asset.id);
    const layout = card && thumbnailLayout(card);
    const wide = layout?.shape === "landscape" && openRows === 0;
    if (!wide) openRows = Math.abs(openRows - (layout?.shape === "portrait" ? 2 : 1));
    return { asset, card, layout, wide };
  });
}

function Facts({ asset }: { asset: ArtworkCard }) {
  return <span className={styles.facts}>{asset.width} × {asset.height}<span>·</span>{asset.format}<span>·</span>{asset.transparent ? "Alpha" : "Opaque"}</span>;
}
export function ArtworkBrowser({ items, admin, popular = [] }: { items?: CatalogItem[]; admin?: boolean; popular?: string[] } = {}) {
  const catalog = useMemo(() => items ? prepareCatalog(items) : undefined, [items]);
  const tools = useCatalogTools(catalog);
  const labels: Record<string, string> = catalog ? { ...collections, saved: "Favorites" } : familyLabels;
  const path = catalog ? "/assets" : "/assets/library";
  const searchParams = useSearchParams();
  const query = new URLSearchParams();
  for (const key of catalog ? [...filterKeys, "format", "part"] : filterKeys) {
    if (key === "part" && searchParams.get("family") !== "creator") continue;
    if (catalog && ["evidence", "kind", "source", "category", "pageSize"].includes(key)) continue;
    for (const value of searchParams.getAll(key)) query.append(key, value);
  }
  const queryString = query.toString();
  const selected = searchParams.get("asset");
  const [remote, setResult] = useState<ArtworkSearch | null>(null);
  const [loadedRequest, setLoadedRequest] = useState("");
  const [requestError, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const requestKey = `${queryString}|${retry}`;
  const result = catalog ? catalog.search(queryString, tools.saved) : remote;
  const loading = catalog ? searchParams.get("family") === "saved" && !tools.ready : loadedRequest !== requestKey;
  const error = loading ? "" : requestError;
  const [advanced, setAdvanced] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const opener = useRef<HTMLElement | null>(null);
  const selectionPushed = useRef(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const resultsTitle = useRef<HTMLHeadingElement>(null);
  const focusResults = useRef(false);
  const familyRail = useRef<HTMLElement>(null);
  const selectedFamily = searchParams.get("family") ?? "";
  const creator = !!catalog && selectedFamily === "creator";
  const favorites = !!catalog && selectedFamily === "saved";
  const part = query.get("part") ?? "";
  const mainCatalog = !!catalog && !creator && !favorites;
  const creatorCount = result?.families?.find(group => group.id === "creator")?.count;
  useEffect(() => {
    const rail=familyRail.current;
    const active=rail?.querySelector<HTMLElement>('button[aria-pressed="true"]');
    if (rail && active && rail.scrollWidth>rail.clientWidth && (active.offsetLeft < rail.scrollLeft || active.offsetLeft + active.offsetWidth > rail.scrollLeft + rail.clientWidth)) rail.scrollLeft=Math.max(0,active.offsetLeft-8);
  }, [selectedFamily, result?.families]);
  const searchTimer = useRef<number | undefined>(undefined);
  const inSearch = useRef(false);
  const appliedQuery = searchParams.get("q") ?? "";
  const filterString = new URLSearchParams(queryString);
  filterString.delete("q");
  filterString.delete("page");
  useEffect(() => {
    // The form stays mounted during live searches so typing keeps the caret.
    if (searchInput.current && searchInput.current.value.trim() !== appliedQuery) {
      searchInput.current.value = appliedQuery;
    }
    const cancel = () => {
      window.clearTimeout(searchTimer.current);
      inSearch.current = false;
    };
    window.addEventListener("popstate", cancel);
    return () => window.removeEventListener("popstate", cancel);
  }, [appliedQuery]);
  useEffect(() => () => window.clearTimeout(searchTimer.current), []);
  function navigate(params: URLSearchParams, replace = false) {
    window.clearTimeout(searchTimer.current);
    const url = `${path}${params.size ? `?${params}` : ""}`;
    if (url !== window.location.pathname + window.location.search) {
      window.history[replace ? "replaceState" : "pushState"](null, "", url);
    }
  }
  function liveSearch(value: string) {
    focusResults.current = false;
    window.clearTimeout(searchTimer.current);
    searchTimer.current = window.setTimeout(() => {
      if (value === appliedQuery) return;
      const params = new URLSearchParams(filterString);
      if (value) params.set("q", value);
      navigate(params, inSearch.current);
      inSearch.current = true;
    }, value ? 320 : 0);
  }
  function resetSearch() {
    setAdvanced(false);
    setResetKey(key => key + 1);
    if (searchInput.current) searchInput.current.value = "";
    navigate(new URLSearchParams(creator || favorites ? { family: selectedFamily } : undefined));
    searchInput.current?.focus();
  }
  function chooseFamily(id: string, type = "") {
    const params = new URLSearchParams(filterString);
    const text = searchInput.current?.value.trim();
    if (text) params.set("q", text);
    if (id) params.set("family", id); else params.delete("family");
    if (id === "creator" && type) params.set("part", type); else params.delete("part");
    inSearch.current = false;
    navigate(params);
  }
  useEffect(() => {
    if (catalog) return;
    const controller = new AbortController();
    readJson<ArtworkSearch>(`/api/game-artwork${queryString ? `?${queryString}` : ""}`, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setResult(data); setError(""); setLoadedRequest(`${queryString}|${retry}`);
    }).catch(e => { if (!controller.signal.aborted) { setError(e.message); setLoadedRequest(`${queryString}|${retry}`); } });
    return () => controller.abort();
  }, [queryString, retry, catalog]);
  useEffect(() => {
    if (loading || error || !result) return;
    if (focusResults.current) { resultsTitle.current?.focus(); focusResults.current = false; }
    const params = new URLSearchParams(window.location.search);
    if (params.has("page") && params.get("page") !== String(result.page)) {
      if (result.page === 1) params.delete("page"); else params.set("page", String(result.page));
      window.history.replaceState(null, "", params.size ? path + "?" + params : path);
    }
  }, [result, path, loading, error]);
  const appliedFilters = [
    ["background", "Background"], ["format", "Format"], ["kind", "Kind"], ["evidence", "Evidence"], ["source", "Source"],
    ["category", "Path"], ["minWidth", "Min width"], ["maxWidth", "Max width"],
    ["minHeight", "Min height"], ["maxHeight", "Max height"],
  ].filter(([key]) => query.get(key));
  const advancedCount = appliedFilters.length;
  const filtered = !!appliedQuery || !!selectedFamily || advancedCount > 0;
  const canReset = !!appliedQuery || advancedCount > 0 || !!part || (!!selectedFamily && !creator && !favorites) || searchParams.has("page");
  const current = result?.items.findIndex(item => item.id === selected) ?? -1;
  function step(offset: number) {
    const next = result?.items[current + offset];
    if (current < 0 || !next || loading) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("asset", next.id);
    // Browsing variants should still take just one Back to reach the grid.
    navigate(params, true);
  }
  function closeInspector() {
    if (selectionPushed.current) { selectionPushed.current = false; window.history.back(); }
    else { const params = new URLSearchParams(searchParams.toString()); params.delete("asset"); navigate(params, true); }
  }
  return <div className={styles.library} data-curated={!!catalog}>
    <header className={styles.heading}>
      <div>
        <p className={styles.eyebrow}><ImageIcon size={15} /> GAME ARTWORK
          {result && <span className={styles.assetTotal}>{result.libraryTotal.toLocaleString("en-US")} assets</span>}
        </p>
        <h1>Asset Explorer</h1>
      </div>
      {admin && <Link className={styles.libraryLink} href="/assets/library">Full library<span> · Admin</span></Link>}
      {!catalog && <Link className={styles.libraryLink} href="/assets">Curated catalog</Link>}
    </header>
    {catalog && <nav className={styles.catalogNav} aria-label="Artwork collections">
      <button aria-pressed={mainCatalog} onClick={() => chooseFamily("")}><Images size={17} />Main catalog</button>
      {creatorCount && <button aria-pressed={creator} onClick={() => chooseFamily("creator")}>
        <Layers3 size={17} />Creator assets <span>{creatorCount}</span>
      </button>}
      <button aria-pressed={favorites} onClick={() => chooseFamily("saved")}>
        <Heart size={16} />Favorites <span>{tools.saved.length}</span>
      </button>
    </nav>}
    <form className={styles.searchForm} onSubmit={event => {
      event.preventDefault();
      const params = new URLSearchParams();
      new FormData(event.currentTarget).forEach((value, key) => {
        if (String(value).trim()) params.set(key, String(value).trim());
      });
      setAdvanced(false);
      focusResults.current = false;
      navigate(params);
      resultsTitle.current?.focus();
    }}>
      <input type="hidden" name="family" value={selectedFamily} />
      {creator && part && <input type="hidden" name="part" value={part} />}
      {!catalog && searchParams.has("pageSize") && <input type="hidden" name="pageSize" value={searchParams.get("pageSize") ?? ""} />}
      <div className={styles.searchRow}>
        <label className={styles.searchField}>
          <Search size={18} />
          <span className={styles.srOnly}>{catalog ? "Search by champion, item or collection" : "Search artwork by name, ID or path"}</span>
          <input ref={searchInput} name="q" defaultValue={appliedQuery} maxLength={160} placeholder={creator ? "Search creator assets…" : favorites ? "Search favorites…" : "Search game artwork…"} type="search"
            autoComplete="off" enterKeyHint="search" onFocus={() => { inSearch.current = false; }}
            onCompositionStart={() => window.clearTimeout(searchTimer.current)}
            onChange={event => { if (!(event.nativeEvent as InputEvent).isComposing) liveSearch(event.target.value.trim()); }}
            onCompositionEnd={event => liveSearch(event.currentTarget.value.trim())} />
        </label>
        <button type="button" className={styles.filterToggle} aria-expanded={advanced} aria-controls="artwork-filters" onClick={() => { if (advanced) setResetKey(n => n + 1); setAdvanced(v => !v); }}>
          <SlidersHorizontal size={17} /><span>Filters{advancedCount ? ` (${advancedCount})` : ""}</span>
        </button>
      </div>
      <div id="artwork-filters" hidden={!advanced} key={resetKey + ":" + filterString.toString()}>
        <div className={styles.advancedGrid}>
          <label>Background<select name="background" defaultValue={searchParams.get("background") ?? ""}>
            <option value="">Any background</option>
            <option value="transparent">Transparent</option>
            <option value="opaque">Opaque</option>
          </select></label>
          {catalog ? <label>Format<select name="format" defaultValue={searchParams.get("format") ?? ""}>
            <option value="">All formats</option>
            <option value="PNG">PNG</option>
            <option value="JPEG">JPEG</option>
          </select></label> : <>
          <label>Kind<select name="kind" defaultValue={searchParams.get("kind") ?? ""}><option value="">All kinds</option><option value="texture">Texture</option><option value="sprite">Sprite</option><option value="loose">Loose image</option></select></label>
          <label>Evidence<select name="evidence" defaultValue={searchParams.get("evidence") ?? ""}><option value="">Any evidence</option><option value="registry">Exact registry use</option><option value="native-id">Native champion ID</option><option value="hint">Hints / unclassified only</option></select></label><label>Source<FacetSelect name="source" initialValue={searchParams.get("source") ?? ""} options={result?.sources ?? []} emptyLabel="All sources" /></label><label>Path category<FacetSelect name="category" initialValue={searchParams.get("category") ?? ""} options={result?.categories ?? []} emptyLabel="All categories" /></label></>}
          <fieldset><legend>Native width (px)</legend><div className={styles.range}>{["minWidth", "maxWidth"].map((key, i) => <label key={key}><span className={styles.srOnly}>{i ? "Maximum width" : "Minimum width"}</span><input name={key} type="number" min={i ? 1 : 0} max={32768} placeholder={i ? "Max" : "Min"} defaultValue={searchParams.get(key) ?? ""} /></label>)}</div></fieldset>
          <fieldset><legend>Native height (px)</legend><div className={styles.range}>{["minHeight", "maxHeight"].map((key, i) => <label key={key}><span className={styles.srOnly}>{i ? "Maximum height" : "Minimum height"}</span><input name={key} type="number" min={i ? 1 : 0} max={32768} placeholder={i ? "Max" : "Min"} defaultValue={searchParams.get(key) ?? ""} /></label>)}</div></fieldset></div>
        <div className={styles.filterActions}>
          <button type="button" className={styles.reset} onClick={resetSearch}>Reset all</button>
          <button className={styles.primary} type="submit">Apply filters</button>
        </div>
      </div>
    </form>
    {catalog && !filtered && !advanced && result?.page === 1 &&
      <Highlights popular={popular} catalog={catalog} browse={chooseFamily} search={q => navigate(new URLSearchParams({ q }))} />}
    {!advanced && advancedCount > 0 && <div className={styles.applied}>
      {appliedFilters.map(([key, label]) => <button key={key} type="button" onClick={() => {
        const params = new URLSearchParams(queryString);
        const draft = searchInput.current?.value.trim();
        if (draft) params.set("q", draft); else params.delete("q");
        params.delete(key);
        params.delete("page");
        navigate(params);
      }}><span className={styles.srOnly}>Remove </span>{label} · {searchParams.get(key)}<X size={14} /></button>)}
    </div>}
    {creator && <nav aria-label="Creator asset types" className={styles.parts}>
      <button aria-pressed={!part} onClick={() => chooseFamily("creator")}>All</button>
      {Object.entries(creatorParts).map(([key, label]) =>
        <button key={key} aria-pressed={part === key} onClick={() => chooseFamily("creator", key)}>{label}</button>)}
    </nav>}
    {!catalog && result?.families && <div className={styles.familyBar}><nav ref={familyRail} className={styles.families} aria-label="Browse artwork families">
      <button aria-pressed={!selectedFamily} onClick={() => chooseFamily("")}>All art</button>
      {result.families.map(family => <button key={family.id} aria-pressed={selectedFamily === family.id}
        onClick={() => chooseFamily(selectedFamily === family.id ? "" : family.id)}>{family.label}</button>)}
    </nav>
      <label className={styles.familyMenu}>
        <ChevronDown size={18} aria-hidden="true" />
        <select value={selectedFamily} aria-label="All artwork categories" onChange={event => chooseFamily(event.target.value)}>
          <option value="">All art</option>
          {result.families.map(family => <option key={family.id} value={family.id}>{family.label}</option>)}
        </select>
      </label>
    </div>}
    {tools.temporary && <p className={styles.toolStatus} role="status">Favorites are temporary on this device.</p>}
    {result?.discovery?.status === "unavailable" && <p className={styles.coverage}>Only native filenames and paths are available right now.</p>}
    <section aria-labelledby="artwork-results" aria-busy={loading}>
      <div className={styles.resultsBar}>
        <h2 id="artwork-results" tabIndex={-1} ref={resultsTitle}>
          {loading ? "Searching…" : error ? "Library unavailable" : `${result?.total.toLocaleString("en-US")} ${result?.total === 1 ? "result" : "results"}`}
          {!catalog && selectedFamily && labels[selectedFamily] && <span> · {labels[selectedFamily]}</span>}
        </h2>
        {mainCatalog && <label className={styles.categorySelect}>
          <span>{Object.hasOwn(collections, selectedFamily) ? collections[selectedFamily] : "All categories"}</span>
          <ChevronDown size={16} />
          <select aria-label="All artwork categories" value={selectedFamily} onChange={event => chooseFamily(event.target.value)}>
            <option value="">All categories</option>
            {result?.families?.filter(group => group.id !== "saved" && group.id !== "creator").map(group =>
              <option key={group.id} value={group.id}>{group.label} · {group.count}</option>)}
          </select>
        </label>}
        {canReset && <button className={styles.reset} onClick={resetSearch}>Clear all</button>}
      </div>
      <div className={styles.srOnly} role="status">{!loading && (error || `${result?.total} assets found. Page ${result?.page}.`)}</div>
      {error ? <div className={styles.empty}><ImageIcon /><h3>Artwork is unavailable</h3><p>{error}</p><button onClick={() => setRetry(n => n + 1)}>Try again</button><button onClick={() => navigate(new URLSearchParams())}>Clear search</button></div> : !loading && result?.total === 0 ? <div className={styles.empty}><Search /><h3>{selectedFamily === "saved" && !tools.saved.length ? "No favorites yet" : "No matching artwork"}</h3>
          <p>{selectedFamily === "saved" && !tools.saved.length ? "Tap the heart on an image to save it in this browser." : "Try a shorter name or clear the current filters."}</p>{favorites && !tools.saved.length ? <button className={styles.primary} onClick={() => navigate(new URLSearchParams())}>Browse catalog</button> : <button className={styles.primary} onClick={resetSearch}>Clear filters</button>}
        {appliedQuery && (advancedCount || selectedFamily) && <button onClick={() => navigate(new URLSearchParams({ q: appliedQuery }))}>{catalog ? <>Search “{appliedQuery}” in the main catalog</> : <>Keep “{appliedQuery}” and remove filters</>}</button>}</div> :
        <div className={styles.gallery} style={{ opacity: loading ? 0.5 : 1 }}>{galleryItems(result?.items ?? [], catalog).map(({ asset, card, layout, wide }) => {
          const name = asset.displayName || asset.name;
          const panel = card?.family === "story" && name.match(/^(.+) · (Panel \d+)$/);
          const category = card ? card.part ? creatorParts[card.part] : collections[card.family] : asset.format;
          return <div key={asset.id} className={styles.tile} data-shape={layout?.shape} data-mobile-wide={wide || undefined}>
            <button className={styles.card} disabled={loading} onClick={event => {
              opener.current = event.currentTarget; selectionPushed.current = true;
              const params = new URLSearchParams(searchParams.toString()); params.set("asset", asset.id); navigate(params);
            }} aria-label={`Inspect ${name}, ${asset.width} by ${asset.height}, ${card ? collections[card.family] : asset.kind}`}>
              <span className={styles.thumbnail} data-opaque={!!catalog && !asset.transparent}
                style={layout ? { aspectRatio: layout.aspectRatio } : undefined}>
                <NativeImage curated={!!catalog} fullPreview={layout?.fullPreview} id={asset.id} name={asset.name} />
              </span>
              <span className={styles.cardInfo}>
                <strong title={name}>{panel ? panel[2] : name}</strong>
                <span className={styles.caption}>
                  {panel ? panel[1] : <>{(!card || card.family !== selectedFamily || card.part) && category + " · "}{asset.width}×{asset.height}</>}
                  {/^portrait_/i.test(asset.name) ? " · Portrait" : /^GachaChasePrize_/i.test(asset.name) ? " · Prize art" : ""}
                  {asset.match?.basis === "hint" && <span> · Hint</span>}
                </span>
              </span>
            </button>
            {card && <SaveButton tools={tools} card={card} />}
          </div>;
        })}</div>}
      {result && result.total > result.pageSize && !error && <nav className={styles.pagination} aria-label="Asset pages"><button disabled={loading || result.page === 1} onClick={() => { const params = new URLSearchParams(searchParams.toString()); params.set("page", String(result.page - 1)); focusResults.current = true; navigate(params); }}><ChevronLeft size={16} /> Previous</button><span>Page {result.page} of {Math.ceil(result.total / result.pageSize)}</span><button disabled={loading || result.page * result.pageSize >= result.total} onClick={() => { const params = new URLSearchParams(searchParams.toString()); params.set("page", String(result.page + 1)); focusResults.current = true; navigate(params); }} >Next <ChevronRight size={16} /></button></nav>}
    </section>
    {result?.discovery?.status === "ready" && <details className={styles.coverage}><summary>About matches & coverage</summary><p>Each image can appear in several categories. {result.discovery.coverage?.registry} registry-linked / {result.discovery.coverage?.nativeId} assets with native champion IDs / {result.discovery.coverage?.unclassified.toLocaleString("en-US")} unclassified. <span>A hint is a suggested label based on a filename or category. Some effect icons are font glyphs with no verified PNG mapping.</span></p></details>}
    <Dialog.Root open={!!selected} onOpenChange={open => { if (!open) closeInspector(); }}><Dialog.Portal><Dialog.Overlay className={styles.overlay} /><Dialog.Content className={styles.inspector} data-curated={!!catalog}
      onKeyDown={event => {
        if (event.altKey || event.metaKey || event.ctrlKey || event.target instanceof HTMLSelectElement) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          step(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
      onCloseAutoFocus={event => { event.preventDefault(); (opener.current?.isConnected ? opener.current : searchInput.current)?.focus(); }}>
      {current >= 0 && result && result.items.length > 1 && <div className={styles.steps} role="group" aria-label="Artwork on this page">
        <button type="button" aria-label="Previous artwork" onClick={() => step(-1)} disabled={loading || current === 0}><ChevronLeft size={18} /></button>
        <span aria-live="polite">{current + 1} / {result.items.length}</span>
        <button type="button" aria-label="Next artwork" onClick={() => step(1)} disabled={loading || current === result.items.length - 1}><ChevronRight size={18} /></button>
      </div>}
      <Dialog.Close className={styles.close} aria-label="Close inspector"><X size={21} /></Dialog.Close>
      {selected && <Inspector key={selected} id={selected} step={step} fromSearch={!!catalog && !!appliedQuery && current >= 0} catalog={catalog} tools={tools} match={result?.items.find(item=>item.id===selected)?.match} />}
    </Dialog.Content></Dialog.Portal></Dialog.Root>
  </div>;
}
function Inspector({ id, match, catalog, tools, fromSearch, step }: {
  step: (offset: number) => void;
  id: string; fromSearch: boolean; match?: ArtworkCard["match"]; catalog?: ReturnType<typeof prepareCatalog>; tools: ReturnType<typeof useCatalogTools>;
}) {
  const card = catalog?.byId.get(id);
  const [remote, setAsset] = useState<ArtworkDetail | null>(null);
  const asset = card ?? remote;
  const [failure, setError] = useState("");
  const error = catalog && !card ? "This image isn’t in the curated catalog." : failure;
  const [background, setBackground] = useState(card && !card.transparent ? "dark" : "checker");
  const [zoom, setZoom] = useState("fit");
  const swipe = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (catalog) return;
    const controller = new AbortController();
    readJson<ArtworkDetail>(`/api/game-artwork/${encodeURIComponent(id)}`, controller.signal).then(setAsset).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [id, catalog]);
  return <>
    <div className={styles.inspectorHeading} aria-live="polite"><p className={styles.eyebrow}>{card ? (card.part ? "Creator assets · " + creatorParts[card.part] : collections[card.family]).toUpperCase() : asset?.kind === "loose" ? "LOOSE IMAGE" : asset?.kind.toUpperCase() || "ASSET"}</p><Dialog.Title>{match && match.basis !== "native" ? match.label : asset?.displayName || asset?.name || (error ? "Asset unavailable" : "Loading asset…")}</Dialog.Title><Dialog.Description>{asset ? <Facts asset={asset} /> : error || "Reading catalog details…"}</Dialog.Description></div>
    {asset && <>{asset.displayName && asset.displayName !== asset.name && <p className={styles.nativeName}>{asset.name}</p>}{match && <MatchInfo asset={{...asset,match}} />}{!catalog && <div className={styles.inspectorFamilies}>{asset.families?.map(f=><span key={f}>{familyLabels[f]}</span>)}</div>}<div className={styles.previewToolbar}><div role="group" aria-label="Preview background">{["checker", "light", "dark"].map(value => <button key={value} title={value === "checker" ? "Checkerboard" : value === "light" ? "Light" : "Dark"} aria-pressed={background === value} onClick={() => setBackground(value)}><span className={styles[value]} aria-hidden="true" /><span className={styles.swatchLabel}>{value === "checker" ? "Checkerboard" : value === "light" ? "Light" : "Dark"}</span></button>)}</div><label>Zoom<select value={zoom} onChange={event => setZoom(event.target.value)}><option value="fit">Fit · no upscale</option><option value="100">100% · native</option><option value="200">200%</option></select></label></div>
      <div className={`${styles.previewStage} ${styles[background]}`}
        style={zoom === "fit" ? { touchAction: "pan-y pinch-zoom" } : undefined}
        onTouchStart={event => {
          const first = event.touches[0];
          swipe.current = zoom === "fit" && event.touches.length === 1
            ? { x: first.clientX, y: first.clientY } : null;
        }}
        onTouchCancel={() => { swipe.current = null; }}
        onTouchEnd={event => {
          const start = swipe.current;
          swipe.current = null;
          if (!start || zoom !== "fit" || event.touches.length) return;
          const end = event.changedTouches[0];
          const dx = end.clientX - start.x, dy = end.clientY - start.y;
          if (Math.abs(dx) >= 48 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1);
        }}>
        <div className={zoom === "fit" ? styles.fitCanvas : styles.zoomCanvas} style={zoom !== "fit" ? { width: asset.width * Number(zoom) / 100, minHeight: asset.height * Number(zoom) / 100 } : undefined}><NativeImage fromSearch={fromSearch} curated={!!catalog} id={id} original name={asset.name} zoom={zoom === "fit" ? "fit" : "100"} /></div></div>
      {card && <CreatorTools tools={tools} card={card} />}
      {"aliases" in asset && <><div className={styles.downloadRow}><p>{formatBytes(asset.bytes)} · {asset.kind === "loose" ? "Original encoding" : "Native decoded PNG"}</p><a href={`/api/game-artwork/${id}/original?download=1`} download className={styles.primary}><ArrowDownToLine size={16} />Download original</a></div>
      <details className={styles.provenance}><summary>Discovery, source evidence & hashes <span>{asset.aliasCount} aliases</span></summary><p>Registry use links are exact byte/reference joins. Native IDs match champion IDs. Hints come from filenames and categories. {asset.aliasCount > asset.aliases.length ? `Showing the first ${asset.aliases.length} aliases.` : ""}</p>{asset.identities && asset.identities.length>0 && <div className={styles.identityEvidence}><h3>Identity & artwork-use evidence ({asset.identityCount})</h3>{asset.identities.map((identity,i)=><div key={i}><strong>{identity.label}</strong><p>{basisLabels[identity.basis]} / {identity.domain} / {identity.id}</p><p>{identity.note}</p><code>{identity.reference}</code><small>Artwork binding: {identity.source}<br />Name: {identity.labelSource || identity.source}</small></div>)}{(asset.identityCount ?? 0)>asset.identities.length && <p>Showing the first {asset.identities.length} links.</p>}</div>}{asset.hints && <p>Usage hints: {asset.hints.map(h=>`${familyLabels[h.family]} (${h.rule})`).join("; ")}</p>}<dl><dt>Asset ID</dt><dd>{asset.id}</dd><dt>RGBA pixel SHA-256</dt><dd>{asset.pixelSha256}</dd><dt>Original byte SHA-256</dt><dd>{asset.blobSha256}</dd></dl>{asset.aliases.map((alias, i) => <div className={styles.alias} key={`${alias.objectId}-${i}`}><strong>{alias.name}</strong><p>{alias.source} / {alias.sourcePath}</p><p>{alias.path}</p><small>{alias.category} · {alias.evidence}</small><dl><dt>Source SHA-256</dt><dd>{alias.sourceSha256}</dd></dl></div>)}</details></>}
    </>}
    {error && <p className={styles.inspectorError}>Close this inspector to continue browsing. A saved link may refer to an asset that is no longer available.</p>}
  </>;
}
