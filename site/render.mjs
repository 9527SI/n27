import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auditHtml } from '../src/audit/html.mjs';
import { page } from './page.mjs';
import { text } from './text.mjs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
const release = JSON.parse(read('release.json'));
const npm = JSON.parse(read('npm.json'));
const sample = JSON.parse(read('benchmark.json'));

export function render() {
  assert.match(npm.version, /^\d+\.\d+\.\d+(?:-alpha\.\d+)?$/);
  assert.match(release.version, /^\d+\.\d+\.\d+-alpha\.\d+$/);
  assert.match(release.inspect, /^[a-f0-9]{64}$/);
  assert(Number.isSafeInteger(release.bytes) && release.bytes > 0);
  const files = new Map([
    ['mark.svg', read('../docs/assets/n27-mark.svg')],
    ['style.css', read('style.css').replace(/ *([;{},]) */g, '$1')],
    ['ui.js', read('ui.js')],
  ]);
  for (const [key, locale, prefix] of [['en', 'en', ''], ['zh', 'zh-CN', 'zh-CN/']]) {
    // Strip template indentation before tags, preserving code and YAML spacing.
    const home = page(text[key], locale, release, sample, npm.version).replace(/^ +(?=<)/gm, '');
    files.set(prefix + 'index.html', home);
    for (const mode of ['copy', 'hardlink']) {
      files.set(prefix + mode + '.html', auditHtml(sample[mode], { language: locale }).replace(/^ +(?=<)/gm, ''));
    }
  }
  return files;
}
