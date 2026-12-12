import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { relative } from 'node:path';

// Request short paths only for the test's own temporary directories. Some
// Windows volumes have 8.3 creation disabled. Never change that setting.
export function shortPaths(...folders) {
  if (process.platform !== 'win32') return [];
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)',
    '$fs = New-Object -ComObject Scripting.FileSystemObject',
    'foreach ($dir in (ConvertFrom-Json -InputObject $env:N27_TEST_DIRECTORIES)) { $fs.GetFolder($dir).ShortPath }',
  ].join('; ')], {
    env: { ...process.env, N27_TEST_DIRECTORIES: JSON.stringify(folders) },
    encoding: 'utf8', timeout: 12000, windowsHide: true,
  });
  if (result.status !== 0) return [];
  const short = result.stdout.trim().split(/\r?\n/);
  assert.equal(short.length, folders.length);
  for (const [i, path] of short.entries()) {
    assert(!relative(realpathSync.native(folders[i]), realpathSync.native(path)), 'Expected the same physical folder');
  }
  return short;
}
