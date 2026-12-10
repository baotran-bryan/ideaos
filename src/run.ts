import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query, type SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';
import { makePolicy } from './policy.ts';
import { ARTIFACT_DIR, type Stage } from './stages.ts';

const PROMPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'prompts');

export interface RunOptions {
  stage: Stage;
  clientDir: string;
  request: string;
  model: string;
  maxBudgetUsd: number;
  maxTurns: number;
}

export interface RunRecord {
  stage: string;
  startedAt: string;
  model: string;
  outcome: string;
  costUsd: number;
  durationMs: number;
  turns: number;
}

export function loadPrompt(stage: Stage): string {
  const shared = readFileSync(path.join(PROMPTS_DIR, '_shared.md'), 'utf8');
  const own = readFileSync(path.join(PROMPTS_DIR, stage.prompt), 'utf8');
  return `${shared}\n\n${own}`;
}

export function buildTask(stage: Stage, request: string): string {
  return [
    `Stage: ${stage.name}.`,
    `Read first: ${stage.requires.join(', ')} (and anything else under ${ARTIFACT_DIR}/ that helps).`,
    `Write your output to: ${stage.output}.`,
    request ? `Owner request for this round:\n${request}` : 'No extra request from the owner this round.',
  ].join('\n\n');
}

export async function runStage(opts: RunOptions): Promise<RunRecord> {
  const { stage, clientDir } = opts;
  const startedAt = new Date().toISOString();
  let result: SDKResultMessage | undefined;

  const q = query({
    prompt: buildTask(stage, opts.request),
    options: {
      cwd: clientDir,
      model: opts.model,
      systemPrompt: { type: 'preset', preset: 'claude_code', append: loadPrompt(stage) },
      tools: stage.tools,
      canUseTool: makePolicy(stage, clientDir),
      permissionMode: 'default',
      maxBudgetUsd: opts.maxBudgetUsd,
      maxTurns: opts.maxTurns,
      // Load the client repo's CLAUDE.md / .claude settings so per-client rules apply.
      settingSources: ['project'],
    },
  });

  for await (const message of q) {
    if (message.type === 'assistant') {
      for (const block of message.message.content) {
        if (block.type === 'text' && block.text.trim()) console.log(`\n[${stage.name}] ${block.text.trim()}`);
        if (block.type === 'tool_use') console.log(`[${stage.name}] -> ${block.name}`);
      }
    } else if (message.type === 'result') {
      result = message;
    }
  }

  const record: RunRecord = {
    stage: stage.name,
    startedAt,
    model: opts.model,
    outcome: result?.subtype ?? 'no_result',
    costUsd: result?.total_cost_usd ?? 0,
    durationMs: result?.duration_ms ?? 0,
    turns: result?.num_turns ?? 0,
  };
  appendRunLog(clientDir, record);
  return record;
}

/** One JSON line per run, committed with the PR: raw data for measuring speed and cost per client. */
export function appendRunLog(clientDir: string, record: RunRecord): void {
  const dir = path.join(clientDir, ARTIFACT_DIR);
  mkdirSync(dir, { recursive: true });
  appendFileSync(path.join(dir, 'runs.jsonl'), JSON.stringify(record) + '\n');
}
