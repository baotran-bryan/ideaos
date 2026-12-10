"""Run one stage as a Claude agent and log what it cost."""

import json
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path

from claude_agent_sdk import (
    AssistantMessage,
    ClaudeAgentOptions,
    ResultMessage,
    TextBlock,
    ToolUseBlock,
    query,
)

from .policy import make_policy
from .stages import ARTIFACT_DIR, Stage

PROMPTS_DIR = Path(__file__).parent / "prompts"


@dataclass
class RunRecord:
    stage: str
    started_at: str
    model: str
    outcome: str
    cost_usd: float
    duration_ms: int
    turns: int


def load_prompt(stage: Stage) -> str:
    """Shared rules + the stage's own instructions, appended to Claude Code's system prompt."""
    shared = (PROMPTS_DIR / "_shared.md").read_text(encoding="utf-8")
    own = (PROMPTS_DIR / stage.prompt).read_text(encoding="utf-8")
    return f"{shared}\n\n{own}"


def build_task(stage: Stage, request: str) -> str:
    """The user message the agent starts from."""
    parts = [
        f"Stage: {stage.name}.",
        f"Read first: {', '.join(stage.requires)} (and anything else under {ARTIFACT_DIR}/ that helps).",
        f"Write your output to: {stage.output}.",
        f"Owner request for this round:\n{request}" if request else "No extra request from the owner this round.",
    ]
    return "\n\n".join(parts)


async def run_stage(
    stage: Stage, client_dir: Path, request: str, model: str, max_budget_usd: float, max_turns: int
) -> RunRecord:
    started_at = datetime.now(timezone.utc).isoformat()
    options = ClaudeAgentOptions(
        cwd=client_dir,
        model=model,
        system_prompt={"type": "preset", "preset": "claude_code", "append": load_prompt(stage)},
        tools=stage.tools,                       # the only tools the agent can see
        can_use_tool=make_policy(stage, client_dir),  # checked before every tool call
        permission_mode="default",
        max_budget_usd=max_budget_usd,
        max_turns=max_turns,
        setting_sources=["project"],             # load the client repo's CLAUDE.md, if any
    )

    result: ResultMessage | None = None
    async for message in query(prompt=build_task(stage, request), options=options):
        if isinstance(message, AssistantMessage):
            for block in message.content:
                if isinstance(block, TextBlock) and block.text.strip():
                    print(f"\n[{stage.name}] {block.text.strip()}")
                elif isinstance(block, ToolUseBlock):
                    print(f"[{stage.name}] -> {block.name}")
        elif isinstance(message, ResultMessage):
            result = message

    record = RunRecord(
        stage=stage.name,
        started_at=started_at,
        model=model,
        outcome=result.subtype if result else "no_result",
        cost_usd=(result.total_cost_usd or 0.0) if result else 0.0,
        duration_ms=result.duration_ms if result else 0,
        turns=result.num_turns if result else 0,
    )
    append_run_log(client_dir, record)
    return record


def append_run_log(client_dir: Path, record: RunRecord) -> None:
    """One JSON line per run, committed with the PR: raw data to compare speed and cost across clients."""
    log = client_dir / ARTIFACT_DIR / "runs.jsonl"
    log.parent.mkdir(parents=True, exist_ok=True)
    with log.open("a", encoding="utf-8") as f:
        f.write(json.dumps(asdict(record)) + "\n")
