#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const home = homedir();
const dataDir = join(home, ".local", "share", "cstack");
const pluginDir = join(dataDir, "plugin");
const manifestPath = join(dataDir, "manifest.json");
const t3Home = process.env.T3CODE_HOME?.trim() || join(home, ".t3");
const claudeHome = process.env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude");
const codexHome = process.env.CODEX_HOME?.trim() || join(home, ".codex");
const geminiHome = join(home, ".gemini");

const PLUGIN_ITEMS = [
  ".antigravity-plugin",
  ".claude-plugin",
  "agents",
  "hooks",
  "hooks.json",
  "skills",
  "LICENSE",
  "README.md",
  "package.json",
];

function toPosix(p) {
  return p.split("\\").join("/");
}

function hookScriptPosix() {
  return toPosix(join(pluginDir, "hooks", "session-start.mjs"));
}

function isCstackCommand(cmd) {
  if (typeof cmd !== "string") return false;
  return cmd.includes("/cstack/plugin/hooks/session-start.mjs") || cmd.includes("\\cstack\\plugin\\hooks\\session-start.mjs");
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, value) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(value, null, 2) + "\n", "utf8");
}

function listSkillNames(root) {
  const dir = join(root, "skills");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, "SKILL.md")))
    .map((d) => d.name)
    .sort();
}

function listAgentFiles(root) {
  const dir = join(root, "agents");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith(".md"))
    .map((d) => d.name)
    .sort();
}

function listT3AntigravityInstances() {
  const base = join(t3Home, "userdata", "providers", "antigravity");
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(base, d.name, "config")))
    .map((d) => join(base, d.name));
}

function ensureRealDir(dir) {
  if (existsSync(dir)) {
    const stat = lstatSync(dir);
    if (stat.isSymbolicLink()) {
      unlinkSync(dir);
    } else if (stat.isDirectory()) {
      return;
    }
  }
  mkdirSync(dir, { recursive: true });
}

function copyPluginTo(dest) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  for (const item of PLUGIN_ITEMS) {
    const src = join(pkgRoot, item);
    if (existsSync(src)) {
      cpSync(src, join(dest, item), { recursive: true });
    }
  }
}

function upsertHookList(filePath, runtime, matcher) {
  const data = readJson(filePath, {});
  if (!data.hooks || typeof data.hooks !== "object") data.hooks = {};
  const list = Array.isArray(data.hooks.SessionStart) ? data.hooks.SessionStart : [];
  const filtered = [];
  for (const group of list) {
    const hooks = Array.isArray(group?.hooks) ? group.hooks.filter((h) => !isCstackCommand(h?.command)) : [];
    if (hooks.length > 0) filtered.push({ ...group, hooks });
  }
  const entry = {
    ...(matcher ? { matcher } : {}),
    hooks: [
      {
        type: "command",
        command: `node "${hookScriptPosix()}" ${runtime}`,
        timeout: 15,
      },
    ],
  };
  filtered.push(entry);
  data.hooks.SessionStart = filtered;
  writeJson(filePath, data);
}

function removeFromHookList(filePath) {
  if (!existsSync(filePath)) return;
  const data = readJson(filePath, null);
  if (!data || !data.hooks || !Array.isArray(data.hooks.SessionStart)) return;
  const filtered = [];
  for (const group of data.hooks.SessionStart) {
    const hooks = Array.isArray(group?.hooks) ? group.hooks.filter((h) => !isCstackCommand(h?.command)) : [];
    if (hooks.length > 0) filtered.push({ ...group, hooks });
  }
  if (filtered.length > 0) {
    data.hooks.SessionStart = filtered;
  } else {
    delete data.hooks.SessionStart;
  }
  writeJson(filePath, data);
}

function upsertGeminiHook(filePath) {
  const data = readJson(filePath, {});
  data.cstack = {
    SessionStart: [
      {
        type: "command",
        command: `node "${hookScriptPosix()}" antigravity`,
        timeout: 15,
      },
    ],
  };
  writeJson(filePath, data);
}

function removeGeminiHook(filePath) {
  if (!existsSync(filePath)) return;
  const data = readJson(filePath, null);
  if (!data || !("cstack" in data)) return;
  delete data.cstack;
  writeJson(filePath, data);
}

function syncManagedDir(targetDir, sourceDir, names, prevNames, isDir) {
  for (const oldName of prevNames) {
    if (!names.includes(oldName)) {
      rmSync(join(targetDir, oldName), { recursive: true, force: true });
    }
  }
  if (names.length === 0) return;
  mkdirSync(targetDir, { recursive: true });
  for (const name of names) {
    const dest = join(targetDir, name);
    rmSync(dest, { recursive: true, force: true });
    cpSync(join(sourceDir, name), dest, { recursive: isDir });
  }
}

function removeManagedDir(targetDir, prevNames) {
  for (const oldName of prevNames) {
    rmSync(join(targetDir, oldName), { recursive: true, force: true });
  }
}

function readVersion() {
  return readJson(join(pkgRoot, "package.json"), { version: "0.0.0" }).version;
}

function install() {
  const prev = readJson(manifestPath, { managedSkills: [], managedAgents: [] });
  const skills = listSkillNames(pkgRoot);
  const agents = listAgentFiles(pkgRoot);

  copyPluginTo(pluginDir);

  if (existsSync(claudeHome)) {
    upsertHookList(join(claudeHome, "settings.json"), "claude", "startup|resume|clear|compact");
    syncManagedDir(join(claudeHome, "skills"), join(pluginDir, "skills"), skills, prev.managedSkills || [], true);
    syncManagedDir(join(claudeHome, "agents"), join(pluginDir, "agents"), agents, prev.managedAgents || [], false);
  }

  if (existsSync(codexHome)) {
    upsertHookList(join(codexHome, "hooks.json"), "codex", null);
    syncManagedDir(join(codexHome, "skills"), join(pluginDir, "skills"), skills, prev.managedSkills || [], true);
  }

  const agInstances = listT3AntigravityInstances();
  for (const inst of agInstances) {
    const pluginsDir = join(inst, "config", "plugins");
    ensureRealDir(pluginsDir);
    copyPluginTo(join(pluginsDir, "cstack"));
  }

  if (existsSync(join(geminiHome, "config"))) {
    upsertGeminiHook(join(geminiHome, "config", "hooks.json"));
    syncManagedDir(join(geminiHome, "config", "skills"), join(pluginDir, "skills"), skills, prev.managedSkills || [], true);
  }

  writeJson(manifestPath, {
    version: readVersion(),
    installedAt: new Date().toISOString(),
    managedSkills: skills,
    managedAgents: agents,
  });

  console.log(`cstack ${readVersion()} installed to ${pluginDir}`);
  console.log(`  skills: ${skills.length}, agents: ${agents.length}, T3 Antigravity instances: ${agInstances.length}`);
}

function disable() {
  const prev = readJson(manifestPath, { managedSkills: [], managedAgents: [] });

  removeFromHookList(join(claudeHome, "settings.json"));
  removeManagedDir(join(claudeHome, "skills"), prev.managedSkills || []);
  removeManagedDir(join(claudeHome, "agents"), prev.managedAgents || []);

  removeFromHookList(join(codexHome, "hooks.json"));
  removeManagedDir(join(codexHome, "skills"), prev.managedSkills || []);

  for (const inst of listT3AntigravityInstances()) {
    rmSync(join(inst, "config", "plugins", "cstack"), { recursive: true, force: true });
  }

  removeGeminiHook(join(geminiHome, "config", "hooks.json"));
  removeManagedDir(join(geminiHome, "config", "skills"), prev.managedSkills || []);

  rmSync(dataDir, { recursive: true, force: true });
  console.log("cstack removed.");
}

function hasHookCommand(filePath) {
  const data = readJson(filePath, null);
  const list = data?.hooks?.SessionStart;
  if (!Array.isArray(list)) return false;
  return list.some((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => isCstackCommand(h?.command)));
}

function doctor() {
  let failed = 0;
  let warned = 0;
  const ok = (label, msg) => console.log(`  ok    ${label}: ${msg}`);
  const warn = (label, msg) => {
    warned += 1;
    console.log(`  warn  ${label}: ${msg}`);
  };
  const fail = (label, msg) => {
    failed += 1;
    console.log(`  FAIL  ${label}: ${msg}`);
  };

  const manifest = readJson(manifestPath, null);
  console.log(`cstack ${manifest?.version || "not installed"}`);

  const hookFile = join(pluginDir, "hooks", "session-start.mjs");
  if (existsSync(hookFile)) ok("plugin", pluginDir);
  else fail("plugin", `missing ${hookFile}`);

  if (existsSync(claudeHome)) {
    if (hasHookCommand(join(claudeHome, "settings.json"))) ok("claude", "SessionStart hook registered");
    else fail("claude", `missing SessionStart hook in ${join(claudeHome, "settings.json")}`);
  } else {
    warn("claude", `${claudeHome} not found`);
  }

  if (existsSync(codexHome)) {
    if (hasHookCommand(join(codexHome, "hooks.json"))) ok("codex", "SessionStart hook registered");
    else fail("codex", `missing SessionStart hook in ${join(codexHome, "hooks.json")}`);
    const tomlPath = join(codexHome, "config.toml");
    const toml = existsSync(tomlPath) ? readFileSync(tomlPath, "utf8") : "";
    if (/^\s*hooks\s*=\s*true\b/m.test(toml)) ok("codex config", "features.hooks = true");
    else warn("codex config", "features.hooks = true not found in config.toml");
  } else {
    warn("codex", `${codexHome} not found`);
  }

  const agInstances = listT3AntigravityInstances();
  if (agInstances.length === 0) {
    warn("antigravity T3", "no T3 Antigravity instances found");
  } else {
    for (const inst of agInstances) {
      const p = join(inst, "config", "plugins", "cstack", "hooks.json");
      if (existsSync(p)) ok("antigravity T3", p);
      else fail("antigravity T3", `missing ${p}`);
    }
  }

  if (existsSync(join(geminiHome, "config"))) {
    const ghooks = readJson(join(geminiHome, "config", "hooks.json"), {});
    if (ghooks?.cstack?.SessionStart) ok("antigravity CLI", "cstack SessionStart hook registered");
    else fail("antigravity CLI", `missing cstack group in ${join(geminiHome, "config", "hooks.json")}`);
  }

  if (existsSync(hookFile)) {
    const expected = readFileSync(join(pkgRoot, "hooks", "session-start-context.md"), "utf8")
      .trim().replaceAll("\r\n", "\n").replace("{{observer}}", () => join(dirname(realpathSync(hookFile)), "observe.mjs"));
    for (const rt of ["claude", "codex", "antigravity"]) {
      const label = `hook test (${rt})`;
      const res = spawnSync(process.execPath, [hookFile, rt], { encoding: "utf8" });
      if (res.status !== 0) {
        fail(label, `exit ${res.status}: ${(res.stderr || "").trim()}`);
        continue;
      }
      let context = res.stdout;
      if (rt === "antigravity") {
        try {
          const steps = JSON.parse(context)?.injectSteps;
          context = Array.isArray(steps) && steps[0]?.systemMessage?.systemMessage;
        } catch {
          fail(label, "invalid JSON");
          continue;
        }
      }
      if (typeof context !== "string" || !context.trim()) {
        fail(label, "missing SessionStart context");
      } else if (context.trim().replaceAll("\r\n", "\n") !== expected) {
        fail(label, "SessionStart context differs from packaged instructions");
      } else {
        ok(label, "SessionStart context matches packaged instructions");
      }
    }
  }

  console.log(`\n${failed === 0 ? "Every check passes" : `${failed} check(s) failed`}, ${warned} warning(s).`);
  process.exit(failed === 0 ? 0 : 1);
}

const cmd = process.argv[2] || "status";
if (cmd === "install" || cmd === "update") install();
else if (cmd === "disable" || cmd === "uninstall") disable();
else if (cmd === "doctor" || cmd === "status") doctor();
else {
  console.error(`Usage: cstack <install|update|disable|doctor|status>`);
  process.exit(2);
}
