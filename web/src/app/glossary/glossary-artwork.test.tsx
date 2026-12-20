import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { EffectIconProvider } from "@/components/effect-icon-provider";
import { GlossaryArtwork } from "./glossary-artwork";

const iconUrl = "https://storage.googleapis.com/champion-images/mcoc/glossary-icons/bleed.svg";

it("renders an override ahead of full-color artwork in cards and search results", () => {
  for (const size of [27, 28, 54]) {
    const artwork = <GlossaryArtwork name="Bleed" categories={[]} size={size} iconUrl={iconUrl} />;
    expect(renderToStaticMarkup(artwork)).toContain(iconUrl);
    const html = renderToStaticMarkup(
      <EffectIconProvider overrides={{ Bleed: { symbol: "attack", modifier: "up" } }}>
        {artwork}
      </EffectIconProvider>,
    );
    expect(html).toContain('data-effect-icon="override"');
    expect(html).toContain('data-modifier="up"');
    expect(html).not.toContain(iconUrl);
  }
});

it("does not mistake inherited properties for an override", () => {
  const html = renderToStaticMarkup(<GlossaryArtwork name="constructor" categories={[]} size={28} iconUrl={iconUrl} />);
  expect(html).toContain(iconUrl);
});
