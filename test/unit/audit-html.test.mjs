import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { link, mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { auditHtml } from '../../src/audit/html.mjs';
import { parseAuditArgs } from '../../src/cli/audit.mjs';
import { topics } from '../../src/cli/help-topics.mjs';
import { text } from '../../src/audit/html-text.mjs';
import { createScratch } from '../../src/scratch.mjs';

const cli = fileURLToPath(new URL('../../bin/n27.mjs', import.meta.url));
const poison = 'test-private"><script>untrusted()</script>';
const sample = {
  projects: [
    { root: poison, files: 1, logicalBytes: '1024',
      sharing: { uniqueFileBytes: '1024', sharedBytes: '1024', onlyHereBytes: '0', name: poison } },
    { root: poison, files: 3, logicalBytes: '3072',
      sharing: { uniqueFileBytes: '3072', sharedBytes: '1024', onlyHereBytes: '2048', path: poison } },
  ],
  sharedAcrossProjects: { files: 1, bytes: '1024', example: poison },
  logicalBytes: '4096', uniqueFileBytes: '3072', hardlinkReuseBytes: '1024', sameVolumeDuplicateBytes: '1024',
  topDuplicates: [{ fileBytes: '1024', copies: 2, duplicateBytes: '1024', example: poison }],
  topPackages: [{ name: poison, duplicateBytes: '900', duplicateGroups: 3, extraFiles: 4 }],
  otherPackageDuplicateBytes: '100', unattributedDuplicateBytes: '24',
  largestPackages: [{ name: poison, files: 1, uniqueFileBytes: '2048' }],
  otherPackageUniqueFileBytes: '1000', unattributedUniqueFileBytes: '24',
  linkScope: {
    withinScan: { files: 2, bytes: '2048' },
    alsoOutside: { files: 1, bytes: '1024', example: poison },
    unknown: { files: 0, bytes: '0' },
  },
};

test('standalone HTML uses only counters, sorts by size and hides paths, examples and external resources', () => {
  const html = auditHtml(sample, { language: poison, limit: 1024n });
  assert.match(html, /^<!doctype html>\s*<html lang="en">/);
  assert.match(html, /default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'/);
  assert.doesNotMatch(html, /private|untrusted|<script|<img|<iframe|https?:|\b(?:src|href)=|url\(/i);
  assert.match(html, /4\sKiB/);
  assert.match(html, /4096\sB/);
  assert.match(html, /project-2[^]+project-1/);
  const shared = html.slice(html.indexOf('id="project-sharing"'), html.indexOf('id="link-scope"'));
  assert.match(shared, /style="--p:33\.3333%">project-2[^]+style="--p:100%">project-1/);
  assert.throws(() => auditHtml({ ...sample, sharedAcrossProjects: { files: poison, bytes: '0' } }));
  const first = sample.projects[0];
  assert.throws(() => auditHtml({ ...sample, projects: [
    { ...first, sharing: { ...first.sharing, onlyHereBytes: poison } },
  ] }));
  assert.match(html, /Within budget/);
  assert.match(html, /Largest duplicate groups/);
  assert.match(html, /Extra copies by package/);
  assert.match(html, /Largest packages by unique file size/);
  assert.throws(() => auditHtml({ ...sample, largestPackages: [{ files: poison, uniqueFileBytes: '0' }] }));
  assert.match(html, /Other packages[^]+100 B/);
  assert.match(html, /Mixed or unknown names[^]+24 B/);
  assert.throws(() => auditHtml({ ...sample, unattributedDuplicateBytes: poison }));
  assert.throws(() => auditHtml({ ...sample, linkScope: { ...sample.linkScope, unknown: { files: poison, bytes: '0' } } }));
  assert.match(html, /class="base" style="width:50%"/);
  assert.match(html, /class="extra" style="width:25%"/);
  assert.match(html, /class="reuse" style="width:25%"/);
  assert.throws(() => auditHtml({ ...sample, projects: [{ ...sample.projects[0], files: poison }] }));
});

test('project link rows show only numeric counters in all languages', () => {
  const input = {
    ...sample,
    projects: sample.projects.map((p, i) => ({ ...p, sharing: {
      ...p.sharing, onlyHereLinks: {
        withinScanBytes: i ? '1024' : '0', alsoOutsideBytes: i ? '979' : '0',
        unknownBytes: i ? '45' : '0', note: poison,
      },
    } })),
  };
  for (const language of Object.keys(text)) {
    const html = auditHtml(input, { language });
    const panel = html.split('id="links-by-project"')[1].split('</section>')[0];
    assert.match(panel, /style="--p:50%">project-2[^]+979\sB[^]+45\sB[^]+project-1/);
    assert.doesNotMatch(html, /untrusted|test-private|undefined|NaN/);
  }
  for (const key of ['withinScanBytes', 'alsoOutsideBytes', 'unknownBytes']) {
    const field = input.projects[1].sharing.onlyHereLinks;
    const original = field[key];
    field[key] = poison;
    assert.throws(() => auditHtml(input));
    field[key] = original;
  }
  input.projects[1].sharing.withinProjectAllocatedBytes = poison;
  assert.throws(() => auditHtml(input));
});

test('links-only reports mark content as unknown and empty audits avoid invalid percentages', () => {
  const quick = auditHtml({ ...sample, sameVolumeDuplicateBytes: null });
  assert.match(quick, /File contents were not compared/);
  assert.match(quick, /Largest packages by unique file size/);
  assert.doesNotMatch(quick, /untrusted|<script|test-private/);
  assert.match(quick, /class="base" style="width:75%"/);
  assert.doesNotMatch(quick, /class="extra"|Largest duplicate groups|Extra copies by package|No extra copies/);
  const empty = auditHtml({
    projects: [{ root: poison, logicalBytes: '0', files: 0, matchedFolders: 0 }], matchedFolders: 0,
    logicalBytes: '0', uniqueFileBytes: '0', hardlinkReuseBytes: '0', sameVolumeDuplicateBytes: '0', topDuplicates: [],
  });
  assert.match(empty, /No file bytes/);
  assert.match(empty, /No extra copies found/);
  assert.match(empty, /Matching folders/);
  assert.doesNotMatch(empty, /NaN|Infinity|undefined|test-private/);
});

test('HTML handles counters beyond Number precision and localizes every string', () => {
  const value = '90071992547409931233';
  const large = auditHtml({ ...sample, logicalBytes: value, uniqueFileBytes: '3072', hardlinkReuseBytes: String(BigInt(value) - 3072n) });
  assert.ok(large.includes(value));
  assert.match(large, /&lt;0.1%/);
  assert.match(large, /&gt;99.9%/);
  assert.deepEqual(Object.keys(text).sort(), Object.keys(topics).sort());
  for (const [language, copy] of Object.entries(text)) {
    assert.deepEqual(Object.keys(copy).sort(), Object.keys(text.en).sort());
    const html = auditHtml(sample, { language, limit: 0n, uniqueLimit: 3072n });
    assert.ok(html.includes('<html lang="' + language + '">'));
    assert.ok(html.includes(copy.title) && html.includes(copy.over));
    assert.ok(html.includes(copy.within) && html.includes(copy.uniqueLimit));
    for (const key of ['scope', 'alsoOutside', 'withinScan', 'unknown', 'scopeDetail', 'largestPackages']) {
      assert(html.includes(copy[key]), language + ' ' + key);
    }
    for (const key of ['projectSharing', 'alsoInOtherProjects', 'onlyHere', 'selectionNote']) {
      assert(html.includes(copy[key]), language + ' ' + key);
    }
    assert(topics[language].audit.includes('--project-sharing'));
    assert(topics[language].audit.includes('--link-scope'));
    assert(topics[language].audit.includes('--expect-folder'));
    const match = { ...sample, matchedFolders: sample.projects.length,
      projects: sample.projects.map(p => ({ ...p, matchedFolders: 1 })) };
    const needed = auditHtml(match, { language, expectFolder: 'present' });
    const unexpected = auditHtml(match, { language, expectFolder: 'absent' });
    assert(needed.includes(copy.folderPresent) && needed.includes(copy.mismatches));
    assert(!needed.includes('class="status over"'));
    assert(unexpected.includes(copy.folderAbsent) && unexpected.includes('class="status over"'));
    assert.doesNotMatch(needed + unexpected, /test-private|undefined/);
    assert.throws(() => auditHtml(sample, { language, expectFolder: 'present' }), /folder/i);
    const store = { files: 2, logicalBytes: '2048', uniqueFileBytes: '2048',
      sharedFiles: 1, sharedBytes: '1024', combinedUniqueFileBytes: '4096', path: poison };
    const shared = {
      ...sample, store, largestPackages: [{ ...sample.largestPackages[0], storeSharedBytes: '1024' }],
      otherPackageStoreSharedBytes: '0', unattributedStoreSharedBytes: '0',
    };
    const combined = auditHtml(shared, { language, combinedLimit: 4096n });
    assert(combined.includes(copy.within) && combined.includes(copy.combinedLimit));
    assert(!html.includes(copy.combinedLimit));
    const separateCopies = { files: 1, bytes: '1024', path: poison, name: poison };
    const comparison = { ...shared, store: { ...store, separateCopies },
      sharedAcrossProjects: { ...shared.sharedAcrossProjects, storeSharedBytes: '1024', storeCopyBytes: '0' },
      projects: shared.projects.map((p, i) => ({ ...p, sharing: {
        ...p.sharing, onlyHereStoreSharedBytes: '0', onlyHereStoreCopyBytes: i ? '1024' : '0',
      } })),
      largestPackages: [{ ...shared.largestPackages[0], storeCopyBytes: '1024' }],
      otherPackageStoreCopyBytes: '0', unattributedStoreCopyBytes: '0',
    };
    const compared = auditHtml(comparison, { language });
    assert(compared.includes(copy.storeByProject));
    assert(!combined.includes(copy.storeByProject));
    assert.throws(() => auditHtml({ ...comparison, sharedAcrossProjects: {
      ...comparison.sharedAcrossProjects, storeSharedBytes: poison,
    } }));
    assert(compared.slice(compared.indexOf('id="largest-packages"')).includes(copy.storeCopies));
    assert(!combined.slice(combined.indexOf('id="largest-packages"')).includes(copy.storeCopies));
    assert.throws(() => auditHtml({ ...comparison, largestPackages: [
      { ...comparison.largestPackages[0], storeCopyBytes: poison },
    ] }));
    assert(compared.includes(copy.separateCopies) && compared.includes(copy.separateNote));
    assert(!combined.includes(copy.separateCopies));
    const over = auditHtml({ ...shared, store: { ...store, separateCopies } }, { language, storeCopyLimit: 1023n });
    assert(over.includes(copy.storeCopyLimit) && over.includes(copy.over));
    assert.throws(() => auditHtml(shared, { language, storeCopyLimit: 0n }), /store content comparison/);
    assert.doesNotMatch(compared, /test-private|undefined/);
    assert(topics[language].audit.includes('--compare-store'));
    assert.throws(() => auditHtml(sample, { language, combinedLimit: 0n }), /store measurement/);
    assert(combined.slice(combined.indexOf('id="largest-packages"')).includes(copy.shared));
    for (const key of ['store', 'storeFiles', 'shared', 'combined', 'storeWarning']) {
      assert(combined.includes(copy[key]), language + ' ' + key);
    }
    assert(!combined.includes(copy.warning));
    assert.doesNotMatch(combined, /undefined|NaN|test-private|<script/i);
    assert.throws(() => auditHtml({ ...shared, store: { ...store, sharedFiles: poison } }));
    assert.throws(() => auditHtml({ ...shared, otherPackageStoreSharedBytes: poison }));
    assert(topics[language].audit.includes('--include-store'));
    assert(topics[language].audit.includes('--max-combined-bytes'));
    assert.equal(html.match(/class="status over"/g).length, 1);
    assert.doesNotMatch(html, /undefined|NaN|test-private|<script/i);
  }
  assert.match(auditHtml(sample, { language: 'zh_Hant' }), /lang="zh-TW"/);
  assert.match(auditHtml(sample, { language: 'zh' }), /lang="zh-CN"/);
});

test('HTML forces redaction, respects -- and rejects conflicting output requests', () => {
  assert.equal(parseAuditArgs(['--html']).redact, true);
  assert.deepEqual(parseAuditArgs(['--html', '--', '--json']).paths, ['--json']);
  assert.equal(parseAuditArgs(['--', '--html']).html, false);
  assert.throws(() => parseAuditArgs(['--json', '--html']), /one output/);
  assert.throws(() => parseAuditArgs(['--html', '--json']), /one output/);
});

test('CLI generates a private HTML report without writes, even on budget overrun', async t => {
  const { path: root, cleanup } = createScratch('n27-html-');
  t.after(cleanup);
  const folder = join(root, 'node_modules', 'private-module');
  await mkdir(folder, { recursive: true });
  for (const path of ['private-one', 'private-two']) await writeFile(join(folder, path), 'xSECRET');
  await link(join(folder, 'private-one'), join(folder, 'private-link'));
  const files = await readdir(root, { recursive: true });
  const run = (...args) => spawnSync(process.execPath, [cli, 'audit', '--html', ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, N27_LANG: 'zh_CN' },
  });
  const result = run('--package', 'private-module', '--top', '5', '--max-duplicate-bytes', '6');
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stdout, /^<!doctype html>[^]+<\/html>\s*$/);
  assert.match(result.stdout, /匹配目录数<\/dt><dd>1/);
  assert.match(result.stdout, /21\sB/);
  assert.match(result.stdout, /已超出预算/);
  assert.match(result.stdout, /重复副本占用排行/);
  assert.match(result.stderr, /7 > 6/);
  assert.doesNotMatch(result.stdout + result.stderr, /private-|n27-html-|xSECRET/);
  const packages = run('--top-packages', '3', '--top', '5');
  assert.equal(packages.status, 0, packages.stderr);
  assert.match(packages.stdout, /按包统计的重复副本/);
  assert.match(packages.stdout, /重复副本占用排行/);
  assert.doesNotMatch(packages.stdout + packages.stderr, /private-|n27-html-|xSECRET/);
  const quick = run('--links-only');
  assert.equal(quick.status, 0, quick.stderr);
  assert.match(quick.stdout, /本次未比对文件内容/);
  assert.doesNotMatch(quick.stdout, /重复副本占用排行/);
  const tooBig = run('--links-only', '--max-unique-file-bytes', '13');
  assert.equal(tooBig.status, 2, tooBig.stderr);
  assert.match(tooBig.stdout, /已超出预算/);
  assert.match(tooBig.stdout, /按文件 ID 去重后的上限/);
  assert.match(tooBig.stdout, /本次未比对文件内容/);
  assert.doesNotMatch(tooBig.stdout + tooBig.stderr, /private-|n27-html-|xSECRET/);
  const fail = run('private-missing');
  assert.equal(fail.status, 1);
  assert.equal(fail.stdout, '');
  assert.match(fail.stderr, /Audit failed/);
  assert.doesNotMatch(fail.stderr, /private-|n27-html-/);
  assert.deepEqual(await readdir(root, { recursive: true }), files);
});

test('offline unit controls keep compact and exact values paired in every language', () => {
  for (const language of Object.keys(text)) {
    const html = auditHtml(sample, { language });
    assert.match(html, /#auto:checked~\* bdi\+span,#bytes:checked~\* bdi\{display:none\}/);
    assert.match(html, /<bdi>1 KiB<\/bdi><span>1024 B<\/span>/);
    const pairs = [...html.matchAll(/<bdi>[^<]+<\/bdi><span>[0-9]+ B<\/span>/g)];
    assert.equal(pairs.length, html.match(/<bdi>/g).length);
    assert.doesNotMatch(html, /class=""/);
    assert.match(html, /td>span\[aria-hidden=true\]\{display:none\}/);
    assert.match(html, /td>span\[aria-hidden=true\]\{display:inline/);
  }
});
