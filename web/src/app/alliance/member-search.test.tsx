// @vitest-environment jsdom

import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AllianceMemberSearch } from "./member-search";

const members = ["Alana", "Alex", "Alfred"].map((name, index) => ({
    id: "member-" + index, name, group: "Battlegroup 1", color: "#a5b4fc",
}));
const select = vi.fn();
const change = vi.fn();
let host: HTMLDivElement;
let root: Root;

function Search({ suggestions }: { suggestions: typeof members }) {
    const inputRef = useRef<HTMLInputElement>(null);
    return <AllianceMemberSearch value="al" suggestions={suggestions} inputRef={inputRef} onSelect={select} onChange={change} />;
}

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    select.mockClear();
    change.mockClear();
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
});

afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
});

const input = () => host.querySelector<HTMLInputElement>('[role="combobox"]')!;
const render = (suggestions = members) => act(async () => root.render(<Search suggestions={suggestions} />));
const press = (key: string) => act(async () => {
    input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
});

it("keeps the text filter when Enter is pressed without a highlighted result", async () => {
    await render();
    await act(async () => input().focus());
    expect(input().getAttribute("aria-expanded")).toBe("true");
    await press("Enter");
    expect(input().getAttribute("aria-expanded")).toBe("false");
    expect(select).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
    expect(input().value).toBe("al");
});

it("keeps the highlighted person when the suggestions reorder", async () => {
    await render();
    await press("ArrowDown");
    await press("ArrowDown");
    const activeId = input().getAttribute("aria-activedescendant");
    await render([members[2], members[0], members[1]]);
    expect(input().getAttribute("aria-activedescendant")).toBe(activeId);
    await press("Enter");
    expect(select).toHaveBeenCalledOnce();
    expect(select).toHaveBeenCalledWith(members[1]);
});

it("clears the highlight when the member disappears, even if they reappear", async () => {
    await render();
    await press("ArrowDown");
    await render(members.slice(1));
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
    await render();
    expect(input().hasAttribute("aria-activedescendant")).toBe(false);
    await press("Enter");
    expect(select).not.toHaveBeenCalled();
});
