#!/usr/bin/env node
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const home = homedir();
const data = join(home, ".local", "share", "cstack");
const shared = join(home, ".agents", "AGENTS.md");
const claude = process.env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude");
const codex = process.env.CODEX_HOME?.trim() || join(home, ".codex");
const gemini = join(home, ".gemini");
const providers = join(process.env.T3CODE_HOME?.trim() || join(home, ".t3"), "userdata", "providers", "antigravity");
const cmd = process.argv[2] || "status";
const disable = ["disable", "uninstall"].includes(cmd);
const doctor = ["doctor", "status"].includes(cmd);
const changes = new Map();

function read(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1) throw Error(`Unsafe file: ${path}`);
  const bytes = readFileSync(path);
  const value = bytes.toString();
  if (!bytes.equals(Buffer.from(value)) || value.includes("\0")) throw Error(`Expected UTF-8: ${path}`);
  return value;
}

function plan(path, before, after) {
  if (before !== after) changes.set(path, { before, after });
}

function apply() {
  for (const [path, { before, after }] of changes) {
    if (read(path) !== before) throw Error(`File changed during setup: ${path}`);
    if (after === null) {
      unlinkSync(path);
    } else {
      mkdirSync(dirname(path), { recursive: true });
      const tmp = `${path}.${randomUUID()}`;
      const mode = before === null ? 0o600 : lstatSync(path).mode & 0o777;
      writeFileSync(tmp, after, { flag: "wx", mode });
      try {
        renameSync(tmp, path);
      } catch (error) {
        unlinkSync(tmp);
        throw error;
      }
    }
  }
}

function digest(text) {
  return createHash("sha256").update(text.replaceAll("\r\n", "\n")).digest("hex");
}

function instructions() {
  const guidance = read(join(root, "instructions", "AGENTS.md"))?.trim();
  if (!guidance) throw Error("Missing packaged guidance");
  const files = new Map();
  function file(path) {
    const target = existsSync(path) ? realpathSync(path) : resolve(path);
    if (!/\.md$/i.test(target)) throw Error(`Unexpected instruction target: ${path}`);
    if (files.has(target)) return files.get(target);
    const before = read(target);
    const text = before ?? "";
    const block = /(?:^|(?:\r?\n){2})<!-- cstack (new|append) ([a-f0-9]{64}) -->\r?\n([\s\S]*?)\r?\n<!-- \/cstack -->\r?\n/.exec(text);
    const personal = block ? text.replace(block[0], "") : text;
    if (/<!-- \/?cstack\b/.test(personal) || (block && digest(block[3]) !== block[2])) {
      throw Error(`Edited or duplicate cstack instructions: ${path}`);
    }
    const entry = { target, before, personal, created: before === null || block?.[1] === "new" };
    files.set(target, entry);
    return entry;
  }

  const common = file(shared);
  common.active = true;
  const instances = existsSync(providers) ? readdirSync(providers).map(name => join(providers, name))
    .filter(dir => existsSync(join(dir, "config"))) : [];
  let count = 0;

  function activate(path, runtime, extras = []) {
    count++;
    const main = file(path);
    const entries = [main, ...extras.filter(p => existsSync(p)).map(file)];
    if (disable) return;
    let imports = 0;
    for (const entry of entries) {
      if (entry === common) imports++;
      if (runtime === "codex") continue;
      for (const [, include, plain] of entry.personal.matchAll(/(?:^|\s)@(?:\[[^\]]*\]\(([^)]+)\)|((?:\\ |[^\s\[])+))/g)) {
        const ref = include || plain.replaceAll("\\ ", " ");
        const dest = resolve(dirname(entry.target), ref.replace(/^~[\\/]/, () => home + "/"));
        if (dest !== shared && (!existsSync(dest) || realpathSync(dest) !== common.target)) continue;
        if (runtime === "claude" && !plain) continue;
        if (runtime === "antigravity" && !include) throw Error(`Antigravity requires @[label](path) in ${path}`);
        if (runtime === "gemini" && include) throw Error(`Gemini CLI requires @path in ${path}`);
        imports++;
      }
    }
    if (imports > 1) throw Error(`Duplicate shared instructions: ${path}`);
    const source = imports ? common : main;
    source.active = true;
    const content = source === main ? main.personal : main.personal + source.personal;
    if (runtime === "antigravity" && Buffer.byteLength(content + guidance) + 128 > 24000) {
      throw Error(`Antigravity rule exceeds 24 KB: ${path}`);
    }
    if (doctor) console.log(`${runtime}: ${path} -> ${source.target}`);
  }

  if (existsSync(codex)) {
    const base = join(codex, "AGENTS.md");
    const override = join(codex, "AGENTS.override.md");
    file(base);
    activate(file(override).personal.trim() ? override : base, "codex");
  }
  if (existsSync(claude)) activate(join(claude, "CLAUDE.md"), "claude");
  for (const dir of [gemini, ...instances]) {
    if (!existsSync(dir)) continue;
    const path = join(dir, "GEMINI.md");
    const agy = dir !== gemini || existsSync(join(dir, "config")) || existsSync(join(dir, "antigravity-cli"))
      || instances.some(instance => file(join(instance, "GEMINI.md")) === file(path));
    if (agy) activate(path, "antigravity", [join(dir, "AGENTS.md"), join(dir, "config", "AGENTS.md"), join(dir, "config", "GEMINI.md")]);
    if (!agy || existsSync(join(dir, "settings.json"))) activate(path, "gemini");
  }
  if (!count && !disable) throw Error("No provider homes found");

  for (const { target, personal, created, before, active } of files.values()) {
    let after = created && !personal ? null : personal;
    if (!disable && active) {
      const eol = personal.includes("\r\n") ? "\r\n" : "\n";
      const block = `${personal ? "\n\n" : ""}<!-- cstack ${created ? "new" : "append"} ${digest(guidance)} -->\n${guidance}\n<!-- /cstack -->\n`;
      after = personal + block.replaceAll("\n", eol);
    }
    plan(target, before, after);
  }
  return instances;
}

function parseJson(path, text) {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw Error(`Invalid JSON: ${path}`);
  }
}

function migrate(path, runtime, plugin = false) {
  if (!existsSync(path)) return;
  const before = read(path);
  const settings = parseJson(path, before);
  const agy = runtime === "antigravity";
  const group = agy ? settings?.cstack : settings?.hooks;
  if (!Array.isArray(group?.SessionStart)) return;
  const script = join(data, "plugin", "hooks", "session-start.mjs").replaceAll("\\", "/");
  const command = plugin ? "node ./hooks/session-start.mjs antigravity" : `node "${script}" ${runtime}`;
  const keep = hook => hook?.type !== "command" || hook.command !== command;
  const list = group.SessionStart;
  const remaining = agy ? list.filter(keep) : list.flatMap(entry => {
    if (!Array.isArray(entry?.hooks)) return [entry];
    const hooks = entry.hooks.filter(keep);
    if (hooks.length === entry.hooks.length) return [entry];
    return hooks.length ? [{ ...entry, hooks }] : [];
  });
  if (JSON.stringify(remaining) === JSON.stringify(list)) return;
  if (remaining.length) group.SessionStart = remaining;
  else delete group.SessionStart;
  if (agy && !Object.keys(group).length) delete settings.cstack;
  plan(path, before, plugin && !Object.keys(settings).length ? null : JSON.stringify(settings, null, 2) + "\n");
}

function main() {
  if (!doctor && !disable && !["install", "update"].includes(cmd)) {
    console.error("Usage: cstack <install|update|disable|doctor|status>");
    process.exitCode = 2;
    return;
  }
  const writer = join(data, "observe.mjs");
  const source = read(join(root, "hooks", "observe.mjs"));
  const installed = read(writer);
  if (!source || (installed !== null && installed !== source)) throw Error("Missing or modified observation writer");
  if (!disable) plan(writer, installed, source);
  const instances = instructions();
  migrate(join(claude, "settings.json"), "claude");
  migrate(join(codex, "hooks.json"), "codex");
  for (const dir of [gemini, ...instances]) {
    migrate(join(dir, "config", "hooks.json"), "antigravity");
    const plugin = join(dir, "config", "plugins", "cstack");
    const manifest = join(plugin, ".antigravity-plugin", "plugin.json");
    if (existsSync(manifest) && parseJson(manifest, read(manifest))?.name === "cstack") {
      migrate(join(plugin, "hooks.json"), "antigravity", true);
    }
  }
  if (doctor) {
    for (const path of changes.keys()) console.error(`FAIL: missing or stale instructions, writer or legacy registration in ${path}`);
    if (changes.size) process.exitCode = 1;
    else console.log("Native instruction files and observation writer match. Runtime loading is unverified.");
    return;
  }
  if (disable) plan(writer, installed, null);
  apply();
  console.log(disable ? "cstack disabled" : "cstack installed");
}

try {
  main();
} catch (error) {
  console.error(`cstack: ${error.message}`);
  process.exitCode = 1;
}
