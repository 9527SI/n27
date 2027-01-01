import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { compactReport, render } from '../../site/render.mjs';
import { text } from '../../site/text.mjs';
import { checkDownloads } from '../../site/downloads.mjs';
import { auditHtml } from '../../src/audit/html.mjs';
import { checkBudgets } from '../../src/audit/budget.mjs';
import { parseScanArgs } from '../../src/cli/scan.mjs';
import { parseAuditArgs } from '../../src/cli/audit.mjs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const release = JSON.parse(read('site/release.json'));
const data = JSON.parse(read('site/benchmark.json'));
const files = render();
const root = 'https://9527si.github.io/n27/';
const npm = JSON.parse(read('site/npm.json'));
const npmUrl = 'https://www.npmjs.com/package/@9527si/n27/v/' + npm.version;
const command = 'npm install -g --ignore-scripts @9527si/n27@' + npm.version;
const marketplace = 'https://github.com/marketplace/actions/n27-dependency-disk-audit';
const agentScan = 'scan ./projects --summary --json --measure --largest-packages 5';
const agentProjects = 'audit --links-only --allocation --project-sharing --link-scope --redact --json ./web ./api';
const agentStore = 'audit --links-only --allocation --include-store ./store --redact --json ./web ./api';

test('the site ships only a fixed set of small static assets, without private paths or remote scripts', () => {
  const pages = ['index.html', 'copy.html', 'hardlink.html'];
  const expected = ['style.css', 'ui.js', 'mark.svg', 'sitemap.xml', ...pages, ...pages.map(p => 'zh-CN/' + p)];
  assert.deepEqual([...files.keys()].sort(), expected.sort());
  assert.deepEqual(files, render());
  assert.deepEqual(Object.keys(text.en).sort(), Object.keys(text.zh).sort());
  let size = 0;
  for (const [file, body] of files) {
    size += Buffer.byteLength(body);
    assert(!body.includes('{cmd}'), file);
    assert.doesNotMatch(body, /[a-z]:\\(?:Users|Projects)\\|\/(?:Users|home)\/|\.npmrc|private-project|undefined|NaN|\ufffd/iu);
    assert.doesNotMatch(body, /<iframe|<form|<script[^>]+src=["']https?:|\b(?:fetch|sendBeacon|XMLHttpRequest|WebSocket)\s*\(/i);
    if (!file.endsWith('.html')) continue;
    assert.match(body, /Content-Security-Policy/);
    if (!file.endsWith('index.html')) assert.doesNotMatch(body, /<script|href=|src=/);
    for (const [, attr, url] of body.matchAll(/\b(href|src)="([^"]+)"/g)) {
      const target = new URL(url, root + file);
      if (target.href === npmUrl) {
        assert.equal(attr, 'href');
        continue;
      }
      if (target.host === 'github.com') {
        assert.equal(attr, 'href');
        assert(target.href === marketplace || /^https:\/\/github\.com\/9527SI\/n27(?:[\/#]|$)/.test(target.href), url);
        continue;
      }
      assert(target.href.startsWith(root), target.href);
      const full = target.pathname.slice('/n27/'.length);
      const path = full.endsWith('/') || !full ? full + 'index.html' : full;
      assert(files.has(path), file + ' links to ' + path);
      if (target.hash) assert(files.get(path).includes('id="' + target.hash.slice(1) + '"'));
    }
  }
  assert(size < 150 * 1024);
});

test('both homepages refresh cached controls and styles when their content changes', () => {
  for (const name of ['ui.js', 'style.css']) {
    const digest = createHash('sha256').update(files.get(name)).digest('hex').slice(0, 12);
    const asset = name + '?v=' + digest + '"';
    assert(files.get('index.html').includes('"./' + asset));
    assert(files.get('zh-CN/index.html').includes('"../' + asset));
  }
});

test('the sitemap lists only canonical homepages with reciprocal language links', () => {
  const sitemap = files.get('sitemap.xml');
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
  const languages = { en: root, 'zh-CN': root + 'zh-CN/' };
  assert.deepEqual(urls, Object.values(languages));
  for (const [locale, url] of Object.entries(languages)) {
    const home = files.get(url.slice(root.length) + 'index.html');
    assert(home.includes('<html lang="' + locale + '">'));
    const title = home.match(/<title>([^<]+)<\/title>/)[1];
    assert.match(title, /N27.*node_modules/);
    assert(home.includes('<meta property="og:title" content="' + title + '">'));
    assert.match(home, /<meta name="description" content="[^"]*node_modules[^"]*">/);
    for (const [tag] of home.matchAll(/<meta\b[^>]+>/gi)) {
      if (/\b(robots|googlebot)\b/i.test(tag)) assert.doesNotMatch(tag, /\b(noindex|none)\b/i);
    }
    assert(home.includes('<link rel="canonical" href="' + url + '">'));
    const alternates = [...home.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)];
    assert.deepEqual(alternates.map(([, lang, href]) => [lang, href]),
      Object.entries({ ...languages, 'x-default': root }));
    const link = home.match(/<a href="([^"]*sitemap\.xml)">/)[1];
    assert.equal(new URL(link, url).href, root + 'sitemap.xml');
  }
});

test('each standalone sample identifies the comparison without changing the offline audit', () => {
  for (const [prefix, language, labels] of [
    ['', 'en', ['Example audit · Copies', 'Example audit · Hard links']],
    ['zh-CN/', 'zh-CN', ['审计示例 · 独立复制', '审计示例 · 硬链接']],
  ]) {
    for (const [index, mode] of ['copy', 'hardlink'].entries()) {
      const page = files.get(prefix + mode + '.html');
      const original = compactReport(auditHtml(data[mode], { language }));
      const heading = original.match(/<h1>([^<]+)<\/h1>/)[1];
      assert(page.includes('<title>' + labels[index] + ' · N27</title>'));
      assert(page.includes('<h1>' + labels[index] + '</h1>'));
      assert.equal(page.replaceAll(labels[index], heading), original);
    }
  }
});

test('only identical rows in the three-project example are folded, including hidden exact byte counts', () => {
  for (const [prefix, label] of [['', 'Per project (1–3)'], ['zh-CN/', '项目 1–3（每个）']]) {
    assert(files.get(prefix + 'copy.html').includes(label));
    assert(files.get(prefix + 'hardlink.html').includes(label));
  }
  const sample = structuredClone(data.copy);
  sample.projects[1].sharing.withinProjectAllocatedBytes = String(BigInt(sample.projects[0].sharing.withinProjectAllocatedBytes) + 1n);
  const rows = compactReport(auditHtml(sample, { language: 'en' })).split('id="links-by-project"')[1].split('</section>')[0];
  for (const n of [1, 2, 3]) assert(rows.includes('project-' + n));
  assert(rows.includes(sample.projects[1].sharing.withinProjectAllocatedBytes + ' B'));
});

test('the homepage trial is copyable without JavaScript and pins the verified npm version', () => {
  const trial = 'npm exec --ignore-scripts -- @9527si/n27@' + npm.version + ' demo';
  const guide = read('docs/quick-start.md');
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    const intro = page.split('class="intro"')[1].split('</section>')[0];
    const panel = intro.split('id="try"')[1].split('</small>')[0];
    assert(page.includes('href="#try"') && guide.includes(root + prefix + '#try'));
    assert.match(intro, /Node\.js 22\+/);
    assert.match(panel, /npm.*42.*[fF]ile ID|npm.*42.*文件 ID/);
    assert.equal(panel.match(/<code[^>]*>/g)?.length, 1);
    assert(panel.includes('<code id="npm-try">' + trial + '</code>'));
    assert.doesNotMatch(panel, /npm install|--apply|--yes|--global|\blatest\b|--share/);
    if (release.version === npm.version) {
      const doc = read(prefix ? 'docs/i18n/zh-CN.md' : 'README.md');
      for (const source of [doc, guide]) assert(source.replaceAll('\r\n', '\n').includes('\n' + trial + '\n'));
    }
  }
});

test('the introduction and agent setup lead directly to the pinned full CLI install', () => {
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    const intro = page.split('class="intro"')[1].split('</section>')[0];
    assert(intro.includes('href="#agents"'));
    for (const section of ['class="intro"', 'id="agents"']) {
      const block = page.split(section)[1].split('</section>')[0];
      assert.match(block, /href="#offline">[^<]*npm/);
    }
    const install = page.split('id="offline"')[1].split('</section>')[0];
    assert(install.includes(npmUrl) && install.includes('<code id="npm-install">' + command + '</code>'));
    assert(install.includes('n27 demo'));
  }
});

test('copying a skill preview from a guide never includes the write command', () => {
  for (const file of ['README.md', 'docs/i18n/zh-CN.md', 'docs/agents.md', 'docs/zh-CN/agents.md']) {
    const blocks = [...read(file).matchAll(/~~~sh\r?\n([\s\S]*?)\r?\n~~~/g)].map(m => m[1]);
    for (const agent of file.endsWith('agents.md') ? ['', ' --agent claude'] : ['']) {
      const preview = 'n27 skill install' + agent;
      assert(blocks.includes(preview), file);
      assert(blocks.includes(preview + ' --apply'), file);
      assert(!blocks.some(block => block.includes('\n') && block.split(/\r?\n/).includes(preview)), file);
    }
  }
});

test('the download on both homepages agrees with the published checksum table', () => {
  const guide = read('docs/releases.md');
  const name = 'n27-inspect-' + release.version + '.mjs';
  const url = 'https://github.com/9527SI/n27/releases/download/v' + release.version + '/' + name;
  assert(guide.split('\n').some(line => line.includes(url) && line.includes(release.inspect)));
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    assert(page.includes(url) && page.includes(release.inspect));
    assert(page.includes(npmUrl) && page.includes(command));
    for (const mode of ['copy', 'hardlink']) {
      const group = data[mode];
      assert(page.includes((Number(group.uniqueFileBytes) / 1048576).toFixed(2)));
      const report = files.get(prefix + mode + '.html');
      for (const field of ['logicalBytes', 'uniqueFileBytes', 'hardlinkReuseBytes', 'sameVolumeDuplicateBytes']) {
        assert(report.includes(group[field] + ' B'), mode + ':' + field);
      }
    }
  }
});

test('both homepages offer a read-only optimize preview with a separate full CLI download and undo guide', () => {
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    const block = page.split('id="optimize"')[1].split('</section>')[0];
    assert(block.includes('n27 optimize ./projects --preview'));
    assert(block.includes('n27 optimize ./projects --personal --consolidate --preview'));
    assert(block.includes('NTFS'));
    assert(block.includes('releases/tag/v' + release.version));
    assert(block.includes('docs/' + prefix + 'optimize.md'));
    const heading = prefix ? '已有 npm 项目的净节省' : 'Existing npm installs';
    const path = 'docs/' + prefix + 'performance.md';
    assert(block.includes(path + '#' + heading.toLowerCase().replaceAll(' ', '-')));
    assert(read(path).includes('## ' + heading));
    assert(block.includes('n27 demo --share'));
    assert(!block.includes('--apply'));
  }
});

test('all quick starts agree and the download workflow pins the latest complete checksum file', () => {
  const { version, bytes } = release;
  // Stable archives contain their own install instructions before npm can verify the tarball.
  const installVersion = version.includes('-alpha.') ? npm.version : version;
  const installUrl = 'https://www.npmjs.com/package/@9527si/n27/v/' + installVersion;
  const installCommand = 'npm install -g --ignore-scripts @9527si/n27@' + installVersion;
  const file = 'n27-inspect-' + version + '.mjs';
  const prefix = 'https://github.com/9527SI/n27/releases/download/v' + version + '/';
  const languages = ['de', 'es', 'fr', 'ja', 'ru', 'zh-CN', 'zh-TW'];
  for (const name of ['README.md', ...languages.map(lang => 'docs/i18n/' + lang + '.md')]) {
    const doc = read(name);
    assert(doc.includes(root + (name.includes('/zh-') ? 'zh-CN/' : '') + '#agents'), name);
    assert(doc.includes(prefix + file), name);
    assert(doc.includes(installUrl) && doc.includes(installCommand), name);
    assert(doc.includes('node ' + file + ' audit '), name);
    if (name === 'README.md' || name.endsWith('/zh-CN.md')) {
      assert(doc.includes((bytes / 1024).toFixed(1) + ' KiB'), name);
    }
    for (const [, url] of doc.matchAll(/\]\((https:\/\/github\.com\/9527SI\/n27\/releases\/download\/[^)]+)\)/g)) {
      assert(url.startsWith(prefix), name + ' has a different release URL');
    }
  }
  const guide = read('docs/releases.md');
  assert.match(npm.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
  assert(guide.includes(installUrl) && guide.includes(installCommand));
  assert(guide.includes('/v' + npm.version + '/n27-' + npm.version + '.tgz) |'));
  const workflow = read('.github/workflows/downloads.yml');
  const preparingTag = JSON.parse(read('package.json')).version === version &&
    read('CHANGELOG.md').split(/^## /m)[1].split(/\r?\n/)[0] === version;
  const published = checkDownloads(guide, release, { preparingTag });
  if (published.version === version) assert.equal(npm.version, installVersion);
  assert(workflow.includes("inputs.version || '" + published.version + "'"));
  assert(workflow.includes("inputs.checksum || '" + published.checksum + "'"));
});

test('a partial preview can be rehearsed but cannot be deployed or silently replace a verified digest', () => {
  const guide = read('docs/releases.md');
  const prior = checkDownloads(guide, release, { preparingTag: true });
  const version = '99.0.0-alpha.1';
  const base = 'https://github.com/9527SI/n27/releases/';
  const preview = { version, inspect: 'a'.repeat(64) };
  const partial = '### [' + version + '](' + base + 'tag/v' + version + ')\n\n' +
    '| [Inspect](' + base + 'download/v' + version + '/n27-inspect-' + version + '.mjs) | `' + preview.inspect + '` |\n\n' +
    guide.slice(guide.indexOf('### [' + prior.version + ']'));
  assert.deepEqual(checkDownloads(partial, preview, { preparingTag: true }), prior);
  assert.throws(() => checkDownloads(partial, preview));
  assert.throws(() => checkDownloads(partial.replace(prior.checksum, '0'.repeat(64)), preview, { preparingTag: true }));
  assert.throws(() => checkDownloads(partial.replace(preview.inspect, 'b'.repeat(64)), preview, { preparingTag: true }));
});

test('the version comparison keeps package reuse separate from project and store allocation', () => {
  let baseline;
  for (const [prefix, heading, intro] of [
    ['', 'Two TypeScript versions', 'README.md'],
    ['zh-CN/', '两个 TypeScript 版本', 'docs/i18n/zh-CN.md'],
  ]) {
    const page = files.get(prefix + 'index.html');
    const doc = 'docs/' + prefix + 'performance.md';
    const anchor = heading.toLowerCase().replaceAll(' ', '-');
    assert(page.includes('/blob/main/' + doc + '#' + anchor + '"'));
    assert(read(intro).includes('performance.md#' + anchor + ')'));
    const section = read(doc).split('## ' + heading)[1].split(/\r?\n## /)[0];
    assert(section.includes('npm run --silent bench:versions'));
    const check = parseAuditArgs(section.match(/^n27 audit (.+)$/m)[1].split(' '));
    assert.equal(check.package, 'typescript');
    assert(check.redact && check.projectSharing && check.linksOnly);
    const rows = [...section.replaceAll('**', '').matchAll(/\| ([\d,]+) \| ([\d,]+) \|/g)]
      .map(row => row.slice(1).map(n => BigInt(n.replaceAll(',', ''))));
    assert.equal(rows.length, 7);
    baseline ??= rows;
    assert.deepEqual(rows, baseline);
    const [logical, unique, , projects, store, overlap, combined] = rows;
    assert.equal(logical[0], logical[1]);
    assert.equal(unique[0] - unique[1], 7687169n);
    assert.equal(store[0], store[1]);
    for (const i of [0, 1]) assert.equal(combined[i], projects[i] + store[i] - overlap[i]);
    for (const pair of [projects, combined]) {
      assert(section.includes((Number(pair[0] - pair[1]) / 1048576).toFixed(2) + ' MiB'));
    }
  }
});

test('benchmark examples balance exactly and expose only numbered projects and group counts', () => {
  for (const group of [data.copy, data.hardlink]) {
    assert.equal(group.projects.length, data.projectsPerGroup);
    const { projectDuplicatesOnlyBytes, storeMatchesOnlyBytes, overlapBytes, totalBytes } = group.copyBreakdown;
    const overlap = BigInt(overlapBytes);
    assert.equal(BigInt(projectDuplicatesOnlyBytes) + overlap, BigInt(group.sameVolumeDuplicateBytes));
    assert.equal(BigInt(storeMatchesOnlyBytes) + overlap, BigInt(group.store.separateCopies.bytes));
    assert.equal(BigInt(totalBytes), BigInt(projectDuplicatesOnlyBytes) + BigInt(storeMatchesOnlyBytes) + overlap);
    assert.equal(overlap, BigInt(storeMatchesOnlyBytes) * BigInt(data.projectsPerGroup - 1));
    assert.equal(group.projects.reduce((s, p) => s + p.files, 0), group.files);
    assert.equal(group.projects.reduce((s, p) => s + BigInt(p.logicalBytes), 0n), BigInt(group.logicalBytes));
    assert.equal(BigInt(group.uniqueFileBytes) + BigInt(group.hardlinkReuseBytes), BigInt(group.logicalBytes));
    assert.deepEqual(Object.keys(group.sharedAcrossProjects).sort(), ['bytes', 'files', 'storeCopyBytes', 'storeSharedBytes']);
    let matched = BigInt(group.sharedAcrossProjects.storeCopyBytes);
    let linked = BigInt(group.sharedAcrossProjects.storeSharedBytes);
    let exclusive = 0n;
    for (const [i, project] of group.projects.entries()) {
      assert.equal(project.root, 'project-' + (i + 1));
      assert.deepEqual(Object.keys(project).sort(), ['files', 'logicalBytes', 'root', 'sharing']);
      const row = project.sharing;
      assert.deepEqual(Object.keys(row).sort(), [
        'onlyHereBytes', 'onlyHereLinks', 'onlyHereStoreCopyBytes', 'onlyHereStoreSharedBytes',
        'sharedBytes', 'uniqueFileBytes', 'withinProjectAllocatedBytes',
      ]);
      assert.deepEqual(row.onlyHereLinks, {
        withinScanBytes: row.onlyHereBytes, alsoOutsideBytes: '0', unknownBytes: '0',
      });
      assert.match(row.withinProjectAllocatedBytes, /^\d+$/);
      matched += BigInt(row.onlyHereStoreCopyBytes);
      linked += BigInt(row.onlyHereStoreSharedBytes);
      assert(BigInt(row.onlyHereStoreCopyBytes) + BigInt(row.onlyHereStoreSharedBytes) <= BigInt(row.onlyHereBytes));
      assert.equal(BigInt(row.sharedBytes) + BigInt(row.onlyHereBytes), BigInt(row.uniqueFileBytes));
      assert(BigInt(row.sharedBytes) <= BigInt(group.sharedAcrossProjects.bytes));
      exclusive += BigInt(row.onlyHereBytes);
    }
    assert.equal(exclusive + BigInt(group.sharedAcrossProjects.bytes), BigInt(group.uniqueFileBytes));
    assert.equal(matched, BigInt(group.store.separateCopies.bytes));
    assert.equal(linked, BigInt(group.store.sharedBytes));
    for (const entry of group.topDuplicates) {
      assert.deepEqual(Object.keys(entry).sort(), ['copies', 'duplicateBytes', 'fileBytes']);
      assert.equal(BigInt(entry.fileBytes) * BigInt(entry.copies - 1), BigInt(entry.duplicateBytes));
    }
    let extra = BigInt(group.otherPackageDuplicateBytes) + BigInt(group.unattributedDuplicateBytes);
    for (const entry of group.topPackages) {
      assert.deepEqual(Object.keys(entry).sort(), ['duplicateBytes', 'duplicateGroups', 'extraFiles']);
      extra += BigInt(entry.duplicateBytes);
    }
    assert.equal(extra, BigInt(group.sameVolumeDuplicateBytes));
    let unique = BigInt(group.otherPackageUniqueFileBytes) + BigInt(group.unattributedUniqueFileBytes);
    let shared = BigInt(group.otherPackageStoreSharedBytes) + BigInt(group.unattributedStoreSharedBytes);
    let separate = BigInt(group.otherPackageStoreCopyBytes) + BigInt(group.unattributedStoreCopyBytes);
    for (const row of group.largestPackages) {
      assert.deepEqual(Object.keys(row).sort(), ['files', 'storeCopyBytes', 'storeSharedBytes', 'uniqueFileBytes']);
      assert(BigInt(row.storeSharedBytes) + BigInt(row.storeCopyBytes) <= BigInt(row.uniqueFileBytes));
      separate += BigInt(row.storeCopyBytes);
      unique += BigInt(row.uniqueFileBytes);
      shared += BigInt(row.storeSharedBytes);
    }
    assert.equal(unique, BigInt(group.uniqueFileBytes));
    assert.equal(shared, BigInt(group.store.sharedBytes));
    assert.equal(separate, BigInt(group.store.separateCopies.bytes));
    assert.equal(group.largestPackages[0].uniqueFileBytes, group.typescript.uniqueFileBytes);
  }
  assert.equal(BigInt(data.copy.uniqueFileBytes) - BigInt(data.hardlink.uniqueFileBytes), BigInt(data.uniqueFileDifferenceBytes));
});

test('the store comparison counts each shared ID once across the table, reports and guides', () => {
  const { copy, hardlink } = data;
  const bytes = n => BigInt(n).toLocaleString('en-US');
  const delta = BigInt(copy.store.combinedUniqueFileBytes) - BigInt(hardlink.store.combinedUniqueFileBytes);
  assert.equal(String(delta), data.combinedDifferenceBytes);
  assert.equal(copy.store.uniqueFileBytes, hardlink.store.uniqueFileBytes);
  assert.equal(copy.store.sharedBytes, '0');
  assert.equal(delta, BigInt(data.uniqueFileDifferenceBytes) + BigInt(hardlink.store.sharedBytes));
  for (const group of [copy, hardlink]) {
    const s = group.store;
    assert.deepEqual(Object.keys(s).sort(), [
      'allocation', 'combinedUniqueFileBytes', 'files', 'logicalBytes', 'separateCopies', 'sharedBytes', 'sharedFiles', 'uniqueFileBytes',
    ]);
    assert.deepEqual(Object.keys(s.separateCopies).sort(), ['bytes', 'files']);
    assert(s.separateCopies.files + s.sharedFiles <= group.files);
    assert(BigInt(s.separateCopies.bytes) + BigInt(s.sharedBytes) <= BigInt(group.uniqueFileBytes));
    assert(s.sharedFiles <= s.files && s.sharedFiles <= group.files);
    assert(BigInt(s.sharedBytes) <= BigInt(s.uniqueFileBytes));
    assert.equal(BigInt(group.uniqueFileBytes) + BigInt(s.uniqueFileBytes) - BigInt(s.sharedBytes),
      BigInt(s.combinedUniqueFileBytes));
  }
  for (const [prefix, doc] of [['', 'docs/performance.md'], ['zh-CN/', 'docs/zh-CN/performance.md']]) {
    const page = files.get(prefix + 'index.html');
    const guide = read(doc);
    assert(page.includes('rel="canonical" href="' + root + prefix + '"'));
    assert(page.includes('property="og:url" content="' + root + prefix + '"'));
    assert.equal(page.match(/type="radio" name="range"/g)?.length, 2);
    assert(!/\{(?:paths|files|bytes)\}/.test(page));
    assert(page.includes((Number(delta) / 1048576).toFixed(2) + ' MiB'));
    assert(guide.includes(bytes(delta)));
    for (const mode of ['copy', 'hardlink']) {
      const report = files.get(prefix + mode + '.html');
      const overlap = report.split('id="copy-breakdown"')[1].split('</section>')[0];
      for (const value of Object.values(data[mode].copyBreakdown)) assert(overlap.includes(value + ' B'));
      assert(report.includes('id="project-sharing"'));
      const sharing = report.split('id="project-sharing"')[1].split('</section>')[0];
      assert(sharing.includes(data[mode].sharedAcrossProjects.bytes + ' B'));
      const storeRows = report.split('id="store-by-project"')[1].split('</section>')[0];
      assert(storeRows.includes(data[mode].sharedAcrossProjects.storeCopyBytes + ' B'));
      assert(storeRows.includes(data[mode].sharedAcrossProjects.storeSharedBytes + ' B'));
      for (const { sharing: row } of data[mode].projects) {
        for (const n of [row.onlyHereBytes, row.uniqueFileBytes, row.sharedBytes]) assert(sharing.includes(n + ' B'));
        for (const n of [row.onlyHereBytes, row.onlyHereStoreCopyBytes, row.onlyHereStoreSharedBytes]) {
          assert(storeRows.includes(n + ' B'));
        }
      }
      assert(report.includes('id="store-summary"'));
      const copies = data[mode].store.separateCopies;
      const compiler = data[mode].largestPackages[0].storeCopyBytes;
      assert.equal(compiler, mode === 'copy' ? data[mode].typescript.uniqueFileBytes : '0');
      assert(page.includes('>' + bytes(compiler) + '</td>'));
      assert(report.includes(copies.bytes + ' B'));
      assert(page.includes('>' + bytes(copies.bytes) + '</td>'));
      assert(guide.includes(bytes(copies.bytes)));
      assert(report.includes('id="largest-packages"'));
      const sizes = report.split('id="largest-packages"')[1].split('</section>')[0];
      for (const row of data[mode].largestPackages) {
        assert(sizes.includes(row.uniqueFileBytes + ' B'));
        assert(sizes.includes(row.storeSharedBytes + ' B'));
        assert(sizes.includes(row.storeCopyBytes + ' B'));
      }
      for (const key of ['uniqueFileBytes', 'sharedBytes', 'combinedUniqueFileBytes']) {
        const n = data[mode].store[key];
        assert(report.includes(n + ' B'));
        assert(page.includes('>' + bytes(n) + '</td>'));
        assert(guide.includes(bytes(n)));
      }
    }
  }
});

test('NTFS bars, exact bytes and offline reports agree for both measurement scopes', () => {
  const groups = [data.copy, data.hardlink];
  const mib = n => (Number(n) / 1048576).toFixed(2) + ' MiB';
  const bytes = n => BigInt(n).toLocaleString('en-US');
  assert.equal(data.platform, 'win32');
  assert.equal(data.arch, 'x64');
  assert.match(data.lockfileSha256, /^[a-f0-9]{64}$/);
  for (const { allocation: p, store } of groups) {
    const s = store.allocation;
    assert.deepEqual(Object.keys(s).sort(), ['bytes', 'combinedBytes', 'sharedBytes', 'uniqueFiles']);
    assert.equal(p.bytes, p.projectsBytes);
    assert.equal(s.bytes, p.storeBytes);
    assert.equal(s.sharedBytes, p.sharedBytes);
    assert.equal(s.combinedBytes, p.combinedBytes);
    assert.equal(BigInt(s.combinedBytes), BigInt(p.bytes) + BigInt(s.bytes) - BigInt(s.sharedBytes));
  }
  for (const [prefix, t] of [['', text.en], ['zh-CN/', text.zh]]) {
    const guide = read('docs/' + prefix + 'performance.md');
    const intro = read(prefix ? 'docs/i18n/zh-CN.md' : 'README.md');
    const page = files.get(prefix + 'index.html');
    assert(guide.includes(data.lockfileSha256));
    assert(guide.includes('N27 ' + data.n27));
    assert(guide.includes('bench:sharing -- --detail --include-store --compare-store --allocation'));
    assert(!page.includes('{delta}'));
    for (const mode of ['copy', 'hardlink']) {
      const group = data[mode];
      const local = group.projects.map(p => p.sharing.withinProjectAllocatedBytes);
      assert.equal(local.length, data.projectsPerGroup);
      assert.equal(new Set(local).size, 1);
      assert(page.includes(t.localAllocated) && page.includes('>' + bytes(local[0]) + '</td>'));
      assert(guide.includes(bytes(local[0])));
      const links = files.get(prefix + mode + '.html').split('id="links-by-project"')[1].split('</section>')[0];
      assert(links.includes('>' + local[0] + ' B<'));
      const summary = files.get(prefix + mode + '.html').split('id="store-summary"')[1].split('</section>')[0];
      const a = group.store.allocation;
      assert(guide.includes(root + prefix + mode + '.html#store-summary'));
      assert(intro.includes(mib(a.combinedBytes)));
      assert(intro.includes(mib(group.store.combinedUniqueFileBytes)));
      for (const size of [group.allocation.bytes, a.bytes, a.sharedBytes, a.combinedBytes]) {
        assert(summary.includes('>' + size + ' B<'));
        assert(guide.includes(bytes(size)));
      }
    }
    for (const combined of [false, true]) {
      const scope = combined ? 'inc-store' : 'projects-only';
      const panel = page.split('class="' + scope + '"')[1].split('</table>')[0];
      const [a, b] = groups.map(g => BigInt(combined ? g.store.allocation.combinedBytes : g.allocation.bytes));
      assert.deepEqual([...panel.matchAll(/<strong>([\d.]+ MiB)<\/strong>/g)].map(m => m[1]), [a, b, a - b].map(mib));
      assert.deepEqual([...panel.matchAll(/<rect width="(\d+)"/g)].map(m => Number(m[1])),
        [1000, Math.round(Number(b) / Number(a) * 1000)]);
      assert(panel.includes(t.allocated + '</th><td>' + bytes(a) + '</td><td>' + bytes(b) + '</td>'));
      assert(panel.includes(mib(combined ? data.combinedDifferenceBytes : data.uniqueFileDifferenceBytes)));
      if (combined) {
        assert.equal(String(a - b), data.combinedAllocationDifferenceBytes);
        const overhead = b - BigInt(data.hardlink.allocation.bytes);
        assert(panel.includes(bytes(overhead)));
        assert(intro.includes(Number(overhead) / 1024 + ' KiB'));
      }
    }
  }
});

test('both sites offer a Marketplace step pinned to the commit exercised in CI', () => {
  const rule = files.get('style.css').match(/(?:^|})\s*#step\{([^}]+)\}/);
  assert.match(rule?.[1] ?? '', /white-space:\s*pre-wrap\b/);
  const ci = read('.github/workflows/ci.yml');
  const [pin] = ci.match(/uses: 9527SI\/n27-action@[a-f0-9]{40}\b/);
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    assert(page.includes('href="' + marketplace + '"'));
    assert(page.includes('id="copy-step"'));
    assert(page.includes('<code id="step">- name: Measure node_modules\n  ' + pin + ' # v1.1.0</code>'));
  }
});

function inspectOptions(page) {
  const menu = page.split('class="options"')[1].split('</div>')[0];
  return new Map([...menu.matchAll(/<button [^>]+>/g)].map(([tag]) => [tag.match(/\bid="([a-z]+)"/)[1], tag]));
}

test('every suggested command is read-only and initially hides local names', () => {
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    const suggestions = [...page.matchAll(/<code id="cmd-[a-z]+"[^>]*>([^<]+)<\/code>/g)];
    assert.equal(suggestions.length, 16);
    const options = inspectOptions(page);
    assert.equal(options.size, suggestions.length);
    const labels = [...options.keys()].map(id => (prefix ? text.zh : text.en)[id]);
    assert.equal(new Set(labels).size, options.size, 'Each command has a distinct name');
    for (const id of options.keys()) {
      assert(page.includes('id="cmd-' + id + '"'));
      assert(page.includes('id="hint-' + id + '"'));
    }
    assert(page.includes('id="cmd-installed" hidden>node n27-inspect-' + release.version + '.mjs doctor --installed --redact ../web ../api</code>'));
    assert(page.includes('backups --compare --redact ../web'));
    assert(page.includes('<code>n27 demo</code>'));
    assert(page.includes('<code>n27 runtime ../runtime --report-size</code>'));
    assert(page.includes('audit --links-only --project-sharing --link-scope --redact'));
    assert(page.includes('audit --links-only --largest-packages 5 --redact'));
    assert(options.has('sizes'));
    assert(page.includes('id="hint-sizes"'));
    assert(page.includes('audit --links-only --include-store ../store --redact'));
    const toggle = prefix ? '离线 HTML' : 'Offline HTML';
    assert(page.includes('disabled>' + toggle + '</label>'));
    assert(page.includes('docs/audit.md#offline-html-report'));
    assert(page.includes('docs/audit.md#exclude-project-folders'));
    assert(page.includes('id="exclude" type="checkbox" autocomplete="off" disabled'));
    assert(page.includes('id="html" type="checkbox" autocomplete="off" disabled'));
    assert(page.includes('scan ../projects --duplicates --lookup-store ../store --progress --top-store-copies 5'));
    for (const [element, command] of suggestions) {
      const parts = command.split(' ');
      assert.equal(parts[0], 'node');
      assert.equal(parts[1], 'n27-inspect-' + release.version + '.mjs');
      const id = element.match(/id="cmd-([a-z]+)"/)[1];
      const supportsHtml = options.get(id).includes(' data-html');
      assert.equal(supportsHtml, ['audit', 'scan'].includes(parts[2]) && !parts.includes('--json'));
      if (supportsHtml) {
        const parse = parts[2] === 'scan' ? parseScanArgs : parseAuditArgs;
        const report = parse([...parts.slice(3), '--html']);
        assert(report.html && !report.json && !report.packageNames);
        if (parts[2] === 'audit') assert(report.redact);
        else assert(!report.paths);
      }
      assert.equal(element.includes('data-local='), parts[2] === 'scan');
      if (parts[2] === 'scan') {
        const args = parts.slice(3);
        const parsed = parseScanArgs(args);
        const excluded = parseScanArgs([...args, '--exclude', 'archive']);
        assert.deepEqual(excluded, { ...parsed, exclude: [['archive']] });
        if (supportsHtml) assert(parseScanArgs([...args, '--html', '--exclude', 'archive']).html);
        assert.equal(args[0], '../projects');
        assert(!parsed.volume && !parsed.paths && parsed.progress);
        assert(parsed.duplicates || parsed.measure);
        assert(!parsed.packageNames);
        if (id === 'storecopies') assert(parsed.lookupStore && parsed.duplicates && parsed.topStoreCopies === 5);
        const flags = element.match(/data-local="([^"]+)"/)[1].split(' ');
        const local = parseScanArgs([...args, ...flags]);
        assert.equal(Boolean(local.paths), !parsed.summary);
        assert.equal(Boolean(local.packageNames), Boolean(parsed.largestPackages || parsed.topPackages));
        if (parsed.summary) assert(parsed.json && parsed.largestPackages === 5);
        continue;
      }
      assert(['audit', 'doctor', 'backups'].includes(parts[2]));
      assert.equal(parts.filter(v => v === '--redact').length, 1);
      if (parts[2] === 'backups') {
        assert.deepEqual(parts.slice(3), ['--compare', '--redact', '../web']);
        continue;
      }
      if (parts.includes('--expect-folder')) {
        const check = parseAuditArgs(parts.slice(3));
        assert.deepEqual(check.paths, ['../runtime']);
        assert(check.linksOnly && check.redact);
        assert.equal(check.package, 'typescript');
        assert.equal(check.expectFolder, 'absent');
        continue;
      }
      assert.deepEqual(parts.slice(-2), ['../web', '../api']);
      if (parts[2] === 'audit') {
        const parsed = parseAuditArgs(parts.slice(3));
        assert.deepEqual(parsed.paths, ['../web', '../api']);
        assert(parsed.redact);
        if (parsed.lookupStore) {
          assert.equal(parsed.lookupStore, '../store');
          assert.equal(parsed.package, 'typescript');
          assert(parsed.projectSharing && !parsed.linksOnly);
        }
        if (parsed.includeStore) {
          assert.equal(parsed.includeStore, '../store');
          assert.equal(parsed.linksOnly, !parsed.compareStore);
          if (parsed.compareStore) assert(parsed.progress);
        }
      }
    }
    assert(page.includes('scan ../projects --measure --progress --top 10 --largest-packages 5'));
    assert(page.includes('scan ../projects --measure --progress --summary --largest-packages 5 --json'));
    assert(page.includes('docs/inspect.md#use-the-single-file-as-a-library'));
    assert(page.includes('--report-reuse'));
    assert(page.includes('scan ../projects --duplicates --progress --top-copies 10 --top-packages 5'));
    assert(page.includes('scan ../projects --measure --package typescript --progress'));
    assert(page.includes('audit --lookup-store ../store --package typescript'));
    assert(page.includes('audit --top-packages 5 --redact'));
    assert(page.includes('id="redact" type="checkbox" autocomplete="off" checked disabled'));
  }
});

test('the allocation option works on measured projects without changing paths, budgets or privacy', () => {
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    const heading = prefix ? '项目文件分配量' : 'Project file allocation';
    const doc = prefix ? 'docs/zh-CN/performance.md' : 'docs/audit.md';
    assert(page.includes(doc + '#' + heading.toLowerCase().replaceAll(' ', '-')));
    assert(read(doc).includes('## ' + heading));
    const combined = prefix ? '合计项目和仓库的分配量' : 'Project and store allocation';
    assert(page.includes(doc + '#' + combined.toLowerCase().replaceAll(' ', '-')));
    assert(read(doc).includes('## ' + combined));
    assert.match(page, /id="allocation" type="checkbox" autocomplete="off" aria-describedby="block-note" disabled>/);
    const enabled = [...inspectOptions(page)].filter(([, tag]) => tag.includes(' data-blocks')).map(([id]) => id);
    assert(enabled.includes('summary') && enabled.includes('quick'));
    for (const [, id, command] of page.matchAll(/<code id="cmd-([a-z]+)"[^>]*>([^<]+)<\/code>/g)) {
      const [kind, ...args] = command.split(' ').slice(2);
      assert.equal(enabled.includes(id), ['audit', 'scan'].includes(kind), id);
      if (!enabled.includes(id)) continue;
      assert(!args.includes('--allocation'));
      const parse = kind === 'scan' ? parseScanArgs : parseAuditArgs;
      const variants = [[], ...(args.includes('--json') ? [] : [['--html']])];
      for (const flags of variants) {
        if (kind === 'scan') flags.push('--exclude', 'archive');
        if (args.includes('--duplicates') || (kind === 'audit' && !args.includes('--links-only'))) {
          flags.push('--max-read-bytes', '67108864');
        }
        assert.deepEqual(parse([...args, ...flags, '--allocation']), { ...parse([...args, ...flags]), allocation: true });
      }
    }
  }
});

test('the optional read limit works only on examples that hash files, including redacted HTML', () => {
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    const input = page.match(/<input id="limit-reads" type="checkbox" autocomplete="off" value="([^"]+)" disabled>([^<]+)<\/label>/);
    assert(input);
    assert.equal(input[1], '--max-read-bytes 67108864');
    assert.equal(input[2], (prefix ? text.zh : text.en).limitReads + ' 64 MiB');
    assert(page.includes('hidden id="read-note" href="https://github.com/9527SI/n27/blob/main/docs/audit.md#limit-content-reads"'));
    const capped = [...inspectOptions(page)].filter(([, tag]) => tag.includes(' data-hash')).map(([id]) => id);
    assert.deepEqual(capped.sort(), ['duplicates', 'lookup', 'matches', 'scan', 'storecopies']);
    for (const id of capped) {
      const example = page.split('<code id="cmd-' + id + '"')[1].split('</code>')[0].split('>')[1];
      const [kind, ...args] = example.split(' ').slice(2);
      const scan = kind === 'scan';
      const parse = scan ? parseScanArgs : parseAuditArgs;
      const variants = [[], ['--html']];
      if (scan) variants.push(['--exclude', 'archive'], ['--html', '--exclude', 'archive']);
      for (const flags of variants) {
        const original = parse([...args, ...flags]);
        assert.equal(original.maxReadBytes, undefined);
        assert(scan ? original.duplicates && !original.paths : original.redact && !original.linksOnly);
        const limited = parse([...args, ...flags, ...input[1].split(' ')]);
        assert.deepEqual(limited, { ...original, maxReadBytes: 64n * 1024n * 1024n });
      }
    }
  }
});

test('the combined budget starts between the two measured totals and covers both extremes', () => {
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    const command = page.match(/<code id="cmd-budget" hidden>([^<]+)<\/code>/)[1];
    const args = parseAuditArgs(command.split(' ').slice(3));
    assert(args.linksOnly && args.redact);
    assert.equal(args.includeStore, '../store');
    const slider = page.match(/<input id="limit-mib" [^>]*min="(\d+)" max="(\d+)" value="(\d+)"/);
    const [min, max, initial] = slider.slice(1).map(n => BigInt(n) * 1048576n);
    assert.equal(initial, args.combinedLimit);
    const combined = page.split('data-budget="budget"')[1].split('data-budget="matches"')[0];
    assert.deepEqual([...combined.matchAll(/data-bytes="(\d+)"/g)].map(m => m[1]),
      [data.copy, data.hardlink].map(group => group.store.combinedUniqueFileBytes));
    for (const [combinedLimit, expected] of [[min, [true, true]], [initial, [true, false]], [max, [false, false]]]) {
      assert.deepEqual([data.copy, data.hardlink].map(group => checkBudgets(group, { combinedLimit }).over), expected);
    }
    const ids = [...page.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
    assert.equal(ids.length, new Set(ids).size);
  }
});

test('the copy limit uses verified content matches independently of total size', () => {
  assert.equal(data.hardlink.store.separateCopies.bytes, '0');
  assert(BigInt(data.copy.store.separateCopies.bytes) > 0n);
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    const command = page.match(/<code id="cmd-matches" hidden>([^<]+)<\/code>/)[1];
    const args = parseAuditArgs(command.split(' ').slice(3));
    assert(args.compareStore && args.progress && args.redact && !args.linksOnly);
    assert.equal(args.includeStore, '../store');
    assert(args.projectSharing);
    assert.equal(args.largestPackages, 5);
    assert.equal(args.storeCopyLimit, 0n);
    assert.equal(args.combinedLimit, undefined);
    const limit = page.split('data-budget="matches"')[1].split('<div class="terminal">')[0];
    assert.match(limit, /id="copy-limit-mib".*min="0" max="128" value="0"/);
    const groups = [data.copy, data.hardlink];
    assert.deepEqual([...limit.matchAll(/data-bytes="(\d+)"/g)].map(m => m[1]),
      groups.map(group => group.store.separateCopies.bytes));
    for (const [value, expected] of [[0, [true, false]], [128, [false, false]]]) {
      const storeCopyLimit = BigInt(value) * 1048576n;
      assert.deepEqual(groups.map(group => checkBudgets(group, { storeCopyLimit }).over), expected);
    }
  }
});

test('the first skill prompt uses only the offline demo and matches both launcher guides', () => {
  for (const prefix of ['', 'zh-CN/']) {
    const t = prefix ? text.zh : text.en;
    const panel = files.get(prefix + 'index.html').split('id="agents"')[1].split('</section>')[0];
    const prompts = [...panel.matchAll(/<blockquote>([^<]+)<\/blockquote>/g)].map(match => match[1]);
    assert.deepEqual(prompts, [t.demoPrompt, t.prompt, t.agentScope + ' ' + agentScan,
      t.projectScope + ' ' + agentProjects, t.storeScope + ' ' + agentStore]);
    assert.match(t.demoPrompt, /demo --json.*runtimeResult.*uniqueFileDifferenceBytes.*null/);
    assert.doesNotMatch(t.demoPrompt, /--apply|--report-reuse|\.\/projects|--share/);
    assert.match(t.demoResult, /42.*ID.*null/);
    assert(panel.includes('<p class="fine">' + t.demoResult + '</p>'));
    const guide = read('docs/' + prefix + 'agents.md');
    const blocks = [...guide.matchAll(/~~~sh\r?\n([\s\S]*?)\r?\n~~~/g)].map(m => m[1]);
    for (const [activation, dir] of [['$n27', '.agents'], ['/n27', '.claude']]) {
      assert(guide.replaceAll('`', '').includes('> ' + activation + ' ' + t.demoPrompt));
      assert(blocks.includes('node "$HOME/' + dir + '/skills/n27/scripts/n27.mjs" demo --json'));
    }
  }
});

test('agent folder prompts start with metadata and only offer bounded content reads', () => {
  for (const prefix of ['', 'zh-CN/']) {
    const t = prefix ? text.zh : text.en;
    const panel = files.get(prefix + 'index.html').split('id="agent-scan"')[1].split('</details>')[0];
    assert(panel.includes('<blockquote>' + t.agentScope + ' ' + agentScan + '</blockquote>'));
    assert(panel.includes('id="agent-skip" autocomplete="off" disabled>'));
    const hash = panel.match(/id="agent-hash" autocomplete="off" value="([^"]+)" disabled>([^<]+)/);
    assert.equal(hash[2], t.agentCompare + ' 64 MiB');
    const compare = agentScan.replace('--measure --largest-packages 5', hash[1]);
    const guide = read('docs/' + prefix + 'agents.md');
    for (const scan of [agentScan, compare]) {
      const args = scan.split(' ').slice(1);
      const parsed = parseScanArgs(args);
      assert.equal(args[0], './projects');
      assert(parsed.summary && parsed.json && !parsed.paths && !parsed.packageNames && !parsed.volume);
      assert(!parsed.lookupStore && !parsed.exclude);
      if (scan === agentScan) {
        assert(parsed.measure && !parsed.duplicates);
        assert.equal(parsed.largestPackages, 5);
      } else {
        assert(parsed.duplicates && !parsed.measure);
        assert.equal(parsed.topPackages, 5);
        assert.equal(parsed.maxReadBytes, 67108864n);
      }
      assert.deepEqual(parseScanArgs([...args, '--exclude', 'archive']), { ...parsed, exclude: [['archive']] });
      assert(guide.includes('n27 ' + scan + ' --exclude archive'));
    }
  }
});

test('the two-project prompt compares link scope and allocated blocks without inspecting a store', () => {
  const args = parseAuditArgs(agentProjects.split(' ').slice(1));
  assert.deepEqual(args.paths, ['./web', './api']);
  assert(args.linksOnly && args.allocation && args.projectSharing && args.linkScope && args.redact && args.json);
  assert(!args.includeStore && !args.lookupStore && !args.compareStore && !args.children && !args.package);
  assert(read('scripts/check-registry.mjs').includes("'" + agentProjects + "'"));
  for (const prefix of ['', 'zh-CN/']) {
    const t = prefix ? text.zh : text.en;
    const panel = files.get(prefix + 'index.html').split('id="agent-projects"')[1].split('</details>')[0];
    assert(panel.includes('<p class="fine">' + t.projectPaths + '</p>'));
    assert.match(t.projectPaths, /0\.3\.0.*\.\/web.*\.\/api/);
    assert.match(t.projectScope, /sharing\.onlyHereLinks\.withinScanBytes.*sharing\.withinProjectAllocatedBytes/);
    assert(panel.includes('<blockquote>' + t.projectScope + ' ' + agentProjects + '</blockquote>'));
    const guide = read('docs/' + prefix + 'agents.md');
    assert(guide.includes('n27 ' + agentProjects));
    for (const doc of [guide, read(prefix ? 'docs/i18n/zh-CN.md' : 'README.md')]) {
      assert(doc.includes(root + prefix + '#agent-projects'));
    }
  }
});

test('the store prompt uses the redacted metadata audit tested with both published launchers', () => {
  const args = parseAuditArgs(agentStore.split(' ').slice(1));
  assert.deepEqual(args.paths, ['./web', './api']);
  assert.equal(args.includeStore, './store');
  assert(args.linksOnly && args.allocation && args.redact && args.json);
  assert(!args.compareStore && !args.children && !args.package);
  assert(read('scripts/check-registry.mjs').includes("'" + agentStore + "'"));
  for (const prefix of ['', 'zh-CN/']) {
    const t = prefix ? text.zh : text.en;
    const panel = files.get(prefix + 'index.html').split('id="agent-store"')[1].split('</details>')[0];
    assert(panel.includes('<p class="fine">' + t.storePaths + '</p>'));
    assert.match(t.storePaths, /0\.2\.0.*pnpm 10/);
    assert.match(t.storeScope, /store\.allocation.*combinedBytes.*bytes.*sharedBytes/);
    assert(panel.includes('<blockquote>' + t.storeScope + ' ' + agentStore + '</blockquote>'));
    const guide = read('docs/' + prefix + 'agents.md');
    assert(guide.includes(root + prefix + '#agent-store'));
    assert(guide.includes('n27 ' + agentStore));
  }
});

test('both agent setup guides separate the preview and explicit installation from Inspect', () => {
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    const inspector = page.split('id="inspect"')[1].split('</section>')[0];
    assert(!inspector.includes('skill install'));
    const panel = page.split('id="agents"')[1].split('</section>')[0];
    assert(panel.includes('/blob/main/docs/' + prefix + 'agents.md'));
    const t = prefix ? text.zh : text.en;
    assert(panel.includes('data-copy="' + t.copyShort + '"'));
    assert(panel.includes('<blockquote>' + t.prompt + '</blockquote>'));
    assert(read('docs/' + prefix + 'agents.md').includes(root + prefix + '#agents'));
    const [preview, apply, status, update] = panel.split('<details>');
    assert(!preview.includes('--apply'));
    for (const variant of ['', ' --agent claude']) {
      assert(preview.includes('>n27 skill install' + variant + '</span>'));
      assert(apply.includes('>n27 skill install' + variant + ' --apply</span>'));
      assert(status.includes('>n27 skill status' + variant + '</span>'));
      assert(update.includes('>n27 skill update' + variant + '</span>'));
      assert(!update.includes('--apply'));
      assert(!status.includes('--apply'));
    }
  }
});
