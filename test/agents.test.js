// The agents are instructions, so these tests check what the flow depends on: the rules they carry, that their evidence
// command works as written, and that the files of kittmux they point to are named, not copied.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANGE, CLAUDE, makeRepo, SKILL, temp, write } from './helpers.mjs';

const ROOT = temp(after);
const NAMES = ['kittmux-dev', 'kittmux-planner', 'kittmux-tester'];
const RULES = ['Only a person approves a gate, by name. An agent never does.', 'No push, `--force` or `reset --hard`.',
  'No commits on protected branches.', 'Evidence is never deleted. A new run adds evidence next to the old one.'];
const read = (name) => readFileSync(join(CLAUDE, 'agents', `${name}.md`), 'utf8');
const section = (text, title) => text.split(/^(?=## )/m).find((s) => s.startsWith(`## ${title}\n`))?.trim();

test('agents: these three and no more', () => {
  assert.deepEqual(readdirSync(join(CLAUDE, 'agents')).filter((f) => f.endsWith('.md')).sort(), NAMES.map((n) => `${n}.md`));
});

for (const name of NAMES) {
  const text = read(name);

  test(`${name}: has its name and every fixed rule`, () => {
    assert.match(text, new RegExp(`^---\\nname: ${name}\\ndescription: .+\\ntools: .+\\n---\\n`));
    assert.equal(section(text, 'Fixed rules'), ['## Fixed rules\n', ...RULES.map((r) => `- ${r}`)].join('\n'));
  });

  test(`${name}: its evidence command works as written`, () => {
    const { repo } = makeRepo(ROOT);
    const fill = (s) => s.replaceAll('<worktree>', repo).replaceAll('<flow>', SKILL).replaceAll('<changeId>', CHANGE).replaceAll('<taskId>', '1.1');
    const report = fill(text.match(/Write a report in `([^`]+)`/)[1]);
    write(report, text.match(/```json\n([\s\S]+?)```/)[1]);
    const command = fill(text.match(/^ *node .+$/m)[0]).trim();
    // run from another folder, as an agent does
    const args = [...command.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]).slice(1);
    const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const task = name === 'kittmux-planner' ? '' : 'task-1.1';
    assert.ok(existsSync(join(repo, '.agents/kittmux/runs', CHANGE, task, `${name}.json`)));
  });

  test(`${name}: starts from kittmux's AGENTS.md, in the worktree`, () => {
    assert.match(section(text, 'Where you work'), /Read the worktree's `AGENTS\.md` first/);
  });
}

test('planner: follows the OpenSpec skills, and extend-kittmux', () => {
  const text = read('kittmux-planner');
  for (const f of ['openspec-propose/SKILL.md', 'openspec-archive-change/SKILL.md', 'extend-kittmux/SKILL.md', 'openspec/config.yaml', 'OPENSPEC_TELEMETRY=0']) {
    assert.ok(text.includes(f), f);
  }
});

test('dev: leaves test/ alone, and leaves nothing out of the commit', () => {
  const text = read('kittmux-dev');
  assert.ok(text.includes('extend-kittmux/SKILL.md'));
  assert.match(text, /Never change `test\/`/);
  assert.match(text, /`git status` must be clean/);
});

test('tester: keeps the failure for the auditor, and writes no code', () => {
  const text = read('kittmux-tester');
  assert.match(text, /never write code\s+in `src\/` or `bin\/`/);
  for (const field of ['`commands`', '`output`']) assert.ok(section(text, 'Evidence').includes(field), field);
});
