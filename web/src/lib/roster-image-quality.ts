// Conservative rejection thresholds. A dark game screen is normal, but a
// nearly uniform frame cannot contain a readable grid.
export const ROSTER_IMAGE_MAX_PIXELS = 24_000_000;
export const ROSTER_IMAGE_FORMAT = "Use an original PNG, JPG or WebP screenshot.";
export const ROSTER_IMAGE_UNREADABLE = "This image could not be read. Take a new screenshot or export it as PNG.";

export function rosterImageSizeIssue(width: number, height: number) {
  if (width * height > ROSTER_IMAGE_MAX_PIXELS) return "Use a single screenshot under 24 megapixels.";
  if (width < 500 || height < 250) return "Image is too small. Select a full-resolution screenshot at least 500 × 250 pixels.";
  return null;
}

export function rosterImageContrastIssue(pixels: Uint8Array | Uint8ClampedArray, channels: number) {
  let min = 255, max = 0;
  for (let i = 0; i < pixels.length; i += channels) {
    const level = channels === 1 ? pixels[i] : (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
    min = Math.min(min, level);
    max = Math.max(max, level);
    if (max - min >= 15) return null;
  }
  return "The image looks blank or has very little contrast. Wait for the champion grid to load and retake the screenshot.";
}
