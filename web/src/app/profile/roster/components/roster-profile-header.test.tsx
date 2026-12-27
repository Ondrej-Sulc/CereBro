import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { RosterProfileHeader } from "./roster-profile-header";

type Props = ComponentProps<typeof RosterProfileHeader>;
const player = { id: "p1", ingameName: "Solomon", alliance: { id: "a1", name: "Night Guardians" } } as Props["player"];

function header(personal: boolean, showUpload = personal) {
    return renderToStaticMarkup(
        <RosterProfileHeader player={player} profiles={[player, { ...player, id: "p2" }]}
            personal={personal} showUpload={showUpload} onProfileSwitch={vi.fn()} onShare={vi.fn()}
            top30={34196} owned={382} sevenStar={212} />
    );
}

it("links directly to the active profile's mastery editor from My Roster", () => {
    const markup = header(true);
    expect(markup.match(/href="\/profile\/masteries"/g)).toHaveLength(1);
    expect(markup).toContain("Masteries");
    expect(markup).toContain('href="/profile/update"');
    expect(markup).toContain('href="/profile"');
    expect(markup).toContain("Share roster");
});

it.each([true, false])("keeps the personal editor off other player rosters (upload %s)", (showUpload) => {
    const markup = header(false, showUpload);
    expect(markup).not.toContain("/profile/masteries");
    expect(markup).toContain('href="/player/p1"');
});
