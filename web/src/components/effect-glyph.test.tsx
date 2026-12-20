// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EffectGlyph } from "./effect-glyph";

function render(props: Parameters<typeof EffectGlyph>[0]) {
  const host = document.createElement("div");
  host.innerHTML = renderToStaticMarkup(<EffectGlyph {...props} />);
  return host.firstElementChild as HTMLElement;
}

describe("EffectGlyph", () => {
  it("renders a decorative, tinted mask through the game icon relay", () => {
    const iconUrl = "https://storage.googleapis.com/champion-images/mcoc/game-effect-icons/bleed.svg";
    const glyph = render({ name: "Bleed", iconUrl, size: 54, color: "red", className: "custom" });
    expect(glyph.getAttribute("aria-hidden")).toBe("true");
    expect(glyph.classList.contains("custom")).toBe(true);
    expect(glyph.style.width).toBe("54px");
    expect(glyph.style.color).toBe("red");
    expect(glyph.querySelector("span")?.style.mask).toContain('url("/api/game-icons/game-effect-icons/bleed.svg")');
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

  it("distinguishes all four changes to a base effect even without color", () => {
    const changes = ["Increased Ability Accuracy", "Power Gain Reduction", "Cannot be Evaded", "Remove Stun"];
    const glyphs = changes.map(name => render({ name }));
    expect(glyphs.map(glyph => glyph.dataset.modifier)).toEqual(["up", "down", "slash", "remove"]);
    const marks = glyphs.map(glyph => glyph.querySelector("svg")?.innerHTML);
    expect(marks.every(Boolean)).toBe(true);
    expect(new Set(marks).size).toBe(4);
  });

  it("always displays a symbol for an unrecognized effect", () => {
    const glyph = render({ name: "Unlisted" });
    expect(glyph.style.width).toBe("18px");
    expect(glyph.querySelector("svg")).toBeTruthy();
  });
});
