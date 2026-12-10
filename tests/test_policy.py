"""Policy and approval-gate tests. No API calls, no spend."""

import asyncio
import subprocess
from pathlib import Path

from claude_agent_sdk import ToolPermissionContext

from ideaos.gitops import is_approved
from ideaos.policy import check_write, is_allowed_command, make_policy
from ideaos.stages import STAGES

ROOT = Path("/repo")


def test_artifact_stages_write_only_under_docs_ideaos():
    assert check_write(ROOT / "docs/ideaos/01-requirements.md", ROOT, "artifacts") is None
    assert "only write" in check_write(ROOT / "src/index.ts", ROOT, "artifacts")


def test_no_stage_writes_outside_repo_or_into_git():
    assert "outside" in check_write(Path("/etc/passwd"), ROOT, "repo")
    assert "outside" in check_write(Path("/repo-other/x"), ROOT, "repo")
    assert "outside" in check_write(ROOT / "../etc/passwd", ROOT, "repo")
    assert ".git" in check_write(ROOT / ".git/config", ROOT, "repo")
    assert check_write(ROOT / "src/index.ts", ROOT, "repo") is None


def test_bash_allow_list_is_prefix_based_and_rejects_chaining():
    allow = STAGES["build"].bash_allow
    assert is_allowed_command("npm run build", allow)
    assert is_allowed_command("git diff --stat", allow)
    assert not is_allowed_command("npm run build && git push", allow)
    assert not is_allowed_command("git push origin master", allow)
    assert not is_allowed_command("curl https://example.com", allow)
    assert not is_allowed_command("cat $(echo x)", allow)
    assert not is_allowed_command("npm run buildx", allow)


def test_requirement_stage_denies_bash():
    policy = make_policy(STAGES["requirement"], ROOT)
    result = asyncio.run(policy("Bash", {"command": "ls"}, ToolPermissionContext(tool_use_id="t1")))
    assert result.behavior == "deny"


def test_requirement_stage_denies_code_writes_but_allows_artifacts():
    policy = make_policy(STAGES["requirement"], ROOT)
    ctx = ToolPermissionContext(tool_use_id="t1")
    assert asyncio.run(policy("Write", {"file_path": "src/app.ts"}, ctx)).behavior == "deny"
    assert asyncio.run(policy("Write", {"file_path": "docs/ideaos/01-requirements.md"}, ctx)).behavior == "allow"


def test_approval_gate_counts_only_merged_artifacts(tmp_path: Path):
    def git(*args: str) -> None:
        subprocess.run(["git", *args], cwd=tmp_path, check=True, capture_output=True)

    git("init", "-q", "-b", "master")
    git("config", "user.email", "test@example.com")
    git("config", "user.name", "test")
    (tmp_path / "README.md").write_text("x")
    git("add", "-A")
    git("commit", "-q", "-m", "init")

    git("checkout", "-q", "-b", "ideaos/requirement")
    (tmp_path / "docs/ideaos").mkdir(parents=True)
    (tmp_path / "docs/ideaos/01-requirements.md").write_text("draft")
    git("add", "-A")
    git("commit", "-q", "-m", "requirements")
    assert not is_approved(tmp_path, "master", "docs/ideaos/01-requirements.md")

    git("checkout", "-q", "master")
    git("merge", "-q", "ideaos/requirement")
    assert is_approved(tmp_path, "master", "docs/ideaos/01-requirements.md")
