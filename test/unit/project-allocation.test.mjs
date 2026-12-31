import assert from 'node:assert/strict';
import { link, mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { audit, scan } from '@9527si/n27';
import { audit as measure } from '../../src/audit/index.mjs';
import { auditHtml } from '../../src/audit/html.mjs';
import { scanHtml } from '../../src/audit/scan-html.mjs';
import { text } from '../../src/audit/html-text.mjs';
import { printAudit } from '../../src/cli/audit.mjs';
import { parseScanArgs } from '../../src/cli/scan.mjs';
import { scanProjects } from '../../src/scan.mjs';
import { createScratch } from '../../src/scratch.mjs';

const options = { linksOnly: true, linkScope: true, projectSharing: true, allocation: true, redact: true };
const blocks = async file => (await stat(file, { bigint: true })).blocks * 512n;
const values = report => report.projects.map(p => p.sharing.withinProjectAllocatedBytes);

async function fixture(t) {
  const { path, cleanup } = createScratch('n27-local-allocation-');
  t.after(cleanup);
  const roots = ['private-web', 'private-api'].map(name => join(path, name));
  const [a, b] = roots.map(root => join(root, 'node_modules', 'private-pkg'));
  for (const dir of [a, b]) await mkdir(dir, { recursive: true });
  for (const root of roots) await writeFile(join(root, 'package.json'), '{"private":true}');
  return { path, roots, a, b };
}

test('project blocks count local names once and exclude shared, external and filtered links', async t => {
  const { path, roots, a, b } = await fixture(t);
  const local = join(a, 'local'), shared = join(a, 'shared'), other = join(b, 'copy');
  for (const file of [local, shared, other]) await writeFile(file, Buffer.alloc(8193, 1));
  await link(local, local + '-alias');
  const sibling = join(a, '..', 'another');
  await mkdir(sibling);
  await link(local, join(sibling, 'alias'));
  await link(shared, join(b, 'shared'));
  await link(shared, join(b, 'shared-again'));
  const store = join(path, 'private-store', 'v10');
  for (const dir of ['files', 'index']) await mkdir(join(store, dir), { recursive: true });
  const external = join(store, 'files', 'payload');
  await writeFile(external, Buffer.alloc(4097, 2));
  await link(external, join(a, 'external'));
  const expected = [String(await blocks(local)), String(await blocks(other))];
  for (const linksOnly of [true, false]) {
    const report = await audit(roots, { ...options, linksOnly, includeStore: store });
    assert.deepEqual(values(report), expected);
    assert.equal(report.projects[0].sharing.onlyHereLinks.withinScanBytes, '8193');
    assert.equal(report.projects[0].sharing.onlyHereLinks.alsoOutsideBytes, '4097');
    assert.equal(report.sharedAcrossProjects.bytes, '8193');
    assert.deepEqual(values(await audit(roots.toReversed(), { ...options, linksOnly })), expected.toReversed());
    assert.deepEqual(values(await audit(roots, { ...options, linksOnly, package: 'private-pkg' })), ['0', expected[1]]);
    const folder = await scan(path, { mode: linksOnly ? 'measure' : 'duplicates', allocation: true });
    assert.deepEqual(folder.projects.map(p => p.withinProjectAllocatedBytes).sort(), expected.toSorted());
  }
  for (const missing of ['linkScope', 'allocation', 'projectSharing']) {
    const report = await audit(roots, { ...options, [missing]: false });
    assert(!Object.hasOwn(report.projects[0].sharing ?? {}, 'withinProjectAllocatedBytes'));
  }
});

test('missing metadata affects its project, zero blocks stay zero and changing aliases stop the audit', async t => {
  const { roots, a, b } = await fixture(t);
  const file = join(a, 'file');
  await writeFile(file, 'tiny');
  await writeFile(join(b, 'other'), 'tiny');
  for (const fields of [{ blocks: undefined }, { blocks: -1n }, { ino: 0n }, { nlink: 0n }]) {
    const report = await measure(roots, { ...options, scanEntry(s, project) {
      if (s.isFile()) Object.assign(s, project ? { blocks: 0n } : fields);
      return true;
    } });
    assert.equal(report.allocation, null);
    assert.deepEqual(values(report), [null, '0']);
    assert.match(printAudit(report), /all links here: .*\(allocated: unavailable\)/);
    assert.match(auditHtml(report), /Allocated for files linked only here[^>]*>—<\/td>/);
  }
  await link(file, file + '-second');
  let count = 0;
  const changed = () => measure(roots, { ...options, scanEntry(s) {
    if (s.isFile()) s.blocks = BigInt(++count);
    return true;
  } });
  await assert.rejects(changed(), /allocation changed/);
  const huge = 2n ** 56n;
  const large = await measure(roots, { ...options, scanEntry(s) {
    if (s.isFile()) s.blocks = huge;
    return true;
  } });
  assert.deepEqual(values(large), [String(huge * 512n), String(huge * 512n)]);
});

test('folder and audit reports label local allocation in every language and omit unmeasured values', async t => {
  const { path, roots, a } = await fixture(t);
  await writeFile(join(a, 'local'), Buffer.alloc(8193, 3));
  const report = await audit(roots, options);
  const htmlScan = (...flags) => scanProjects(parseScanArgs([path, '--measure', '--html', ...flags]));
  const folder = await htmlScan('--allocation');
  assert.match(printAudit(report), /all links here: 8193 B .*\(allocated: \d+ B/);
  for (const [language, labels] of Object.entries(text)) {
    for (const html of [auditHtml(report, { language }), scanHtml(folder, language)]) {
      assert(html.includes('<th scope="col">' + labels.localAllocated + '</th>'), language);
      assert.doesNotMatch(html, /private-web|private-api|private-pkg|undefined|NaN/);
    }
  }
  assert(!auditHtml(await audit(roots, { ...options, allocation: false })).includes(text.en.localAllocated));
  assert(!scanHtml(await htmlScan(), 'en').includes(text.en.localAllocated));
});
