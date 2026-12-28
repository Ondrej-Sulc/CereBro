import sharp from "sharp";
import { afterEach, expect, it, vi } from "vitest";
import { processAndUploadImages } from "../commands/admin/champion/addChampion";
import { extractPrestigeFromImage } from "../commands/prestige/ocr";
import { processRosterScreenshot } from "../commands/roster/ocr/process";

const mocks = vi.hoisted(() => {
  const save = vi.fn();
  const annotate = vi.fn(async () => [{ responses: [] }]);
  return {
    loadStorage: vi.fn(),
    loadVision: vi.fn(),
    Storage: vi.fn(function Storage() {
      return { bucket: () => ({ file: () => ({ save }) }) };
    }),
    ImageAnnotatorClient: vi.fn(function ImageAnnotatorClient() {
      return { batchAnnotateImages: annotate };
    }),
    save,
    annotate,
  };
});

vi.mock("@google-cloud/storage", () => {
  mocks.loadStorage();
  return { Storage: mocks.Storage };
});
vi.mock("@google-cloud/vision", () => {
  mocks.loadVision();
  return { v1: { ImageAnnotatorClient: mocks.ImageAnnotatorClient } };
});
vi.mock("../config", () => ({
  config: { GOOGLE_CREDENTIALS: {}, GCS_BUCKET_NAME: "images" },
}));
vi.mock("../utils/emojiHelper", () => ({
  downloadImage: async () => Buffer.from("hero"),
}));
vi.mock("../services/prismaService.js", () => ({ prisma: {} }));

afterEach(() => {
  vi.unstubAllEnvs();
});

it("loads Storage only for images and retries a failed constructor", async () => {
  await expect(processAndUploadImages("Test", null, null, null)).resolves.toEqual({});
  expect(mocks.loadStorage).not.toHaveBeenCalled();

  const upload = () => processAndUploadImages("Test", null, null, "hero.png");
  mocks.Storage.mockImplementationOnce(function () {
    throw new Error("unavailable");
  });
  await expect(upload()).rejects.toThrow("unavailable");
  const result = await Promise.all([upload(), upload()]);
  expect(result[0].hero).toBe("https://storage.googleapis.com/images/hero/test.png");
  expect(mocks.Storage).toHaveBeenCalledTimes(2);
  expect(mocks.save).toHaveBeenCalledTimes(2);
});

it("loads Vision only for OCR and shares one client after credentials recover", async () => {
  expect(mocks.loadVision).not.toHaveBeenCalled();
  const scan = () => processRosterScreenshot(Buffer.from("image"), 7, 1);
  vi.stubEnv("GOOGLE_CREDENTIALS_JSON", "");
  await expect(scan()).rejects.toThrow(/not configured/);
  expect(mocks.ImageAnnotatorClient).not.toHaveBeenCalled();

  const credentials = {
    client_email: "test@example.test",
    project_id: "test",
    private_key: "test",
  };
  vi.stubEnv(
    "GOOGLE_CREDENTIALS_JSON",
    Buffer.from(JSON.stringify(credentials)).toString("base64")
  );
  await Promise.all([
    expect(scan()).rejects.toThrow(/Could not detect any text/),
    expect(scan()).rejects.toThrow(/Could not detect any text/),
  ]);

  const image = await sharp({
    create: { width: 100, height: 100, channels: 3, background: "black" },
  }).png().toBuffer();
  await expect(extractPrestigeFromImage(image)).resolves.toMatchObject({ success: false });
  expect(mocks.annotate).toHaveBeenCalledTimes(4); // Two roster scans, crop and full image.
  expect(mocks.ImageAnnotatorClient).toHaveBeenCalledOnce();
});
