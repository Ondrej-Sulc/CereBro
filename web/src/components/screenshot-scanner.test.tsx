// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { ScreenshotScanner } from "./screenshot-scanner";

it("releases temporary files when scans change and leaves caller-owned previews alone", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const revoke = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = (file: File) => "blob:" + file.name;
    static revokeObjectURL = revoke;
  });
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    const file = new File(["sample"], "relic.png");
    await act(async () => root.render(<ScreenshotScanner kind="relics" source={file} />));
    expect(container.querySelector<HTMLElement>("[style]")?.style.backgroundImage).toContain("blob:relic.png");
    expect(revoke).not.toHaveBeenCalled();
    await act(async () => root.render(<ScreenshotScanner kind="masteries" source="blob:owned" />));
    expect(revoke).toHaveBeenCalledWith("blob:relic.png");
    expect(container.querySelector<HTMLElement>("[style]")?.style.backgroundImage).toContain("blob:owned");
    await act(async () => root.render(null));
    expect(revoke).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
