import { execFileSync } from 'node:child_process';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function tryGit(cwd: string, args: string[]): string | null {
  try {
    return git(cwd, args);
  } catch {
    return null;
  }
}

export function hasRemote(cwd: string): boolean {
  return (tryGit(cwd, ['remote']) ?? '').split('\n').includes('origin');
}

/**
 * Approval gate. An artifact counts as approved once it is on the base branch,
 * i.e. the owner merged the PR that introduced it. Uses origin/<base> when a
 * remote exists, so an unmerged local branch cannot approve itself.
 */
export function isApproved(cwd: string, base: string, file: string): boolean {
  const ref = hasRemote(cwd) ? `origin/${base}` : base;
  if (hasRemote(cwd)) tryGit(cwd, ['fetch', '--quiet', 'origin', base]);
  return tryGit(cwd, ['cat-file', '-e', `${ref}:${file}`]) !== null;
}

export function isClean(cwd: string): boolean {
  return git(cwd, ['status', '--porcelain']) === '';
}

export function startBranch(cwd: string, base: string, branch: string): void {
  const ref = hasRemote(cwd) ? `origin/${base}` : base;
  git(cwd, ['checkout', '-b', branch, ref]);
}

export function commitAll(cwd: string, message: string): boolean {
  git(cwd, ['add', '-A']);
  if (tryGit(cwd, ['diff', '--cached', '--quiet']) !== null) return false; // nothing staged
  git(cwd, ['commit', '-m', message]);
  return true;
}

export function push(cwd: string, branch: string): void {
  git(cwd, ['push', '-u', 'origin', branch]);
}

/** Opens a PR with the GitHub CLI when it is installed; otherwise the caller prints the next step. */
export function openPullRequest(cwd: string, base: string, title: string, body: string): string | null {
  try {
    return execFileSync('gh', ['pr', 'create', '--base', base, '--title', title, '--body', body], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch {
    return null;
  }
}
