---
name: select-models
description: "Pick pstack models per role from active AI subscriptions, remaining usage, limits, and reset windows, then apply them with setup-pstack across a configured pool of machines and log why each pick won."
---

# Select models

Turn a pool's paid subscriptions and remaining usage into per-role model picks. Apply them through [setup-pstack](../setup-pstack/SKILL.md) and each machine's adapter under `docs/harness/`. Write the rule file to every machine in that pool and post one log comment per run.

## Boundaries

- **Keep configuration out of git.** Pools, machines, subscriptions, usage snapshots, and log targets live in local config outside the repository. Never commit them or hardcode them in this skill.
- **Isolate every pool.** A run operates on one pool at a time. It reads only that pool's subscription source and detects models only on that pool's machines. It writes only to that pool's machines and logs only to that pool's log target. Pools never share inputs, outputs, or logs.
- **Cap reasoning at `xhigh`.** Never select or write a reasoning level above `xhigh`. Reject `max`, `ultra`, `ultrathink`, and `unlimited`.
- **Leave `setup-pstack` unchanged.** Follow [setup-pstack](../setup-pstack/SKILL.md) non-interactively and render through each machine's adapter under `docs/harness/`.
- **Fail closed.** If config, subscription data, a required scoring source, or a machine's validation fails, do not overwrite that machine's rule file. Post the failure to the pool's log target when reachable.

## Local pool config

Read the local config from `~/.config/cstack/select-models.json` unless the caller passes another path. Adding or removing a machine or a pool requires editing only this file.

Each entry under `pools` defines one isolated pool:

```json
{
  "pools": {
    "<pool-name>": {
      "subscriptionsSource": {
        "type": "file | command",
        "path": "/abs/path/to/subscriptions.json",
        "command": "<optional shell command returning the same JSON>",
        "maxAgeHours": 2
      },
      "machines": [
        {
          "name": "<machine-label>",
          "target": "local | <remote-environment-id>",
          "adapter": "<path under docs/harness/ or cursor>",
          "outputPath": "<rule file path on this machine>"
        }
      ],
      "logTarget": {
        "repo": "<private owner/repo>",
        "issueTitle": "Model picks log",
        "issueNumber": 1
      }
    }
  }
}
```

Use a private repository for `logTarget.repo` because log comments include pool names, subscription plans, and usage numbers.

`subscriptionsSource` returns a JSON object with a required ISO-8601 `asOf` timestamp and a `subscriptions` list:

```json
{
  "asOf": "2026-12-01T15:00:00Z",
  "subscriptions": [
    {
      "subscription": "<plan or billing label>",
      "providerInstance": "<provider instance id on this pool>",
      "active": true,
      "models": ["<model-id>"],
      "windows": [
        {
          "label": "<window name>",
          "remainingPct": 65,
          "limit": "<quota description>",
          "resetsAt": "2026-12-02T00:00:00Z",
          "durationHours": 24
        }
      ]
    }
  ]
}
```

For an unmetered subscription, set `windows` to an empty list `[]`.

## Run modes

- **`full` (default for manual and daily runs).** Run Steps 1 through 5. Read subscriptions, detect models per pool machine, rescore every role, compute budget, render per machine, write rule files, and post one log comment.
- **`usage-check` (hourly).** Run Step 1 and compare against the pool's last logged state. Run Steps 2 through 5 if a quota reset occurred, usage crossed a budget band, any window reached or left `0%`, or subscriptions changed. Reuse the last logged `full` scores (under 48 hours old) only for a budget-only shift with no exhaustion or recovery. Otherwise keep rule files untouched and post one short `no change` comment with the timestamp, pool, mode, and usage summary.
- **`audit` (every 7 hours for hourly checks, weekly for daily rescores).** Pass the scope (`hourly` or `daily`) in the run prompt. Read recent `logTarget` comments and current subscription data, then post one comment answering the questions under **Audit**.
- **`dry-run` (flag on any mode).** Run Steps 1 through 4 and skip Step 5 completely. Print each machine's rendered rule file, target path, and the proposed log comment without writing any file or posting any comment.

## Steps

### 1. Read current subscriptions

1. Load the requested pool from the local config file. Stop with an error if the pool name is unknown.
2. Read the pool's `subscriptionsSource`. Fail closed if `asOf` is missing, older than `maxAgeHours` (default `2` for `usage-check`, `24` for `full`), or if any window's `resetsAt` is already in the past.
3. Fail closed if no subscription has `active: true`.
4. Strip any credentials or billing tokens before keeping the summary for logging.

### 2. List available models, limits, and resets

1. For each machine in the pool's `machines` list, detect available models on that machine using its `target` and `adapter` per step 1 of [setup-pstack](../setup-pstack/SKILL.md). Never use a runner outside the pool as the model catalog.
2. On each machine, map the `models` of each subscription with `active: true` through that machine's adapter and intersect with its detected models. Match `providerInstance` as well when the adapter exposes provider instances.
3. Drop any candidate whose subscription has any window with `remainingPct == 0`.
4. Record each remaining candidate's adapter model identifier, `providerInstance` (when applicable), vendor family, and window limits and resets. Cap its supported reasoning levels at `xhigh`.
5. If any machine is unreachable during detection, mark it `unreachable` and continue for the remaining machines in the pool.

### 3. Filter and score each model per role

Before scoring each reachable machine's eligible candidates, apply two filters in order:

1. **Latest-generation filter.** For each provider in the candidate set, read its published lineup dynamically. Keep only the newest published generation that has at least one eligible candidate on that machine, and drop older generations from scoring. Never hardcode generation numbers or model lists. Whenever rescoring, fail closed if a provider's published lineup is unreachable.
2. **Dominance filter.** Using quality and cost data from Artificial Analysis and Slopalytics, drop any model beaten on both quality and cost by another eligible candidate. A low-usage candidate (`remainingPct <= 20`) cannot eliminate a healthy-usage candidate. Never drop a vendor family's last surviving candidate so panel roles keep vendor diversity.

Score the surviving candidates on each reachable machine for every role in step 5 of [setup-pstack](../setup-pstack/SKILL.md):

- Code roles: `feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`
- Reasoning and prose: `judgment and prose`
- Bulk and fast execution: `swarm workers`
- Diverse panels: `arena runners`, `arena cross-judge pool`, `interrogate reviewers`

Apply this source hierarchy:

1. **Primary sources.** Consult Artificial Analysis, Slopalytics, and Theo. Whenever rescoring, fail closed if any of the three sources is unreachable.
2. **Direction and conflict rule.** Theo sets direction on qualitative fit per role. Where Theo's take favors T3 or a T3-affiliated product, the numeric sources (Artificial Analysis and Slopalytics) decide instead.
3. **Tie-breaker.** Use other external takes only to break ties when the primary sources leave candidates equal.
4. **Low-usage penalty.** If a candidate's subscription has any window with `remainingPct <= 20`, rank it below healthy-usage candidates of comparable tier. Keep it only when no healthy candidate fits the role.

For panel roles (`arena runners`, `arena cross-judge pool`, `interrogate reviewers`), select candidates from distinct vendor families whenever active subscriptions cover more than one vendor. Classify by underlying model family, not wrapper name.

If a role has no eligible candidate left on a machine after filtering, fail closed for that machine. Keep its existing rule file, record `failed`, and continue for the remaining machines in the pool.

Record the source date, metric or takeaway, and whether the conflict rule, tie-breaker, or low-usage penalty applied for every winner and runner-up. Also record which models the latest-generation and dominance filters dropped.

### 4. Compute budget and apply `setup-pstack`

Evaluate the winning models' subscriptions across all their windows with this precedence:

1. **`small` (`medium` reasoning).** Wins if any window on any winning subscription has `remainingPct <= 20`.
2. **`large` (`xhigh` reasoning).** Applies when `small` did not trigger and every winning subscription is either unmetered (`windows: []`) or has spare headroom before reset on its tightest window (`remainingPct >= 50` and hours until `resetsAt <= 0.25 * durationHours`).
3. **`medium` (`high` reasoning).** Default in all other cases.

Then apply [setup-pstack](../setup-pstack/SKILL.md) non-interactively for each reachable machine in the pool:

1. Use the computed budget and per-role picks to answer `setup-pstack` step 3. Skip `setup-pstack` step 5's direct write and skip steps 6 through 8. Step 5 below is the only writer.
2. Follow `setup-pstack` step 3(b) for effort mapping. Start from each role's own default effort and move down on `xhigh` > `high` > `medium` > `low` (`large` keeps it, `medium` lowers one step, `small` lowers two steps). Never exceed `xhigh`.
3. If a winning model does not support the mapped effort on that machine, use the model's highest supported effort at or below the target. If none exists, fail closed for that machine and record `failed`.
4. Preserve any non-retired custom roles already in that machine's existing rule file, while dropping the retired roles named in `setup-pstack` step 2. Check preserved rows against that machine's detected models (plus `inherit-parent` and `auto`), not usage-filtered candidates, and reject any entry above `xhigh`.
5. Validate every picked role against Step 3's surviving candidates on that exact machine, and every effort at `xhigh` or below. On any validation failure, fail closed for that machine (keep its existing rule file) and record `failed`.
6. Format the rule file using that machine's configured `adapter` under `docs/harness/`.

### 5. Write to every machine in the pool and post the log

In `dry-run` mode, skip this entire step and print the rendered rule files, target paths, and proposed log comment instead.

1. **Write rule files.** For each reachable machine that passed Step 4, overwrite `outputPath` with that machine's rendered rule file so re-runs stay idempotent. Never write to any machine outside the pool.
2. **Post one log comment.** Post one comment to the pool's `logTarget` pinned issue (`"Model picks log"`). Include:
   - Run timestamp (UTC), pool name, mode, and trigger reason.
   - Chosen budget and the window usage and reset numbers behind it.
   - Active subscriptions summary (plan label, remaining usage per window, limit, next reset, with no credentials).
   - Per-role picks table with role, model and effort, runner-up, and why the pick won. Cite Artificial Analysis, Slopalytics, Theo, any T3 conflict fallback, low-usage penalty, or tie-breaker.
   - Candidates dropped by the latest-generation filter or the dominance filter.
   - Diff from each machine's previous rule file (or `no change`).
   - Per-machine delivery status (`written`, `unchanged`, `unreachable`, or `failed`).

## Audit

Run `audit` mode on the 7-hour schedule (`hourly` scope) and the weekly schedule (`daily` scope). Inspect recent `logTarget` comments, machine rule files, and current subscription data. Post one comment to `logTarget` answering three questions with evidence:

1. **Did the picks hold up?** Check whether chosen models stayed available, avoided rate-limit exhaustion, and fit each role without manual overrides.
2. **Can we trust the data?** Check whether subscription payloads were fresh, whether Artificial Analysis and Slopalytics matched current releases, and whether any source failed.
3. **Is this schedule still worth running?** Compare runs that changed picks or budget against `no change` runs. Recommend keeping, slowing down, or pausing the schedule.

## Scheduling reference

Configure recurring runs in the user's local scheduler outside the repository, scoped to one pool per job:

- **Hourly:** `usage-check` mode.
- **Daily:** `full` mode.
- **Every 7 hours:** `audit` mode with `hourly` scope.
- **Weekly:** `audit` mode with `daily` scope.
