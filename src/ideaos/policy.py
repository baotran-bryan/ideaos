"""Deterministic permission policy: code, not the model, decides what an agent may touch.

- requirement / spec agents may only write under docs/ideaos/
- the build agent may write anywhere in the client repo except .git,
  and may run only a short allow-list of commands
- git, push and pull requests stay with the CLI, never the agent
"""

import re
from pathlib import Path
from typing import Any

from claude_agent_sdk import PermissionResultAllow, PermissionResultDeny, ToolPermissionContext

from .stages import ARTIFACT_DIR, Stage

# Anything that could chain or hide a second command: ; & | ` < > $(
_SHELL_META = re.compile(r"[;&|`<>]|\$\(")


def check_write(file: Path, root: Path, write_scope: str) -> str | None:
    """Return why a write is refused, or None if it is allowed."""
    file, root = file.resolve(), root.resolve()
    if not file.is_relative_to(root):
        return f"Writes outside the client repo are not allowed: {file}"
    if file.is_relative_to(root / ".git"):
        return "Writes inside .git are not allowed."
    if write_scope == "artifacts" and not file.is_relative_to(root / ARTIFACT_DIR):
        return f"This stage may only write under {ARTIFACT_DIR}/."
    return None


def is_allowed_command(command: str, allow: list[str]) -> bool:
    """Prefix match on a single command. No chaining, pipes, redirects or substitution."""
    command = command.strip()
    if not command or _SHELL_META.search(command):
        return False
    return any(command == prefix or command.startswith(prefix + " ") for prefix in allow)


def make_policy(stage: Stage, client_dir: Path):
    """Build the `can_use_tool` callback the Agent SDK calls before every tool use."""
    root = client_dir.resolve()

    async def can_use_tool(tool_name: str, tool_input: dict[str, Any], _context: ToolPermissionContext):
        if tool_name in ("Read", "Glob", "Grep"):
            return PermissionResultAllow()

        if tool_name in ("Write", "Edit"):
            raw = tool_input.get("file_path")
            if not isinstance(raw, str) or not raw:
                return PermissionResultDeny(message="Missing file_path.")
            reason = check_write(root / raw, root, stage.write_scope)  # absolute raw paths win over root
            return PermissionResultDeny(message=reason) if reason else PermissionResultAllow()

        if tool_name == "Bash":
            command = str(tool_input.get("command", ""))
            if is_allowed_command(command, stage.bash_allow):
                return PermissionResultAllow()
            return PermissionResultDeny(message=f"Command not on the {stage.name} allow-list: {command}")

        return PermissionResultDeny(message=f"Tool {tool_name} is not available in the {stage.name} stage.")

    return can_use_tool
