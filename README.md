# IdeaOS

**A thin, forkable agentic pipeline for freelancers and small agencies who build products for SME clients.**

Three agents in Python, built on the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk): **requirement → spec → build**. Each agent works inside the client's repository, leaves its output as a Markdown artifact in `docs/ideaos/`, and lands as a pull request. You approve a stage by merging its PR; the next stage refuses to run until you have.

> Status: v0.1, early. Built while using it on a real client (client #1: a small handmade business's landing page). Expect changes.

## Why

When you build for many small clients in spare hours, the slow part is not writing code. It is re-loading context every time you come back, and redoing the same requirement → spec → build steps for every client. IdeaOS keeps that context in files inside each client repo and makes each step a reviewable PR.

## How it works

```
one factory repo (this one)            many client repos
┌──────────────────────────┐           ┌─────────────────────────────────┐
│ prompts/  requirement.md │  ideaos   │ docs/ideaos/00-brief.md   (you) │
│           spec.md        │ ────────► │ docs/ideaos/01-requirements.md  │
│           build.md       │  --client │ docs/ideaos/02-spec.md          │
│ cli.py    gates, policy, │           │ docs/ideaos/03-build-log.md     │
│ run.py    budget, log    │           │ docs/ideaos/runs.jsonl          │
└──────────────────────────┘           │ src/ … (the product)            │
                                       └─────────────────────────────────┘
```

| Stage | Needs merged on base | Writes | May touch |
|---|---|---|---|
| `requirement` | `00-brief.md` | `01-requirements.md` | `docs/ideaos/` only |
| `spec` | brief, requirements | `02-spec.md` | `docs/ideaos/` only |
| `build` | requirements, spec | code + `03-build-log.md` | the repo (not `.git`), plus an allow-list of commands such as `npm run build` |

Design choices:

- **Merge = approval.** The gate checks that the input artifacts exist on `origin/<base>`, so an unmerged branch cannot approve itself.
- **Code decides permissions, not the model.** A `can_use_tool` policy limits where each agent may write and which commands it may run. Agents never commit, push or open PRs; the CLI does.
- **Budgets per run.** `--max-budget` (default $2) and `--max-turns` stop a runaway agent. Each run's cost, time and turns are appended to `docs/ideaos/runs.jsonl` in the client repo, so you can compare client #1 with client #2.
- **Prompts are plain Markdown** in `src/ideaos/prompts/`. Fork and edit them for your niche.

## Quick start

Requirements: Python 3.11+, [uv](https://docs.astral.sh/uv/), git, a Claude API key (`ANTHROPIC_API_KEY`), and optionally the [GitHub CLI](https://cli.github.com/) for `--pr`.

```bash
git clone https://github.com/baotran-bryan/ideaos && cd ideaos
uv sync

# In the client repo: write the brief (template in templates/client/), merge it.
cp templates/client/docs/ideaos/00-brief.md ../my-client/docs/ideaos/

# Check gates without spending anything
uv run ideaos requirement --client ../my-client --dry-run

# Run a stage, push, open a PR
uv run ideaos requirement --client ../my-client --request "Landing page for the wedding-flower service" --pr
# review + merge the PR, then
uv run ideaos spec  --client ../my-client --pr
uv run ideaos build --client ../my-client --pr
```

Running a stage calls the Claude API and costs money; the default model is `claude-opus-5-5` (override with `--model` or `IDEAOS_MODEL`).

## Code map

| File | What it does |
|---|---|
| `src/ideaos/stages.py` | The three stages: inputs, output, tools, write scope, allowed commands |
| `src/ideaos/policy.py` | `can_use_tool` callback: where an agent may write, which commands it may run |
| `src/ideaos/run.py` | Runs one stage with `claude_agent_sdk.query()`, logs cost to `runs.jsonl` |
| `src/ideaos/gitops.py` | Approval gate (artifact merged on base?), branch, commit, push, PR |
| `src/ideaos/cli.py` | Wires it together |

## Development

```bash
uv run pytest     # policy + approval-gate tests, no API calls
```

## Roadmap (not committed)

- Content agent: drafts posts from a client's shared folder, owner approves via PR.
- Reuse across clients: carry approved specs and components from client N to client N+1.
- A second client to measure the speed-up against client #1.
