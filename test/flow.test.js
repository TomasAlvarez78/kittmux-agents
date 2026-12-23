// The flow with files that really change and with rejections in the middle, which is where evidence goes out of date.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { CHANGE, makeRepo, TASKS, temp } from './helpers.mjs';

const ROOT = temp(after);
const FOLDER = `openspec/changes/${CHANGE}`;

function start(lane) {
  const r = makeRepo(ROOT);
  const ok = (...args) => { const a = r.govern(...args); assert.ok(a.ok, `${args.join(' ')}: ${JSON.stringify(a)}`); return a; };
  const refused = (...args) => { const a = r.govern(...args); assert.ok(a.refused, `${args.join(' ')} wasn't refused`); return a; };
  const append = (path, text) => appendFileSync(join(r.repo, path), text);
  ok('start', '--lane', lane);

  const propose = (text) => {
    for (const f of ['proposal.md', 'design.md', 'specs/greeting/spec.md']) r.file(`${FOLDER}/${f}`, `${text}\n`);
    r.file(`${FOLDER}/tasks.md`, TASKS);
    r.commit('docs(openspec): propose', '--allow-empty');
    r.leave('kittmux-planner');
    ok('complete', 'propose');
  };
  /** The tester's and the dev's part of a task, up to its audit. */
  const work = (task, { testFile = true } = {}) => {
    if (testFile) r.file(`test/${task}.test.js`, `// ${task}\n`);
    r.leave('kittmux-tester', { task });
    ok('complete', 'test');
    append('src/hello.js', `// ${task}\n`);
    r.commit(`feat: ${task}`);
    code(task);
    ok('complete', 'checks');
  };
  const code = (task) => { r.leave('kittmux-dev', { task }); ok('complete', 'code'); };
  const audit = (task, status = 'pass') => { r.leave('agy', { task, status }); return r.govern('complete', 'audit'); };
  const mark = (task) => {
    const file = `${FOLDER}/tasks.md`;
    r.file(file, readFileSync(join(r.repo, file), 'utf8').replace(`[ ] ${task}`, `[x] ${task}`));
    r.commit('unused', '--amend', '--no-edit');
  };
  return { ...r, ok, refused, append, propose, work, code, audit, mark };
}

test('change: a KO of the proposal, a KO of a task, and closed with a clean audit', () => {
  const f = start('change');
  f.propose('First');
  f.leave('agy-proposal', { status: 'fail' });
  assert.equal(f.refused('complete', 'audit-proposal').returnedTo, 'propose');
  f.propose('Second');
  f.leave('agy-proposal');
  f.ok('complete', 'audit-proposal');
  f.ok('approve', 'approve-proposal', '--by', 'Test Person');

  f.work('1.1');
  assert.equal(f.audit('1.1', 'fail').returnedTo, 'code');
  f.append('src/hello.js', '// fixed\n');
  f.commit('unused', '--amend', '--no-edit');
  f.code('1.1');
  f.ok('complete', 'checks');
  assert.ok(f.audit('1.1').ok);
  f.mark('1.1');
  // code and a marked task leave what was approved before as it was
  assert.deepEqual(f.govern('audit').issues, []);

  assert.equal(f.govern('next').task.id, '1.2');
  f.work('1.2', { testFile: false });
  assert.ok(f.audit('1.2').ok);
  f.mark('1.2');

  assert.deepEqual(f.govern('next').testExceptions, [{ task: '1.2', test: 'none', reason: 'only text' }]);
  f.ok('approve', 'approve-merge', '--by', 'Test Person');
  assert.equal(f.refused('close').missing.length, 2, 'not in the archive yet, and still in changes/');
  f.archive();
  f.commit('docs(openspec): archive');
  f.leave('kittmux-planner', { status: 'fail' });
  assert.match(f.refused('close').missing.join('\n'), /kittmux-planner/);
  f.leave('kittmux-planner');
  f.ok('close');
  assert.deepEqual(f.govern('audit').issues, []);
});

test('proposal: edited after its audit, it needs a new one', () => {
  const f = start('change');
  f.propose('First');
  f.leave('agy-proposal');
  f.ok('complete', 'audit-proposal');
  f.append(`${FOLDER}/design.md`, 'Something else\n');
  f.leave('kittmux-planner');
  const { missing } = f.refused('approve', 'approve-proposal', '--by', 'Test Person');
  assert.equal(missing.length, 1);
  assert.match(missing[0], /agy-proposal.*design\.md/s);
});

test('fix: one task, and a test changed after it was seen failing needs the tester again', () => {
  const f = start('fix');
  f.work('1');
  assert.ok(f.audit('1').ok);
  f.append('test/1.test.js', '// weaker\n');
  assert.match(f.refused('approve', 'approve-merge', '--by', 'Test Person').missing.join('\n'), /kittmux-tester/);
});

test('fix: a KO about the test goes back to the tester when a person says so', () => {
  const f = start('fix');
  f.work('1');
  assert.equal(f.audit('1', 'fail').returnedTo, 'code');
  f.ok('reject', 'code', '--to', 'test', '--by', 'Test Person', '--reason', 'The test passes without the code');
  f.append('test/1.test.js', '// better\n');
  f.commit('unused', '--amend', '--no-edit');
  f.work('1', { testFile: false });
  assert.ok(f.audit('1').ok);
  f.ok('approve', 'approve-merge', '--by', 'Test Person');
  f.ok('close');
  assert.deepEqual(f.govern('audit').issues, []);
});

test('checks: a failing npm test goes back to the code', () => {
  const f = start('fix');
  f.leave('kittmux-tester', { task: '1' });
  f.ok('complete', 'test');
  f.file('src/broken', '');
  f.code('1');
  assert.equal(f.refused('complete', 'checks').returnedTo, 'code');
  rmSync(join(f.repo, 'src/broken'));
  f.code('1');
  f.ok('complete', 'checks');
});

test('audit: after a third KO in a row, a person decides', () => {
  const f = start('fix');
  f.work('1');
  for (let ko = 1; ko <= 2; ko++) {
    assert.equal(f.audit('1', 'fail').returnedTo, 'code');
    f.append('src/hello.js', `// try ${ko}\n`);
    f.code('1');
    f.ok('complete', 'checks');
  }
  assert.equal(f.audit('1', 'fail').returnedTo, undefined);
  assert.equal(f.govern('next').askPerson, true);
});

test('approve merging: code changed after it shows in the audit', () => {
  const f = start('fix');
  f.work('1');
  assert.ok(f.audit('1').ok);
  f.ok('approve', 'approve-merge', '--by', 'Test Person');
  f.ok('close');
  f.append('src/hello.js', '// late\n');
  const { issues } = f.govern('audit');
  assert.equal(issues.length, 1);
  assert.match(issues[0], /src\/hello\.js/);
});
