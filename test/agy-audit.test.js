// The audit, with a stand-in for agy: a function that looks at the copy it was given and answers. The real one never runs.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit, AuditError, startAgy, verdictOf } from '../.claude/skills/kittmux-flow/agy-audit.mjs';
import { loadContext } from '../.claude/skills/kittmux-flow/engine/context.mjs';
import { CHANGE, makeRepo, SKILL, TASKS, temp } from './helpers.mjs';

const ROOT = temp(after);
const FOLDER = `openspec/changes/${CHANGE}`;
const REQUEST = `.agents/kittmux/runs/${CHANGE}/request.md`;

/** A stand-in that gives this answer, and keeps how it was called and what it could read. */
function agy(stdout, { status = 0, stderr = '', error } = {}) {
  const start = (args, cwd) => {
    const files = readdirSync(cwd, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
    start.calls.push({ args, cwd, files: Object.fromEntries(files.map((f) => {
      const path = join(f.parentPath, f.name);
      return [path.slice(cwd.length + 1).replaceAll('\\', '/'), readFileSync(path, 'utf8')];
    })) });
    return { stdout, stderr, status, error };
  };
  start.calls = [];
  return start;
}

async function repoFor(lane) {
  const r = makeRepo(ROOT);
  const ctx = await loadContext({ workflow: join(SKILL, 'workflow.json'), project: r.repo });
  assert.ok(r.govern('start', '--lane', lane).ok);
  return { ...r, ctx };
}
/** A fix with its test, code and checks done: what is left is its audit. */
async function fixToAudit() {
  const r = await repoFor('fix');
  r.file(REQUEST, 'Say hello again\n');
  r.file('test/hello.test.js', '// test\n');
  r.leave('kittmux-tester', { task: '1' });
  assert.ok(r.govern('complete', 'test').ok);
  r.file('src/hello.js', "export const hello = 'hello';\n");
  r.commit('fix: say hello');
  r.leave('kittmux-dev', { task: '1' });
  assert.ok(r.govern('complete', 'code').ok);
  assert.ok(r.govern('complete', 'checks').ok);
  return r;
}
async function proposalToAudit() {
  const r = await repoFor('change');
  r.file(`${FOLDER}/proposal.md`, 'Why\n');
  r.file(`${FOLDER}/tasks.md`, TASKS);
  r.commit('docs(openspec): propose');
  r.leave('kittmux-planner');
  assert.ok(r.govern('complete', 'propose').ok);
  return r;
}
const evidence = (r, path) => JSON.parse(readFileSync(join(r.repo, '.agents/kittmux/runs', CHANGE, path), 'utf8'));

test('OK: the task moves on, with the answer and what was sent as evidence', async () => {
  const r = await fixToAudit();
  const start = agy('All good.\n\nVERDICT: OK\n');
  assert.equal(audit(r.ctx, { change: CHANGE, task: '1', start }).status, 'pass');
  const e = evidence(r, 'task-1/agy.json');
  assert.equal(e.answer, 'All good.\n\nVERDICT: OK');
  assert.equal(e.commit, r.git('rev-parse', 'HEAD'));
  assert.deepEqual(e.sent, Object.keys(start.calls[0].files).sort());
  assert.equal(r.govern('complete', 'audit').nextPhase, 'approve-merge');
});

test('KO: the task goes back to the code', async () => {
  const r = await fixToAudit();
  audit(r.ctx, { change: CHANGE, task: '1', start: agy('src/hello.js:1 is wrong\n**VERDICT: KO**') });
  assert.equal(r.govern('complete', 'audit').returnedTo, 'code');
});

for (const [name, start, summary] of [
  ['INCONCLUSIVE', agy('I need the design.\nVERDICT: INCONCLUSIVE'), /INCONCLUSIVE/],
  ['no verdict', agy('It looks OK to me.'), /no clear verdict/],
  ['two verdicts', agy('VERDICT: OK\nVERDICT: KO'), /no clear verdict/],
  ['no answer', agy(''), /no clear verdict/],
  ['agy fails, whatever it says', agy('VERDICT: OK', { status: 1, stderr: 'no quota' }), /no quota/],
  ["agy isn't there", (args, cwd) => startAgy(args, cwd, 'agy-that-is-not-there'), /isn't installed/],
]) {
  test(`${name}: blocked, and the task stays where it is`, async () => {
    const r = await fixToAudit();
    const report = audit(r.ctx, { change: CHANGE, task: '1', start });
    assert.equal(report.status, 'blocked');
    assert.match(report.summary, summary);
    const answer = r.govern('complete', 'audit');
    assert.ok(answer.refused && !answer.returnedTo);
    assert.equal(r.govern('next').phase, 'audit');
  });
}

test('agy only reads, on a copy that is gone afterwards', async () => {
  const r = await fixToAudit();
  const start = agy('VERDICT: OK');
  audit(r.ctx, { change: CHANGE, task: '1', start });
  const [{ args, cwd }] = start.calls;
  assert.deepEqual(args.slice(0, 3), ['--mode', 'plan', '--sandbox']);
  assert.ok(!args.some((a) => a.startsWith('--dangerously')));
  assert.ok(!cwd.startsWith(r.repo));
  assert.ok(!existsSync(cwd));
});

test('a task: agy gets its commit, the files it changes, the test output and the request, and no more', async () => {
  const r = await fixToAudit();
  const start = agy('VERDICT: OK');
  audit(r.ctx, { change: CHANGE, task: '1', start });
  const { files, args } = start.calls[0];
  assert.deepEqual(Object.keys(files).sort(), ['AGENTS.md', 'audit/change.diff', 'audit/failing-test.json', 'audit/request.md',
    'audit/test-output.txt', 'openspec/specs/greeting/spec.md', 'src/hello.js', 'test/hello.test.js']);
  assert.match(files['audit/change.diff'], /\+export const hello = 'hello';/);
  assert.match(files['audit/test-output.txt'], /all good/);
  assert.equal(files['audit/request.md'], 'Say hello again\n');
  assert.match(args.at(-1), /task 1 of the change "demo-change", a fix/);
});

test('the proposal: agy gets the change, and its evidence is the one that the flow asks for', async () => {
  const r = await proposalToAudit();
  const start = agy('VERDICT: OK');
  audit(r.ctx, { change: CHANGE, start });
  const { files } = start.calls[0];
  assert.deepEqual(Object.keys(files).sort(), ['AGENTS.md', 'audit/change.diff', `${FOLDER}/proposal.md`, `${FOLDER}/tasks.md`, 'openspec/specs/greeting/spec.md'].sort());
  assert.equal(r.govern('complete', 'audit-proposal').nextPhase, 'approve-proposal');
});

test('no audit: changes without a commit, no request, no checks, or nothing on the branch', async () => {
  const start = agy('VERDICT: OK');
  const refused = (r, task, message) => assert.throws(() => audit(r.ctx, { change: CHANGE, task, start }), (e) => e instanceof AuditError && message.test(e.message));
  const r = await fixToAudit();
  r.file('src/late.js', '');
  refused(r, '1', /src\/late\.js/);

  const bare = await repoFor('fix');
  refused(bare, '1', /no commit of its own/);
  bare.file('src/hello.js', '// code\n');
  bare.commit('fix: hello');
  refused(bare, '1', /what was asked/);
  bare.file(REQUEST, 'Say hello\n');
  refused(bare, '1', /kittmux-tester\.json is missing/);
  assert.equal(start.calls.length, 0);
});

test('command: says how to use it, and why it can\'t start', async () => {
  const r = await repoFor('fix');
  const command = (...args) => spawnSync(process.execPath, [join(SKILL, 'agy-audit.mjs'), ...args], { cwd: ROOT, encoding: 'utf8' });
  const usage = command('--change', CHANGE);
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /^Usage/);
  const nothing = command('--project', r.repo, '--change', CHANGE);
  assert.equal(nothing.status, 2);
  assert.match(nothing.stderr, /no commit of its own/);
});

test('verdict: read from its own line only', () => {
  assert.equal(verdictOf('VERDICT: OK'), 'OK');
  assert.equal(verdictOf('**VERDICT:** KO\r\n'), 'KO');
  assert.equal(verdictOf('The VERDICT: OK would be wrong\nVERDICT: INCONCLUSIVE.'), 'INCONCLUSIVE');
  assert.equal(verdictOf('VERDICT: OK or KO'), null);
});
