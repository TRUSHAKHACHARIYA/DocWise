"use client";

import { ExternalLink, X, Search } from "lucide-react";
import { useState, useEffect, useCallback } from "react";
import { Viewer, Worker } from "@react-pdf-viewer/core";
import { defaultLayoutPlugin } from "@react-pdf-viewer/default-layout";
import { searchPlugin } from "@react-pdf-viewer/search";
import "@react-pdf-viewer/core/lib/styles/index.css";
import "@react-pdf-viewer/default-layout/lib/styles/index.css";
import "@react-pdf-viewer/search/lib/styles/index.css";
import api from "@/lib/api";
import { citationPattern, citationPreview } from "@/lib/citationSearch";
import { cn } from "@/lib/utils";

interface PDFViewerProps {
  documentId: string;
  documentName: string;
  initialPage?: number;
  initialSearch?: string;
  variant?: "overlay" | "embedded";
  onClose?: () => void;
}

export default function PDFViewer({
  documentId,
  documentName,
  initialPage,
  initialSearch,
  variant = "overlay",
  onClose,
}: PDFViewerProps) {
  const [url, setUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [documentLoaded, setDocumentLoaded] = useState(false);

  // searchPlugin() is itself a hook (it calls React hooks internally), so it
  // must run at the top level of the component. Wrapping it in useMemo nests
  // hooks inside a hook, which crashes React 19 when a citation is opened.
  const searchPluginInstance = searchPlugin({
    onHighlightKeyword: (props) => {
      props.highlightEle.style.backgroundColor = "rgba(238, 243, 106, 0.6)";
      props.highlightEle.style.outline = "2px solid rgba(11,122,97, 0.55)";
      props.highlightEle.style.borderRadius = "2px";
    },
  });

  const { highlight, jumpToNextMatch } = searchPluginInstance;
  const defaultLayoutPluginInstance = defaultLayoutPlugin();

  useEffect(() => {
    const fetchUrl = async () => {
      try {
        const response = await api.get(`/documents/${documentId}/view`);
        setUrl(response.data.url);
        setMimeType(response.data.mimeType ?? null);
      } catch (err: any) {
        setError(err.response?.data?.error || "The original file could not be opened.");
      } finally {
        setIsLoading(false);
      }
    };
    fetchUrl();
  }, [documentId]);

  const handleDocumentLoad = useCallback(() => {
    setDocumentLoaded(true);
  }, []);

  useEffect(() => {
    if (!documentLoaded || !initialSearch) {
      return;
    }

    const pattern = citationPattern(initialSearch);
    if (!pattern) {
      return;
    }

    const timer = setTimeout(() => {
      highlight(pattern);
      jumpToNextMatch();
    }, 400);

    return () => clearTimeout(timer);
  }, [documentLoaded, initialSearch, highlight, jumpToNextMatch]);

  // Bundled with the app rather than run from a third-party CDN, and so always
  // the installed pdf.js version (it refuses to work when the two differ).
  const workerUrl = new URL("pdfjs-dist/build/pdf.worker.min.js", import.meta.url).toString();
  const isPdf = !mimeType || mimeType === "application/pdf";
  const isEmbedded = variant === "embedded";
  const searchPreview = citationPreview(initialSearch);

  const viewerContent = (
    <>
      <div
        className={cn(
          "flex items-center justify-between border-b border-slate-100 bg-slate-50/50",
          isEmbedded ? "px-4 py-3" : "px-8 py-5"
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white shadow-lg shadow-brand-200">
            <Search size={16} />
          </div>
          <div className="min-w-0">
            <h3 className={cn("truncate font-semibold leading-none text-[var(--ink)]", isEmbedded ? "text-sm" : "text-lg")}>
              {documentName}
            </h3>
            <p className="mt-0.5 text-[10px] font-bold text-[var(--slate-faint)]">
              {initialSearch ? "Citation highlight" : "Document viewer"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {initialPage && (
            <div className="hidden items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[10px] font-semibold text-[var(--slate)] md:flex">
              Page {initialPage}
            </div>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-100 text-[var(--slate)] transition-all hover:bg-slate-200 hover:text-[var(--ink)]"
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden bg-slate-100">
        {isLoading ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-brand-200 border-t-brand-600" />
            <p className="text-[10px] font-semibold text-[var(--slate-faint)]">
              Preparing document
            </p>
          </div>
        ) : url && isPdf ? (
          <div className="h-full w-full">
            <Worker workerUrl={workerUrl}>
              <Viewer
                fileUrl={url}
                plugins={[defaultLayoutPluginInstance, searchPluginInstance]}
                initialPage={initialPage ? initialPage - 1 : 0}
                onDocumentLoad={handleDocumentLoad}
                // Never let a PDF's embedded fonts run code (CVE-2024-4367).
                transformGetDocumentParams={(options) => ({ ...options, isEvalSupported: false })}
              />
            </Worker>
          </div>
        ) : (
          // Not a PDF (Word, text, image, web page) or the file isn't available:
          // show the cited passage itself.
          <div className="absolute inset-0 overflow-y-auto p-5">
            {error && <p className="mb-4 text-sm text-[var(--ink-muted)]">{error}</p>}
            {initialSearch && (
              <blockquote className="whitespace-pre-wrap rounded-lg border-l-4 border-brand-500 bg-white p-4 text-sm leading-7 text-[var(--ink)]">
                {initialSearch}
              </blockquote>
            )}
            {url && (
              <a href={url} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:underline">
                <ExternalLink size={14} /> Open the original file
              </a>
            )}
          </div>
        )}
      </div>

      {searchPreview && !isEmbedded && (
        <div className="flex items-center gap-4 border-t border-brand-100 bg-brand-50 px-8 py-4">
          <div className="rounded-lg bg-brand-500 p-1.5 text-white">
            <Search size={14} />
          </div>
          <p className="text-sm font-bold text-brand-900">
            Highlighting:{" "}
            <span className="italic text-brand-700">
              &quot;{searchPreview.substring(0, 80)}
              {searchPreview.length > 80 ? "..." : ""}&quot;
            </span>
          </p>
        </div>
      )}
    </>
  );

  if (isEmbedded) {
    return <div className="flex h-full flex-col overflow-hidden">{viewerContent}</div>;
  }

  return (
    <div className="fixed inset-0 z-[60] flex animate-in items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm duration-300 md:p-8">
      <div className="flex h-full w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/20">
        {viewerContent}
      </div>
    </div>
  );
}
