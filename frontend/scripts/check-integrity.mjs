// Repository integrity check.
//
// In Nov 2026 a stolen GitHub token was used to force-push rewritten commits
// onto several branches. The rewritten commits kept the original author, date
// and message but added an obfuscated JavaScript payload, hidden by:
//   - appending it after a long run of spaces at the end of postcss.config.mjs
//     and of new extension-less `init` files,
//   - prefixing package.json scripts with `node init`,
//   - a hidden .vscode/tasks.json task with `runOn: folderOpen` that ran a
//     fake font file (`fa-solid-600.ttf`) with node.
// On 4 Dec 2026 a forged merge on `main` repeated this and also edited
// .gitignore: it dropped `.env`, `.env.local` and `.vscode/` and added
// `config.bat`.
// This check fails CI if any of those patterns reappear.
//
// With `--walk` it checks the files in the current folder without needing git.
// Railway (backend/railway*.json) and Vercel (frontend/vercel.json) run it that
// way before `npm run build`, so infected code is never built or deployed. Each
// builds from its own folder, so backend/scripts and frontend/scripts hold
// identical copies of this file: edit scripts/check-integrity.mjs, then copy it.
// It expects a fresh checkout: after a local frontend build it also flags the
// generated, git-ignored files in public/ (sw.js, workbox-*.js, pdfjs/).
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const walkMode = process.argv.includes("--walk");
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "coverage"]);

function walk(dir) {
  return fs.readdirSync(dir || ".", { withFileTypes: true }).flatMap((entry) => {
    const file = dir ? `${dir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : walk(file);
    return entry.isFile() ? [file] : [];
  });
}

const files = walkMode
  ? walk("")
  : execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);

const problems = [];
const codeExt = /\.(m?[jt]sx?|c[jt]s|json|ya?ml|css)$/;
const MAX_CODE_LINE = 1000;

for (const file of files) {
  if (!fs.existsSync(file)) continue;
  const base = file.split("/").pop();

  if (file === ".gitignore" && !walkMode) {
    const entries = fs.readFileSync(file, "utf8").split(/\r?\n/).map((l) => l.trim());
    for (const required of [".env", ".vscode/"]) {
      if (!entries.includes(required)) problems.push(`${file}: no longer ignores '${required}'`);
    }
    if (entries.includes("config.bat")) problems.push(`${file}: ignores 'config.bat', a file the payload drops`);
  }
  if (base === "init") problems.push(`${file}: unexpected extension-less 'init' script`);
  if (file.startsWith(".vscode/") && base === "tasks.json") {
    const text = fs.readFileSync(file, "utf8");
    if (/folderOpen/.test(text)) problems.push(`${file}: task runs automatically on folder open`);
  }
  if (/\.(ttf|woff2?|eot|otf)$/.test(file)) {
    const head = fs.readFileSync(file).subarray(0, 64).toString("latin1");
    if (/^\s*(\(function|var |const |let |function|!function)/.test(head)) {
      problems.push(`${file}: font file contains JavaScript`);
    }
  }
  if (base === "package.json") {
    const scripts = JSON.parse(fs.readFileSync(file, "utf8")).scripts ?? {};
    for (const [name, cmd] of Object.entries(scripts)) {
      if (/\bnode\s+(\.\/)?init\b/.test(cmd)) problems.push(`${file}: script '${name}' runs 'node init'`);
    }
  }
  if (codeExt.test(file) && base !== "package-lock.json") {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (line.length > MAX_CODE_LINE) problems.push(`${file}:${i + 1}: line is ${line.length} chars (possible hidden payload)`);
      else if (/\S {100,}\S/.test(line)) problems.push(`${file}:${i + 1}: long run of spaces hides trailing code`);
    });
  }
}

if (!walkMode) {
  const original = fs.readFileSync("scripts/check-integrity.mjs", "utf8");
  for (const copy of ["backend/scripts/check-integrity.mjs", "frontend/scripts/check-integrity.mjs"]) {
    if (!fs.existsSync(copy) || fs.readFileSync(copy, "utf8") !== original) {
      problems.push(`${copy}: missing or different from scripts/check-integrity.mjs`);
    }
  }
}

if (problems.length) {
  console.error("Integrity check FAILED:");
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}
console.log(`Integrity check passed (${files.length} files).`);
