#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const runtime = process.argv[2] || "";
if (!["claude", "codex", "antigravity"].includes(runtime)) {
  process.stderr.write(`session-start.mjs: unknown runtime "${runtime}" (expected claude, codex, or antigravity)\n`);
  process.exit(2);
}

const here = dirname(fileURLToPath(import.meta.url));
const contextPath = join(here, "session-start-context.md");

let payload = "";
try {
  payload = readFileSync(contextPath, "utf8").replace(/^\uFEFF/, "").trim().replace("{{observer}}", () => join(here, "observe.mjs"));
} catch {}

if (runtime === "antigravity") {
  if (!payload) {
    process.stdout.write("{}\n");
  } else {
    process.stdout.write(JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: payload } }] }) + "\n");
  }
} else if (payload) {
  process.stdout.write(payload + "\n");
}
