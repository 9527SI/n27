import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { auditHtml } from '../src/audit/html.mjs';
import { homepage, page } from './page.mjs';
import { text } from './text.mjs';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
const release = JSON.parse(read('release.json'));
const npm = JSON.parse(read('npm.json'));
const sample = JSON.parse(read('benchmark.json'));

export function render() {
  assert.match(npm.version, /^\d+\.\d+\.\d+(?:-alpha\.\d+)?$/);
  assert.match(release.version, /^\d+\.\d+\.\d+(?:-alpha\.\d+)?$/);
  assert.match(release.inspect, /^[a-f0-9]{64}$/);
  assert(Number.isSafeInteger(release.bytes) && release.bytes > 0);
  const files = new Map([
    ['mark.svg', read('../docs/assets/n27-mark.svg')],
    ['style.css', read('style.css').replace(/ *([;{},]) */g, '$1').replace(/;}/g, '}').replace(/^ +/gm, '')],
    ['ui.js', read('ui.js').replace(/^ +/gm, '')],
  ]);
  const asset = name => name + '?v=' + createHash('sha256').update(files.get(name)).digest('hex').slice(0, 12);
  const homes = [['en', 'en', ''], ['zh', 'zh-CN', 'zh-CN/']];
  for (const [key, locale, prefix] of homes) {
    // Strip template indentation before tags, preserving code and YAML spacing.
    const home = page(text[key], locale, release, sample, npm.version, asset).replace(/^ +(?=<)/gm, '');
    files.set(prefix + 'index.html', home);
    for (const mode of ['copy', 'hardlink']) {
      files.set(prefix + mode + '.html', auditHtml(sample[mode], { language: locale }).replace(/^ +(?=<)/gm, ''));
    }
  }
  files.set('sitemap.xml', [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...homes.map(([, , prefix]) => '  <url><loc>' + homepage + prefix + '</loc></url>'),
    '</urlset>',
  ].join('\n'));
  return files;
}
