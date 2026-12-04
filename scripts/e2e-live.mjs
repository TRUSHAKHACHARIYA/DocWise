// End-to-end check of a deployed DocWise, in a real browser.
// Catches what unit tests can't: CORS, cookies vs. tokens across sites,
// streaming, and broken pages after a deploy.
//
//   E2E_FRONTEND_URL  default https://doc-wise-iota.vercel.app
//   E2E_BACKEND_URL   default https://docwise-backend-production.up.railway.app
//   E2E_EMAIL / E2E_PASSWORD   a verified account with at least one READY document
//   E2E_QUESTION      default "Summarise this document in one sentence."
//   E2E_SKIP_CHAT=1   skip the chat question (saves monthly question quota)
//   E2E_STRICT_DEEP=1 fail when /readyz/deep reports a broken service
//   E2E_SCREENSHOT_DIR where to save e2e-failure.png (default: current dir)
//
// Usage: node scripts/e2e-live.mjs
import { chromium } from "playwright";

const FRONTEND = (process.env.E2E_FRONTEND_URL || "https://doc-wise-iota.vercel.app").replace(/\/+$/, "");
const BACKEND = (process.env.E2E_BACKEND_URL || "https://docwise-backend-production.up.railway.app").replace(/\/+$/, "");
const EMAIL = process.env.E2E_EMAIL;
const PASSWORD = process.env.E2E_PASSWORD;
const QUESTION = process.env.E2E_QUESTION || "Summarise this document in one sentence.";

const results = [];
const problems = [];
let failed = false;

async function step(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push(`PASS ${name} (${Date.now() - started} ms)${detail ? ` - ${detail}` : ""}`);
  } catch (error) {
    failed = true;
    results.push(`FAIL ${name}: ${error.message.split("\n")[0]}`);
    throw error;
  }
}

async function main() {
  if (!EMAIL || !PASSWORD) {
    console.error("Set E2E_EMAIL and E2E_PASSWORD (a verified test account with a READY document).");
    process.exit(2);
  }

  await step("backend health", async () => {
    const res = await fetch(`${BACKEND}/healthz`);
    if (!res.ok) throw new Error(`/healthz returned ${res.status}`);
  });

  await step("service diagnostics", async () => {
    const res = await fetch(`${BACKEND}/readyz/deep`);
    const body = await res.json().catch(() => ({}));
    const broken = Object.entries(body.checks || {}).filter(([, c]) => !c.ok).map(([k, c]) => `${k}: ${c.error}`);
    if (broken.length && process.env.E2E_STRICT_DEEP === "1") throw new Error(broken.join(" | "));
    return broken.length ? `degraded -> ${broken.join(" | ")}` : "all services ok";
  });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  page.on("pageerror", (e) => problems.push(`page error on ${new URL(page.url()).pathname}: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && /CORS|blocked|Failed to fetch/i.test(m.text())) problems.push(`console: ${m.text().slice(0, 300)}`);
  });
  page.on("response", (r) => {
    const url = r.url();
    // A 401 on /auth/refresh before login is expected.
    if (/\/api\//.test(url) && r.status() >= 400 && !/\/auth\/refresh$/.test(url)) {
      problems.push(`${r.status()} ${r.request().method()} ${url.replace(/^https?:\/\/[^/]+/, "")}`);
    }
  });
  const noProblems = (where) => {
    if (problems.length) throw new Error(`${where}: ${problems.join(" ; ")}`);
  };

  try {
    await step("landing page", async () => {
      await page.goto(FRONTEND, { waitUntil: "networkidle", timeout: 60000 });
      if (await page.getByText("Application error").isVisible().catch(() => false)) throw new Error("client-side crash");
      noProblems("landing");
    });

    await step("sign in", async () => {
      await page.goto(`${FRONTEND}/login`, { waitUntil: "networkidle" });
      await page.fill("input[type=email]", EMAIL);
      await page.fill("input[type=password]", PASSWORD);
      await page.click("button[type=submit]");
      await page.waitForURL(/\/(dashboard|documents|chat)/, { timeout: 30000 });
      noProblems("sign in");
    });

    let docName = "";
    await step("documents list", async () => {
      await page.goto(`${FRONTEND}/documents`, { waitUntil: "networkidle" });
      await page.waitForTimeout(1500);
      const ready = page.locator("button[title='Show details']");
      if ((await ready.count()) === 0) throw new Error("no documents on this account; upload one first");
      docName = (await ready.first().innerText()).trim();
      noProblems("documents");
      return docName;
    });

    await step("document detail", async () => {
      await page.locator("button[title='Show details']").first().click();
      await page.getByText("Searchable sections").first().waitFor({ timeout: 15000 });
      await page.keyboard.press("Escape");
      noProblems("detail");
    });

    if (process.env.E2E_SKIP_CHAT !== "1") {
      await step("chat answer streams into the page", async () => {
        await page.goto(`${FRONTEND}/chat`, { waitUntil: "networkidle" });
        await page.getByText(docName, { exact: false }).first().click();
        await page.getByRole("button", { name: "New Conversation", exact: true }).last().click();
        const box = page.locator("textarea[placeholder^='Ask anything']").first();
        await box.waitFor({ timeout: 15000 });
        await page.waitForTimeout(1500); // let the new conversation finish opening
        await box.click();
        await box.pressSequentially(QUESTION, { delay: 10 });
        await page.keyboard.press("Enter");
        // The assistant's answer bubble must hold real text, not stay empty.
        const answer = await page
          .waitForFunction(() => {
            for (const copy of document.querySelectorAll("button[title='Copy to clipboard']")) {
              const bubble = copy.closest("div.mt-4")?.previousElementSibling;
              const text = bubble?.textContent?.trim() || "";
              if (text.length > 10) return text;
            }
            return false;
          }, null, { timeout: 90000 })
          .then((h) => h.jsonValue())
          .catch(() => "");
        noProblems("chat");
        if (!answer) throw new Error("no answer text appeared within 90 s");
        return `"${answer.slice(0, 80)}${answer.length > 80 ? "..." : ""}"`;
      });
    }

    await step("other pages load", async () => {
      for (const path of ["/dashboard", "/workspaces", "/compare", "/settings"]) {
        await page.goto(`${FRONTEND}${path}`, { waitUntil: "networkidle" });
        if (await page.getByText("Application error").isVisible().catch(() => false)) throw new Error(`${path} crashed`);
      }
      noProblems("pages");
    });
  } catch (error) {
    // Keep a picture of the failure (uploaded as a CI artifact).
    const dir = process.env.E2E_SCREENSHOT_DIR || ".";
    await page.screenshot({ path: `${dir}/e2e-failure.png`, fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await browser.close();
  }
}

main()
  .catch(() => {})
  .finally(() => {
    console.log(results.join("\n"));
    if (problems.length) console.log("\nProblems seen:\n- " + [...new Set(problems)].join("\n- "));
    console.log(failed ? "\nLive E2E FAILED" : "\nLive E2E passed");
    process.exit(failed ? 1 : 0);
  });
