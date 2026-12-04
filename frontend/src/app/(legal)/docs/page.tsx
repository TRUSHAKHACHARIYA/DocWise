import type { Metadata } from "next";
import Link from "next/link";
import { API_ORIGIN } from "@/lib/apiConfig";

export const metadata: Metadata = {
  title: "API reference | DocWise",
  description: "Upload documents, ask cited questions and compare documents with the DocWise API.",
};

function Code({ children }: { children: string }) {
  return (
    <pre className="mb-4 overflow-x-auto rounded-xl bg-slate-900 p-4 text-[13px] leading-6 text-slate-100">
      <code>{children.trim()}</code>
    </pre>
  );
}

function Endpoint({ method, path, children }: { method: string; path: string; children: React.ReactNode }) {
  return (
    <div className="mb-8">
      <h3 className="mb-2 font-mono text-[15px] font-semibold">
        <span className="mr-2 rounded bg-slate-200 px-1.5 py-0.5 text-xs dark:bg-slate-800">{method}</span>
        {path}
      </h3>
      {children}
    </div>
  );
}

export default function ApiDocsPage() {
  const base = `${API_ORIGIN}/api`;
  return (
    <article>
      <h1>API reference</h1>
      <p className="text-[var(--slate)]">Upload documents, ask questions with cited answers and compare documents from your own code.</p>

      <h2>Authentication</h2>
      <p>
        The API is included in the <strong>Pro</strong> and <strong>Enterprise</strong> plans. Create a key in{" "}
        <Link href="/settings/developer" className="underline">Settings → Developer</Link>; it is shown once and starts with{" "}
        <code>dw_</code>. Send it as a bearer token on every request. Your account&apos;s email must be verified, and the
        same plan limits (documents, questions per month) apply as in the app.
      </p>
      <Code>{`Authorization: Bearer dw_your_key`}</Code>
      <p>Base URL:</p>
      <Code>{base}</Code>

      <h2>Documents</h2>
      <Endpoint method="GET" path="/documents">
        <p>List your documents. Optional query: <code>folderId</code>, or <code>unfiled=true</code>.</p>
        <Code>{`curl ${base}/documents -H "Authorization: Bearer $DOCWISE_KEY"`}</Code>
      </Endpoint>
      <Endpoint method="POST" path="/documents/upload">
        <p>
          Upload one file as multipart field <code>file</code>: PDF, Word (.docx), plain text or an image (PNG, JPG, WebP),
          up to 10 MB. The response has <code>status: &quot;PROCESSING&quot;</code>; poll the document until it is{" "}
          <code>READY</code> (or <code>FAILED</code> with an <code>errorReason</code>).
        </p>
        <Code>{`curl ${base}/documents/upload -H "Authorization: Bearer $DOCWISE_KEY" -F "file=@contract.pdf"`}</Code>
      </Endpoint>
      <Endpoint method="POST" path="/documents/ingest-url">
        <p>Add a web page by URL. Body: <code>{`{ "url": "https://…" }`}</code></p>
      </Endpoint>
      <Endpoint method="GET" path="/documents/:id">
        <p>One document with its status, page and section counts, folder and failure reason.</p>
      </Endpoint>
      <Endpoint method="POST" path="/documents/:id/reprocess">
        <p>Run processing again for an uploaded file, e.g. after a failure.</p>
      </Endpoint>
      <Endpoint method="GET" path="/documents/:id/view">
        <p>A temporary (1 hour) download link for the original file: <code>{`{ "url": "…" }`}</code></p>
      </Endpoint>
      <Endpoint method="DELETE" path="/documents/:id">
        <p>Delete the document, its stored file and its search index entries.</p>
      </Endpoint>

      <h2>Questions with citations</h2>
      <Endpoint method="POST" path="/chat">
        <p>Start a conversation over some documents. Body: <code>{`{ "title": "Vendor review", "documentIds": ["…"] }`}</code>. Returns <code>{`{ "session": { "id": … } }`}</code>.</p>
      </Endpoint>
      <Endpoint method="POST" path="/chat/:sessionId/message">
        <p>
          Ask a question. Body: <code>{`{ "content": "What notice is needed to terminate?" }`}</code>. The answer streams back as
          Server-Sent Events: first the sources, then pieces of text, then <code>[DONE]</code>.
        </p>
        <Code>{`
data: {"sources":[{"title":"contract.pdf","excerpt":"Either party may terminate with 45 days…","page":2,"documentId":"…"}]}

data: {"text":"Either party needs to give "}

data: {"text":"45 days' written notice [Source 1]."}

data: [DONE]
`}</Code>
        <p>An error during generation arrives as <code>{`data: {"error":"…"}`}</code>.</p>
        <Code>{`
curl -N ${base}/chat/$SESSION_ID/message \\
  -H "Authorization: Bearer $DOCWISE_KEY" -H "Content-Type: application/json" \\
  -d '{"content":"What notice is needed to terminate?"}'
`}</Code>
      </Endpoint>
      <Endpoint method="GET" path="/chat/:sessionId">
        <p>The conversation with every message and its sources.</p>
      </Endpoint>
      <Endpoint method="GET" path="/chat">
        <p>List your conversations.</p>
      </Endpoint>

      <h2>Compare documents</h2>
      <Endpoint method="POST" path="/chat/compare">
        <p>
          Compare 2 to 5 documents. Body: <code>{`{ "documentIds": ["…", "…"], "focus": "termination and fees" }`}</code> (<code>focus</code> is
          optional). Returns a <code>summary</code> and a list of <code>differences</code>, each with the quoted passage from both documents.
        </p>
      </Endpoint>

      <h2>Account</h2>
      <Endpoint method="GET" path="/user/me">
        <p>Your plan and this month&apos;s usage (<code>questionsUsed</code>, <code>questionsLimit</code>, <code>docsUploaded</code>, <code>docsLimit</code>, storage).</p>
      </Endpoint>

      <h2>Errors</h2>
      <ul>
        <li><strong>400</strong>: invalid input; the body has <code>error</code> and often <code>details</code>.</li>
        <li><strong>401</strong>: missing, invalid or revoked API key.</li>
        <li><strong>403</strong>: plan limit reached (<code>Document limit reached</code>, <code>Question limit reached</code>), or <code>code: &quot;EMAIL_UNVERIFIED&quot;</code>.</li>
        <li><strong>404</strong>: not found, or it belongs to another account.</li>
        <li><strong>429</strong>: too many requests (100 per 15 minutes per account); wait and retry.</li>
      </ul>
    </article>
  );
}
