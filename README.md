# cstack

[AGENTS.md](instructions/AGENTS.md) holds the guidance that applies to every task. Choose the smallest complete solution. When uncertain, test the key assumption end to end. Keep task-specific instructions in skills. Add a hook only when code must run on an event. None are installed by default.

Remove guidance when comparable tasks reliably succeed without it.

## Automatic review

The shared instructions ask the agent to check consequential claims as they arise. If uncertainty could still change the decision, the agent seeks a fresh reviewer without waiting for a request. For example, a budget recommendation may hinge on whether a campaign caused extra sales. A migration may hinge on whether older clients can still write safely. Routine edits need no extra review.

Routing depends on the agent following the instructions and the host permitting delegation. Cstack grants no permissions and sets no model preferences. If independent review is unavailable, the agent should disclose that gap, challenge the assumption itself and pause any steps that remain unsafe.

## Install and verify

With Node.js 20 or newer, initialize the clients you use, then run

```sh
npx -y github:Camgineer/cstack install
npx -y github:Camgineer/cstack doctor
```

From a checkout, use `node bin/cstack.mjs <command>`. Start a fresh session after changes.

Cstack appends a marked block to `~/.agents/AGENTS.md`. Keep personal instructions outside the block. The file stays in place for existing Git sync. Cstack never commits or syncs it. Existing symlinks and direct imports of the shared file are reused. Independent instruction files receive only the public block. No personal instructions are copied between clients.

| Client | Global instructions |
| --- | --- |
| [Codex](https://developers.openai.com/codex/guides/agents-md/) | `$CODEX_HOME/AGENTS.md` (default `~/.codex`). A nonempty `AGENTS.override.md` takes priority. |
| [Claude Code](https://code.claude.com/docs/en/memory) | `$CLAUDE_CONFIG_DIR/CLAUDE.md` (default `~/.claude`). Supports `@path`. |
| [Antigravity](https://antigravity.google/docs/rules/) | `~/.gemini/GEMINI.md` and each existing `$T3CODE_HOME/userdata/providers/antigravity/<id>/GEMINI.md` (default `~/.t3`). Only `@[label](path)` inlines an import. |
| [Gemini CLI](https://geminicli.com/docs/cli/gemini-md/) | `~/.gemini/GEMINI.md` with `@path`. Use direct Markdown if both Google clients share this file. |

`doctor` checks default file layouts, direct imports, the local writer and remaining legacy registrations. It cannot verify nested imports, custom discovery settings, runtime loading or behavior.

`update` refreshes the block. Install, update and disable remove matching legacy SessionStart registrations and leave unrelated hooks, old plugin files and skills alone. `disable` removes the block and installed writer. Edited blocks require manual reconciliation.

## Local observations

The Markdown asks agents to record material observations once. Capture depends on the agent following the instruction. To append manually from a checkout, pass type, project, harness, model, expected behavior, actual behavior, lesson and impact in order.

```sh
node hooks/observe.mjs correction demo codex unknown "Use existing tools" "Added a dependency" "Check built-ins first" "Required rework"
```

Types are `correction`, `deviation`, `discovery` and `positive_feedback`. Each row starts with the UTC time of recording. Tabs and line breaks become spaces. Spreadsheet formula prefixes get a leading apostrophe.

The first entry creates a user-owned file at `$XDG_STATE_HOME/cstack/observations.tsv` (default `~/.local/state/cstack/observations.tsv`) or `%LOCALAPPDATA%\cstack\observations.tsv` on Windows. Keep the state directory outside managed installations and synced folders. The writer only appends. Install, update and disable leave the log alone. cstack never transmits it.

## License

MIT
