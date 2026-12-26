/* eslint-disable @next/next/no-img-element -- Native thumbnails are served through the reviewed catalog. */
import { useMemo, useState, useSyncExternalStore } from "react";
import { ArrowDownToLine, ArrowUpRight, Check, Copy, Heart } from "lucide-react";
import { collections, type prepareCatalog } from "@/lib/game-artwork/curated";
import type { ArtworkCard } from "@/lib/game-artwork/contract";
import styles from "./artwork.module.css";

type Catalog = ReturnType<typeof prepareCatalog>;
type Card = ArtworkCard & { family?: string };
const storageKey = "cerebro:artwork:v1";
const changed = "cerebro:artwork-changed";
const empty: string[] = [];

function subscribe(notify: () => void) {
  function onStorage(e: StorageEvent) { if (e.key === storageKey || !e.key) notify(); }
  window.addEventListener("storage", onStorage);
  window.addEventListener(changed, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changed, notify);
  };
}

function snapshot() {
  try { return localStorage.getItem(storageKey) ?? ""; }
  catch { return null; }
}

function preferences(raw: string | null | undefined) {
  if (!raw) return empty;
  try {
    const value = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : empty;
  } catch { return empty; }
}

export function useCatalogTools(catalog: Catalog, admin = false) {
  const raw = useSyncExternalStore(subscribe, snapshot, () => undefined);
  const [session, setSession] = useState<typeof empty>();
  const prefs = useMemo(() => session ?? preferences(raw), [session, raw]);
  const temporary = raw === null || !!session;
  const ready = raw !== undefined;
  function update(next: typeof empty) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setSession(undefined);
      window.dispatchEvent(new Event(changed));
    } catch { setSession(next); }
  }
  const saved = useMemo(() => prefs.filter(id => catalog.byId.has(id) || (admin && /^[a-f0-9]{64}$/.test(id))), [prefs, catalog, admin]);
  function toggle(id: string) {
    update(prefs.includes(id) ? prefs.filter(x => x !== id) : [id, ...prefs]);
  }
  return { saved, toggle, temporary, ready };
}

type Tools = ReturnType<typeof useCatalogTools>;

const features = [
  { family: "renders", names: ["Venom", "Doctor Doom", "Spider-Man (Miles Morales)"] },
  { family: "crystals", names: ["Mythic Nexus Crystal", "Grandmaster Nexus Crystal", "Gold and ISO-8 Crystal"] },
  { family: "portraits", names: ["Storm", "Hulk", "Black Cat"] },
  { family: "backgrounds", names: ["Asgard"] },
  { family: "relics", names: ["Venom · Relic", "Hulk · Relic", "Thor · Relic"] },
  { family: "story", names: ["Act 9 Chapter 4 · Panel 2"] },
];

export function Highlights({ catalog, browse, search, popular }: {
  catalog: Catalog; popular: string[]; browse: (family: string) => void; search: (term: string) => void;
}) {
  const suggestions = popular.length ? popular : ["Doctor Doom", "Spider-Man", "Wallpaper", "Nexus", "ISO-8"];
  const cards = [...catalog.byId.values()];
  return <>
    <div className={styles.shortcuts}>
      <span>{popular.length ? "Popular from search" : "Try searching"}</span>
      {suggestions.map(term => <button key={term} onClick={() => search(term)}>{term}</button>)}
    </div>
    <section className={styles.features} aria-label="Featured collections">
      {features.map(({ family, names }) => {
        const group = cards.filter(item => item.family === family);
        if (!group.length) return null;
        return <button key={family} onClick={() => browse(family)} data-family={family}>
          <span>{collections[family]} <ArrowUpRight size={15} aria-hidden="true" /><small>{group.length} images</small></span>
          <span aria-hidden="true">{names.map(name => {
            const item = group.find(x => x.name === name);
            return item && <img alt="" key={name} src={`/api/asset-catalog/${item.id}/preview`} />;
          })}</span>
        </button>;
      })}
    </section>
  </>;
}

export function SaveButton({ card, tools }: { card: Card; tools: Tools }) {
  const saved = tools.saved.includes(card.id);
  return <button type="button" className={styles.save} aria-pressed={saved}
    aria-label={`Favorite ${card.displayName || card.name} · ${card.family ? collections[card.family] : card.kind}`} onClick={() => tools.toggle(card.id)}>
    <Heart size={17} fill={saved ? "currentColor" : "none"} />
  </button>;
}

async function resizedPng(url: string, width: number, height: number) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Missing canvas");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(), "image/png"));
}

export function CreatorTools({ card, tools }: { card: Card; tools: Tools }) {
  const [size, setSize] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const longest = Math.max(card.width, card.height);
  const sizes = [0, ...[2048, 1024, 512, 256, 128, 64].filter(n => n < longest)];
  const dimensions = (n: number) => [card.width, card.height].map(v => Math.max(1, Math.round(v * (n || longest) / longest)));
  const [width, height] = dimensions(size);
  const original = `/api/${card.family ? "asset-catalog" : "game-artwork"}/${card.id}/original`;
  async function exportImage(copy: boolean) {
    setBusy(true);
    setStatus("");
    try {
      if (copy && (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")) {
        setStatus("Image copying isn’t supported here. Download the image instead.");
        return;
      }
      const blob = size > 0 || card.format === "JPEG" ? resizedPng(original, width, height) : fetch(original).then(response => {
        if (!response.ok || response.headers.get("content-type") !== "image/png") throw new Error();
        return response.blob();
      });
      if (copy) {
        // Start the write within the user gesture, including in Safari.
        // Some browsers reject writes before the image has finished decoding.
        void blob.catch(() => {});
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        setStatus("Image copied");
      } else {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(await blob);
        link.download = `${card.name.replace(/[^a-z0-9]+/gi, "-").replace(/-$/, "")}-${card.family ?? card.kind}-${width}x${height}.png`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }
    } catch {
      setStatus(copy ? "Couldn’t copy the image. Try downloading it." : "Couldn’t resize the image. Try the original.");
    } finally { setBusy(false); }
  }
  return <>
    <div className={styles.exports}>
      <SaveButton tools={tools} card={card} />
      <select aria-label="Image size" disabled={busy} value={size} onChange={event => { setSize(Number(event.target.value)); setStatus(""); }}>
        {sizes.map(n => <option key={n} value={n}>{!n && "Original · "}{dimensions(n).join(" × ")}</option>)}
      </select>
      <button disabled={busy} onClick={() => exportImage(true)}>{status === "Image copied" ? <Check size={16}/> : <Copy size={16}/>} Copy image</button>
      {size ? <button className={styles.primary} disabled={busy} onClick={() => exportImage(false)}><ArrowDownToLine size={16}/>Download PNG</button>
        : <a className={styles.primary} href={original + "?download=1"} download><ArrowDownToLine size={16}/>Download {card.format}</a>}
    </div>
    <p role="status" className={styles.toolStatus}>{status || (tools.temporary ? "Favorites are temporary on this device." : "Favorites are saved in this browser.")}</p>
  </>;
}
