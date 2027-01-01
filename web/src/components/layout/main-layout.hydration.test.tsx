// @vitest-environment jsdom
import { startTransition, type ReactNode } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { MainLayout } from "./main-layout";

vi.mock("@/auth", () => ({ auth: async () => null }));
vi.mock("@/lib/auth-helpers", () => ({ getUserPlayerWithAlliance: async () => null }));
vi.mock("@/components/UserButton", () => ({ UserButton: () => null }));
vi.mock("@/components/PostHogIdentity", () => ({ PostHogIdentity: () => null }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/effect-guides",
  useRouter: () => ({ push: vi.fn() }),
}));

it("keeps the server-rendered guide library when the route resolves during hydration", async () => {
  vi.stubGlobal("matchMedia", () => new EventTarget());
  const container = document.createElement("div");
  document.body.append(container);
  let root: Root | undefined;
  try {
    const mounted = vi.fn();
    const library = <section ref={mounted}><h1>Effect guides</h1></section>;
    const layout = (children: ReactNode) => MainLayout({ children });
    container.innerHTML = renderToString(await layout(library));
    const original = container.querySelector("main > section");
    expect(original).not.toBeNull();

    // The router can supply a still-unread promise for content already in the HTML.
    const client = await layout(Promise.resolve(library));
    const recoveries: unknown[] = [];
    startTransition(() => {
      root = hydrateRoot(container, client, { onRecoverableError: error => recoveries.push(error) });
    });
    await vi.waitFor(() => expect(mounted).toHaveBeenCalled());
    expect(recoveries).toEqual([]);
    expect(container.querySelector("main > section")).toBe(original);
  } finally {
    root?.unmount();
    container.remove();
    vi.unstubAllGlobals();
  }
});
