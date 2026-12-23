// Measures how good DocWise's answers are, on a running copy with a real AI.
// Uploads the fictional documents in backend/evals/documents, asks the golden
// questions, and scores each answer:
//   answer   - says what the document says (or, when the document doesn't say, admits it)
//   passage  - the passage that proves it was among the sources
//   citation - the answer cites that passage, e.g. [2]
//
//   E2E_BACKEND_URL           default https://docwise-backend-production.up.railway.app
//   E2E_EMAIL / E2E_PASSWORD  a verified account with room for 5 documents and 32 questions
//   EVAL_MIN_PASS_RATE        default 0.85
//   EVAL_CONCURRENCY          questions asked at once, default 4 (use 1 on a rate-limited free AI tier)
//   EVAL_DELAY_MS             pause after each question, default 0
//
// Usage: npm run eval:live    (removes the documents and chats it created)
import fs from "node:fs";
import path from "node:path";

const API = (process.env.E2E_BACKEND_URL || "https://docwise-backend-production.up.railway.app").replace(/\/+$/, "") + "/api";
const { E2E_EMAIL: email, E2E_PASSWORD: password } = process.env;
const MIN = Number(process.env.EVAL_MIN_PASS_RATE ?? "0.85");
const CONCURRENCY = Math.max(1, Number(process.env.EVAL_CONCURRENCY ?? "4"));
const DELAY = Number(process.env.EVAL_DELAY_MS ?? "0");
const EVALS = path.join(import.meta.dirname, "..", "backend", "evals");
const NO_ANSWER = /don.t have (enough )?information|not (contain|mention|specif|state|provid|includ|say)|does(n.t| not) (contain|mention|specify|state|provide|include|say)|no (information|mention)|cannot (find|answer)|can.t (find|answer)|unable to/i;

if (!email || !password) {
  console.error("Set E2E_EMAIL and E2E_PASSWORD (a verified account).");
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (text) => text.replace(/\s+/g, " ").toLowerCase();
let token = "";

async function signIn() {
  const res = await fetch(`${API}/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password }) });
  if (!res.ok) throw new Error(`Sign-in failed (HTTP ${res.status})`);
  token = (await res.json()).accessToken;
}

async function call(method, route, body, retry = true) {
  const form = body instanceof FormData;
  const res = await fetch(API + route, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body && !form ? { "content-type": "application/json" } : {}) },
    body: form ? body : body && JSON.stringify(body),
  });
  // Access tokens last 15 minutes, which a slow run can exceed.
  if (res.status === 401 && retry) { await signIn(); return call(method, route, body, false); }
  if (!res.ok) throw new Error(`${method} ${route}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res;
}

async function upload(name) {
  const form = new FormData();
  form.append("file", new Blob([fs.readFileSync(path.join(EVALS, "documents", `${name}.txt`))], { type: "text/plain" }), `eval-${name}.txt`);
  return (await (await call("POST", "/documents/upload", form)).json()).document.id;
}

async function waitUntilReady(ids) {
  for (let i = 0; i < 90; i++) {
    const { documents } = await (await call("GET", "/documents")).json();
    const mine = documents.filter((d) => ids.includes(d.id));
    const failed = mine.find((d) => d.status === "FAILED");
    if (failed) throw new Error(`${failed.name} could not be processed: ${failed.errorReason}`);
    if (mine.length === ids.length && mine.every((d) => d.status === "READY")) {
      if (mine.some((d) => /keyword/.test(d.detailedStatus ?? ""))) console.warn("Warning: embeddings are not working; only keyword search is used.");
      return;
    }
    await sleep(2000);
  }
  throw new Error("Documents were not ready after 3 minutes");
}

async function ask(sessionId, question) {
  const res = await call("POST", `/chat/${sessionId}/message`, { content: question });
  let answer = "";
  let sources = [];
  for (const line of (await res.text()).split("\n")) {
    if (!line.startsWith("data: ") || line.includes("[DONE]")) continue;
    const event = JSON.parse(line.slice(6));
    if (event.error) throw new Error(event.error);
    if (event.sources) sources = event.sources;
    if (event.text) answer += event.text;
  }
  return { answer, sources };
}

function score(item, { answer, sources }) {
  if (!item.evidence) return { answer: NO_ANSWER.test(answer), passage: true, citation: true };
  const holdsProof = (source) => source && flat(source.excerpt).includes(flat(item.evidence));
  const cited = [...answer.matchAll(/\[(?:Source )?(\d+)\]/gi)].map((m) => sources[Number(m[1]) - 1]);
  return {
    answer: !NO_ANSWER.test(answer) && item.answer.some((a) => flat(answer).includes(a.toLowerCase())),
    passage: sources.some(holdsProof),
    citation: cited.some(holdsProof),
  };
}

const golden = JSON.parse(fs.readFileSync(path.join(EVALS, "golden_qa.json"), "utf8"));
const documents = {};
const chats = [];
const rows = [];

async function cleanUp() {
  for (const id of chats) await call("DELETE", `/chat/${id}`).catch(() => {});
  for (const id of Object.values(documents)) await call("DELETE", `/documents/${id}`).catch((e) => console.warn(e.message));
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => cleanUp().finally(() => process.exit(130)));

try {
  await signIn();
  for (const name of new Set(golden.map((g) => g.document))) documents[name] = await upload(name);
  await waitUntilReady(Object.values(documents));

  const queue = golden.map((item, index) => ({ item, index }));
  const askNext = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { item, index } = next;
      // Every document is selected, so finding the right one is part of the test.
      let result;
      const started = Date.now();
      try {
        const { session } = await (await call("POST", "/chat", { documentIds: Object.values(documents) })).json();
        chats.push(session.id);
        const reply = await ask(session.id, item.question);
        result = { ...reply, scores: score(item, reply) };
      } catch (error) {
        result = { answer: "", error: error.message, scores: { answer: false, passage: false, citation: false } };
      }
      const status = result.scores.answer ? "PASS" : "FAIL";
      rows[index] = { id: item.id, question: item.question, status, latencyMs: Date.now() - started, scores: result.scores, answer: result.answer, error: result.error };
      console.log(`${status} ${item.id}${result.scores.citation ? "" : " (proof not cited)"}${status === "FAIL" ? `: ${result.error ?? result.answer.slice(0, 160)}` : ""}`);
      if (DELAY) await sleep(DELAY);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, askNext));
} finally {
  await cleanUp();
}

fs.mkdirSync(path.join(EVALS, "results"), { recursive: true });
fs.writeFileSync(path.join(EVALS, "results", "latest_run.json"), JSON.stringify(rows, null, 2));
const pct = (key) => `${Math.round((100 * rows.filter((r) => r.scores[key]).length) / rows.length)}%`;
const times = rows.map((r) => r.latencyMs).sort((a, b) => a - b);
console.log(`\nCorrect answers: ${pct("answer")}   Right passage found: ${pct("passage")}   Proof cited: ${pct("citation")}   Typical time: ${(times[times.length >> 1] / 1000).toFixed(1)} s`);
const rate = rows.filter((r) => r.status === "PASS").length / rows.length;
process.exit(rate >= MIN ? 0 : 1);
