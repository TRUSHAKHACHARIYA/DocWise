// Types for documents

export type DocStatus = "PROCESSING" | "READY" | "FAILED";

export interface Document {
  id: string;
  userId: string;
  folderId?: string | null;
  name: string;
  s3Key: string;
  sizeBytes: number;
  mimeType: string;
  chunkCount: number;
  pageCount: number;
  status: DocStatus;
  detailedStatus?: string;
  progress: number;
  errorReason?: string;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
  folder?: { id: string; name: string } | null;
}

export interface UIDocument {
  id: string;
  name: string;
  type: string;
  size: string;
  status: DocStatus;
  uploadedAt: string;
  detailedStatus?: string;
  progress?: number;
  errorReason?: string;
  retryCount?: number;
  // Raw values for sorting, filtering and the detail panel.
  createdAt: string;
  sizeBytes: number;
  mimeType: string;
  pageCount: number;
  chunkCount: number;
  folderName?: string | null;
  /** "web" for pages added from a URL, "file" for uploads. */
  source: "file" | "web";
  /** False for documents shared with you through a workspace. */
  isOwner: boolean;
  ownerName?: string;
  workspaceName?: string | null;
}

/** Friendly file-kind used by the type filter. */
export type DocKind = "PDF" | "Word" | "Text" | "Image" | "Web page" | "Other";

export function docKind(doc: Pick<UIDocument, "mimeType" | "source" | "name">): DocKind {
  if (doc.source === "web") return "Web page";
  const m = doc.mimeType;
  if (m === "application/pdf") return "PDF";
  if (m.includes("wordprocessingml") || m === "application/msword") return "Word";
  if (m.startsWith("image/")) return "Image";
  if (m.startsWith("text/") || m === "application/json") return "Text";
  return "Other";
}
