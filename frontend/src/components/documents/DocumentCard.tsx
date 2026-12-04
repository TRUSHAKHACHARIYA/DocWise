"use client";

import { FileText, Trash2, Check } from "lucide-react";
import Badge from "@/components/ui/Badge";
import { cn } from "@/lib/utils";

interface Document {
  id: string;
  name: string;
  type: string;
  size: string;
  status: 'READY' | 'PROCESSING' | 'FAILED';
  uploadedAt: string;
  detailedStatus?: string;
  progress?: number;
  errorReason?: string;
  retryCount?: number;
  isOwner?: boolean;
  ownerName?: string;
  workspaceName?: string | null;
}

interface DocumentCardProps {
  document: Document;
  onDelete: (id: string) => void;
  isSelected?: boolean;
  onSelect?: (id: string) => void;
  /** Opens the detail panel. */
  onOpen?: (id: string) => void;
}

export default function DocumentCard({ document, onDelete, isSelected, onSelect, onOpen }: DocumentCardProps) {
  const isReady = document.status === 'READY';
  const isProcessing = document.status === 'PROCESSING';
  const isFailed = document.status === 'FAILED';

  return (
    <div className={cn(
      "group bg-white border rounded-xl p-5 hover:border-brand-300 hover:shadow-xl hover:shadow-brand-500/5 transition-all duration-300 flex flex-col gap-5 relative",
      isSelected ? "border-brand-500 shadow-lg shadow-brand-500/5 bg-brand-50/10" : "border-slate-200"
    )}>
      {/* Selection Checkbox */}
      {onSelect && (
        <div 
          onClick={() => onSelect(document.id)}
          className={cn(
            "absolute -top-2 -left-2 w-6 h-6 rounded-lg border-2 z-10 flex items-center justify-center cursor-pointer transition-all shadow-sm",
            isSelected ? "bg-brand-600 border-brand-600 text-white" : "bg-white border-slate-200 text-transparent hover:border-brand-400"
          )}
        >
          <Check size={14} strokeWidth={4} />
        </div>
      )}
      <div className="flex items-start justify-between">
        <div className={cn(
          "w-12 h-12 rounded-lg flex items-center justify-center text-white shadow-lg shrink-0",
          isReady ? "bg-brand-500" : isProcessing ? "bg-amber-500 animate-pulse" : "bg-red-500"
        )}>
          <FileText size={24} />
        </div>
        
        <div className="flex items-center gap-1">
          {document.isOwner !== false && <button 
            onClick={() => onDelete(document.id)}
            className="p-2 text-[var(--slate-faint)] hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors"
          >
            <Trash2 size={18} />
          </button>}
        </div>
      </div>

      <div className="flex-1 min-w-0">
        <h4 className="font-bold text-[var(--ink)] group-hover:text-brand-600 transition-colors truncate mb-1">
          {onOpen ? (
            <button type="button" onClick={() => onOpen(document.id)} className="max-w-full truncate text-left hover:underline" title="Show details">
              {document.name}
            </button>
          ) : document.name}
        </h4>
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-[var(--slate-faint)]">{document.type}</span>
          <span className="w-1 h-1 rounded-full bg-slate-300" />
          <span className="text-xs font-bold text-[var(--slate-faint)]">{document.size}</span>
        </div>
        {document.isOwner === false && (
          <p className="mt-1 truncate text-[11px] font-semibold text-brand-600" title={document.workspaceName ? `In ${document.workspaceName}` : undefined}>
            Shared by {document.ownerName ?? "a teammate"}{document.workspaceName ? ` · ${document.workspaceName}` : ""}
          </p>
        )}
        {isFailed && document.errorReason && (
          <p className="mt-2 text-[10px] font-bold text-red-500 tracking-tight line-clamp-1 bg-red-50 px-2 py-1 rounded-lg border border-red-100">
            {document.errorReason}
            {document.retryCount && document.retryCount > 0 ? ` (${document.retryCount} retries)` : ""}
          </p>
        )}
        {isProcessing && (
          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between">
               <span className="text-[10px] font-semibold text-brand-600 animate-pulse">
                 {document.detailedStatus || "Processing..."}
               </span>
               <span className="text-[10px] font-semibold text-[var(--slate-faint)]">
                 {document.progress || 0}%
               </span>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
               <div 
                 className="h-full bg-brand-500 transition-all duration-500 rounded-full shadow-[0_0_8px_rgba(48,100,232,0.4)]"
                 style={{ width: `${document.progress || 5}%` }}
               />
            </div>
          </div>
        )}
      </div>

      <div className="pt-4 border-t border-slate-50 flex items-center justify-between">
        <Badge variant={
          isReady ? "success" : isProcessing ? "warning" : "danger"
        }>
          {isReady ? "Ready to ask" : isProcessing ? "Reading…" : "Couldn't read"}
        </Badge>
        <span className="text-[10px] font-bold text-[var(--slate-faint)]">{document.uploadedAt}</span>
      </div>
    </div>
  );
}
