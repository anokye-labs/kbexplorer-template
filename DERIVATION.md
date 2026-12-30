# Content Derivation & Evaluation

The content in `content/` is **derived** — generated from the repo's systems of record (source files, issues, PRs, commits) by the kbexplorer CLI tool and its agents. This document describes how to use the tool to re-derive and evaluate content.

## Commands

### `kbx generate`

Requests a refreshed catalogue from the configured agent runtime, then transforms
the catalogue into content files. If the agent is unavailable or fails, the CLI
may fall back to an existing catalogue.

```bash
npx kbx generate --refresh
```

This writes to the current working copy, including `content/config.yaml`; use a
separate worktree if you want to isolate an experiment.

To report catalogue nodes that still need authored content, run:

```bash
npx kbx graph derive
```

### `kbexplorer assess`

Evaluates the current content graph against quality constraints and produces a score report.

```bash
npx kbx graph assess --gate
```

### `kbx graph compare`

Compares a catalogue with existing content files, reporting coverage and drift.
For example, after generating in a separate worktree, compare its root-level
catalogue against the current content:

```bash
npx kbx graph compare --catalogue ../kbe-derive-exp/catalogue.json --baseline content/
```

This compares the experimental catalogue with the current markdown files; it
does not compare two content directories. Without `--catalogue`, the command
looks for `catalogue.json` under the directory selected by `--content`.

## Quality targets

| Metric | Target |
|--------|--------|
| Nodes per view | ≤ 40 |
| Clusters | ≤ 8 |
| Orphan nodes | 0 |
| Hub reachability | ≤ 3 hops |
| Links/node | 4–15 |
| Bidirectionality | ≥ 50% |
| Content depth | ≥ 1,500 chars avg |

## Agents

When refreshing the catalogue, `kbx generate` asks the configured runtime to use
the **kb-architect** agent or its playbook. It then transforms the catalogue
deterministically into content files.

## When to run

- After significant refactors or new module additions
- When the content feels stale or out of sync with code
- Before releases, to ensure documentation coverage
- On a schedule, to detect drift early

## Prior results

### v2 derivation (PR #77)

| Metric | Baseline | Derived v2 |
|--------|----------|------------|
| Nodes | 45 | 53 |
| Avg chars/node | 3,795 | 3,969 |
| Avg links/node | 6.0 | 14.9 |

The v2 derived content replaced the original hand-authored content and is the current production set.
