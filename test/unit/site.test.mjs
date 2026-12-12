import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { render } from '../../site/render.mjs';
import { text } from '../../site/text.mjs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
const release = JSON.parse(read('site/release.json'));
const data = JSON.parse(read('site/benchmark.json'));
const files = render();
const root = 'https://9527si.github.io/n27/';

test('the site ships only a fixed set of small static assets, without private paths or remote scripts', () => {
  const pages = ['index.html', 'copy.html', 'hardlink.html'];
  const expected = ['style.css', 'ui.js', 'mark.svg', ...pages, ...pages.map(p => 'zh-CN/' + p)];
  assert.deepEqual([...files.keys()].sort(), expected.sort());
  assert.deepEqual(files, render());
  assert.deepEqual(Object.keys(text.en).sort(), Object.keys(text.zh).sort());
  let size = 0;
  for (const [file, body] of files) {
    size += Buffer.byteLength(body);
    assert.doesNotMatch(body, /[a-z]:\\(?:Users|Projects)\\|\/(?:Users|home)\/|\.npmrc|private-project|undefined|NaN|\ufffd/iu);
    assert.doesNotMatch(body, /<iframe|<form|<script[^>]+src=["']https?:|\b(?:fetch|sendBeacon|XMLHttpRequest|WebSocket)\s*\(/i);
    if (!file.endsWith('.html')) continue;
    assert.match(body, /Content-Security-Policy/);
    if (!file.endsWith('index.html')) assert.doesNotMatch(body, /<script|href=|src=/);
    for (const [, attr, url] of body.matchAll(/\b(href|src)="([^"]+)"/g)) {
      const target = new URL(url, root + file);
      if (target.host === 'github.com') {
        assert.equal(attr, 'href');
        assert(target.href.startsWith('https://github.com/9527SI/n27'));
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

test('the download on both homepages agrees with the published checksum table', () => {
  const guide = read('docs/releases.md');
  const name = 'n27-inspect-' + release.version + '.mjs';
  const url = 'https://github.com/9527SI/n27/releases/download/v' + release.version + '/' + name;
  assert(guide.split('\n').some(line => line.includes(url) && line.includes(release.inspect)));
  for (const prefix of ['', 'zh-CN/']) {
    const page = files.get(prefix + 'index.html');
    assert(page.includes(url) && page.includes(release.inspect));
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

test('benchmark examples balance exactly and expose only numbered projects and group counts', () => {
  for (const group of [data.copy, data.hardlink]) {
    assert.equal(group.projects.length, data.projectsPerGroup);
    assert.equal(group.projects.reduce((s, p) => s + p.files, 0), group.files);
    assert.equal(group.projects.reduce((s, p) => s + BigInt(p.logicalBytes), 0n), BigInt(group.logicalBytes));
    assert.equal(BigInt(group.uniqueFileBytes) + BigInt(group.hardlinkReuseBytes), BigInt(group.logicalBytes));
    for (const [i, project] of group.projects.entries()) {
      assert.equal(project.root, 'project-' + (i + 1));
      assert.deepEqual(Object.keys(project).sort(), ['files', 'logicalBytes', 'root']);
    }
    for (const entry of group.topDuplicates) {
      assert.deepEqual(Object.keys(entry).sort(), ['copies', 'duplicateBytes', 'fileBytes']);
      assert.equal(BigInt(entry.fileBytes) * BigInt(entry.copies - 1), BigInt(entry.duplicateBytes));
    }
  }
  assert.equal(BigInt(data.copy.uniqueFileBytes) - BigInt(data.hardlink.uniqueFileBytes), BigInt(data.uniqueFileDifferenceBytes));
});
