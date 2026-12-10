"""Small git / GitHub helpers. The CLI, not the agent, owns every side effect here."""

import subprocess
from pathlib import Path


def _git(cwd: Path, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout.strip()


def _try_git(cwd: Path, *args: str) -> str | None:
    try:
        return _git(cwd, *args)
    except subprocess.CalledProcessError:
        return None


def has_remote(cwd: Path) -> bool:
    return "origin" in (_try_git(cwd, "remote") or "").splitlines()


def is_approved(cwd: Path, base: str, file: str) -> bool:
    """Approval gate.

    An artifact counts as approved once it is on the base branch, i.e. the owner
    merged the PR that introduced it. With a remote we check origin/<base>, so an
    unmerged local branch cannot approve itself.
    """
    ref = base
    if has_remote(cwd):
        _try_git(cwd, "fetch", "--quiet", "origin", base)
        ref = f"origin/{base}"
    return _try_git(cwd, "cat-file", "-e", f"{ref}:{file}") is not None


def is_clean(cwd: Path) -> bool:
    return _git(cwd, "status", "--porcelain") == ""


def start_branch(cwd: Path, base: str, branch: str) -> None:
    ref = f"origin/{base}" if has_remote(cwd) else base
    _git(cwd, "checkout", "-b", branch, ref)


def commit_all(cwd: Path, message: str) -> bool:
    """Commit everything. Returns False when there was nothing to commit."""
    _git(cwd, "add", "-A")
    if _try_git(cwd, "diff", "--cached", "--quiet") is not None:
        return False
    _git(cwd, "commit", "-m", message)
    return True


def push(cwd: Path, branch: str) -> None:
    _git(cwd, "push", "-u", "origin", branch)


def open_pull_request(cwd: Path, base: str, title: str, body: str) -> str | None:
    """Open a PR with the GitHub CLI if it is installed; otherwise return None."""
    try:
        result = subprocess.run(
            ["gh", "pr", "create", "--base", base, "--title", title, "--body", body],
            cwd=cwd, check=True, capture_output=True, text=True,
        )
    except (FileNotFoundError, subprocess.CalledProcessError):
        return None
    return result.stdout.strip()
