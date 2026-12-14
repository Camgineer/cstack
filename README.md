# cstack

Minimal, user-agnostic agent framework built from scratch for **Claude Code**, **Codex**, and **Antigravity** (macOS & Windows).

Zero runtime dependencies, zero forked upstream skills, zero bundled bloat. Skills and session rules are added only as real problems earn their place.

## Layout

- `hooks/session-start.mjs`: Cross-platform `SessionStart` hook for `claude`, `codex`, and `antigravity`. Injects `hooks/session-start-context.md` (if non-empty) and the user's local `~/.config/cstack/models.md` (if present). Add `session hook: off` to `models.md` to disable injection.
- `hooks/session-start-context.md`: Shared always-on session instructions (starts empty).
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

## Disable / Remove

```sh
npx -y github:Camgineer/cstack disable
```

Removes `cstack` hooks, plugins, and `cstack`-managed skills while leaving other hooks, user skills, and `~/.config/cstack/models.md` untouched.

## License

MIT
