import { appendFileSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";

const fields = process.argv.slice(2).map(value => value.replace(/[\t\r\n]+/g, " ").trim());
if (fields.length !== 8 || fields.some(value => !value) ||
    !["correction", "deviation", "discovery", "positive_feedback"].includes(fields[0])) {
  console.error("Usage: node observe.mjs <correction|deviation|discovery|positive_feedback> <project> <harness> <model> <expected> <actual> <lesson> <impact>");
  process.exit(2);
}

const home = homedir();
const base = process.platform === "win32"
  ? process.env.LOCALAPPDATA || join(home, "AppData", "Local")
  : process.env.XDG_STATE_HOME || join(home, ".local", "state");
if (!isAbsolute(base)) throw new Error("State directory must be absolute");
const dir = join(base, "cstack");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const managed = join(home, ".local", "share", "cstack");
const offset = relative(existsSync(managed) ? realpathSync(managed) : managed, realpathSync(dir));
if (!isAbsolute(offset) && offset !== ".." && !offset.startsWith(".." + sep)) {
  throw new Error("State directory overlaps the managed installation");
}

const file = join(dir, "observations.tsv");
const header = Buffer.from("timestamp\ttype\tproject\tharness\tmodel\texpected\tactual\tlesson\timpact\n");
const row = [new Date().toISOString(), ...fields.map(value => /^[=+@-]/.test(value) ? "'" + value : value)].join("\t") + "\n";
try {
  appendFileSync(file, header.toString() + row, { flag: "ax", mode: 0o600 });
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  if (!lstatSync(file).isFile()) throw new Error("Expected a regular file");
  const fd = openSync(file, constants.O_RDWR | constants.O_APPEND | constants.O_NOFOLLOW);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1) throw new Error("Expected a single regular file");
    const first = Buffer.alloc(header.length);
    const last = Buffer.alloc(1);
    readSync(fd, first, 0, first.length, 0);
    readSync(fd, last, 0, 1, stat.size - 1);
    if (!first.equals(header) || last[0] !== 10) throw new Error("Unexpected TSV header or incomplete final line");
    appendFileSync(fd, row);
  } finally {
    closeSync(fd);
  }
}
console.log(file);
