import { create } from "zustand";
import { docKind, type Document, type DocStatus, type UIDocument } from "@/types/document";

interface DocumentStore {
  documents: UIDocument[];
  isLoading: boolean;
  error: string | null;

  setDocuments: (docs: Document[]) => void;
  addDocument: (doc: Document) => void;
  removeDocument: (id: string) => void;
  updateDocumentStatus: (id: string, status: DocStatus) => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
}

const formatSize = (bytes: number) => {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toUIDocument(d: any): UIDocument {
  const source: UIDocument['source'] = typeof d.s3Key === 'string' && d.s3Key.startsWith('web/') ? 'web' : 'file';
  return {
    id: d.id,
    name: d.name,
    type: docKind({ mimeType: d.mimeType ?? '', source, name: d.name }),
    size: formatSize(d.sizeBytes),
    status: d.status,
    uploadedAt: new Date(d.createdAt).toLocaleDateString(),
    detailedStatus: d.detailedStatus,
    progress: d.progress,
    errorReason: d.errorReason,
    retryCount: d.retryCount,
    createdAt: d.createdAt,
    sizeBytes: d.sizeBytes ?? 0,
    mimeType: d.mimeType ?? '',
    pageCount: d.pageCount ?? 0,
    chunkCount: d.chunkCount ?? 0,
    folderName: d.folder?.name ?? null,
    source,
    isOwner: d.isOwner !== false,
    ownerName: d.ownerName,
    workspaceName: d.folder?.workspace?.name ?? null,
  };
}

export const useDocumentStore = create<DocumentStore>((set) => ({
  documents: [],
  isLoading: false,
  error: null,

  setDocuments: (docs) => 
    set({ 
      documents: docs.map(toUIDocument)
    }),

  addDocument: (d) => 
    set((state) => ({ 
      documents: [toUIDocument(d), ...state.documents] 
    })),

  removeDocument: (id) =>
    set((state) => ({ 
      documents: state.documents.filter((d) => d.id !== id) 
    })),

  updateDocumentStatus: (id, status) =>
    set((state) => ({
      documents: state.documents.map((d) =>
        d.id === id ? { ...d, status } : d
      ),
    })),

  setLoading: (isLoading) => set({ isLoading }),
  setError: (error) => set({ error }),
}));
