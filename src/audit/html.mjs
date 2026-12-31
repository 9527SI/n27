import { selectLocale } from '../locale.mjs';
import { checkBudgets, checkFolders } from './budget.mjs';
import { style } from './html-style.mjs';
import { text } from './html-text.mjs';

const mark = `<svg width="38" height="38" viewBox="0 0 512 512" aria-hidden="true">
  <rect x="16" y="16" width="480" height="480" rx="110" fill="#102039"/>
  <path d="M148 361V151M364 361V151" fill="none" stroke="#eaf4ff" stroke-width="48" stroke-linecap="round"/>
  <path d="M148 151 364 361" fill="none" stroke="#55e9b1" stroke-width="48" stroke-linecap="round"/>
  <g fill="#102039" stroke="#55e9b1" stroke-width="22"><circle cx="148" cy="151" r="25"/><circle cx="364" cy="361" r="25"/></g>
</svg>`;
const shield = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" aria-hidden="true">
  <path d="M12 2 3 6v5q0 7 9 11 9-4 9-11V6ZM8 12l3 3 5-6"/>
</svg>`;

// Only localized constants, positions and numerical counters reach the markup.
// Never serialize the input object, even for local use or in hidden attributes.
export function integer(value) {
  const n = BigInt(value);
  if (n < 0n) throw new RangeError('Expected a nonnegative audit counter.');
  return n;
}

const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB', 'EiB', 'ZiB', 'YiB'];
function compact(n) {
  let step = 1n, index = 0;
  while (n >= step * 1024n && index < units.length - 1) {
    index++;
    step *= 1024n;
  }
  const hundredths = (n * 100n + step / 2n) / step;
  const fraction = String(hundredths % 100n).padStart(2, '0').replace(/0+$/, '');
  return (hundredths / 100n) + (fraction ? '.' + fraction : '') + ' ' + units[index];
}

export function bytes(value) {
  const n = integer(value);
  if (n < 1024n) return n + ' B';
  // Reserve bdi for the compact number and its unit. The adjacent span
  // holds exact bytes, with no repeated attributes on large reports.
  return `<bdi>${compact(n)}</bdi><span>${n} B</span>`;
}

function percentage(part, total) {
  if (!total || !part) return '0%';
  const tenths = (part * 1000n + total / 2n) / total;
  if (!tenths) return '&lt;0.1%';
  if (tenths === 1000n && part < total) return '&gt;99.9%';
  return Number(tenths) / 10 + '%';
}

const width = (value, total) => total ? Number(integer(value) * 1000000n / total) / 10000 : 0;
const bar = (value, total, key) => `<i class="${key}" style="width:${width(value, total)}%"></i>`;

export const stat = (title, value) => `<div><dt>${title}</dt><dd>${value}</dd></div>`;
export const meter = (label, part, total) => `<th scope="row" style="--p:${width(part, total)}%">${label}</th>`;
export const table = (id, headers, rows) => `<div class="scroll">
<table aria-labelledby="${id}"><thead><tr>${headers.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead>
<tbody>${rows.join('\n')}</tbody></table></div>`;

// Reports through alpha.17 have no overlap data.
function copySection(report, t) {
  const counts = report.copyBreakdown;
  if (counts === undefined) return '';
  if (counts === null) return `<p>${t.unknownOverlap}</p>`;
  const rows = [
    [t.projectsAlone, counts.projectDuplicatesOnlyBytes],
    [t.storeAlone, counts.storeMatchesOnlyBytes],
    [t.overlap, counts.overlapBytes],
  ].map(([label, size]) => `<tr><th scope="row">${label}</th><td>${bytes(size)}</td></tr>`);
  return `<section class="groups"><div class="row caption"><h2 id="copy-breakdown">${t.countedOnce} · ${bytes(counts.totalBytes)}</h2></div>
    ${table('copy-breakdown', [t.group, t.ids], rows)}</section>`;
}

export function storeTable(report, t, files) {
  if (report.storeLookup) {
    const { sharedFiles, sharedBytes, separateCopies } = report.storeLookup;
    const rows = [[t.shared, sharedFiles, sharedBytes], [t.separateCopies, separateCopies.files, separateCopies.bytes]]
      .map(([label, count, size]) => `<tr><th scope="row">${label}</th><td>${integer(count)}</td><td>${bytes(size)}</td></tr>`);
    return `<section class="groups"><div class="row caption"><h2 id="store-lookup">${t.lookup}</h2></div>
      ${table('store-lookup', [t.group, t.copies, t.ids], rows)}<p>${t.lookupDetail} ${t.separateNote}</p></section>${copySection(report, t)}`;
  }
  const s = report.store;
  if (!s) return '';
  const headers = [t.group, t.paths, t.total, t.ids];
  const allocation = s.allocation;
  if (allocation !== undefined) headers.push(t.allocatedById);
  // Only the wider, five-column table needs stacked mobile labels.
  const field = allocation === undefined ? (_, value) => `<td>${value}</td>` : cell;
  const rows = [
    [t.projectFiles, files, report.logicalBytes, report.uniqueFileBytes, report.allocation?.bytes],
    [t.storeFiles, integer(s.files), s.logicalBytes, s.uniqueFileBytes, allocation?.bytes],
    [t.shared + ' (' + integer(s.sharedFiles) + ')', '—', null, s.sharedBytes, allocation?.sharedBytes],
    [t.combined, '—', null, s.combinedUniqueFileBytes, allocation?.combinedBytes],
  ].map(([label, paths, logical, unique, allocated]) =>
    `<tr><th scope="row">${label}</th>${field(t.paths, paths)}${field(t.total, logical === null ? '—' : bytes(logical))}
      ${field(t.ids, bytes(unique))}${allocation === undefined ? '' : cell(t.allocatedById, allocated === undefined ? '—' : bytes(allocated))}</tr>`);
  const separate = s.separateCopies;
  const note = separate ? `<p><strong>${t.separateCopies} · ${integer(separate.files)} · ${bytes(separate.bytes)}</strong>
    ${t.separateNote}</p>` : '';
  return `<section class="groups${allocation === undefined ? '' : ' breakdown'}"><div class="row caption"><h2 id="store-summary">${t.store}</h2></div>
    ${table('store-summary', headers, rows)}${note}</section>${copySection(report, t)}`;
}

function sharingTable(report, projects, t) {
  const shared = report.sharedAcrossProjects;
  if (!shared) return '';
  const rows = projects.map(({ p: { sharing: s }, number }) =>
    `<tr>${meter('project-' + number, s.sharedBytes, integer(s.uniqueFileBytes))}
      <td>${bytes(s.uniqueFileBytes)}</td><td>${bytes(s.sharedBytes)}</td><td>${bytes(s.onlyHereBytes)}</td></tr>`);
  return `<section class="groups"><div class="row caption"><h2 id="project-sharing">${t.projectSharing}</h2>
    <span class="data">${t.copies}  ${integer(shared.files)} · ${bytes(shared.bytes)}</span></div>
    <p>${t.selectionNote}</p>${table('project-sharing', [t.project, t.ids, t.alsoInOtherProjects, t.onlyHere], rows)}</section>`;
}

export function projectAllocationCell(t, row) {
  const value = row.withinProjectAllocatedBytes;
  return cell(t.localAllocated, value == null ? '—' : bytes(value));
}

function projectLinkTable(projects, t) {
  if (!projects[0]?.p.sharing?.onlyHereLinks) return '';
  const allocated = projects[0].p.sharing.withinProjectAllocatedBytes !== undefined;
  const headers = [t.project, t.onlyHere, t.withinScan, t.alsoOutside, t.unknown];
  if (allocated) headers.push(t.localAllocated);
  const rows = projects.map(({ p: { sharing: s }, number }) => {
    const links = s.onlyHereLinks;
    return `<tr>${meter('project-' + number, links.withinScanBytes, integer(s.onlyHereBytes))}
      ${cell(t.onlyHere, bytes(s.onlyHereBytes))}${cell(t.withinScan, bytes(links.withinScanBytes))}
      ${cell(t.alsoOutside, bytes(links.alsoOutsideBytes))}${cell(t.unknown, bytes(links.unknownBytes))}
      ${allocated ? projectAllocationCell(t, s) : ''}</tr>`;
  });
  return `<section class="groups breakdown"><div class="row caption"><h2 id="links-by-project">${t.scope} · ${t.onlyHere}</h2></div>
    ${table('links-by-project', headers, rows)}</section>`;
}

export function scopeTable(scope, t, total) {
  if (!scope) return '';
  const rows = ['withinScan', 'alsoOutside', 'unknown'].map(key => {
    const { files, bytes: count } = scope[key];
    return `<tr>${meter(t[key], count, total)}<td>${integer(files)}</td><td>${bytes(count)}</td></tr>`;
  });
  return `<section class="groups"><div class="row caption"><h2 id="link-scope">${t.scope}</h2></div>
    <p>${t.scopeDetail}</p>${table('link-scope', [t.scope, t.copies, t.size], rows)}</section>`;
}

export const cell = (label, value) => `<td><span aria-hidden="true">${label}</span>${value}</td>`;

function projectStoreTable(report, projects, t, unique) {
  const common = report.sharedAcrossProjects;
  if (common?.storeSharedBytes === undefined) return '';
  const headers = [t.group, t.ids, t.shared];
  const showCopies = common.storeCopyBytes !== undefined;
  if (showCopies) headers.push(t.storeCopies);
  const row = (label, size, shared, copies) => `<tr>${meter(label, size, unique)}${cell(t.ids, bytes(size))}
    ${cell(t.shared, bytes(shared))}${showCopies ? cell(t.storeCopies, bytes(copies)) : ''}</tr>`;
  const rows = projects.map(({ p: { sharing: s }, number }) =>
    row('project-' + number + ' · ' + t.onlyHere, s.onlyHereBytes, s.onlyHereStoreSharedBytes, s.onlyHereStoreCopyBytes));
  rows.push(row(t.projectSharing, common.bytes, common.storeSharedBytes, common.storeCopyBytes));
  return `<section class="groups breakdown"><div class="row caption"><h2 id="store-by-project">${t.storeByProject}</h2></div>
    ${table('store-by-project', headers, rows)}</section>`;
}

export function footprintTable(report, t, unique) {
  if (!report.largestPackages) return '';
  const headers = [t.rank, t.copies, t.ids];
  const hasStore = report.store || report.storeLookup;
  if (hasStore) headers.push(t.shared);
  const showCopies = report.otherPackageStoreCopyBytes !== undefined;
  if (showCopies) headers.push(t.storeCopies);
  const row = (label, files, value, shared, copies) => `<tr>${meter(label, value, unique)}
    ${cell(t.copies, files)}${cell(t.ids, bytes(value))}${hasStore ? cell(t.shared, bytes(shared)) : ''}
    ${showCopies ? cell(t.storeCopies, bytes(copies)) : ''}</tr>`;
  const rows = report.largestPackages.map((p, i) =>
    row('#' + (i + 1), integer(p.files), p.uniqueFileBytes, p.storeSharedBytes, p.storeCopyBytes));
  for (const [label, value, overlap, copies] of [
    [t.otherPackages, report.otherPackageUniqueFileBytes, report.otherPackageStoreSharedBytes, report.otherPackageStoreCopyBytes],
    [t.unattributed, report.unattributedUniqueFileBytes, report.unattributedStoreSharedBytes, report.unattributedStoreCopyBytes],
  ]) {
    if (integer(value)) rows.push(row(label, '—', value, overlap, copies));
  }
  return `<section class="groups breakdown"><div class="row caption"><h2 id="largest-packages">${t.largestPackages}</h2></div>
    ${rows.length ? table('largest-packages', headers, rows) : `<p class="empty">${t.empty}</p>`}</section>`;
}

export function packageTable(report, t, extra) {
  if (!report.topPackages) return '';
  const rows = report.topPackages.map((p, i) => `<tr>${meter('#' + (i + 1), p.duplicateBytes, extra)}
    <td>${integer(p.duplicateGroups)}</td><td>${integer(p.extraFiles)}</td><td>${bytes(p.duplicateBytes)}</td></tr>`);
  for (const [label, value] of [[t.otherPackages, report.otherPackageDuplicateBytes],
    [t.unattributed, report.unattributedDuplicateBytes]]) {
    if (integer(value)) rows.push(`<tr>${meter(label, value, extra)}<td colspan="2">—</td><td>${bytes(value)}</td></tr>`);
  }
  return `<section class="groups"><div class="row caption"><h2 id="packages">${t.packages}</h2></div>
    ${rows.length ? table('packages', [t.rank, t.groupCount, t.extraFiles, t.extra], rows) : `<p class="empty">${t.none}</p>`}</section>`;
}

function budgetStatus(t, label, limit, over) {
  if (limit === undefined) return '';
  return `<div class="status${over ? ' over' : ''}"><strong>${over ? t.over : t.within}</strong>
  <span>${label}  ${bytes(limit)}</span></div>`;
}

function folderStatus(t, report, rule) {
  const result = checkFolders(report, rule);
  if (!result) return '';
  return `<div class="status${result.count ? ' over' : ''}"><strong>${rule === 'present' ? t.folderPresent : t.folderAbsent}</strong>
  <span>${t.mismatches}  ${result.count}${result.count ? ' (' + result.examples + ')' : ''}</span></div>`;
}

export function page(code, title, mode, content, { measured = true, store = false } = {}) {
  const t = text[code];
  return `<!doctype html>
<html lang="${code}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · N27</title>
<style>${style}</style>
</head>
<body><main>
<header><div class="brand">${mark}N27<span>${t.brand}</span></div><div class="privacy">${shield}${t.privacy}</div></header>
${measured ? `<input type="radio" class="sr" name="unit" id="auto" checked>
<input type="radio" class="sr" name="unit" id="bytes">` : ''}
<div class="title">
  <h1>${title}</h1>
  <div class="right">${mode}
    ${measured ? `<div class="toggle" role="group" aria-label="${t.units}"><label for="auto">${t.auto}</label><label for="bytes">${t.exact}</label></div>` : ''}
  </div>
</div>
${content}
<footer><details><summary>${t.meaning}</summary><p>${t.detail}</p></details><p>${store ? t.storeWarning : t.warning}</p></footer>
</main></body>
</html>`;
}

export function overview(t, report, stats) {
  const logical = integer(report.logicalBytes);
  const unique = integer(report.uniqueFileBytes);
  const reused = integer(report.hardlinkReuseBytes);
  const quick = report.sameVolumeDuplicateBytes === null;
  const extra = quick ? 0n : integer(report.sameVolumeDuplicateBytes);
  const parts = [
    ['base', quick ? t.ids : t.base, unique - extra],
    ['reuse', t.reuse, reused],
  ];
  if (!quick) parts.push(['extra', t.duplicates, extra]);
  const allocation = report.allocation === undefined ? '' :
    stat(t.allocated, report.allocation ? bytes(report.allocation.bytes) : '—');
  return `<section class="hero" aria-label="${t.total}">
  <div class="row"><dl class="total">${stat(t.total, bytes(logical))}</dl>
    <dl class="stats">${stats}${allocation}</dl>
  </div>
  <div class="track" aria-hidden="true">${parts.map(([key, , n]) => bar(n, logical, key)).join('')}</div>
  <dl class="legend">${parts.map(([key, name, n]) =>
    stat(`<i class="dot ${key}"></i>${name}`, `${bytes(n)}<small>${percentage(n, logical)}</small>`)).join('')}</dl>
  ${logical ? '' : `<p>${t.empty}</p>`}${quick ? `<p>${t.skipped}</p>` : ''}
</section>`;
}

export function auditHtml(report, options = {}) {
  const { language, limit, uniqueLimit, combinedLimit, storeCopyLimit, expectFolder } = options;
  const code = selectLocale(language, Object.keys(text));
  const t = text[code];
  const logical = integer(report.logicalBytes);
  const unique = integer(report.uniqueFileBytes);
  const quick = report.sameVolumeDuplicateBytes === null;
  const filtered = report.matchedFolders !== undefined;
  const extra = quick ? 0n : integer(report.sameVolumeDuplicateBytes);
  const groups = quick ? undefined : report.topDuplicates;
  const budgets = checkBudgets(report, options);
  const projects = report.projects.map((p, i) => ({ p, number: i + 1, size: integer(p.logicalBytes) }));
  projects.sort((a, b) => a.size > b.size ? -1 : a.size < b.size ? 1 : a.number - b.number);
  const files = projects.reduce((sum, { p }) => sum + integer(p.files), 0n);
  const projectTable = table('projects', [t.project, ...(filtered ? [t.folders] : []), t.paths, t.total],
    projects.map(({ p, number, size }) => `<tr>${meter('project-' + number, size, logical)}
      ${filtered ? `<td>${integer(p.matchedFolders)}</td>` : ''}<td>${integer(p.files)}</td><td>${bytes(size)}</td></tr>`));

  const duplicateTable = groups?.length ? table('groups', [t.group, t.size, t.copies, t.extra],
    groups.map((g, i) => `<tr>${meter('#' + (i + 1), g.duplicateBytes, extra)}
      <td>${bytes(g.fileBytes)}</td><td>${integer(g.copies)}</td><td>${bytes(g.duplicateBytes)}</td></tr>`)) :
    `<p class="empty">${t.none}</p>`;

  const stats = `${stat(t.projects, projects.length)}${filtered ? stat(t.folders, integer(report.matchedFolders)) : ''}${stat(t.paths, files)}`;
  return page(code, t.title, quick ? t.quick : t.full, `${overview(t, report, stats)}
${folderStatus(t, report, expectFolder)}
${budgetStatus(t, t.limit, limit, budgets.duplicate)}
${budgetStatus(t, t.uniqueLimit, uniqueLimit, budgets.unique)}
${budgetStatus(t, t.combinedLimit, combinedLimit, budgets.combined)}
${budgetStatus(t, t.storeCopyLimit, storeCopyLimit, budgets.storeCopies)}
${budgetStatus(t, t.packageLimit, options.packageLimit, budgets.packageSize?.over)}
${budgetStatus(t, t.packageDuplicateLimit, options.packageDuplicateLimit, budgets.packageDuplicates?.over)}
<section><div class="row caption"><h2 id="projects">${t.projects}</h2>
  <span class="data">${t.ids}  ${bytes(unique)}</span></div>${projectTable}</section>
${sharingTable(report, projects, t)}
${scopeTable(report.linkScope, t, unique)}
${projectLinkTable(projects, t)}
${storeTable(report, t, files)}
${projectStoreTable(report, projects, t, unique)}
${footprintTable(report, t, unique)}
${quick ? '' : packageTable(report, t, extra)}
${groups ? `<section class="groups"><div class="row caption"><h2 id="groups">${t.groups}</h2></div>${duplicateTable}</section>` : ''}`, { store: Boolean(report.store) });
}
