#!/usr/bin/env node
// Copies agent-kit's engine/ and lib/ into the pack's skill, with the kit's commit in the first line of each file, and
// the kit's license, word for word.
// The pack is installed into other repositories, so it can't depend on the kit's folder.
//   node scripts/sync-engine.mjs [--kit <agent-kit folder>]
// Without --kit it uses the AGENT_KIT variable, or ../agent-kit next to the pack.
import { spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const FOLDERS = ['engine', 'lib'];
export const LICENSE = 'agent-kit-LICENSE.txt'; // not LICENSE: it doesn't cover the pack's own files
export const DEST = join(ROOT, '.claude', 'skills', 'kittmux-flow');
export const KIT = process.env.AGENT_KIT ? resolve(process.env.AGENT_KIT) : resolve(ROOT, '..', 'agent-kit');

/** What a copied file has: where it comes from, and the kit's content. */
export const copyOf = (commit, path, content) =>
  `// agent-kit ${commit} ${path} (a copy: don't edit it, run scripts/sync-engine.mjs)\n${content}`;

/** Runs git in the kit, and throws with git's own message when it fails. */
export function gitIn(kit, ...args) {
  const r = spawnSync('git', ['-C', kit, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args[0]} failed in ${kit}: ${(r.stderr || r.error?.message || '').trim()}`);
  return r.stdout;
}

/** The engine files of a commit of the kit, as a Map from path ("engine/govern.mjs") to what its copy has. */
export function engineAt(kit, commit) {
  const paths = gitIn(kit, 'ls-tree', '-r', '--name-only', commit, '--', ...FOLDERS).split('\n').filter((p) => p.endsWith('.mjs'));
  for (const folder of FOLDERS) if (!paths.some((p) => p.startsWith(`${folder}/`))) throw new Error(`${kit} has no ${folder}/ in ${commit}`);
  return new Map(paths.map((p) => [p, copyOf(commit, p, gitIn(kit, 'show', `${commit}:./${p}`))]));
}

/** The kit's license in a commit. */
export const licenseAt = (kit, commit) => gitIn(kit, 'show', `${commit}:./LICENSE`);

function sync(kit) {
  const commit = gitIn(kit, 'rev-parse', 'HEAD').trim();
  // The copy has what the commit has, not the folder, so its header is true even with uncommitted changes
  if (gitIn(kit, 'status', '--porcelain', '--', ...FOLDERS, 'LICENSE').trim()) {
    console.warn(`Warning: ${kit} has uncommitted changes in ${FOLDERS.join('/, ')}/ or LICENSE. They are not copied.`);
  }
  // Everything is read before the old copy goes, so a failed read leaves it as it was
  const files = engineAt(kit, commit);
  const license = licenseAt(kit, commit);
  for (const folder of FOLDERS) rmSync(join(DEST, folder), { recursive: true, force: true });
  for (const [path, text] of files) {
    mkdirSync(dirname(join(DEST, path)), { recursive: true });
    writeFileSync(join(DEST, path), text);
  }
  writeFileSync(join(DEST, LICENSE), license);
  console.log(`Copied ${files.size} engine files and the license from agent-kit ${commit.slice(0, 12)}`);
}

// The pack's tests import this file; only running it copies. Node resolves links in import.meta.url but not in argv.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const { values } = parseArgs({ options: { kit: { type: 'string' } } });
    sync(values.kit !== undefined ? resolve(values.kit) : KIT);
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
}
