#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { commitAll, isApproved, isClean, openPullRequest, push, startBranch } from './git.ts';
import { runStage } from './run.ts';
import { ARTIFACT_DIR, isStageName, STAGES } from './stages.ts';

const USAGE = `Usage: ideaos <requirement|spec|build> --client <path> [options]

  --client <path>        Client repo (a git checkout)                     [required]
  --request <text>       What the owner wants this round
  --request-file <path>  Same, read from a file
  --base <branch>        Branch that holds approved artifacts             [default: master]
  --model <id>           Claude model                                      [default: $IDEAOS_MODEL or claude-opus-5-5]
  --max-budget <usd>     Stop the agent past this estimated spend          [default: 2]
  --max-turns <n>        Stop the agent after n turns                      [default: 40]
  --pr                   Push the branch and open a PR with the gh CLI
  --dry-run              Check gates and print the task; no agent, no spend

Every stage runs on a new branch. Merging its PR is the approval the next stage needs.`;

function fail(message: string): never {
  console.error(`ideaos: ${message}`);
  process.exit(1);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      client: { type: 'string' },
      request: { type: 'string' },
      'request-file': { type: 'string' },
      base: { type: 'string', default: 'master' },
      model: { type: 'string', default: process.env.IDEAOS_MODEL ?? 'claude-opus-5-5' },
      'max-budget': { type: 'string', default: '2' },
      'max-turns': { type: 'string', default: '40' },
      pr: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });

  const stageName = positionals[0];
  if (values.help || !stageName) {
    console.log(USAGE);
    return;
  }
  if (!isStageName(stageName)) fail(`unknown stage "${stageName}".\n\n${USAGE}`);
  if (!values.client) fail('--client is required.');

  const stage = STAGES[stageName];
  const clientDir = path.resolve(values.client);
  const base = values.base;
  if (!existsSync(path.join(clientDir, '.git'))) fail(`${clientDir} is not a git checkout.`);

  // Gate: every input artifact must be merged on the base branch.
  const missing = stage.requires.filter((file) => !isApproved(clientDir, base, file));
  if (missing.length) {
    fail(`not approved yet (not on ${base}): ${missing.join(', ')}.\nMerge the PR of the previous stage first.`);
  }

  const request = values['request-file'] ? readFileSync(values['request-file'], 'utf8') : (values.request ?? '');
  const maxBudgetUsd = Number(values['max-budget']);
  const maxTurns = Number(values['max-turns']);
  if (!(maxBudgetUsd > 0) || !(maxTurns > 0)) fail('--max-budget and --max-turns must be positive numbers.');

  if (values['dry-run']) {
    console.log(`Gates passed for "${stage.name}". Would write ${stage.output} using ${values.model}, budget $${maxBudgetUsd}.`);
    return;
  }
  if (!isClean(clientDir)) fail(`${clientDir} has uncommitted changes. Commit or stash them first.`);

  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
  const branch = `ideaos/${stage.name}-${stamp}`;
  startBranch(clientDir, base, branch);
  console.log(`ideaos: running ${stage.name} on branch ${branch}`);

  const record = await runStage({ stage, clientDir, request, model: values.model, maxBudgetUsd, maxTurns });
  console.log(
    `\nideaos: ${record.outcome}, ~$${record.costUsd.toFixed(2)}, ${Math.round(record.durationMs / 1000)}s, ${record.turns} turns`,
  );

  const summary = request.split('\n')[0]?.slice(0, 60) || stage.output;
  const title = `ideaos(${stage.name}): ${summary}`;
  if (!commitAll(clientDir, title)) {
    console.log('ideaos: the agent changed nothing.');
    return;
  }

  if (!values.pr) {
    console.log(`ideaos: committed on ${branch}. Review it, then: git push -u origin ${branch} and open a PR into ${base}.`);
    return;
  }
  push(clientDir, branch);
  const body = [
    `Stage **${stage.name}**, written by the IdeaOS ${stage.name} agent.`,
    `Output: \`${stage.output}\`. Inputs: ${stage.requires.map((f) => `\`${f}\``).join(', ')}.`,
    `Run: ${record.outcome}, ~$${record.costUsd.toFixed(2)}, ${record.turns} turns (logged in \`${ARTIFACT_DIR}/runs.jsonl\`).`,
    '',
    'Merging this PR approves the artifact; the next stage reads it from the base branch.',
  ].join('\n');
  const url = openPullRequest(clientDir, base, title, body);
  console.log(url ? `ideaos: PR opened: ${url}` : `ideaos: pushed ${branch}. Open the PR on GitHub (gh CLI not available).`);
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
