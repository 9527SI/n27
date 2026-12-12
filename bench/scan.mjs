import assert from 'node:assert/strict';
import { linkSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseScanArgs, scanProjects } from '../src/cli/scan.mjs';
import { createScratch } from '../src/scratch.mjs';

const { path: root, cleanup } = createScratch('n27-scan-bench-');
const projects = 500;
const bytes = report => Buffer.byteLength(JSON.stringify(report, null, 2) + '\n');
const run = (...args) => scanProjects(parseScanArgs([root, ...args]));

try {
  // The first half share one file ID. Each remaining app has its own copy.
  const source = Buffer.alloc(4096, 42);
  let first;
  for (let i = 0; i < projects; i++) {
    const dir = join(root, 'app-' + i);
    const pkg = join(dir, 'node_modules', 'sample');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{}', { flag: 'wx' });
    writeFileSync(join(dir, 'package-lock.json'), '{}', { flag: 'wx' });
    const file = join(pkg, 'data');
    if (i && i < projects / 2) linkSync(first, file);
    else writeFileSync(file, source, { flag: 'wx' });
    first ??= file;
  }
  const results = [];
  for (const args of [[], ['--measure'], ['--duplicates']]) {
    const full = await run(...args);
    const compact = await run(...args, '--summary');
    assert.equal(full.partial, false);
    assert.equal(full.projects.length, projects);
    assert.equal(compact.summary.discovered, projects);
    assert.equal(compact.summary.lockfiles.npm, projects);
    assert.equal(compact.summary.review, 0);
    assert.deepEqual(compact, { ...full, projects: [], summary: compact.summary });
    if (args.length) {
      assert.equal(compact.totals.sharedAcrossProjects.bytes, String(source.length));
      assert.equal(compact.totals.uniqueFileBytes, String((1 + projects / 2) * source.length));
      assert.equal(compact.totals.sameVolumeDuplicateBytes,
        full.mode === 'duplicates' ? String(projects / 2 * source.length) : null);
    }
    results.push({ mode: full.mode, fullBytes: bytes(full), summaryBytes: bytes(compact) });
  }
  console.log(JSON.stringify({ node: process.version, platform: process.platform, projects, results }, null, 2));
} finally {
  cleanup();
}
