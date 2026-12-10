import path from 'node:path';
import type { CanUseTool } from '@anthropic-ai/claude-agent-sdk';
import { ARTIFACT_DIR, type Stage } from './stages.ts';

/**
 * Deterministic permission policy: code, not the model, decides what an agent
 * may touch. Requirement/spec agents may only write under docs/ideaos/;
 * the build agent may write in the repo (never .git) and run a short
 * allow-list of commands. Git and network side effects stay with the CLI.
 */
export function makePolicy(stage: Stage, clientDir: string): CanUseTool {
  const root = path.resolve(clientDir);
  const artifactRoot = path.join(root, ARTIFACT_DIR);

  return async (toolName, input) => {
    if (['Read', 'Glob', 'Grep'].includes(toolName)) {
      return { behavior: 'allow' };
    }

    if (toolName === 'Write' || toolName === 'Edit') {
      const file = typeof input.file_path === 'string' ? path.resolve(root, input.file_path) : '';
      const reason = checkWrite(file, root, artifactRoot, stage.writeScope);
      return reason ? { behavior: 'deny', message: reason } : { behavior: 'allow' };
    }

    if (toolName === 'Bash') {
      const command = typeof input.command === 'string' ? input.command.trim() : '';
      return isAllowedCommand(command, stage.bashAllow)
        ? { behavior: 'allow' }
        : { behavior: 'deny', message: `Command not on the ${stage.name} allow-list: ${command}` };
    }

    return { behavior: 'deny', message: `Tool ${toolName} is not available in the ${stage.name} stage.` };
  };
}

export function checkWrite(
  file: string,
  root: string,
  artifactRoot: string,
  scope: Stage['writeScope'],
): string | null {
  if (!file) return 'Missing file_path.';
  const inside = (dir: string) => file === dir || file.startsWith(dir + path.sep);
  if (!inside(root)) return `Writes outside the client repo are not allowed: ${file}`;
  if (inside(path.join(root, '.git'))) return 'Writes inside .git are not allowed.';
  if (scope === 'artifacts' && !inside(artifactRoot)) {
    return `This stage may only write under ${ARTIFACT_DIR}/.`;
  }
  return null;
}

/** Prefix match on a single command; no chaining, pipes, redirects or substitution. */
export function isAllowedCommand(command: string, allow: string[]): boolean {
  if (!command || /[;&|`<>]|\$\(/.test(command)) return false;
  return allow.some((prefix) => command === prefix || command.startsWith(prefix + ' '));
}
