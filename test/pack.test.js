// Takes a made-up change through every lane of the flow, from start to close, doing what `next` says. It reads the
// phases from workflow.json, so it goes on working when they change.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { allPhases, loadWorkflow, resolve } from '../.claude/skills/kittmux-flow/lib/workflow.mjs';
import { CHANGE, CLAUDE, makeRepo, SKILL, TASKS, temp } from './helpers.mjs';

const wf = loadWorkflow(JSON.parse(readFileSync(join(SKILL, 'workflow.json'), 'utf8')));
const ROOT = temp(after);
const TASKS_OF = { fix: ['1'], change: ['1.1', '1.2'] };

function walk(lane) {
  const { file, govern, leave, archive } = makeRepo(ROOT);
  assert.ok(govern('start', '--lane', lane).ok);
  // The files that phases must leave, all from the start: a new file would make earlier evidence out of date
  for (const p of allPhases(resolve(wf, lane).phases)) for (const f of p.files ?? []) {
    const path = f.replace('{changeId}', CHANGE);
    file(path, path.endsWith('tasks.md') ? TASKS : 'Made up by the test\n');
  }

  const tasks = new Set();
  const done = (answer) => assert.ok(answer.ok, JSON.stringify(answer));
  for (let left = 200; left > 0; left--) {
    const next = govern('next');
    if (next.task) tasks.add(next.task.id);
    if (next.status === 'closed') return assert.deepEqual([...tasks], TASKS_OF[lane]);
    if (!next.phase) {
      for (const agent of next.evidence ?? []) leave(agent);
      if (next.agent) archive();
      done(govern('close'));
    } else if (next.signoffs) {
      done(govern('approve', next.phase, '--by', 'Test Person', ...next.signoffs.flatMap((name) => [`--${name}`, 'yes'])));
    } else {
      // a check phase writes its own evidence
      if (next.agent) for (const f of next.requiredEvidence) leave(basename(f, '.json'), { task: next.task?.id });
      done(govern('complete', next.phase));
    }
  }
  assert.fail('the change never closed');
}

for (const lane of Object.keys(wf.lanes)) test(`lane ${lane}: from start to close`, () => walk(lane));

test('agents: every agent of the flow has its file', () => {
  const named = allPhases(wf.phases).flatMap((p) => [p.agent, ...(p.steps ?? [])]);
  // agy is a CLI, not an agent of the pack
  const agents = new Set([...named, wf.close?.agent].filter((a) => a && a !== '{auditor}'));
  const missing = [...agents].filter((a) => !existsSync(join(CLAUDE, 'agents', `${a}.md`)));
  assert.deepEqual(missing, [], `agents without a file in .claude/agents/: ${missing.join(', ')}`);
});
