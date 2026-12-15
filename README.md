# cstack

Minimal, user-agnostic agent framework built from scratch for **Claude Code**, **Codex**, and **Antigravity** (macOS & Windows).

Zero runtime dependencies, zero forked upstream skills, zero bundled bloat. Skills and session rules are added only as real problems earn their place.

## Layout

- `hooks/session-start.mjs`: Cross-platform `SessionStart` hook for `claude`, `codex`, and `antigravity`. Injects `hooks/session-start-context.md` (if non-empty).
- `hooks/session-start-context.md`: Shared guidance on user outcomes, verification, and recording material observations.
- `skills/`: Framework skills synced cleanly across Claude Code, Codex, and Antigravity (starts empty).
- `agents/`: Optional subagent definitions (starts empty).
- `bin/cstack.mjs`: Zero-dependency installer (`install`, `update`, `disable`, `doctor`).

## Install & Verify

```sh
npx -y github:Camgineer/cstack install
npx -y github:Camgineer/cstack doctor
```

Or from a local checkout while developing:

```sh
node bin/cstack.mjs install
node bin/cstack.mjs doctor
```

`doctor` compares the installed hook’s output for all three runtimes with the packaged instructions. It cannot tell whether agents follow them. Remove guidance when agents reliably achieve the same outcomes without it on comparable tasks.

## Local observations

The session hook asks agents to record material feedback and deviations once. Capture depends on the agent following the instruction. To append manually from a checkout, pass type, project, harness, model, expected behavior, actual behavior, lesson and impact in order.

```sh
node hooks/observe.mjs correction demo codex unknown "Use existing tools" "Added a dependency" "Check built-ins first" "Required rework"
```

Types are `correction`, `deviation`, `discovery` and `positive_feedback`. Each row starts with the UTC time of recording. Tabs and line breaks become spaces. Spreadsheet formula prefixes get a leading apostrophe.

The first entry creates a user-owned file at `$XDG_STATE_HOME/cstack/observations.tsv` (default `~/.local/state/cstack/observations.tsv`) or `%LOCALAPPDATA%\cstack\observations.tsv` on Windows. Keep the state directory outside managed installations and synced folders. The writer only appends. Install, update and disable leave the log alone. cstack never transmits it.

## Disable / Remove

```sh
npx -y github:Camgineer/cstack disable
```

Removes `cstack` hooks, plugins, and `cstack`-managed skills while leaving other hooks and user skills untouched.

## License

MIT
