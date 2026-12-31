import { selectLocale } from '../locale.mjs';
import { text } from './html-text.mjs';
import {
  bytes, cell, footprintTable, integer, meter, overview, packageTable,
  page, projectAllocationCell, scopeTable, stat, storeTable, table,
} from './html.mjs';

const managers = ['npm', 'pnpm', 'yarn', 'bun'];

function lockLabel(t, key) {
  if (managers.includes(key)) return key;
  return key === 'mixed' ? t.mixed : t.noLock;
}

function coverage(t, report) {
  const { directories, installed, matchedProjects, skipped, summary, totals } = report;
  const count = (label, n) => stat(label, integer(n));
  const locks = [...managers, 'mixed', 'none'].filter(key => summary.lockfiles[key])
    .map(key => lockLabel(t, key) + ' ' + integer(summary.lockfiles[key])).join(' · ');
  const skippedCounts = ['excluded', 'links', 'otherVolumes', 'unavailable', 'depth']
    .map(key => count(t[key], skipped[key])).join('');
  return `<section class="groups">
    <div class="row caption"><h2>${t.coverage}</h2><span class="data">${t.directories} · ${integer(directories)}</span></div>
    <dl class="counts">${count(t.projects, summary.discovered)}${count(t.installed, installed)}${count(t.missing, summary.missing)}
      ${count(t.skippedInstall, summary.skippedInstalls)}${count(t.review, summary.review)}</dl>
    ${matchedProjects === undefined ? '' : `<p><strong>${t.folders} · ${integer(totals?.matchedFolders ?? 0)}</strong> / ${t.projects} · ${integer(matchedProjects)}</p>`}
    ${locks ? `<p>${t.lockfiles} · ${locks}</p>` : ''}
    <dl class="counts">${skippedCounts}</dl></section>`;
}

function projectList(t, { projects, ranking, totals }) {
  if (!projects.length && !ranking) return '';
  const copies = ranking?.by === 'extraCopyBytes';
  const store = ranking?.by === 'onlyHereStoreCopyBytes';
  const size = copies ? t.duplicates : store ? t.storeCopies : t.localLinks;
  const headers = [t.project, t.lockfiles, t.status];
  if (totals) headers.push(t.ids, size);
  const allocated = totals?.allocation !== undefined;
  if (allocated) headers.push(t.localAllocated);
  const rows = projects.map(row => {
    // Project numbers refer to discovery order even after ranking. No
    // arbitrary path, package, status or lockfile label reaches the page.
    const number = integer(row.id.slice('project-'.length));
    const title = 'project-' + number + (row.review ? ' · ' + t.review : '');
    const state = row.state === 'installed' ? t.installed : row.state === 'missing' ? t.missing : t.skippedInstall;
    const score = copies ? row.extraCopyBytes : store ? row.onlyHereStoreCopyBytes : row.onlyHereLinks?.withinScanBytes;
    const label = score === undefined ? `<th scope="row">${title}</th>` : meter(title, score, integer(row.uniqueFileBytes));
    const values = totals ? cell(t.ids, row.files === undefined ? '—' : bytes(row.uniqueFileBytes)) +
      cell(size, score === undefined ? '—' : bytes(score)) : '';
    return `<tr>${label}${cell(t.lockfiles, lockLabel(t, row.lockfile))}${cell(t.status, state)}${values}${allocated ? projectAllocationCell(t, row) : ''}</tr>`;
  });
  const omitted = ranking ? `<span class="data">${t.omitted} · ${integer(ranking.omitted)}</span>` : '';
  const assigned = ranking?.assignedBytes === undefined ? '' :
    `<p>${t.assigned} · ${bytes(ranking.assignedBytes)} / ${t.unassigned} · ${bytes(ranking.unassignedBytes)}${store ? ` (${t.projectSharing})` : ''}
    ${copies ? `<br>${t.baseline}` : ''}</p>`;
  return `<section class="groups breakdown"><div class="row caption"><h2 id="projects">${t.projectDetails}</h2>${omitted}</div>
    ${rows.length ? table('projects', headers, rows) : ''}${assigned}</section>`;
}

export function scanHtml(report, language) {
  const code = selectLocale(language, Object.keys(text));
  const t = text[code];
  const { totals, stoppedBy } = report;
  const limit = stoppedBy === 'projects' ? '--max-projects' : stoppedBy === 'directories' ? '--max-dirs' : '';
  const status = report.partial ? `<div class="status over"><strong>${t.partial}</strong> ${limit}</div>` : '';
  const mode = report.mode === 'discover' ? t.inventory : report.mode === 'measure' ? t.quick : t.full;
  let hero = '', details = '';
  if (totals) {
    const unique = integer(totals.uniqueFileBytes);
    const extra = totals.sameVolumeDuplicateBytes;
    const shared = totals.sharedAcrossProjects;
    hero = overview(t, totals, stat(t.ids, bytes(unique)) + stat(t.projectSharing, bytes(shared.bytes)));
    details = scopeTable(totals.linkScope, t, unique) + storeTable(totals, t) +
      footprintTable(totals, t, unique) + (extra === null ? '' : packageTable(totals, t, integer(extra)));
  }
  return page(code, t.scanTitle, mode, status + hero + coverage(t, report) + projectList(t, report) + details,
    { measured: Boolean(totals) });
}
