import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const baseline = JSON.parse(await readFile(new URL("../release/lint-baseline.json", import.meta.url), "utf8"));
const legacyRule = "@typescript-eslint/no-explicit-any";
const allowed = new Map(Object.entries(baseline.findings));
const eslint = new ESLint({ cwd: root, ignorePatterns: ["dist/**", ".next/**"] });
const results = await eslint.lintFiles(["."]);
let known = 0;
let errors = 0;

for (const result of results) {
  const path = relative(root, result.filePath).split(sep).join("/");
  const lines = (result.source ?? (result.messages.length ? await readFile(result.filePath, "utf8") : "")).split(/\r?\n/);
  for (const message of result.messages) {
    if (message.severity !== 2) continue;
    const source = lines[message.line - 1] ?? "";
    const column = (message.column ?? 1) - 1;
    // Bind the exception to the exact line and token position, not just a file or a count.
    const fingerprint = createHash("sha256").update(source.slice(0, column).trimStart() + "\0" + source.slice(column).trimEnd()).digest("hex");
    const key = path + ":" + fingerprint;
    const count = allowed.get(key) ?? 0;
    if (!message.fatal && message.ruleId === legacyRule && count > 0) {
      allowed.set(key, count - 1);
      known++;
      console.log(`legacy lint debt: ${path}:${message.line}:${message.column} ${message.ruleId}`);
    } else {
      errors++;
      console.error(`${path}:${message.line ?? 0}:${message.column ?? 0} ${message.message} (${message.ruleId ?? "parser"})`);
    }
  }
}
const obsolete = [...allowed.values()].reduce((sum, count) => sum + count, 0);
console.log(`Lint gate: ${errors} new/blocking errors, ${known} existing explicit-any findings noticed, ${obsolete} resolved baseline entries.`);
if (obsolete) {
  console.error("Remove resolved lint baseline entries in the same change so the debt can only decrease.");
}
if (errors || obsolete) process.exitCode = 1;
