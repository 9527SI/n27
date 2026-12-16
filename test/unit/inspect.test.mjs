import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildInstallArgs, buildInstallError } from '../../scripts/inspect-tools.mjs';
import { inspectHelp, main } from '../../packaging/inspect/main.mjs';
import { topics } from '../../src/cli/help-topics.mjs';
import { examples as checks, topics as checkTopics } from '../../src/cli/inspect-topics.mjs';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url)));
const commands = ['audit', 'doctor', 'backups', 'scan'];

test('Inspect advertises only the standalone read-only commands in every locale', () => {
  assert.deepEqual(Object.keys(checks).sort(), [...commands].sort());
  assert.deepEqual(Object.keys(checkTopics), Object.keys(topics));
  for (const [lang, messages] of Object.entries(topics)) {
    assert.deepEqual(Object.keys(checkTopics[lang]).sort(), [...commands].sort());
    const all = inspectHelp(pkg.version, undefined, lang);
    for (const command of commands) {
      const topic = inspectHelp(pkg.version, command, lang);
      const invocation = 'node n27-inspect-' + pkg.version + '.mjs ' + command;
      assert(all.includes(invocation));
      assert(topic.includes(invocation));
      assert(topic.includes(messages[command]));
      if (command === 'scan') {
        assert.match(messages[command], /--top-copies/);
        assert.match(messages[command], /--package NAME/);
        for (const option of ['--largest-packages', '--top-packages', '--package-names', '--summary', '--html', '--exclude FOLDER']) {
          assert(messages[command].includes(option));
        }
        assert.match(topic, /--measure --package typescript/);
        assert.match(topic, /--exclude archive --exclude team\/drafts/);
      }
    }
    assert.doesNotMatch(all, /\.mjs (?:add|demo|install|lock|runtime|store|import|refs)\b/);
  }
});

test('Inspect rejects write operations, engine commands and inherited property names', async () => {
  for (const command of ['add', 'install', 'import', 'lock', 'runtime', 'demo', 'skill', 'optimize', 'share', 'store', 'refs', 'constructor', 'toString', '__proto__']) {
    await assert.rejects(main(pkg.version, [command]), /read-only/);
  }
});

test('the inspector build tool stays separate from runtime and is locked to npm registry hashes', () => {
  const builder = JSON.parse(readFileSync(new URL('../../packaging/inspect/package.json', import.meta.url)));
  const lock = JSON.parse(readFileSync(new URL('../../packaging/inspect/package-lock.json', import.meta.url)));
  assert.equal(builder.private, true);
  for (const [name, version] of Object.entries(builder.dependencies)) {
    assert.equal(pkg.dependencies[name], undefined);
    assert.equal(lock.packages['node_modules/' + name].version, version);
  }
  assert.deepEqual(lock.packages[''].dependencies, builder.dependencies);
  for (const [name, dep] of Object.entries(lock.packages)) {
    if (!name) continue;
    assert.match(dep.resolved, /^https:\/\/registry\.npmjs\.org\//);
    assert.match(dep.integrity, /^sha512-/);
  }
});

test('Inspect builder failures expose only known npm codes and numeric exit status', () => {
  assert.equal(buildInstallArgs[0], 'ci');
  assert(buildInstallArgs.includes('--ignore-scripts'));
  const secret = 'https://private.invalid/path?token=hidden';
  const reason = stderr => buildInstallError({ status: 1, stderr: stderr + '\r\n' + secret }).message;
  assert.match(reason('npm error code E503'), /\(E503\)/);
  assert.match(reason('npm ERR! code EINTEGRITY'), /\(EINTEGRITY\)/);
  assert.match(reason('npm error code EAI_AGAIN'), /\(EAI_AGAIN\)/);
  for (const line of ['npm error code PRIVATE_TOKEN', 'npm error code E404 ' + secret, secret]) {
    assert.match(reason(line), /\(exit 1\)/);
    assert.doesNotMatch(reason(line), /private|token|hidden/i);
  }
  const failure = buildInstallError({ error: { code: 'ETIMEDOUT', message: secret }, status: null });
  assert.match(failure.message, /\(ETIMEDOUT\)/);
  assert.doesNotMatch(failure.message, /private/);
});
