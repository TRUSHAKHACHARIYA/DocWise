"use client";

import { useState, useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Plus,
  MessageSquare,
  FileText,
  FolderOpen,
  Download,
  MoreVertical,
  Pencil,
  Trash2,
  Sparkles,
  ShieldCheck,
  Check,
  PanelLeft,
  PanelRight,
} from "lucide-react";
import Button from "@/components/ui/Button";
import Skeleton from "@/components/ui/Skeleton";
import { cn } from "@/lib/utils";
import { useChat } from "@/hooks/useChat";
import { useAuth } from "@/hooks/useAuth";
import { useDocuments } from "@/hooks/useDocuments";
import { useFolders } from "@/hooks/useFolders";
import { toast } from "@/store/toastStore";
import ExportMenu from "@/components/ui/ExportMenu";
import { exportDocument, type ExportFormat } from "@/lib/export";
import ChatInput from "@/components/chat/ChatInput";
import MessageBubble from "@/components/chat/MessageBubble";
import CitationPanel from "@/components/chat/CitationPanel";
import { Source } from "@/components/chat/SourceCard";
import { suggestedPromptsFor } from "@/lib/onboarding";

// pdf.js is ~2MB; only load it once a source is actually opened.
const PDFViewer = dynamic(() => import("@/components/chat/PDFViewer"), { ssr: false });

export default function ChatPage() {
  const { user } = useAuth();
  const [panelSources, setPanelSources] = useState<Source[]>([]);
  const [activeCitation, setActiveCitation] = useState<Source | null>(null);
  const [isCitationPanelOpen, setIsCitationPanelOpen] = useState(false);
  const [isListOpen, setIsListOpen] = useState(true);
  const [isMobileCitationOpen, setIsMobileCitationOpen] = useState(false);
  const { 
    sessions, 
    activeSessionId, 
    setActiveSessionId, 
    messages, 
    isLoading, 
    isStreaming,
    fetchSessions, 
    fetchSessionMessages,
    sendMessage,
    createSession,
    deleteSession,
    renameSession,
    updateSessionDocuments,
    updateSessionSettings,
  } = useChat();

  const { documents, loadDocuments, loadSampleDocuments } = useDocuments();
  const { folders, loadFolders } = useFolders();
  const [isLoadingSamples, setIsLoadingSamples] = useState(false);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [folderFilter, setFolderFilter] = useState<"all" | string>("all");
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const searchParams = useSearchParams();
  // A question asked from the dashboard arrives as ?docs=<ids>&q=<question>:
  // start a conversation on those documents and send it once the session loads.
  const pendingQuestionRef = useRef<{ sessionId: string; question: string } | null>(null);
  const handledStartRef = useRef(false);

  const handleExport = (format: ExportFormat) => {
    if (!messages.length) return;
    const session = sessions.find((s) => s.id === activeSessionId);
    const title = session?.title || "DocWise conversation";
    const ok = exportDocument({
      title,
      subtitle: `Exported from DocWise on ${new Date().toLocaleString()}`,
      sections: messages.map((m) => ({
        heading: m.role === "USER" ? "Question" : "Answer",
        meta: new Date(m.createdAt).toLocaleString(),
        body: m.content,
        citations: (m.sources ?? []).map((src) => ({ docName: src.title, page: src.page, text: src.excerpt })),
      })),
    }, format, `docwise-${title}`);
    if (!ok) toast.error("Pop-up blocked", "Allow pop-ups for this site to save as PDF.");
    else if (format !== "pdf") toast.success("Chat exported", "Your conversation and its sources were downloaded.");
  };

  const isExportEligible = user?.plan !== 'FREE' || user?.role === 'ADMIN';

  useEffect(() => {
    fetchSessions();
    loadFolders();
    // On small screens the conversation list is a drawer; start it closed.
    if (window.innerWidth < 1024) setIsListOpen(false);
  }, []);

  // Filter the "Active documents" list to a single folder — a lightweight,
  // metadata-aware way to scope retrieval without hand-picking every file.
  // Also covers the initial (unfiltered) load, matching the documents page's
  // pattern of a single effect keyed on the filter.
  useEffect(() => {
    loadDocuments(true, folderFilter === "all" ? undefined : { folderId: folderFilter });
  }, [folderFilter]);

  const handleSelectAllInFolder = () => {
    const idsInView = documents.map((doc) => doc.id);
    setSelectedDocIds(idsInView);
    if (activeSessionId) {
      updateSessionDocuments(activeSessionId, idsInView);
    }
  };

  useEffect(() => {
    if (handledStartRef.current) return;
    const docs = searchParams.get("docs");
    if (!docs) return;
    handledStartRef.current = true;
    const ids = docs.split(",").filter(Boolean);
    const question = searchParams.get("q")?.trim() || null;
    setSelectedDocIds(ids);
    router.replace("/chat");
    const title = question ? (question.length > 60 ? `${question.slice(0, 57)}…` : question) : "New Conversation";
    createSession(title, ids)
      .then((session) => {
        if (question) pendingQuestionRef.current = { sessionId: session.id, question };
      })
      .catch(() => {
        // createSession already shows the error.
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    if (!activeSessionId) {
      setSelectedDocIds([]);
      return;
    }

    fetchSessionMessages(activeSessionId).then((session) => {
      if (session?.documents) {
        setSelectedDocIds(session.documents.map((link: { documentId: string }) => link.documentId));
      }
      const pending = pendingQuestionRef.current;
      if (pending && pending.sessionId === activeSessionId) {
        pendingQuestionRef.current = null;
        sendMessage(pending.question);
      }
    });
  }, [activeSessionId]);

  const activeSession = sessions.find((s) => s.id === activeSessionId);
  const sourceOnly = activeSession?.sourceOnly ?? false;

  const handleToggleSourceOnly = async () => {
    if (!activeSessionId) return;
    await updateSessionSettings(activeSessionId, { sourceOnly: !sourceOnly });
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isStreaming]);

  const handleNewSession = async () => {
    await createSession("New Conversation", selectedDocIds);
  };

  const [firstQuestion, setFirstQuestion] = useState("");

  // Start a conversation straight from the empty state: create it on the
  // ticked documents, then send the question once the session has loaded.
  const handleStartWithQuestion = async () => {
    const question = firstQuestion.trim();
    if (!question) return;
    if (selectedDocIds.length === 0) {
      toast.error("Pick a document", "Tick at least one document to ask about.");
      return;
    }
    const title = question.length > 60 ? `${question.slice(0, 57)}…` : question;
    try {
      const session = await createSession(title, selectedDocIds);
      pendingQuestionRef.current = { sessionId: session.id, question };
      setFirstQuestion("");
    } catch {
      // createSession already shows the error.
    }
  };

  const handleRename = async (sessionId: string) => {
    if (!newTitle.trim()) return;
    await renameSession(sessionId, newTitle);
    setRenamingSessionId(null);
    setNewTitle("");
  };

  const startRenaming = (session: any) => {
    setRenamingSessionId(session.id);
    setNewTitle(session.title);
    setActiveMenuId(null);
  };

  const handleDelete = async (sessionId: string) => {
    if (confirm("Are you sure you want to delete this conversation?")) {
      await deleteSession(sessionId);
    }
    setActiveMenuId(null);
  };

  // Close menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setActiveMenuId(null);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const toggleDocSelection = (docId: string) => {
    setSelectedDocIds(prev => {
      const newSelection = prev.includes(docId) 
        ? prev.filter(id => id !== docId) 
        : [...prev, docId];
      
      // If we are in an active session, update it on the backend too
      if (activeSessionId) {
        updateSessionDocuments(activeSessionId, newSelection);
      }
      return newSelection;
    });
  };

  const handleSourceClick = (source: Source, sources: Source[]) => {
    setPanelSources(sources);
    setActiveCitation(source);
    setIsCitationPanelOpen(true);
    // Large screens show the side panel; opening both loads the file twice.
    setIsMobileCitationOpen(!window.matchMedia("(min-width: 1024px)").matches);
  };

  const handleTrySamples = async () => {
    setIsLoadingSamples(true);
    try {
      const uploadedIds = await loadSampleDocuments();
      setSelectedDocIds(uploadedIds);
      await createSession("Sample library Q&A", uploadedIds);
    } catch {
      // Toast handled in loadSampleDocuments
    } finally {
      setIsLoadingSamples(false);
    }
  };

  const hasReadySelectedDocs = selectedDocIds.some((id) => {
    const doc = documents.find((d) => d.id === id);
    return doc?.status === "READY";
  });

  const hasProcessingSelectedDocs = selectedDocIds.some((id) => {
    const doc = documents.find((d) => d.id === id);
    return doc?.status === "PROCESSING";
  });

  const showSuggestedPrompts =
    Boolean(activeSessionId) &&
    messages.length === 0 &&
    hasReadySelectedDocs &&
    !isStreaming;

  return (
    <div className="relative -m-6 flex h-[calc(100vh-4rem)] overflow-hidden bg-card lg:-m-8">
      {/* Mobile citation overlay */}
      {isMobileCitationOpen && activeCitation?.documentId && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <PDFViewer
            documentId={activeCitation.documentId}
            documentName={activeCitation.title}
            initialPage={activeCitation.page}
            initialSearch={activeCitation.excerpt}
            onClose={() => setIsMobileCitationOpen(false)}
          />
        </div>
      )}

      {/* Sidebar: Sessions + document context */}
      {isListOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/30 lg:hidden"
          onClick={() => setIsListOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside
        aria-label="Conversations and documents"
        className={cn(
          "z-40 w-72 shrink-0 flex-col border-r border-[var(--rule)] bg-[var(--paper)]",
          isListOpen ? "fixed inset-y-0 left-0 flex lg:static" : "hidden"
        )}
      >
        <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-3">
          <button
            type="button"
            onClick={handleNewSession}
            className="flex flex-1 items-center gap-2 rounded-md border border-[var(--rule)] bg-white px-3 py-2 text-sm font-medium text-[var(--ink)] transition-colors hover:border-[var(--slate-faint)]"
          >
            <Plus size={16} />
            New conversation
          </button>
          <button
            type="button"
            onClick={() => setIsListOpen(false)}
            aria-label="Hide conversation list"
            className="rounded-md p-2 text-[var(--ink-muted)] transition-colors hover:bg-white"
          >
            <PanelLeft size={17} />
          </button>
        </div>

        <p className="px-4 pb-1 pt-2 text-xs text-[var(--ink-faint)]">Conversations</p>
        <div className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3 custom-scrollbar">
          {isLoading && sessions.length === 0 ? (
            [1, 2, 3, 4, 5].map(i => <Skeleton key={i} className="mx-2 my-2 h-5 rounded-md" />)
          ) : sessions.map((session) => (
            <div key={session.id} className="relative group/item">
              {renamingSessionId === session.id ? (
                <div className="rounded-lg border-2 border-[var(--rust)] bg-[var(--cream)] p-3">
                  <input
                    autoFocus
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleRename(session.id);
                      if (e.key === "Escape") setRenamingSessionId(null);
                    }}
                    className="w-full bg-transparent border-none text-sm font-bold text-[var(--ink)] outline-none"
                  />
                  <div className="flex justify-end gap-2 mt-2">
                    <button onClick={() => setRenamingSessionId(null)} className="text-[10px] font-semibold text-[var(--ink-faint)] transition-colors hover:text-[var(--ink-muted)]">Cancel</button>
                    <button onClick={() => handleRename(session.id)} className="text-[10px] font-semibold text-brand-600">Save</button>
                  </div>
                </div>
              ) : (
                <div
                  className={cn(
                    "relative flex w-full cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors",
                    activeSessionId === session.id
                      ? "bg-white text-[var(--ink)] shadow-[0_1px_2px_rgba(22,32,58,0.08)]"
                      : "text-[var(--ink-muted)] hover:bg-white/70 hover:text-[var(--ink)]"
                  )}
                  onClick={() => {
                    setActiveSessionId(session.id);
                    if (window.innerWidth < 1024) setIsListOpen(false);
                  }}
                >
                  <div className="min-w-0 flex-1 truncate text-sm">{session.title}</div>
                  
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveMenuId(activeMenuId === session.id ? null : session.id);
                    }}
                    aria-label={`Open options for ${session.title}`}
                    title="Conversation options"
                    className="rounded p-1 text-[var(--ink-faint)] opacity-0 transition-opacity hover:bg-[var(--paper)] focus-visible:opacity-100 group-hover/item:opacity-100"
                  >
                    <MoreVertical size={15} />
                  </button>

                  {/* Dropdown Menu */}
                  {activeMenuId === session.id && (
                    <div 
                      ref={menuRef}
                      className="absolute right-0 top-[calc(100%+0.5rem)] z-30 w-40 overflow-hidden rounded-lg border border-[rgba(22,32,58,0.10)] bg-[var(--warm-white)] p-1 shadow-xl"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button 
                        onClick={() => startRenaming(session)}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-[var(--ink-muted)] transition-colors hover:bg-[var(--cream)]"
                      >
                        <Pencil size={14} />
                        Rename
                      </button>
                      <button 
                        onClick={() => handleDelete(session.id)}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-xs font-bold text-red-600 transition-colors hover:bg-red-50"
                      >
                        <Trash2 size={14} />
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
          {!isLoading && sessions.length === 0 && (
            <p className="px-2 py-6 text-center text-xs text-[var(--slate-faint)]">
              No conversations yet.
            </p>
          )}
        </div>

        <div className="border-t border-[var(--rule)] p-3">
          <h4 className="mb-2 flex items-center gap-2 px-1 text-xs font-medium text-[var(--ink-muted)]">
            <FileText size={13} />
            Documents to ask about
          </h4>

          {folders.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFolderFilter("all")}
                className={cn(
                  "flex items-center gap-1 rounded-lg px-2.5 py-1 text-[9px] font-semibold   transition-colors",
                  folderFilter === "all"
                    ? "bg-[var(--ink)] text-white"
                    : "bg-[var(--cream)] text-[var(--ink-faint)] hover:text-[var(--ink-muted)]"
                )}
              >
                All
              </button>
              {folders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  onClick={() => setFolderFilter(folder.id)}
                  className={cn(
                    "flex items-center gap-1 rounded-lg px-2.5 py-1 text-[9px] font-semibold   transition-colors",
                    folderFilter === folder.id
                      ? "bg-[var(--ink)] text-white"
                      : "bg-[var(--cream)] text-[var(--ink-faint)] hover:text-[var(--ink-muted)]"
                  )}
                >
                  <FolderOpen size={11} />
                  <span className="max-w-[6rem] truncate">{folder.name}</span>
                </button>
              ))}
              {folderFilter !== "all" && (
                <button
                  type="button"
                  onClick={handleSelectAllInFolder}
                  disabled={documents.length === 0}
                  className="rounded-lg bg-[var(--rust-light)] px-2.5 py-1 text-[9px] font-semibold text-[var(--rust-dark)] transition-colors hover:bg-[var(--rust)] hover:text-white disabled:opacity-40"
                  title="Select every document in this folder for the active conversation"
                >
                  Select all
                </button>
              )}
            </div>
          )}

          <div className="custom-scrollbar max-h-56 space-y-1.5 overflow-y-auto pr-1">
            {documents.map((doc) => (
              <div
                key={doc.id}
                onClick={() => toggleDocSelection(doc.id)}
                className={cn(
                  "group relative flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 transition-colors",
                  selectedDocIds.includes(doc.id)
                    ? "border-[var(--cite)] bg-[var(--cite-light)]"
                    : "border-[var(--rule)] bg-white hover:border-[var(--slate-faint)]"
                )}
                role="checkbox"
                aria-checked={selectedDocIds.includes(doc.id)}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    toggleDocSelection(doc.id);
                  }
                }}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border",
                    selectedDocIds.includes(doc.id) ? "border-[var(--cite)] bg-[var(--cite)] text-white" : "border-[var(--slate-faint)]"
                  )}
                >
                  {selectedDocIds.includes(doc.id) && <Check size={11} strokeWidth={3} />}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-medium text-[var(--ink)]">{doc.name}</span>
                  <span className="block text-[11px] text-[var(--ink-faint)]">
                    {doc.status === "READY" ? doc.size : doc.status === "PROCESSING" ? "Reading…" : "Couldn't read"}
                  </span>
                </span>
              </div>
            ))}
            {documents.length === 0 && (
              <div className="space-y-3 px-1 py-2">
                <p className="text-center text-[10px] font-bold text-[var(--ink-faint)]">
                  Upload documents first
                </p>
                <Button
                  size="sm"
                  onClick={handleTrySamples}
                  disabled={isLoadingSamples}
                  className="w-full gap-2 rounded-xl text-[10px] font-semibold"
                >
                  <Sparkles size={14} />
                  {isLoadingSamples ? "Loading samples..." : "Try sample docs"}
                </Button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Chat Area */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-white">
        {!isListOpen && (
          <button
            type="button"
            onClick={() => setIsListOpen(true)}
            aria-label="Show conversation list"
            className="absolute left-3 top-3 z-10 rounded-md p-2 text-[var(--ink-muted)] transition-colors hover:bg-[var(--paper)]"
          >
            <PanelLeft size={17} />
          </button>
        )}
        {!activeSessionId ? (
          <div className="flex flex-1 flex-col items-center justify-center p-6 sm:p-10">
            <div className="w-full max-w-xl">
              <h3 className="text-center font-display text-3xl font-medium text-[var(--ink)]">Ask your documents</h3>
              <p className="mt-2 text-center text-sm text-[var(--ink-muted)]">
                {documents.length === 0
                  ? "Upload a document first, or try two sample documents."
                  : selectedDocIds.length === 0
                    ? "Tick the documents to ask about on the left, then type your question."
                    : `Asking ${selectedDocIds.length} document${selectedDocIds.length === 1 ? "" : "s"}.`}
              </p>

              {documents.length === 0 ? (
                <div className="mt-6 flex justify-center">
                  <Button onClick={handleTrySamples} disabled={isLoadingSamples} variant="outline" className="gap-2">
                    <Sparkles size={16} />
                    {isLoadingSamples ? "Loading samples…" : "Try sample documents"}
                  </Button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleStartWithQuestion();
                  }}
                  className="mt-6 rounded-xl border border-[var(--rule)] bg-white p-3 focus-within:border-[var(--cite)]"
                >
                  <label htmlFor="first-question" className="sr-only">Your question</label>
                  <textarea
                    id="first-question"
                    value={firstQuestion}
                    onChange={(e) => setFirstQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleStartWithQuestion();
                      }
                    }}
                    rows={3}
                    maxLength={4000}
                    placeholder="What would you like to know?"
                    className="w-full resize-none border-none bg-transparent px-2 py-1.5 text-[15px] leading-7 outline-none placeholder:text-[var(--ink-faint)]"
                  />
                  <div className="flex justify-end border-t border-[var(--rule)] pt-3">
                    <Button type="submit" disabled={selectedDocIds.length === 0 || !firstQuestion.trim()}>
                      Ask
                    </Button>
                  </div>
                </form>
              )}

              {documents.length > 0 && selectedDocIds.length > 0 && (
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {suggestedPromptsFor(documents.filter((d) => selectedDocIds.includes(d.id)).map((d) => d.name))
                    .slice(0, 3)
                    .map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => setFirstQuestion(prompt)}
                        className="rounded-md border border-[var(--rule)] bg-white px-3 py-1.5 text-left text-xs text-[var(--ink-muted)] transition-colors hover:border-[var(--cite)] hover:text-[var(--ink)]"
                      >
                        {prompt}
                      </button>
                    ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Header info about documents */}
            <div className={cn("flex items-center justify-between gap-3 border-b border-[var(--rule)] py-2.5 pr-3", isListOpen ? "pl-5" : "pl-14")}>
              <div className="flex min-w-0 items-center gap-2 text-sm text-[var(--ink-muted)]">
                <FileText size={15} className="shrink-0" />
                <span className="truncate">
                  Asking {selectedDocIds.length} document{selectedDocIds.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant={sourceOnly ? "primary" : "outline"}
                  size="sm"
                  onClick={handleToggleSourceOnly}
                  className="gap-1.5 text-xs"
                  title="When on, answers use only passages from your documents"
                  aria-pressed={sourceOnly}
                >
                  <ShieldCheck size={14} />
                  <span className="hidden sm:inline">{sourceOnly ? "Strictly from documents" : "Strict mode off"}</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setIsCitationPanelOpen((open) => !open)}
                  className="hidden gap-1.5 text-xs lg:inline-flex"
                  aria-pressed={isCitationPanelOpen}
                >
                  <PanelRight size={14} />
                  {isCitationPanelOpen ? "Hide sources" : "Sources"}
                </Button>
                <ExportMenu
                  onExport={handleExport}
                  disabled={messages.length === 0 || !isExportEligible}
                  label="Export chat"
                  badge={!isExportEligible ? "PRO" : undefined}
                />
              </div>
            </div>

            {/* Messages */}
            <div className="custom-scrollbar flex-1 overflow-y-auto px-4 py-8 sm:px-8" ref={scrollRef}>
              <div className="mx-auto w-full max-w-3xl">
              {messages.length === 0 && hasProcessingSelectedDocs && (
                <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  Documents are still processing. Suggested prompts will appear when ingestion completes.
                </div>
              )}
              {messages.map((m) => (
                <MessageBubble 
                  key={m.id} 
                  message={{
                    id: m.id,
                    role: m.role === 'USER' ? 'user' : 'ai',
                    content: m.content,
                    sources: m.sources as Source[] | undefined,
                    isStreaming: isStreaming && m.id === messages[messages.length - 1].id && m.role === 'ASSISTANT'
                  }} 
                  activeSource={activeCitation}
                  onSourceClick={handleSourceClick}
                />
              ))}
              </div>
            </div>

            {/* Chat Input */}
            <div className="px-4 pb-5 pt-2 sm:px-8">
              <div className="mx-auto w-full max-w-3xl">
              <ChatInput 
                onSend={sendMessage} 
                isLoading={isStreaming}
                suggestedPrompts={showSuggestedPrompts ? suggestedPromptsFor(documents.filter((d) => selectedDocIds.includes(d.id)).map((d) => d.name)) : undefined}
              />
              <p className="mt-2 text-center text-xs text-[var(--ink-faint)]">
                Answers come from your documents. Click a number to check the source.
              </p>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Right panel: Citations + source preview (desktop) */}
      {isCitationPanelOpen && (
        <div className="hidden w-[26rem] shrink-0 border-l border-[var(--rule)] lg:flex">
          <CitationPanel
            onClose={() => setIsCitationPanelOpen(false)}
            className="w-full rounded-none border-0 shadow-none"
            sources={panelSources}
            activeSource={activeCitation}
            onSourceSelect={(source) => {
              setActiveCitation(source);
              setIsMobileCitationOpen(false);
            }}
            onClear={() => setActiveCitation(null)}
          />
        </div>
      )}
    </div>
  );
}
