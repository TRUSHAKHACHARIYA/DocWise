import { describe, expect, it } from "vitest";
import {
  looksSuspiciousTextPayload,
  validateUploadMimeType,
  validateUploadSignature,
} from "../utils/uploadSecurity";

describe("upload security", () => {
  it("accepts supported mime types", () => {
    expect(validateUploadMimeType("application/pdf")).toBe(true);
    expect(validateUploadMimeType("application/x-msdownload")).toBe(false);
  });

  it("validates known file signatures", () => {
    const validPdf = Buffer.from("%PDF-1.7 sample");
    const invalidPdf = Buffer.from("not a pdf");
    expect(validateUploadSignature(validPdf, "application/pdf")).toBe(true);
    expect(validateUploadSignature(invalidPdf, "application/pdf")).toBe(false);
  });

  it("accepts real images and rejects disguised ones", () => {
    expect(validateUploadMimeType("image/png")).toBe(true);
    expect(validateUploadMimeType("image/jpeg")).toBe(true);
    expect(validateUploadMimeType("image/webp")).toBe(true);
    expect(validateUploadMimeType("image/svg+xml")).toBe(false);
    expect(validateUploadMimeType("application/msword")).toBe(false);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
    const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.from([1, 2, 3, 4]), Buffer.from("WEBPVP8 ")]);
    expect(validateUploadSignature(png, "image/png")).toBe(true);
    expect(validateUploadSignature(jpeg, "image/jpeg")).toBe(true);
    expect(validateUploadSignature(webp, "image/webp")).toBe(true);
    expect(validateUploadSignature(Buffer.from("<html>not an image"), "image/png")).toBe(false);
    expect(validateUploadSignature(png, "image/jpeg")).toBe(false);
  });

  it("flags suspicious script payloads in text uploads", () => {
    const clean = Buffer.from("hello world");
    const suspicious = Buffer.from("<script>alert('xss')</script>");
    expect(looksSuspiciousTextPayload(clean, "text/plain")).toBe(false);
    expect(looksSuspiciousTextPayload(suspicious, "text/plain")).toBe(true);
  });
});
