import { expect, it } from "vitest";
import { formatFightTime, parseFightTime, warVideoHref } from "./war-video-time";
import { getYoutubeEmbedUrl, youtubePreviewId, recordingKey } from "./youtube";

it("handles an omitted start, explicit zero, and hour-long recordings", () => {
  expect(parseFightTime(" ")).toBeNull();
  expect(parseFightTime("0:00")).toBe(0);
  expect(parseFightTime("67:20")).toBe(4040);
  expect(parseFightTime("1:07:20")).toBe(4040);
  expect(formatFightTime(4040)).toBe("1:07:20");
  for (const time of ["1", "-1:03", "0:60", "1:60:00", "100:00:00", "6000:00", "1:10.1"]) {
    expect(parseFightTime(time)).toBeNaN();
  }
  expect(warVideoHref("v", "a b")).toBe("/war-videos/v?fight=a%20b");
});

it("recognizes the same video across YouTube formats but never previews other hosts", () => {
  for (const link of ["youtu.be/123456789ab?t=4", "www.youtube.com/watch?list=list&v=123456789ab", "m.youtube.com/shorts/123456789ab", "youtube-nocookie.com/embed/123456789ab"]) {
    expect(recordingKey("https://" + link)).toBe("youtube:123456789ab");
  }
  for (const link of ["https://youtube.com.example.org/watch?v=123456789ab", "ftp://youtu.be/123456789ab", "https://youtu.be/short"]) {
    expect(youtubePreviewId(link)).toBeNull();
  }
  const url = "https://youtu.be/123456789ab?t=1m4s";
  expect(getYoutubeEmbedUrl(url)).toContain("&start=64");
  expect(getYoutubeEmbedUrl(url, 0)).toContain("&start=0");
  expect(getYoutubeEmbedUrl(url, 100)).toContain("&start=100");
});
