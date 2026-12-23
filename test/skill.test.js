// Follows SKILL.md: both lanes, from `git worktree add` to the copy of the evidence, with its commands run as they are
// written. The skill is copied into the made-up repository without a commit, as it is after installing it. The agents'
// work is made up, and agy is a stand-in.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { CHANGE, CLAUDE, makeRepo, SKILL, TASKS, temp, write } from './helpers.mjs';

const ROOT = temp(after);
const TEXT = readFileSync(join(SKILL, 'SKILL.md'), 'utf8');
const COMMANDS = [...TEXT.matchAll(/```sh\n([\s\S]+?)```/g)].flatMap((m) => m[1].split('\n')).map((l) => l.trim()).filter(Boolean);
const RULES = (text) => text.split(/^(?=## )/m).find((s) => s.startsWith('## Fixed rules')).match(/^- .+/gm);
// commits need a name, and the machine that runs the tests may have none
const env = { ...process.env, GIT_AUTHOR_NAME: 'Test User', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test User', GIT_COMMITTER_EMAIL: 'test@example.com' };

/** A repository with the pack installed and `.agents/kittmux/` ignored as README.md says, or in `ignore`, and a function that runs the command of SKILL.md that has this text. */
function install({ ignore = '.git/info/exclude' } = {}) {
  const { repo: main, git, commit } = makeRepo(ROOT);
  git('switch', '-q', 'main');
  write(join(main, '.gitignore'), 'node_modules/\n');
  commit('chore: ignore only what kittmux does');
  appendFileSync(join(main, ignore), '.agents/kittmux/\n');
  git('branch', '-q', '-D', `feat/${CHANGE}`);
  const flow = join(main, '.claude', 'skills', 'kittmux-flow');
  cpSync(SKILL, flow, { recursive: true });
  const worktree = `${main}-${CHANGE}`;
  const paths = { main, flow, worktree, change: CHANGE, type: 'feat', name: 'Test Person', reason: 'Made up' };
  const spawn = (text, values = {}) => {
    const found = COMMANDS.filter((c) => c.includes(text));
    assert.equal(found.length, 1, `one command with "${text}"`);
    const line = found[0].replace(/<(\w+)>/g, (all, k) => ({ ...paths, ...values })[k] ?? all);
    assert.doesNotMatch(line, /<\w+>/);
    const [cmd, ...args] = [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
    return spawnSync(cmd === 'node' ? process.execPath : cmd, args, { cwd: main, encoding: 'utf8', env });
  };
  const run = (text, values) => {
    const r = spawn(text, values);
    assert.equal(r.status, 0, `${text}\n${r.stdout}${r.stderr}`);
    return r.stdout.startsWith('{') ? JSON.parse(r.stdout) : r.stdout;
  };
  return { main, flow, worktree, spawn, run };
}

async function walk(lane) {
  const { main, flow, worktree, run } = install();
  const file = (path, text) => write(join(worktree, path), text);
  const git = (...args) => { const r = spawnSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: worktree, encoding: 'utf8', env }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
  const commit = (message) => { git('add', '-A'); git('commit', '-q', '-m', message); };

  run('worktree add');
  run('check-ignore');
  assert.deepEqual(run('govern.mjs" start', { lane }).warnings, []);
  file(`.agents/kittmux/runs/${CHANGE}/request.md`, 'Say hello\n');

  // The installed copy, as the skill runs it, but with a stand-in for agy
  const { audit } = await import(pathToFileURL(join(flow, 'agy-audit.mjs')));
  const { loadContext } = await import(pathToFileURL(join(flow, 'engine', 'context.mjs')));
  const ctx = await loadContext({ workflow: join(flow, 'workflow.json'), project: worktree });
  const audited = [];

  const agents = {
    'kittmux-planner': ({ mode }) => {
      if (mode === 'propose') {
        file(`openspec/changes/${CHANGE}/proposal.md`, 'Why\n');
        file(`openspec/changes/${CHANGE}/tasks.md`, TASKS);
        return commit('docs(openspec): propose');
      }
      mkdirSync(join(worktree, 'openspec/changes/archive'));
      renameSync(join(worktree, 'openspec/changes', CHANGE), join(worktree, 'openspec/changes/archive', `2026-01-01-${CHANGE}`));
      commit('docs(openspec): archive');
    },
    'kittmux-tester': ({ task }) => { if (task.test !== 'none') file(`test/${task.id}.test.js`, '// test\n'); },
    'kittmux-dev': ({ task }) => { appendFileSync(join(worktree, 'src/hello.js'), `// ${task.id}\n`); commit(`feat: ${task.id}`); },
  };
  const work = (next) => {
    agents[next.agent](next);
    const report = join(worktree, `.agents/kittmux/runs/${CHANGE}/reports/${next.agent}.json`);
    write(report, JSON.stringify({ status: 'pass', summary: 'Made up by the test', findings: [] }));
    const r = spawnSync(process.execPath, [join(flow, 'evidence.mjs'), 'write', '--project', worktree, '--change', CHANGE, '--agent', next.agent,
      '--file', report, '--overwrite-md', ...(next.task ? ['--task', next.task.id] : [])], { cwd: main, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
  };
  const complete = (phase) => {
    // the skill gives `next` in full, and says that the short commands take the same options
    const r = spawnSync(process.execPath, [join(flow, 'govern.mjs'), 'complete', phase, '--project', worktree, '--change', CHANGE, '--json'], { cwd: main, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  };

  for (let left = 50; ; left--) {
    assert.ok(left, 'the change never closed');
    const next = run('govern.mjs" next');
    if (next.status === 'closed') break;
    if (!next.phase) {
      if (next.agent) work(next);
      run('govern.mjs" close');
    } else if (next.type === 'human-gate') run('approve <phase>', { phase: next.phase });
    else if (next.type === 'check') complete(next.phase);
    else if (next.agent === 'agy') {
      const e = audit(ctx, { change: CHANGE, task: next.task?.id, start: () => ({ status: 0, stdout: 'VERDICT: OK', stderr: '' }) });
      audited.push([next.task?.id ?? 'proposal', e.sent.includes(`openspec/changes/${CHANGE}/proposal.md`), e.sent.includes('audit/request.md')]);
      complete(next.phase);
      if (next.task && lane === 'change') {
        const list = join(worktree, `openspec/changes/${CHANGE}/tasks.md`);
        write(list, readFileSync(list, 'utf8').replace(`[ ] ${next.task.id}`, `[x] ${next.task.id}`));
        run('commit --amend');
      }
    } else {
      work(next);
      complete(next.phase);
    }
  }

  assert.deepEqual(run('govern.mjs" audit').issues, []);
  assert.match(run('board.mjs"'), new RegExp(CHANGE));
  assert.equal(git('status', '--porcelain'), '');
  assert.ok(!git('ls-files').includes('.agents/kittmux'), 'no evidence in a commit');
  const commits = git('log', '--format=%s', '--reverse', 'main..HEAD').split('\n');
  return { main, worktree, run, audited, commits };
}

test('fix: from the worktree to the copy of the evidence', async () => {
  const { main, worktree, run, audited, commits } = await walk('fix');
  assert.deepEqual(audited, [['1', false, true]]);
  assert.deepEqual(commits, ['feat: 1']);
  run('cpSync');
  const list = (dir) => readdirSync(join(dir, '.agents/kittmux'), { recursive: true }).sort();
  assert.deepEqual(list(main), list(worktree));
});

test('change: from the worktree to the copy of the evidence', async () => {
  const { main, run, audited, commits } = await walk('change');
  assert.deepEqual(audited, [['proposal', true, true], ['1.1', true, true], ['1.2', true, true]]);
  assert.deepEqual(commits, ['docs(openspec): propose', 'feat: 1.1', 'feat: 1.2', 'docs(openspec): archive']);
  run('cpSync');
  assert.ok(existsSync(join(main, '.agents/kittmux/governance', `${CHANGE}.json`)));
});

test('start: a .gitignore that isn\'t committed doesn\'t cover the worktree, and the check says so', () => {
  const { run, spawn } = install({ ignore: '.gitignore' });
  run('worktree add');
  assert.equal(spawn('check-ignore').status, 1);
});

const RECORD = `.agents/kittmux/governance/${CHANGE}.json`;
const RUN = `.agents/kittmux/runs/${CHANGE}/task-1/agy.json`;

test('copy of the evidence: goes next to that of other changes', () => {
  const { main, worktree, run } = install();
  write(join(main, '.agents/kittmux/governance/other.json'), 'other');
  write(join(main, '.agents/kittmux/runs/other/task-1/agy.json'), 'other');
  for (const f of [RECORD, RUN]) write(join(worktree, f), 'new');
  run('cpSync');
  for (const f of [RECORD, RUN]) assert.equal(readFileSync(join(main, f), 'utf8'), 'new');
  assert.deepEqual(readdirSync(join(main, '.agents/kittmux/runs')).sort(), [CHANGE, 'other']);
  assert.equal(readFileSync(join(main, '.agents/kittmux/governance/other.json'), 'utf8'), 'other');
});

for (const taken of [RECORD, RUN]) {
  test(`copy of the evidence: never replaces ${taken.split('/')[2]}/`, () => {
    const { main, worktree, spawn } = install();
    for (const f of [RECORD, RUN]) write(join(worktree, f), 'new');
    write(join(main, taken), 'old');
    const r = spawn('cpSync');
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /EEXIST/);
    assert.equal(readFileSync(join(main, taken), 'utf8'), 'old');
  });
}

test('skill: every command it names exists, and its rules are the agents\' too', () => {
  for (const [, name] of TEXT.matchAll(/<flow>\/([\w-]+\.mjs)/g)) assert.ok(existsSync(join(SKILL, name)), name);
  for (const f of readdirSync(join(CLAUDE, 'agents')).filter((n) => n.endsWith('.md'))) {
    const agent = readFileSync(join(CLAUDE, 'agents', f), 'utf8');
    assert.deepEqual(RULES(agent).length, RULES(TEXT).length);
    assert.deepEqual(RULES(agent).slice(1), RULES(TEXT).slice(1), basename(f));
  }
});

test('skill: what is the user\'s is shown, not run', () => {
  const shown = COMMANDS.join('\n');
  for (const never of [' merge ', 'worktree remove', ' push', 'branch -d', '--force', 'reset']) assert.ok(!shown.includes(never), never);
});
