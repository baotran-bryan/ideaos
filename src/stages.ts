/**
 * The three stages of the thin IdeaOS pipeline.
 *
 * Each stage reads the approved artifacts of the stages before it from the
 * client repo, and leaves its own output there, so the next session (human or
 * agent) can resume from files instead of from memory.
 */

export const ARTIFACT_DIR = 'docs/ideaos';

export type StageName = 'requirement' | 'spec' | 'build';

export interface Stage {
  name: StageName;
  /** Prompt file under prompts/ in the IdeaOS repo. */
  prompt: string;
  /** Artifacts that must already be approved (merged on the base branch). */
  requires: string[];
  /** Artifact this stage writes; build writes code plus a log. */
  output: string;
  /** Tools the agent may see at all. */
  tools: string[];
  /** Where the agent may write. `**` = anywhere in the client repo except .git. */
  writeScope: 'artifacts' | 'repo';
  /** Shell commands the build agent may run (prefix match). Empty = no Bash. */
  bashAllow: string[];
}

const READ_TOOLS = ['Read', 'Glob', 'Grep'];
const WRITE_TOOLS = ['Write', 'Edit'];

export const STAGES: Record<StageName, Stage> = {
  requirement: {
    name: 'requirement',
    prompt: 'requirement.md',
    requires: [`${ARTIFACT_DIR}/00-brief.md`],
    output: `${ARTIFACT_DIR}/01-requirements.md`,
    tools: [...READ_TOOLS, ...WRITE_TOOLS],
    writeScope: 'artifacts',
    bashAllow: [],
  },
  spec: {
    name: 'spec',
    prompt: 'spec.md',
    requires: [`${ARTIFACT_DIR}/00-brief.md`, `${ARTIFACT_DIR}/01-requirements.md`],
    output: `${ARTIFACT_DIR}/02-spec.md`,
    tools: [...READ_TOOLS, ...WRITE_TOOLS],
    writeScope: 'artifacts',
    bashAllow: [],
  },
  build: {
    name: 'build',
    prompt: 'build.md',
    requires: [`${ARTIFACT_DIR}/01-requirements.md`, `${ARTIFACT_DIR}/02-spec.md`],
    output: `${ARTIFACT_DIR}/03-build-log.md`,
    tools: [...READ_TOOLS, ...WRITE_TOOLS, 'Bash'],
    writeScope: 'repo',
    bashAllow: ['npm install', 'npm ci', 'npm run build', 'npm run check', 'npm test', 'npm run test', 'npx astro check', 'ls', 'cat', 'git status', 'git diff'],
  },
};

export function isStageName(value: string): value is StageName {
  return value in STAGES;
}
