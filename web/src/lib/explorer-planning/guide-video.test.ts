import { describe, expect, it } from "vitest";
import { parseTimestamps } from "../parseTimestamps";
import { getYoutubeEmbedUrl } from "../youtube";
import { guideVideoUrl, guideVideos } from "./guide-video";

const id = "Ab_-3456789";
const otherId = "ZYX98765432";
const link = "https://www.youtube.com/watch?v=" + id;
const short = "https://youtu.be/" + id;

describe("guide video URLs", () => {
  it.each([
    short, short + "/", link, "  " + link + "  ",
    "http://www.youtube.com/watch?list=old&v=" + id,
    "https://m.youtube.com/shorts/" + id,
    "https://music.youtube.com/watch?v=" + id,
    "https://www.youtube-nocookie.com/embed/" + id,
    "https://youtube.com/live/" + id,
    "https://youtube.com/v/" + id,
  ])("returns a clean HTTPS watch link for %s", value => {
    expect(guideVideoUrl(value)).toBe(link);
  });

  it("round-trips the Classic chapter editor output including separate offsets on one recording", () => {
    const chapters = parseTimestamps("00:00 Intro\n01:35 First fight\n1:02:03 Last fight", short)!;
    const videos = guideVideos(chapters.map(c => c.videoUrl));
    expect(videos).toEqual([{ url: link }, { url: link + "&t=95s" }, { url: link + "&t=3723s" }]);
    expect(getYoutubeEmbedUrl(videos[2].url)).toBe("https://www.youtube.com/embed/" + id + "?autoplay=1&start=3723");
  });

  it.each([
    ["?t=95", 95], ["?t=95s", 95], ["?start=95", 95], ["?t=1m35s", 95],
    ["?t=90m", 5400], ["?t=1h", 3600], ["?t=1h2m3s", 3723], ["?t=1h3s", 3603],
    ["?start=01%3A35", 95], ["?start=1:02:03", 3723], ["?start=95#comments", 95],
    ["#t=95s", 95], ["#?start=95", 95], ["#95", 95], ["#1m35s", 95],
    ["#t=1h02m03s&feature=shared", 3723], ["?t=95#start=1m35s", 95],
    ["?t=95#1m35s", 95], ["?start=1m35s#95", 95], ["?t=95#1:35", 95],
    ["?t=95#comments&si=tracking", 95], ["#1m40s&si=tracking", 100],
    ["?t=99h59m59s", 359999],
  ] as const)("retains validated chapter %s", (suffix, seconds) => {
    const expected = link + "&t=" + seconds + "s";
    expect(guideVideoUrl(short + suffix)).toBe(expected);
    expect(guideVideoUrl(expected)).toBe(expected);
  });

  it.each([
    "?t=0s", "?start=-1", "?t=1.2", "?start=1e2", "?t=1:60", "?t=2m60s", "?t=100h",
    "?t=360000", "?t=123456789012345678", "?t=10sBAD", "?t=10&t=20", "?t=95#start=45",
    "?t=95#1m40s", "?start=95#100", "?t=95#1:40", "?t=95#0", "#1m40s&start=95",
    "?t=%0A90s", "#comments", "#t=1m5m", "?t=",
  ])("keeps the safe untimed video for an unusable or zero offset %s", suffix => {
    expect(guideVideoUrl(short + suffix)).toBe(link);
  });

  it("never relays tracking, identities, share tokens, or arbitrary query and fragment fields", () => {
    const value = link + "&player=123456789012345678&si=sharedSecret&list=private&start=51#auth=token";
    expect(guideVideoUrl(value)).toBe(link + "&t=51s");
    expect(guideVideoUrl(short + "?t=95#123456789012345678")).toBe(link + "&t=95s");
    expect(guideVideoUrl(short + "?t=95#1m40s&si=sharedSecret")).toBe(link);
    expect(guideVideoUrl(short + "?t=95s%26token%3DsharedSecret")).toBe(link);
  });

  it.each([
    null, undefined, "", "   ", "not a URL", "javascript:alert(1)", "//youtu.be/" + id,
    "ftp://youtu.be/" + id, "https://youtu.be.evil.test/" + id, "https://notyoutube.com/watch?v=" + id,
    "https://youtube.com.evil.test/watch?v=" + id, "https://evil.test/?v=" + id,
    "https://youtu.be@evil.test/" + id, "https://person:token@youtu.be/" + id,
    "https://youtu.be:8080/" + id, "https://youtu.be/../" + id, "https://youtu.be\\x/" + id,
    "https://youtu.be/short", "https://youtube.com/watch", short + "/more", short + "0",
    link + "&v=" + otherId, link + "%0A", "https://youtube.com/redirect?q=" + short,
  ])("rejects malformed or untrusted video addresses %#", value => {
    expect(guideVideoUrl(value)).toBeNull();
  });

  it("deduplicates in supplied order by video and chapter, independent of host or tracking", () => {
    const other = "https://www.youtube.com/watch?v=" + otherId;
    expect(guideVideos([
      null, short + "?t=1m35s", link, other + "&start=95", undefined, "bad",
      link + "&t=95", short + "#t=96", link + "&t=0s", short + "?si=tracking&t=96s",
    ])).toEqual([
      { url: link + "&t=95s" }, { url: link }, { url: other + "&t=95s" }, { url: link + "&t=96s" },
    ]);
  });
});
