"""ideaos <requirement|spec|build> --client <repo>

Every stage runs on a new branch. Merging its PR is the approval the next stage needs.
"""

import argparse
import asyncio
import os
import sys
from datetime import datetime
from pathlib import Path

from . import gitops
from .run import run_stage
from .stages import ARTIFACT_DIR, STAGES


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="ideaos", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("stage", choices=list(STAGES))
    p.add_argument("--client", required=True, type=Path, help="client repo (a git checkout)")
    p.add_argument("--request", default="", help="what the owner wants this round")
    p.add_argument("--request-file", type=Path, help="same, read from a file")
    p.add_argument("--base", default="master", help="branch that holds approved artifacts (default: master)")
    p.add_argument("--model", default=os.environ.get("IDEAOS_MODEL", "claude-opus-5-5"))
    p.add_argument("--max-budget", type=float, default=2.0, help="stop past this estimated spend in USD (default: 2)")
    p.add_argument("--max-turns", type=int, default=40, help="stop after this many turns (default: 40)")
    p.add_argument("--pr", action="store_true", help="push the branch and open a PR with the gh CLI")
    p.add_argument("--dry-run", action="store_true", help="check gates only; no agent, no spend")
    return p.parse_args(argv)


def fail(message: str) -> None:
    print(f"ideaos: {message}", file=sys.stderr)
    sys.exit(1)


def main(argv: list[str] | None = None) -> None:
    args = parse_args(argv)
    stage = STAGES[args.stage]
    client = args.client.resolve()

    if not (client / ".git").exists():
        fail(f"{client} is not a git checkout.")
    if args.max_budget <= 0 or args.max_turns <= 0:
        fail("--max-budget and --max-turns must be positive.")

    # Gate: every input artifact must already be merged on the base branch.
    missing = [f for f in stage.requires if not gitops.is_approved(client, args.base, f)]
    if missing:
        fail(f"not approved yet (not on {args.base}): {', '.join(missing)}.\nMerge the PR of the previous stage first.")

    request = args.request_file.read_text(encoding="utf-8") if args.request_file else args.request

    if args.dry_run:
        print(f"Gates passed for '{stage.name}'. Would write {stage.output} using {args.model}, budget ${args.max_budget}.")
        return
    if not gitops.is_clean(client):
        fail(f"{client} has uncommitted changes. Commit or stash them first.")

    branch = f"ideaos/{stage.name}-{datetime.now():%Y%m%d%H%M}"
    gitops.start_branch(client, args.base, branch)
    print(f"ideaos: running {stage.name} on branch {branch}")

    record = asyncio.run(run_stage(stage, client, request, args.model, args.max_budget, args.max_turns))
    print(f"\nideaos: {record.outcome}, ~${record.cost_usd:.2f}, {record.duration_ms // 1000}s, {record.turns} turns")

    summary = (request.splitlines() or [""])[0][:60] or stage.output
    title = f"ideaos({stage.name}): {summary}"
    if not gitops.commit_all(client, title):
        print("ideaos: the agent changed nothing.")
        return

    if not args.pr:
        print(f"ideaos: committed on {branch}. Review it, then: git push -u origin {branch} and open a PR into {args.base}.")
        return

    gitops.push(client, branch)
    body = "\n".join([
        f"Stage **{stage.name}**, written by the IdeaOS {stage.name} agent.",
        f"Output: `{stage.output}`. Inputs: {', '.join(f'`{f}`' for f in stage.requires)}.",
        f"Run: {record.outcome}, ~${record.cost_usd:.2f}, {record.turns} turns (logged in `{ARTIFACT_DIR}/runs.jsonl`).",
        "",
        "Merging this PR approves the artifact; the next stage reads it from the base branch.",
    ])
    url = gitops.open_pull_request(client, args.base, title, body)
    print(f"ideaos: PR opened: {url}" if url else f"ideaos: pushed {branch}. Open the PR on GitHub (gh CLI not available).")


if __name__ == "__main__":
    main()
