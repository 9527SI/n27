import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { render } from '../site/render.mjs';
import { isolatedEnvironment } from '../src/engine/isolated-environment.mjs';
import { createScratch } from '../src/scratch.mjs';

// Run inside the rendered page. Never read or write the system clipboard.
async function check() {
  function expect(condition, label) {
    if (!condition) throw new Error(label);
  }
  const one = selector => document.querySelector(selector);
  let copied;
  const clipboard = { writeText(value) { copied = value; } };
  Object.defineProperty(navigator, 'clipboard', { value: clipboard });
  expect(navigator.clipboard === clipboard, 'clipboard stub');
  const controls = [...document.querySelectorAll('#agents .snippet button')];
  expect(controls.length === 8, 'agent controls');
  const [preview, apply] = controls;
  expect(preview.checkVisibility() && !apply.closest('details').open && !apply.checkVisibility(), 'apply initially hidden');
  expect(controls[4].checkVisibility() && controls.slice(5).every(b => !b.checkVisibility()), 'offline trial first');
  expect(one('.intro a[href="#agents"]').checkVisibility(), 'agent link');
  const comparisons = document.querySelectorAll('#benchmark .actions a');
  expect(comparisons.length === 2, 'same and different version guides');
  for (const link of comparisons) {
    const rect = link.getBoundingClientRect();
    expect(link.checkVisibility() && rect.left >= 0 && rect.right <= innerWidth, 'visible benchmark link');
  }
  expect(one('.projects-only').checkVisibility() && !one('.inc-store').checkVisibility(), 'projects only');
  one('#including-store').click();
  expect(!one('.projects-only').checkVisibility() && one('.inc-store').checkVisibility(), 'store included');
  expect(getComputedStyle(one('.github svg')).width === '16px', 'navigation icon size');
  for (const icon of document.querySelectorAll('.scheme use')) {
    expect(icon.getBBox().width > 0, 'project diagram');
  }
  for (const section of document.querySelectorAll('#agents details')) section.open = true;
  const label = button => button.querySelector('span').textContent;
  async function copy(button, expected) {
    copied = null;
    const rect = button.getBoundingClientRect();
    expect(button.checkVisibility() && rect.left >= 0 && rect.right <= innerWidth, 'visible copy control');
    button.click();
    await Promise.resolve();
    const id = button.id || button.getAttribute('aria-describedby');
    expect(copied === expected, 'copied value for ' + id);
    expect(label(button) === button.dataset.done, 'success label for ' + id);
  }
  const select = agent => one('input[value="' + agent + '"]').click();
  const original = label(preview);
  for (const agent of ['codex', 'claude', 'codex']) {
    select(agent);
    expect(label(preview) === original, 'clear old success label');
    const flag = agent === 'claude' ? ' --agent claude' : '';
    const prefix = agent === 'claude' ? '/n27 ' : '$n27 ';
    const commands = ['install' + flag, 'install' + flag + ' --apply', 'status' + flag, 'update' + flag];
    for (const [i, button] of controls.entries()) {
      const code = document.getElementById(button.getAttribute('aria-describedby'));
      expect(code.checkVisibility() && code.childElementCount === 0, 'one selectable example');
      if (i < 4) await copy(button, 'n27 skill ' + commands[i]);
      else {
        expect(code.textContent.startsWith(prefix), 'agent prefix');
        expect(code.textContent.includes(['demo --json', '--report-reuse', './projects', '--include-store'][i - 4]), 'prompt scope');
        await copy(button, code.textContent);
      }
    }
  }
  const folder = one('#agent-scan blockquote');
  const store = one('#agent-store blockquote').textContent.slice('$n27 '.length);
  expect(store.endsWith('audit --links-only --allocation --include-store ./store --redact --json ./web ./api'),
    'redacted store command');
  const skip = one('#agent-skip');
  const hash = one('#agent-hash');
  const copyScan = one('#agent-scan button');
  const base = 'scan ./projects --summary --json ';
  const metadata = base + '--measure --largest-packages 5';
  const contents = base + '--duplicates --top-packages 5 --max-read-bytes 67108864';
  const exclude = ' --exclude archive';
  expect(folder.textContent.endsWith(metadata), 'agent metadata command');
  const instruction = folder.textContent.slice('$n27 '.length, -metadata.length);
  expect(!skip.checked && !hash.checked && skip.checkVisibility() && hash.checkVisibility(), 'agent scan defaults');
  for (const [control, who, args] of [
    [skip, '$n27', metadata + exclude],
    [hash, '$n27', contents + exclude],
    [one('[value=claude]'), '/n27', contents + exclude],
    [skip, '/n27', contents],
    [hash, '/n27', metadata],
  ]) {
    control.click();
    expect(label(copyScan) === original, 'reset copy label when the scan changes');
    const prompt = who + ' ' + instruction + args;
    expect(folder.textContent === prompt, 'agent scan matches the selected scope');
    expect(!/--paths|--package-names|--apply|--volume/.test(prompt), 'private read-only prompt');
    await copy(copyScan, prompt);
    await copy(one('#agent-store button'), who + ' ' + store);
  }
  // A restored page retains exclusions but needs fresh consent to hash.
  skip.click();
  hash.click();
  window.dispatchEvent(new Event('pageshow'));
  expect(!hash.checked && skip.checked, 'safe agent scan on return');
  await copy(copyScan, '/n27 ' + instruction + metadata + exclude);
  select('codex');
  const install = one('#npm-install');
  await copy(install.nextElementSibling, install.textContent);
  await copy(one('#copy-step'), one('#step').textContent);
  await copy(one('#copy'), one('#cmd-discover').textContent);

  const allocation = one('#allocation');
  const note = one('#block-note');
  const storeNote = one('#store-block-note');
  const blockLabel = one('#block-label');
  const command = () => one('#inspect .terminal code:not([hidden])').textContent;
  expect(!allocation.checked && note.hidden && !command().includes('--allocation'), 'allocation is opt-in');
  allocation.click();
  const options = document.querySelectorAll('.options button');
  expect(options.length === 16, 'all Inspect examples');
  for (const option of options) {
    option.click();
    expect(!one('#cmd-' + option.id).hidden && !one('#hint-' + option.id).hidden, 'selected example');
    for (const panel of document.querySelectorAll('[data-budget]')) {
      expect(panel.hidden === (panel.dataset.budget !== option.id), 'budget for selected example');
    }
    const measured = / (audit|scan) /.test(command());
    const withStore = command().includes(' --include-store ');
    expect(allocation.disabled === !measured && note.hidden === (!measured || withStore), 'allocation availability');
    expect(storeNote.hidden === !withStore, 'store allocation applies to full stores only');
    expect(blockLabel.textContent === (withStore ? blockLabel.dataset.store : blockLabel.dataset.project), 'allocation label');
    expect(allocation.getAttribute('aria-describedby') === (withStore ? storeNote : note).id, 'allocation help target');
    expect(command().split(' --allocation').length === (measured ? 2 : 1), 'allocation option count');
    await copy(one('#copy'), command());
  }
  one('#duplicates').click();
  one('#exclude').click();
  one('#limit-reads').click();
  one('#redact').click();
  expect(command().includes('--paths'), 'local selection');
  one('#html').click();
  expect(command().endsWith(' --html --exclude archive --max-read-bytes 67108864 --allocation'), 'combined options');
  expect(!/--paths|--package-names/.test(command()), 'private HTML');
  await copy(one('#copy'), command());
  await copy(copyScan, '$n27 ' + instruction + metadata + exclude);
  one('#summary').click();
  expect(command().endsWith(' --json --exclude archive --allocation'), 'metadata only');
  allocation.click();
  expect(!command().includes('--allocation') && note.hidden, 'allocation off');

  // A late clipboard response must not mark the other agent as copied.
  let finish;
  clipboard.writeText = () => new Promise(resolve => { finish = resolve; });
  preview.click();
  select('claude');
  finish();
  await Promise.resolve();
  expect(label(preview) === original, 'stale clipboard response');
  clipboard.writeText = () => { throw new Error('denied'); };
  preview.click();
  expect(label(preview) === preview.dataset.fail, 'manual copy label');
  expect(getSelection().toString() === 'n27 skill install --agent claude', 'manual selection');
  expect(document.documentElement.scrollWidth <= innerWidth, 'horizontal overflow ' + document.documentElement.scrollWidth);
  document.title = 'passed ' + innerWidth;
}

// Inspect the unmodified, script-free samples from the test harness.
function frameResult(frame) {
  const doc = frame.document;
  if (!frame.frameElement.hasAttribute('data-report')) return doc.title;
  const heading = doc.querySelector('h1');
  if (!heading?.checkVisibility() || doc.title !== heading.textContent + ' · N27') return 'report title';
  const compact = doc.querySelector('.total bdi');
  const bytes = compact.nextElementSibling;
  if (!compact.checkVisibility() || bytes.checkVisibility()) return 'compact units';
  if (doc.documentElement.scrollWidth > frame.innerWidth) return 'report overflow ' + frame.innerWidth;
  doc.querySelector('label[for=bytes]').click();
  if (compact.checkVisibility() || !bytes.checkVisibility()) return 'exact bytes';
  if (doc.documentElement.scrollWidth > frame.innerWidth) return 'byte view overflow ' + frame.innerWidth;
  return 'passed ' + frame.innerWidth;
}

const browser = process.argv[2];
if (!browser || !isAbsolute(browser)) throw new Error('Usage: node scripts/check-site.mjs <absolute Chromium executable>');
const { path, verify, cleanup } = createScratch('n27-site-');
try {
  const env = isolatedEnvironment(path);
  if (process.platform !== 'win32') env.PATH = '/usr/bin:/bin';
  const write = (name, data) => writeFileSync(join(path, name), data, { flag: 'wx' });
  mkdirSync(join(path, 'zh-CN'));
  write('check.js', '(' + check + ')().catch(error => { document.title = "failed " + error.message; });');
  const widths = [320, 390, 768, 1280];
  const files = render();
  for (const [name, body] of files) {
    if (!name.endsWith('index.html')) {
      write(name, body);
      continue;
    }
    // Chromium clamps top-level window widths on some desktops. A frame
    // sets the actual CSS viewport independently of the host window.
    const prefix = name.startsWith('zh-CN/') ? '../' : './';
    const page = body.replace('</head>', '<script src="' + prefix + 'check.js" defer></script></head>');
    const reports = ['copy', 'hardlink'].map(mode => files.get(name.replace('index.html', mode + '.html')));
    const frames = [page, ...reports].flatMap((html, index) => {
      const src = html.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
      return widths.map(width => '<iframe width="' + width + '" height="900" ' +
        (index ? 'data-report ' : '') + 'srcdoc="' + src + '"></iframe>');
    });
    write(name, '<!doctype html><meta charset="utf-8"><title>pending</title>' + frames.join('') +
      '<script>onload = () => { document.title = Array.from(frames, ' + frameResult + ').join(","); };</script>');
  }
  for (const locale of ['en', 'zh-CN']) {
    const url = pathToFileURL(join(path, locale === 'en' ? '' : locale, 'index.html'));
    verify();
    const result = spawnSync(browser, [
      '--headless', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      '--disable-background-networking', '--disable-sync', '--user-data-dir=' + join(path, 'profile-' + locale),
      '--dump-dom', url.href,
    ], { cwd: path, env, windowsHide: true, encoding: 'utf8', timeout: 60000 });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, 'Headless browser failed.');
    const title = result.stdout.match(/<title>([^<]*)<\/title>/)?.[1] ?? '';
    const expected = widths.map(width => 'passed ' + width);
    assert.deepEqual(title.split(','), [...expected, ...expected, ...expected]);
    console.log(locale, widths.join(', '), 'verified agent setup, installation, Inspect, copying, YAML and both reports.');
  }
} finally {
  cleanup();
}
