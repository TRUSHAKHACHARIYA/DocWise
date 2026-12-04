"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, FileText, FolderOpen, Loader2, MessageSquare, MoreHorizontal, Plus, Sparkles, Upload } from "lucide-react";
import { Badge } from "@/components/shadcn/badge";
import { Button } from "@/components/shadcn/button";
import { Card, CardAction, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/shadcn/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/shadcn/dropdown-menu";
import { Progress } from "@/components/shadcn/progress";
import { Textarea } from "@/components/shadcn/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";
import Skeleton from "@/components/ui/Skeleton";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { useChat } from "@/hooks/useChat";
import { useDocuments } from "@/hooks/useDocuments";
import { suggestedPromptsFor } from "@/lib/onboarding";
import { toast } from "@/store/toastStore";

const ACCEPTED_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "image/png",
  "image/jpeg",
  "image/webp",
];
const MAX_BYTES = 10 * 1024 * 1024;

function timeAgo(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function DashboardPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const { sessions, fetchSessions, setActiveSessionId, isLoading: chatLoading } = useChat();
  const { documents, loadDocuments, uploadDocument, loadSampleDocuments, isLoading: docsLoading } = useDocuments();

  const [question, setQuestion] = useState("");
  const [pickedIds, setPickedIds] = useState<string[] | null>(null); // null = all ready documents
  const [uploading, setUploading] = useState(0);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const questionRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    fetchSessions();
    loadDocuments();
    if (searchParams.get("billing_success")) {
      toast.success("Plan upgraded", "Your new limits are active.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const readyDocs = useMemo(() => documents.filter((d) => d.status === "READY"), [documents]);
  const selectedIds = pickedIds ?? readyDocs.map((d) => d.id);
  const selectedNames = readyDocs.filter((d) => selectedIds.includes(d.id)).map((d) => d.name);
  const prompts = suggestedPromptsFor(selectedNames).slice(0, 3);
  const hasDocuments = documents.length > 0;
  const firstName = user?.name?.split(" ")[0];

  const toggleDoc = (id: string) => {
    const current = selectedIds;
    setPickedIds(current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
  };

  const ask = (text: string, ids: string[]) => {
    const q = text.trim();
    if (!q) {
      questionRef.current?.focus();
      return;
    }
    if (ids.length === 0) {
      toast.error("Pick a document", "Choose at least one ready document to ask about.");
      return;
    }
    const params = new URLSearchParams({ docs: ids.join(","), q });
    router.push(`/chat?${params.toString()}`);
  };

  const uploadFiles = async (files: File[]) => {
    const valid = files.filter((file) => {
      if (!ACCEPTED_TYPES.includes(file.type)) {
        toast.error("File type not supported", `${file.name}: use PDF, Word, text or an image.`);
        return false;
      }
      if (file.size > MAX_BYTES) {
        toast.error("File too large", `${file.name} is over 10 MB.`);
        return false;
      }
      return true;
    });
    if (!valid.length) return;
    setUploading((n) => n + valid.length);
    for (const file of valid) {
      try {
        await uploadDocument(file);
      } catch {
        // uploadDocument already shows the reason.
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    uploadFiles(Array.from(e.dataTransfer.files));
  };

  const trySamples = async () => {
    setLoadingSamples(true);
    try {
      await loadSampleDocuments();
    } catch {
      // toast shown by the hook
    } finally {
      setLoadingSamples(false);
    }
  };

  const openChat = (id: string) => {
    setActiveSessionId(id);
    router.push("/chat");
  };

  const fileInput = (
    <input
      ref={fileInputRef}
      type="file"
      multiple
      accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
      className="hidden"
      onChange={(e) => {
        if (e.target.files) uploadFiles(Array.from(e.target.files));
        e.target.value = "";
      }}
    />
  );

  /* ---------- First run: no documents yet ---------- */
  if (!docsLoading && !hasDocuments) {
    return (
      <div className="mx-auto max-w-2xl py-6">
        {fileInput}
        <h2 className="font-display text-4xl font-medium leading-tight">
          {firstName ? `Welcome, ${firstName}.` : "Welcome."} Add a document to get started.
        </h2>
        <p className="mt-3 text-[var(--slate)]">
          Once it&apos;s uploaded you can ask it questions in plain language. Each answer shows the passage it came from.
        </p>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "mt-8 flex w-full flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors",
            dragging ? "border-cite bg-accent" : "border-border bg-card hover:border-muted-foreground/50"
          )}
        >
          {uploading > 0 ? (
            <Loader2 size={28} className="animate-spin text-[var(--cite)]" />
          ) : (
            <Upload size={28} strokeWidth={1.5} className="text-[var(--slate)]" />
          )}
          <span className="mt-4 text-base font-semibold">
            {uploading > 0 ? "Uploading…" : "Drop a file here, or click to choose one"}
          </span>
          <span className="mt-1 text-sm text-[var(--slate)]">PDF, Word, text or image, up to 10 MB</span>
        </button>

        <div className="mt-6 flex flex-wrap items-center gap-3 text-sm text-[var(--slate)]">
          <span>No document handy?</span>
          <Button variant="outline" size="sm" onClick={trySamples} disabled={loadingSamples}>
            {loadingSamples ? <Loader2 className="animate-spin" /> : <Sparkles />}
            Try two sample documents
          </Button>
        </div>
      </div>
    );
  }

  /* ---------- Normal home ---------- */
  return (
    <div className="mx-auto min-w-0 max-w-5xl space-y-10">
      {fileInput}

      {/* Ask */}
      <section aria-labelledby="ask-heading">
        <h2 id="ask-heading" className="font-display text-3xl font-medium sm:text-4xl">
          {firstName ? `What do you want to know, ${firstName}?` : "What do you want to know?"}
        </h2>

        <Card className="mt-5 p-3 shadow-[0_12px_32px_-24px_rgba(22,32,58,0.4)] focus-within:border-cite">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(question, selectedIds);
          }}
        >
          <label htmlFor="question" className="sr-only">Your question</label>
          <Textarea
            id="question"
            ref={questionRef}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(question, selectedIds);
              }
            }}
            rows={3}
            placeholder="Ask a question about your documents…"
            className="px-2 py-1.5 leading-7"
          />

          <div className="flex flex-col gap-3 border-t border-[var(--rule)] px-1 pt-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs text-[var(--slate)]">Asking</span>
              {readyDocs.length === 0 && (
                <span className="text-xs text-[var(--slate)]">Your documents are still being read…</span>
              )}
              {readyDocs.map((doc) => {
                const on = selectedIds.includes(doc.id);
                return (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => toggleDoc(doc.id)}
                    aria-pressed={on}
                    title={doc.name}
                    className={cn(
                      "inline-flex max-w-[14rem] items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors",
                      on
                        ? "border-[var(--cite)] bg-[var(--cite-light)] text-[var(--ink)]"
                        : "border-[var(--rule)] text-[var(--slate)] hover:border-[var(--slate-faint)]"
                    )}
                  >
                    {on ? <Check size={12} className="shrink-0 text-[var(--cite)]" /> : <FileText size={12} className="shrink-0" />}
                    <span className="truncate">{doc.name}</span>
                  </button>
                );
              })}
            </div>
            <Button type="submit" className="px-5" disabled={readyDocs.length === 0}>
              Ask
            </Button>
          </div>
        </form>
        </Card>

        {readyDocs.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {prompts.map((p) => (
              <Button
                key={p}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => ask(p, selectedIds)}
                className="h-auto max-w-full whitespace-normal py-1.5 text-left text-sm font-normal text-muted-foreground hover:border-cite hover:text-foreground"
              >
                {p}
              </Button>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-8 lg:grid-cols-[1.15fr_1fr]">
        {/* Documents */}
        <Card
          aria-labelledby="docs-heading"
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn("min-w-0 transition-colors", dragging && "border-cite bg-accent/40")}
        >
          <CardHeader>
            <CardTitle id="docs-heading">
              Your documents
              <span className="ml-2 font-normal tabular-nums text-muted-foreground">{documents.length}</span>
            </CardTitle>
            <CardAction>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                    {uploading > 0 ? <Loader2 className="animate-spin" /> : <Plus />}
                    {uploading > 0 ? "Uploading…" : "Upload"}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>PDF, Word, text or image, up to 10 MB. You can also drop files on this card.</TooltipContent>
              </Tooltip>
            </CardAction>
          </CardHeader>

          <CardContent>
            <ul className="divide-y divide-border">
              {docsLoading && documents.length === 0
                ? [1, 2, 3].map((i) => (
                    <li key={i} className="px-5 py-3.5">
                      <Skeleton className="h-5 w-2/3" />
                    </li>
                  ))
                : documents.slice(0, 6).map((doc) => (
                    <li key={doc.id} className="flex items-center gap-3 py-3 pl-5 pr-3">
                      <FileText size={18} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium" title={doc.name}>{doc.name}</p>
                        {doc.status === "PROCESSING" ? (
                          <div className="mt-1.5 flex items-center gap-2">
                            <Progress value={doc.progress ?? 0} className="max-w-40" aria-label={`Reading ${doc.name}`} />
                            <span className="text-xs tabular-nums text-muted-foreground">{doc.progress ?? 0}%</span>
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            {doc.pageCount ? `${doc.pageCount} pages, ` : ""}
                            {doc.size}
                          </p>
                        )}
                      </div>

                      {doc.status === "READY" && <Badge variant="success">Ready</Badge>}
                      {doc.status === "PROCESSING" && <Badge variant="pending">Reading</Badge>}
                      {doc.status === "FAILED" && <Badge variant="destructive">Couldn&apos;t read</Badge>}

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${doc.name}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            disabled={doc.status !== "READY"}
                            onSelect={() => {
                              setPickedIds([doc.id]);
                              window.scrollTo({ top: 0, behavior: "smooth" });
                              setTimeout(() => questionRef.current?.focus(), 300);
                            }}
                          >
                            <MessageSquare />
                            Ask about this document
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => router.push("/documents")}>
                            <FolderOpen />
                            Open in Documents
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </li>
                  ))}
            </ul>
          </CardContent>

          <CardFooter>
            <span className="inline-flex items-center gap-1.5">
              <Upload size={12} />
              Drop files here to upload
            </span>
            <Button variant="link" size="sm" className="h-auto px-0 text-xs text-foreground" asChild>
              <Link href="/documents">Manage all documents</Link>
            </Button>
          </CardFooter>
        </Card>

        {/* Conversations */}
        <Card aria-labelledby="chats-heading" className="min-w-0">
          <CardHeader>
            <CardTitle id="chats-heading">Recent conversations</CardTitle>
            <CardAction>
              <Button variant="ghost" size="sm" asChild>
                <Link href="/chat">See all</Link>
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {chatLoading && sessions.length === 0 ? (
              <div className="space-y-3 p-5">
                {[1, 2, 3].map((i) => <Skeleton key={i} className="h-5 w-3/4" />)}
              </div>
            ) : sessions.length === 0 ? (
              <div className="px-5 py-10 text-center text-sm text-muted-foreground">
                Your questions and answers will appear here.
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {sessions.slice(0, 6).map((chat) => (
                  <li key={chat.id}>
                    <button
                      type="button"
                      onClick={() => openChat(chat.id)}
                      className="flex w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-secondary/60 focus-visible:bg-secondary/60 focus-visible:outline-none"
                    >
                      <MessageSquare size={16} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate text-sm">{chat.title}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(chat.updatedAt)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
