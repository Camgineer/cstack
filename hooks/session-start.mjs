#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const runtime = process.argv[2] || "";
if (!["claude", "codex", "antigravity"].includes(runtime)) {
  process.stderr.write(`session-start.mjs: unknown runtime "${runtime}" (expected claude, codex, or antigravity)\n`);
  process.exit(2);
}

const here = dirname(fileURLToPath(import.meta.url));
const contextPath = join(here, "session-start-context.md");
const configRoot = process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), ".config");
const sheetPath = join(configRoot, "cstack", "models.md");

function readOptional(filePath) {
  try {
    return readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  } catch {
    return "";
  }
}

const rawContext = readOptional(contextPath).trim();
const rawSheet = readOptional(sheetPath);

let hookOff = false;
const sheetLines = [];
let roleCount = 0;

for (const rawLine of rawSheet.split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line) continue;
  if (line === "session hook: off") {
    hookOff = true;
    continue;
  }
  if (/^# (defaults|budget):/.test(line)) {
    sheetLines.push(line);
    continue;
  }
  if (line.startsWith("#")) continue;
  sheetLines.push(line);
  roleCount += 1;
}

const parts = [];
if (!hookOff) {
  if (rawContext) parts.push(rawContext);
  if (roleCount > 0) {
    parts.push(`Model sheet (${sheetPath}):\n${sheetLines.join("\n")}`);
  }
}

const payload = parts.join("\n\n");

if (runtime === "antigravity") {
  if (!payload) {
    process.stdout.write("{}\n");
  } else {
    process.stdout.write(JSON.stringify({ injectSteps: [{ systemMessage: { systemMessage: payload } }] }) + "\n");
  }
} else if (payload) {
  process.stdout.write(payload + "\n");
}
