// The engine and the license in the skill must be what agent-kit has in the commit that the engine's files name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { DEST, engineAt, FOLDERS, KIT, LICENSE, licenseAt } from '../scripts/sync-engine.mjs';

const skip = !existsSync(join(KIT, '.git')) && `agent-kit isn't in ${KIT}; set AGENT_KIT to its folder`;

test('engine copy: same as the kit', { skip }, () => {
  const copied = FOLDERS.flatMap((folder) => {
    assert.ok(existsSync(join(DEST, folder)), `${folder}/ is missing: run scripts/sync-engine.mjs`);
    return readdirSync(join(DEST, folder), { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && f.name !== '.DS_Store')
      .map((f) => relative(DEST, join(f.parentPath, f.name)).split(sep).join('/'));
  }).sort();
  assert.ok(copied.length, `${FOLDERS.join('/ and ')}/ are empty: run scripts/sync-engine.mjs`);
  const text = (path) => readFileSync(join(DEST, path), 'utf8');
  const commits = new Set(copied.map((path) => {
    const commit = text(path).match(/^\/\/ agent-kit ([0-9a-f]{40,64}) /)?.[1];
    assert.ok(commit, `${path} doesn't say which commit of agent-kit it comes from`);
    return commit;
  }));
  assert.equal(commits.size, 1, `the copy mixes commits of agent-kit: ${[...commits].join(', ')}`);

  const kit = engineAt(KIT, [...commits][0]);
  const added = copied.filter((path) => !kit.has(path));
  const removed = [...kit.keys()].filter((path) => !copied.includes(path));
  assert.ok(!added.length && !removed.length, `the copy has other files than agent-kit; added: ${added.join(', ') || 'none'}; removed: ${removed.join(', ') || 'none'}`);
  for (const path of copied) assert.ok(text(path) === kit.get(path), `${path} was changed by hand: run scripts/sync-engine.mjs`);

  assert.ok(existsSync(join(DEST, LICENSE)), `${LICENSE} is missing: run scripts/sync-engine.mjs`);
  assert.ok(text(LICENSE) === licenseAt(KIT, [...commits][0]), `${LICENSE} was changed by hand: run scripts/sync-engine.mjs`);
});
