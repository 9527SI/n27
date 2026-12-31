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

export function publicPath(name, content) {
  if (name.endsWith('index.html')) return name.replace(/index\.html$/, '');
  if (name !== 'style.css' && name !== 'ui.js') return name;
  return name + '?v=' + createHash('sha256').update(content).digest('hex').slice(0, 12);
}

// Keep all four downloads self-contained. In these static tables
// the next cell, row or section implicitly closes the previous one.
export function compactReport(html) {
  const each = html.includes('lang="zh-CN"') ? '项目 1–3（每个）' : 'Per project (1–3)';
  return html
    .replace(/^ +(?=<)/gm, '').replace(/>\n+</g, '><').replace(/}\n/g, '}')
    .replace(/<\/(?:td|th|tr)>(?=<\/?(?:td|th|tr|tbody|thead)\b)/g, '')
    .replace(/ (scope|class|aria-hidden|aria-labelledby)="([\w-]+)"(?=[ >])/g, ' $1=$2')
    // Only the published three-project fixture can fold repeated rows.
    // Compare the complete rows, including bar widths and exact amounts.
    .replace(/<tbody>(.*?)<\/tbody>/g, (table, body) => {
      const [, first, second, third, ...rest] = body.split('<tr>');
      if (!first?.includes('>project-1') || second !== first.replace('>project-1', '>project-2') ||
          third !== first.replace('>project-1', '>project-3')) return table;
      return '<tbody><tr>' + [first.replace('>project-1', '>' + each), ...rest].join('<tr>') + '</tbody>';
    });
}

function example(mode, locale, t) {
  // Identify a downloaded example even when opened outside the comparison.
  const title = t.report + ' · ' + (mode === 'copy' ? t.copies : t.linked);
  return compactReport(auditHtml(sample[mode], { language: locale }))
    .replace(/<title>[^<]+<\/title>/, '<title>' + title + ' · N27</title>')
    .replace(/<h1>[^<]+<\/h1>/, '<h1>' + title + '</h1>');
}

export function render() {
  assert.match(npm.version, /^\d+\.\d+\.\d+(?:-alpha\.\d+)?$/);
  assert.match(release.version, /^\d+\.\d+\.\d+(?:-alpha\.\d+)?$/);
  assert.match(release.inspect, /^[a-f0-9]{64}$/);
  assert(Number.isSafeInteger(release.bytes) && release.bytes > 0);
  const files = new Map([
    ['mark.svg', read('../docs/assets/n27-mark.svg')],
    ['style.css', read('style.css').replace(/\s*([;{},])\s*/g, '$1').replace(/([;{][\w-]+:) +/g, '$1').replace(/;}/g, '}')],
    ['ui.js', read('ui.js').replace(/^ *\/\/.*\n/gm, '').replace(/^ +/gm, '')],
  ]);
  const asset = name => publicPath(name, files.get(name));
  const homes = [['en', 'en', ''], ['zh', 'zh-CN', 'zh-CN/']];
  for (const [key, locale, prefix] of homes) {
    // Compact the template between tags, preserving command and YAML spacing.
    const home = page(text[key], locale, release, sample, npm.version, asset)
      .replace(/^ +(?=<)/gm, '').replace(/>\n</g, '><')
      .replace(/ (scope|aria-hidden|aria-pressed|aria-labelledby|aria-live)="([\w-]+)"(?=[ >])/g, ' $1=$2');
    files.set(prefix + 'index.html', home);
    for (const mode of ['copy', 'hardlink']) {
      files.set(prefix + mode + '.html', example(mode, locale, text[key]));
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
