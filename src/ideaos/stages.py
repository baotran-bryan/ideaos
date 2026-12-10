"""The three stages of the thin IdeaOS pipeline.

Each stage reads the approved artifacts of the stages before it from the
client repo, and leaves its own output there, so the next session (human or
agent) can resume from files instead of from memory.
"""

from dataclasses import dataclass, field
from typing import Literal

ARTIFACT_DIR = "docs/ideaos"

READ_TOOLS = ["Read", "Glob", "Grep"]
WRITE_TOOLS = ["Write", "Edit"]


@dataclass(frozen=True)
class Stage:
    name: str
    prompt: str
    """Prompt file in ideaos/prompts/."""
    requires: list[str]
    """Artifacts that must already be approved (merged on the base branch)."""
    output: str
    """Artifact this stage writes. The build stage also writes code."""
    tools: list[str]
    """Tools the agent can see at all."""
    write_scope: Literal["artifacts", "repo"]
    """'artifacts' = only under docs/ideaos/. 'repo' = anywhere in the client repo except .git."""
    bash_allow: list[str] = field(default_factory=list)
    """Shell commands the agent may run (prefix match). Empty = no shell."""


STAGES: dict[str, Stage] = {
    "requirement": Stage(
        name="requirement",
        prompt="requirement.md",
        requires=[f"{ARTIFACT_DIR}/00-brief.md"],
        output=f"{ARTIFACT_DIR}/01-requirements.md",
        tools=READ_TOOLS + WRITE_TOOLS,
        write_scope="artifacts",
    ),
    "spec": Stage(
        name="spec",
        prompt="spec.md",
        requires=[f"{ARTIFACT_DIR}/00-brief.md", f"{ARTIFACT_DIR}/01-requirements.md"],
        output=f"{ARTIFACT_DIR}/02-spec.md",
        tools=READ_TOOLS + WRITE_TOOLS,
        write_scope="artifacts",
    ),
    "build": Stage(
        name="build",
        prompt="build.md",
        requires=[f"{ARTIFACT_DIR}/01-requirements.md", f"{ARTIFACT_DIR}/02-spec.md"],
        output=f"{ARTIFACT_DIR}/03-build-log.md",
        tools=READ_TOOLS + WRITE_TOOLS + ["Bash"],
        write_scope="repo",
        bash_allow=[
            "npm install", "npm ci", "npm run build", "npm run check", "npm test", "npm run test",
            "npx astro check", "ls", "cat", "git status", "git diff",
        ],
    ),
}
