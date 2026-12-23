// What the tests of the flow share: made-up repositories, and the pack's commands run in them. No AI tool is ever run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLAUDE = resolve(dirname(fileURLToPath(import.meta.url)), '..', '.claude');
export const SKILL = join(CLAUDE, 'skills', 'kittmux-flow');
export const CHANGE = 'demo-change';
export const TASKS = '- [ ] 1.1 Say hello\n- [ ] 1.2 Update the README (test: none — only text)\n';

export const temp = (after) => {
  const dir = mkdtempSync(join(tmpdir(), 'kittmux-pack-'));
  after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

export const write = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
  if (r.error) throw r.error;
  return r;
}
function ok(r, what) {
  assert.equal(r.status, 0, `${what}\n${r.stdout}${r.stderr}`);
  return r.stdout.trim();
}

/** A repository with what kittmux has that the flow needs, on a branch for the change. */
export function makeRepo(root) {
  const repo = mkdtempSync(join(root, 'repo-'));
  const file = (path, text) => write(join(repo, path), text);
  const git = (...args) => ok(run('git', ['-c', 'user.name=Test User', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], repo), `git ${args.join(' ')}`);
  const commit = (message, ...flags) => { git('add', '-A'); git('commit', '-q', '-m', message, ...flags); };
  file('.gitignore', '.agents/kittmux/\n');
  // `npm test` fails while src/broken exists
  file('package.json', JSON.stringify({ name: 'demo', scripts: { test: 'node check.cjs' } }));
  file('check.cjs', "if (require('node:fs').existsSync('src/broken')) { console.log('not ok: broken'); process.exit(1); }\nconsole.log('all good');\n");
  file('AGENTS.md', '# Working on demo\n');
  file('src/hello.js', "export const hello = '';\n");
  file('openspec/specs/greeting/spec.md', '# greeting Specification\n');
  git('init', '-q', '-b', 'main');
  commit('chore: init');
  git('switch', '-q', '-c', `feat/${CHANGE}`);

  /** Runs a command of govern.mjs: its answer, also when the flow refuses it (`refused`). */
  const govern = (...args) => {
    const r = run(process.execPath, [join(SKILL, 'govern.mjs'), ...args, '--change', CHANGE, '--json'], repo);
    assert.ok([0, 1].includes(r.status), `govern ${args.join(' ')}\n${r.stdout}${r.stderr}`);
    return JSON.parse(r.stdout);
  };
  /** Leaves an agent's evidence, made up. */
  const leave = (agent, { task, status = 'pass' } = {}) => {
    const report = join(mkdtempSync(join(root, 'report-')), 'report.json');
    write(report, JSON.stringify({ status, summary: 'Made up by the test', findings: [] }));
    ok(run(process.execPath, [join(SKILL, 'evidence.mjs'), 'write', '--change', CHANGE, '--agent', agent, '--file', report,
      ...(task ? ['--task', task] : [])], repo), `evidence of ${agent}`);
  };
  /** What the planner does at the end. */
  const archive = () => {
    const changes = join(repo, 'openspec', 'changes');
    mkdirSync(join(changes, 'archive'), { recursive: true });
    if (readdirSync(changes).includes(CHANGE)) renameSync(join(changes, CHANGE), join(changes, 'archive', `2026-01-01-${CHANGE}`));
  };
  return { repo, file, git, commit, govern, leave, archive };
}
