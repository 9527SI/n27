import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { inspectHelp, main } from '../../packaging/inspect/main.mjs';
import { topics } from '../../src/cli/help-topics.mjs';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
const commands = ['audit', 'doctor', 'backups'];

test('Inspect advertises only the three standalone read-only commands in every locale', () => {
  for (const [lang, messages] of Object.entries(topics)) {
    const all = inspectHelp(pkg.version, undefined, lang);
    for (const command of commands) {
      const topic = inspectHelp(pkg.version, command, lang);
      const invocation = 'node n27-inspect-' + pkg.version + '.mjs ' + command;
      assert(all.includes(invocation));
      assert(topic.includes(invocation));
      assert(topic.includes(messages[command]));
    }
    assert.doesNotMatch(all, /\.mjs (?:add|install|store|import|refs)\b/);
  }
});

test('Inspect rejects write operations, engine commands and inherited property names', async () => {
  for (const command of ['add', 'install', 'import', 'store', 'refs', 'constructor', 'toString', '__proto__']) {
    await assert.rejects(main(pkg.version, [command]), /read-only/);
  }
});

test('the inspector build tool stays separate from runtime and is locked to npm registry hashes', () => {
  const builder = JSON.parse(readFileSync(new URL('../../packaging/inspect/package.json', import.meta.url)));
  const lock = JSON.parse(readFileSync(new URL('../../packaging/inspect/package-lock.json', import.meta.url)));
  assert.equal(builder.private, true);
  assert.equal(pkg.dependencies['@rollup/wasm-node'], undefined);
  assert.deepEqual(lock.packages[''].dependencies, builder.dependencies);
  assert.equal(lock.packages['node_modules/@rollup/wasm-node'].version, builder.dependencies['@rollup/wasm-node']);
  for (const [name, dep] of Object.entries(lock.packages)) {
    if (!name) continue;
    assert.match(dep.resolved, /^https:\/\/registry\.npmjs\.org\//);
    assert.match(dep.integrity, /^sha512-/);
  }
});
