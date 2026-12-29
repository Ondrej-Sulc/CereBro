import fs from "node:fs";
import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { parseFormData, InvalidUploadForm } from "./parseFormData";
import { validateUploadToken } from "./api/submission-helpers";
import type { PrismaClient } from "@prisma/client";

const logs = vi.hoisted(() => vi.fn());
vi.mock("@/lib/logger", () => ({ default: { warn: logs, error: logs, info: logs } }));
afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

it("never logs upload tokens on success or failure", async () => {
  const token = "test-credential";
  const lookup = vi.fn().mockResolvedValueOnce({ token, player: { id: "player" }, expiresAt: new Date(Date.now() + 60000) })
    .mockResolvedValueOnce(null);
  const db = { uploadToken: { findUnique: lookup } } as unknown as PrismaClient;
  expect((await validateUploadToken(db, token, false)).success).toBe(true);
  expect((await validateUploadToken(db, token, false)).success).toBe(false);
  expect(logs).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(logs.mock.calls)).not.toContain(token);
});

it("limits diagnostics on a malformed request to safe metadata", async () => {
  const req = new NextRequest("https://example.test", { method: "POST", body: "--incomplete", headers: {
    "content-type": "multipart/form-data; boundary=broken", "content-length": "12",
    cookie: "secret-cookie", authorization: "Bearer secret-bearer", referer: "https://example.test/?token=secret-token",
  } });
  await expect(parseFormData(req)).rejects.toBeInstanceOf(InvalidUploadForm);
  expect(logs).toHaveBeenCalledWith({ contentLength: 12 }, expect.any(String));
  expect(JSON.stringify(logs.mock.calls)).not.toContain("secret");
});

it("rejects multiple files and removes the first after its write completes", async () => {
  const write = vi.spyOn(fs, "createWriteStream");
  const body = new FormData();
  body.append("videoFile", new Blob(["first"]), "first.mp4");
  body.append("videoFile", new Blob(["second"]), "second.mp4");
  await expect(parseFormData(new NextRequest("https://example.test", { method: "POST", body }))).rejects.toBeInstanceOf(InvalidUploadForm);
  expect(write).toHaveBeenCalledOnce();
  expect(fs.existsSync(String(write.mock.calls[0][0]))).toBe(false);
});
