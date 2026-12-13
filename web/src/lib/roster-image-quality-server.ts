import sharp from "sharp";
import {
  ROSTER_IMAGE_FORMAT, ROSTER_IMAGE_MAX_PIXELS, ROSTER_IMAGE_UNREADABLE,
  rosterImageContrastIssue, rosterImageSizeIssue,
} from "./roster-image-quality";

// Check the actual bytes, even if a browser has already validated the preview.
export async function inspectRosterScreenshot(buffer: Buffer) {
  try {
    const image = sharp(buffer, { limitInputPixels: ROSTER_IMAGE_MAX_PIXELS });
    const meta = await image.metadata();
    if (!["png", "jpeg", "webp"].includes(meta.format ?? "") || (meta.pages ?? 1) > 1) return ROSTER_IMAGE_FORMAT;
    const issue = rosterImageSizeIssue(meta.width, meta.height);
    if (issue) return issue;
    const sample = await image.resize(64, 36, { fit: "fill" }).flatten().greyscale().raw().toBuffer();
    return rosterImageContrastIssue(sample, 1);
  } catch {
    return ROSTER_IMAGE_UNREADABLE;
  }
}
