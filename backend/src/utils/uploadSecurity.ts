const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "application/json",
  // Images are read with OCR (the upload screen offers PNG, JPG and WebP).
  "image/png",
  "image/jpeg",
  "image/webp",
]);

const PDF_SIGNATURE = Buffer.from([0x25, 0x50, 0x44, 0x46]); // %PDF
const ZIP_SIGNATURE = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // docx container
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

const SUSPICIOUS_PATTERNS = [
  "<script",
  "javascript:",
  "powershell -",
  "cmd /c",
];

function startsWith(buffer: Buffer, signature: Buffer): boolean {
  if (buffer.length < signature.length) return false;
  return signature.every((byte, index) => buffer[index] === byte);
}

export function validateUploadMimeType(mimeType: string): boolean {
  return ALLOWED_MIME_TYPES.has(mimeType);
}

export function validateUploadSignature(buffer: Buffer, mimeType: string): boolean {
  if (mimeType === "application/pdf") return startsWith(buffer, PDF_SIGNATURE);
  if (mimeType === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    return startsWith(buffer, ZIP_SIGNATURE);
  }
  if (mimeType === "image/png") return startsWith(buffer, PNG_SIGNATURE);
  if (mimeType === "image/jpeg") return startsWith(buffer, JPEG_SIGNATURE);
  if (mimeType === "image/webp") {
    return buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP";
  }

  return true;
}

export function looksSuspiciousTextPayload(buffer: Buffer, mimeType: string): boolean {
  if (!(mimeType.startsWith("text/") || mimeType === "application/json")) return false;
  const content = buffer.toString("utf-8").toLowerCase();
  return SUSPICIOUS_PATTERNS.some((pattern) => content.includes(pattern));
}

