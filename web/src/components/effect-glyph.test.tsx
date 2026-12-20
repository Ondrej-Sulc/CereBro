// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { effectIconSymbols } from "@/lib/effect-icons";
import { EffectIconProvider } from "./effect-icon-provider";
import { EffectGlyph } from "./effect-glyph";
import styles from "./effect-glyph.module.css";

function render(props: Parameters<typeof EffectGlyph>[0]) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<EffectGlyph {...props} />);
  return host.firstElementChild as HTMLElement;
}

describe("EffectGlyph", () => {
  it("supports saved artwork, automatic previews and explicit replacements in the same list", () => {
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
      <EffectIconProvider overrides={{ Poison: { symbol: "arc-reactor", modifier: "up" } }}>
        <EffectGlyph name="Poison" />
        <EffectGlyph name="Poison" override={null} />
        <EffectGlyph name="Poison" override={{ symbol: "web", modifier: "duration" }} />
      </EffectIconProvider>,
    );
    const glyphs = Array.from(host.querySelectorAll<HTMLElement>("[data-effect-icon]"));
    expect(glyphs.map(g => g.dataset.effectIcon)).toEqual(["override", "alias", "override"]);
    expect(glyphs.map(g => g.dataset.modifier)).toEqual(["up", undefined, "duration"]);
    expect(glyphs[2].querySelector(".lucide-clock")).toBeTruthy();
  });

  it("offers a distinct rendered symbol for every picker option", () => {
    const marks = effectIconSymbols.map(symbol => {
      const svg = render({ name: "Preview", override: { symbol } }).querySelector("svg");
      expect(svg?.classList.contains("lucide"), symbol).toBe(true);
      expect(svg?.childElementCount, symbol).toBeGreaterThan(0);
      return svg?.innerHTML;
    });
    expect(effectIconSymbols).not.toContain("generic");
    expect(new Set(marks).size).toBe(effectIconSymbols.length);
  });

  it("uses the supplied diameter and hue for artwork and symbols, keeping categories plain", () => {
    const props = { variant: "badge", name: "Bleed", size: 36, color: "#cc3344" } as const;
    const native = render(props);
    const symbol = render({ ...props, override: { symbol: "fist" }, kind: "resistance" });
    for (const badge of [native, symbol]) {
      expect(badge.dataset.variant).toBe("badge");
      expect(badge.style.width).toBe("36px");
      expect(badge.style.height).toBe("36px");
      expect(badge.style.color).toBe("rgb(204, 51, 68)");
      expect(badge.getAttribute("aria-hidden")).toBe("true");
    }
    expect(native.querySelector("img")?.getAttribute("src")).toBe("/api/game-icons/glossary-icons/bleed.svg");
    expect(symbol.querySelector(".lucide-hand-fist")).toBeTruthy();
    expect(symbol.dataset.modifier).toBe("resistance");
    expect(render({ ...props, name: "Death Counters", kind: "category" }).dataset.variant).toBeUndefined();
  });

  it.each([24, 60])("uses Bleed artwork and hue for the %ipx reduction badge", size => {
    const props = { variant: "badge", name: "Bleed Duration Reduction", size } as const;
    const glyph = render({ ...props, color: "#b8c5d6" });
    expect(glyph.style.width).toBe(`${size}px`);
    expect(glyph.style.color).toBe("rgb(247, 24, 23)");
    expect(glyph.querySelector("img")?.getAttribute("src")).toBe("/api/game-icons/glossary-icons/bleed.svg");
    expect(glyph.querySelector(".lucide-arrow-down")).toBeTruthy();
  });

  it("only falls back to the family hue for badges without a game color", () => {
    const props = { variant: "badge", name: "Bleed Duration Reduction" } as const;
    expect(render(props).style.color).toBe("rgb(247, 24, 23)");
    expect(render({ ...props, color: "#cc3344" }).style.color).toBe("rgb(204, 51, 68)");
    expect(render({ ...props, variant: "plain" }).style.color).toBe("");
    expect(render({ ...props, name: "Unlisted" }).style.color).toBe("rgb(184, 197, 214)");
  });

  it("falls back to the mechanic on image failure and loads changed artwork", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const host = document.createElement("div");
    const root = createRoot(host);
    const props = { variant: "badge", name: "Webbing", kind: "immunity" } as const;
    try {
      await act(async () => root.render(<EffectGlyph {...props} iconUrl="/broken.svg" />));
      await act(async () => { host.querySelector("img")!.dispatchEvent(new Event("error")); });
      expect(host.querySelector("img")).toBeNull();
      expect(host.querySelector('[data-modifier="immunity"] .lucide-webhook')).toBeTruthy();
      await act(async () => root.render(<EffectGlyph {...props} iconUrl="/replacement.svg" />));
      expect(new URL(host.querySelector("img")!.src).pathname).toBe("/replacement.svg");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });

  it("renders a decorative, tinted mask through the game icon relay", () => {
    const iconUrl = "https://storage.googleapis.com/champion-images/mcoc/game-effect-icons/bleed.svg";
    const glyph = render({ name: "Bleed", iconUrl, size: 54, color: "red", className: "custom" });
    expect(glyph.getAttribute("aria-hidden")).toBe("true");
    expect(glyph.classList.contains("custom")).toBe(true);
    expect(glyph.style.width).toBe("54px");
    expect(glyph.style.color).toBe("red");
    expect(glyph.querySelector("span")?.style.mask).toContain('url("/api/game-icons/game-effect-icons/bleed.svg")');
  });

  it("keeps the Gain Power mask sized when the glossary uses a block wrapper", () => {
    const glyph = render({ name: "Gain Power", size: 27 });
    glyph.style.display = "block";
    const artwork = glyph.querySelector("span")!;
    expect(artwork.style.mask).toContain('url("/api/game-icons/glossary-icons/power_gain.svg")');
    expect(getComputedStyle(artwork).display).toBe("block");
  });

  it("draws distinct shapes over the same base for immunity and resistance", () => {
    const immunity = render({ name: "Bleed", kind: "immunity" });
    const resistance = render({ name: "Bleed", kind: "resistance" });
    const mask = immunity.querySelector("span")?.style.mask;
    expect(mask).toBeTruthy();
    expect(mask).toBe(resistance.querySelector("span")?.style.mask);
    expect(immunity.querySelector("svg path")?.getAttribute("fill")).toBe("currentColor");
    expect(resistance.querySelector("svg path")?.getAttribute("fill")).toBe("none");
    expect(resistance.querySelectorAll("svg path")).toHaveLength(2);
  });

  it("keeps all changes in a separate medallion and distinguishes them without color", () => {
    const changes = ["Increased Ability Accuracy", "Power Gain Reduction", "Cannot be Evaded", "Remove Stun", "Poison Duration"];
    const glyphs = changes.map(name => render({ name }));
    expect(glyphs.map(glyph => glyph.dataset.modifier)).toEqual(["up", "down", "slash", "remove", "duration"]);
    const marks = glyphs.map(glyph => glyph.querySelector(`.${styles.base} + svg.${styles.badge}`)?.innerHTML);
    expect(marks.every(Boolean)).toBe(true);
    expect(new Set(marks).size).toBe(changes.length);
  });

  it("always displays a symbol for an unrecognized effect", () => {
    const glyph = render({ name: "Unlisted" });
    expect(glyph.style.width).toBe("18px");
    expect(glyph.querySelector("svg")).toBeTruthy();
  });
});
