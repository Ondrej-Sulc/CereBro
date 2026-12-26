import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { FundingBar } from "./FundingBar";

function render(coveredMinor: number, previewMinor?: number, targetMinor = 10000) {
  return renderToStaticMarkup(
    <FundingBar coveredMinor={coveredMinor} targetMinor={targetMinor} previewMinor={previewMinor} />,
  );
}

it("hides the bar when no monthly goal is configured", () => {
  expect(render(0, 0, 0)).toBe("");
});

it.each([0, undefined])("shows only confirmed funding for preview %s", preview => {
  const html = render(9999, preview);
  expect(html).toContain('aria-valuetext="€99.99 of €100 (99%)"');
  expect(html).toContain("€0.01 left this month");
  expect(html).not.toContain("repeating-linear-gradient");
});

it("keeps a selection that would meet the goal separate from actual funding", () => {
  const html = render(7500, 2500);
  expect(html).toContain('aria-valuenow="75"');
  expect(html).toContain("width:75%");
  expect(html).toContain("width:25%");
  expect(html).toContain("With your €25, coverage would reach 100%");
  expect(html).toContain("€25 left this month");
});

it("shows a full bar at the exact goal", () => {
  const html = render(10000);
  expect(html).toContain("width:100%");
  expect(html).toContain("Monthly costs covered");
});

it("retains the full preview and the actual goal count on one track", () => {
  const html = render(25000, 15000);
  expect(html).toContain('aria-valuenow="100"');
  expect(html).toContain('aria-valuetext="€250 of €100 (250%)"');
  expect(html).toContain("Monthly goal reached 2 times");
  expect(html).toContain("With your €150, coverage would reach 400%");
  expect(html).toContain("width:62.5%");
  expect(html).toContain("width:37.5%");
  expect(html).toContain("left:25%");
});
