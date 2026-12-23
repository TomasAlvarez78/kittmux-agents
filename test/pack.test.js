// Takes a made-up change through every lane of the flow, from start to close, doing what `next` says. It reads the
// phases from workflow.json, so it goes on working when they change. No AI tool is ever run: the evidence is made up.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadContext } from '../.claude/skills/kittmux-flow/engine/context.mjs';
import { allPhases, loadWorkflow } from '../.claude/skills/kittmux-flow/lib/workflow.mjs';

const CLAUDE = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.claude');
const SKILL = join(CLAUDE, 'skills', 'kittmux-flow');
const FLOW = join(SKILL, 'workflow.json');
const flow = JSON.parse(readFileSync(FLOW, 'utf8'));
const wf = loadWorkflow(flow);

const ROOT = mkdtempSync(join(tmpdir(), 'kittmux-pack-'));
after(() => rmSync(ROOT, { recursive: true, force: true }));

const write = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, `${basename(cmd)} ${args.join(' ')}\n${r.stdout}${r.stderr}`);
  return r.stdout;
}

/** A repository whose own workflow.json is the pack's flow, with or without tickets. */
async function makeRepo(ticket) {
  const repo = mkdtempSync(join(ROOT, 'repo-'));
  const { hooks, ...own } = flow; // only a pack may set `hooks`; the engine adds the pack's
  write(join(repo, wf.stateDir, 'workflow.json'), JSON.stringify({ ...own, ticket }));
  const ctx = await loadContext({ workflow: FLOW, project: repo });
  const git = (...args) => run('git', ['-c', 'user.name=Test User', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], repo);
  git('init', '-q', '-b', ctx.wf.baseBranch);
  write(join(repo, 'README.md'), '# Demo\n');
  git('add', 'README.md');
  git('commit', '-q', '-m', 'chore: init');
  git('switch', '-q', '-c', ticket ? 'DEMO-1/change' : 'feat/demo-change');
  return { repo, ctx };
}

async function walk(lane, ticket) {
  const { repo, ctx } = await makeRepo(ticket);
  const command = (name, ...args) => run(process.execPath, [join(SKILL, `${name}.mjs`), ...args], repo);
  const id = ticket ? ['--ticket', 'DEMO-1'] : ['--change', 'demo-change'];
  const govern = (...args) => JSON.parse(command('govern', ...args, ...id, '--json'));
  const { changeId } = govern('start', '--lane', lane);

  // The files that phases must leave, all from the start: a new file would make earlier evidence out of date
  for (const p of allPhases(ctx.wf.phases)) for (const f of p.files ?? []) write(join(repo, ctx.expand(f, { changeId })), 'Made up by the test\n');
  const report = join(mkdtempSync(join(ROOT, 'report-')), 'report.json');
  write(report, JSON.stringify({ status: 'pass', summary: 'Made up by the test', findings: [] }));
  const leave = (agent, task) => command('evidence', 'write', '--change', changeId, '--agent', agent, '--file', report, ...(task ? ['--task', task.id] : []));

  for (let left = 200; left > 0; left--) {
    const next = govern('next');
    if (next.status === 'closed') return;
    if (!next.phase) {
      for (const agent of next.evidence ?? []) leave(agent);
      govern('close');
    } else if (next.signoffs) {
      govern('approve', next.phase, '--by', 'Test Person', ...next.signoffs.flatMap((name) => [`--${name}`, 'yes']));
    } else {
      for (const f of next.requiredEvidence ?? []) leave(basename(f, '.json'), next.task);
      govern('complete', next.phase);
    }
  }
  assert.fail('the change never closed');
}

for (const lane of Object.keys(wf.lanes)) {
  test(`lane ${lane}: from start to close, without a ticket`, () => walk(lane, false));
  test(`lane ${lane}: from start to close, with a ticket`, () => walk(lane, true));
}

test('agents: every agent of the flow has its file', () => {
  const named = allPhases(wf.phases).flatMap((p) => [p.agent, ...(p.steps ?? [])]);
  // agy is a CLI, not an agent of the pack
  const auditor = ['none', 'agy'].includes(wf.auditor) ? null : wf.auditor;
  const agents = new Set([...named, wf.close?.agent, auditor].filter((a) => a && a !== '{auditor}'));
  const missing = [...agents].filter((a) => !existsSync(join(CLAUDE, 'agents', `${a}.md`)));
  assert.deepEqual(missing, [], `agents without a file in .claude/agents/: ${missing.join(', ')}`);
});
