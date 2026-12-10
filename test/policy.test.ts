import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { isApproved } from '../src/git.ts';
import { checkWrite, isAllowedCommand, makePolicy } from '../src/policy.ts';
import { STAGES } from '../src/stages.ts';

const root = '/repo';
const artifacts = '/repo/docs/ideaos';

test('artifact stages may only write under docs/ideaos', () => {
  assert.equal(checkWrite('/repo/docs/ideaos/01-requirements.md', root, artifacts, 'artifacts'), null);
  assert.match(checkWrite('/repo/src/index.ts', root, artifacts, 'artifacts') ?? '', /only write/);
});

test('no stage may write outside the repo or into .git', () => {
  assert.match(checkWrite('/etc/passwd', root, artifacts, 'repo') ?? '', /outside/);
  assert.match(checkWrite('/repo/.git/config', root, artifacts, 'repo') ?? '', /\.git/);
  assert.match(checkWrite('/repo-other/x', root, artifacts, 'repo') ?? '', /outside/);
  assert.equal(checkWrite('/repo/src/index.ts', root, artifacts, 'repo'), null);
});

test('bash allow-list is prefix based and rejects chaining', () => {
  const allow = STAGES.build.bashAllow;
  assert.ok(isAllowedCommand('npm run build', allow));
  assert.ok(isAllowedCommand('git diff --stat', allow));
  assert.ok(!isAllowedCommand('npm run build && git push', allow));
  assert.ok(!isAllowedCommand('git push origin master', allow));
  assert.ok(!isAllowedCommand('curl https://example.com', allow));
  assert.ok(!isAllowedCommand('cat $(echo x)', allow));
  assert.ok(!isAllowedCommand('npm run buildx', allow));
});

test('requirement stage denies Bash entirely', async () => {
  const policy = makePolicy(STAGES.requirement, root);
  const result = await policy('Bash', { command: 'ls' }, { signal: new AbortController().signal, toolUseID: 't1' } as never);
  assert.equal(result.behavior, 'deny');
});

test('approval gate: artifact counts only once it is on the base branch', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ideaos-gate-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
  git('init', '-q', '-b', 'master');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  mkdirSync(path.join(dir, 'docs/ideaos'), { recursive: true });
  writeFileSync(path.join(dir, 'README.md'), 'x');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');

  git('checkout', '-q', '-b', 'ideaos/requirement');
  writeFileSync(path.join(dir, 'docs/ideaos/01-requirements.md'), 'draft');
  git('add', '-A');
  git('commit', '-q', '-m', 'requirements');
  assert.equal(isApproved(dir, 'master', 'docs/ideaos/01-requirements.md'), false);

  git('checkout', '-q', 'master');
  git('merge', '-q', 'ideaos/requirement');
  assert.equal(isApproved(dir, 'master', 'docs/ideaos/01-requirements.md'), true);
});
