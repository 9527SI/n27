const docs = 'https://github.com/9527SI/n27';
export const homepage = 'https://9527si.github.io/n27/';
const arrow = '<svg aria-hidden="true"><use href="#arrow"/></svg>';
const down = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5"/></svg>';
const copy = '<svg aria-hidden="true" width="17" height="17"><use href="#copy-icon"/></svg>';

function diagram(t) {
  return `<svg class="scheme" role="img" viewBox="0 0 540 255" aria-label="${t.first} · TypeScript 5.9.3">
    <defs>
      <symbol id="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12h16m-7-7 7 7-7 7"/></symbol>
      <symbol id="copy-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="8" y="8" width="13" height="13" rx="3"/><path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9q0 2 2 2"/></symbol>
      <pattern id="dots" width="14" height="14" patternUnits="userSpaceOnUse">
        <circle cx="7" cy="7" r="1" fill="#a3b7d8" opacity=".17"/>
      </pattern>
      <g id="folder">
        <rect x="-74" width="148" height="61" rx="11" fill="#1c314c" stroke="#3e546f" stroke-width="1.2"/>
        <path d="M-55 22v-6h11l5 5h12v18h-28z" fill="#99bfff"/>
        <path d="M-55 25h28v14h-28z" fill="#c4dcff"/>
      </g>
      <g id="compiler" font-size="14" text-anchor="middle">
        <rect width="152" height="64" x="-76" rx="12" fill="currentColor"/>
        <text y="27" font-weight="700">typescript.js</text>
        <text y="46" font-size="12" opacity=".78">v5.9.3</text>
      </g>
    </defs>
    <rect width="540" height="255" fill="url(#dots)" rx="14"/>
    ${['web','api','tools'].map((name,i) => `<g transform="translate(${i*180+90} 22)">
      <use href="#folder"/>
      <text x="-16" y="27" fill="#fff" font-size="17" font-weight="700">${name}</text>
      <text x="-16" y="44" fill="#b9cde5" font-size="11.5">project-${i+1}</text>
    </g>`).join('')}
    <g class="when-copy" color="#263b56" fill="#eef5ff">
      <path d="M90 83v84M270 83v84M450 83v84" stroke="#93b1d5" stroke-width="2.5"/>
      ${[90,270,450].map(x=>`<use href="#compiler" x="${x}" y="167"/>`).join('')}
    </g>
    <g class="when-hardlink">
      <g stroke="#55e9b1" stroke-width="2.8" fill="none" stroke-linejoin="round">
        <path d="M90 83v23q0 17 17 17h146q17 0 17 16v28"/>
        <path d="M450 83v23q0 17-17 17H287q-17 0-17 16v28M270 83v84"/>
      </g>
      <use href="#compiler" x="270" y="167" color="#55e9b1" fill="#11243c"/>
      ${[90,270,450].map(x=>`<circle cx="${x}" cy="83" r="4" fill="#55e9b1"/>`).join('')}
    </g>
  </svg>`;
}

const format = n => (Number(n) / 1048576).toFixed(2);

const quantity = n => Number(n).toLocaleString('en-US');

function results(t, data, combined) {
  const a = data.copy, b = data.hardlink;
  const [copyTotal, linkedTotal] = [a, b].map(group =>
    combined ? group.store.combinedUniqueFileBytes : group.uniqueFileBytes);
  const [copyAllocated, linkedAllocated] = [a, b].map(group =>
    combined ? group.store.allocation.combinedBytes : group.allocation.bytes);
  const saved = format(BigInt(copyAllocated) - BigInt(linkedAllocated));
  const difference = combined ? data.combinedDifferenceBytes : data.uniqueFileDifferenceBytes;
  const note = combined ? t.storeNote.replace('{files}', quantity(b.store.sharedFiles))
    .replace('{bytes}', quantity(BigInt(linkedAllocated) - BigInt(b.allocation.bytes))) :
    t.projectNote.replace('{paths}', quantity(b.files));
  const rows = combined ? [
    [t.first, a.uniqueFileBytes, b.uniqueFileBytes],
    [t.storeSize, a.store.uniqueFileBytes, b.store.uniqueFileBytes],
    [t.overlap, a.store.sharedBytes, b.store.sharedBytes],
    [t.combined, copyTotal, linkedTotal],
    [t.matching, a.store.separateCopies.bytes, b.store.separateCopies.bytes],
    [t.compilerCopies, a.largestPackages[0].storeCopyBytes, b.largestPackages[0].storeCopyBytes],
  ] : [
    [t.pathsLabel, a.files, b.files],
    [t.logical, a.logicalBytes, b.logicalBytes],
    [t.size, copyTotal, linkedTotal],
    [t.reuse, a.hardlinkReuseBytes, b.hardlinkReuseBytes],
    [t.extra, a.sameVolumeDuplicateBytes, b.sameVolumeDuplicateBytes],
    [t.localAllocated, a.projects[0].sharing.withinProjectAllocatedBytes, b.projects[0].sharing.withinProjectAllocatedBytes],
  ];
  rows.push([t.allocated, copyAllocated, linkedAllocated, true]);
  const bar = (label, value) => `<div class="bar">
    <div><span>${label}</span><strong>${format(value)} MiB</strong></div>
    <svg viewBox="0 0 1000 10" preserveAspectRatio="none" aria-hidden="true">
      <rect width="${Math.round(Number(value) / Number(copyAllocated) * 1000)}" height="10"/>
    </svg>
  </div>`;
  return `<div class="${combined ? 'inc-store' : 'projects-only'}">
    <div class="bars">${bar(t.copies, copyAllocated)}${bar(t.linked, linkedAllocated)}
      <div class="gap">${t.blockDifference.replace('{delta}', '<strong>' + saved + ' MiB</strong>')}</div>
    </div>
    <p class="fine">${note} ${t.difference.replace('{delta}', format(difference))}</p>
    <table><caption>${t.exact} · ${combined ? t.withStore : t.only}</caption>
      <thead><tr><th scope="col">${t.metric}</th><th scope="col">${t.copies}</th><th scope="col">${t.linked}</th></tr></thead>
      <tbody>${rows.map(([label, left, right, total])=>`<tr${total ? ' class="total"' : ''}><th scope="row">${label}</th><td>${quantity(left)}</td><td>${quantity(right)}</td></tr>`).join('')}</tbody>
    </table>
  </div>`;
}

function budgetControl(t, data, command, id, label, min, initial, bytesFor) {
  return `<div class="limit" id="${id}" data-budget="${command}" hidden>
    <label for="${id}-mib">${label} <strong>${initial} MiB</strong></label>
    <input id="${id}-mib" type="range" aria-describedby="hint-${command}" min="${min}" max="128" value="${initial}" step="1" autocomplete="off">
    <small>${t.example} · <a href="#benchmark">${t.demo} ${arrow}</a></small>
    <div class="verdicts" aria-live="polite" data-pass="${t.pass}" data-over="${t.over}">
      ${[data.copy, data.hardlink].map(({store}, i) => `<span>${i ? t.linked : t.copies} · ${format(bytesFor(store))} MiB
        <b data-bytes="${bytesFor(store)}"></b></span>`).join('')}
    </div>
  </div>`;
}

const initialLimit = 32;
const hashLimitMiB = 64;
const commandOptions = {
  discover: 'scan ../projects --measure --progress --top 10 --largest-packages 5',
  duplicates: 'scan ../projects --duplicates --progress --top-copies 10 --top-packages 5',
  storecopies: 'scan ../projects --duplicates --lookup-store ../store --progress --top-store-copies 5',
  summary: 'scan ../projects --measure --progress --summary --largest-packages 5 --json',
  package: 'scan ../projects --measure --package typescript --progress',
  quick: 'audit --links-only --project-sharing --link-scope --redact ../web ../api',
  sizes: 'audit --links-only --largest-packages 5 --redact ../web ../api',
  scan: 'audit --top-packages 5 --redact ../web ../api',
  lookup: 'audit --lookup-store ../store --package typescript --project-sharing --redact ../web ../api',
  store: 'audit --links-only --include-store ../store --redact ../web ../api',
  budget: 'audit --links-only --include-store ../store --max-combined-bytes ' + initialLimit * 1048576 + ' --redact ../web ../api',
  matches: 'audit --include-store ../store --compare-store --project-sharing --largest-packages 5 --progress --max-store-copy-bytes 0 --redact ../web ../api',
  deployment: 'audit --links-only --package typescript --expect-folder absent --redact ../runtime',
  preflight: 'doctor --redact ../web ../api',
  installed: 'doctor --installed --redact ../web ../api',
  backups: 'backups --compare --redact ../web',
};

function supportsHtml(args) {
  return /^(scan|audit) /.test(args) && !args.includes(' --json');
}

function supportsAllocation(args) {
  return args.startsWith('audit ') || (args.startsWith('scan ') && / --(measure|duplicates)\b/.test(args));
}

function hashesFiles(args) {
  return args.startsWith('scan ') ? args.includes(' --duplicates') :
    args.startsWith('audit ') && !args.includes(' --links-only');
}

// Keep private scan switches out of the copyable examples until requested.
// Summary reports have no per-project paths to reveal.
function localFlags(args) {
  if (!args.startsWith('scan ')) return '';
  const flags = [];
  if (!args.includes(' --summary')) flags.push('--paths');
  if (/ --(?:largest|top)-packages /.test(args)) flags.push('--package-names');
  return ' data-local="' + flags.join(' ') + '"';
}

export function page(t, locale, release, data, packageVersion, asset) {
  const zh = locale !== 'en';
  const canonical = homepage + (zh ? 'zh-CN/' : '');
  const prefix = zh ? '../' : './';
  const version = release.version;
  const name = 'n27-inspect-' + version + '.mjs';
  const tag = docs + '/releases/tag/v' + version;
  const download = docs + '/releases/download/v' + version + '/';
  const guide = docs + (zh ? '/blob/main/docs/i18n/zh-CN.md' : '#installation');
  const brand = `<a class="brand" href="./" aria-label="N27"><img src="${prefix}mark.svg" width="38" height="38" alt="">N27</a>`;
  const top = zh ? t.result + ' ' + format(data.uniqueFileDifferenceBytes) + ' MiB' :
    format(data.uniqueFileDifferenceBytes) + ' MiB ' + t.result;
  const commandEntries = Object.entries(commandOptions);
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${t.description}">
<meta name="theme-color" content="#f8f9f6">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'">
<title>${t.title}</title>
<meta property="og:title" content="${t.title}">
<meta property="og:type" content="website">
<meta property="og:description" content="${t.description}">
<meta property="og:url" content="${canonical}">
<link rel="canonical" href="${canonical}">
<link rel="stylesheet" href="${prefix}${asset('style.css')}">
<link rel="icon" type="image/svg+xml" href="${prefix}mark.svg">
<link rel="alternate" hreflang="en" href="${homepage}">
<link rel="alternate" hreflang="zh-CN" href="${homepage}zh-CN/">
<link rel="alternate" hreflang="x-default" href="${homepage}">
<script src="${prefix}${asset('ui.js')}" defer></script>
</head>
<body>
<header class="shell"><nav>${brand}
  <div class="menu"><a href="#agents">${t.agents}</a><a href="#benchmark">${t.demo}</a><a href="#try">${t.start}</a><a href="${guide}">${t.docs}</a></div>
  <div class="links"><a href="${t.other}" lang="${zh?'en':'zh-CN'}">${t.language}</a><a class="github" href="${docs}">GitHub ${arrow}</a></div>
</nav></header>
<main class="shell">
  <section class="hero">
    <div class="intro">
      <div class="kicker"><i></i>${t.tag}</div>
      <h1>${t.heading1}<br><em>${t.heading2}</em></h1>
      <p>${t.body.replace('node_modules','<code>node_modules</code>')}</p>
      <div class="actions"><a class="button" href="#inspect">${t.cta} ${arrow}</a>
        <a class="simple" href="#optimize">${t.optimize} ${arrow}</a></div>
      <small>${t.note} <a href="#offline">${t.agentInstall}</a> · <a href="#agents">${t.agents}</a></small>
      <small id="try"><strong>${t.trial}</strong> ${t.trialNote}
        <code id="npm-try">npm exec --ignore-scripts -- @9527si/n27@${packageVersion} demo</code>
      </small>
    </div>
    <figure class="lab" data-mode="hardlink" aria-labelledby="lab-name">
      <div class="lab-head">
        <span id="lab-name">${t.experiment}</span>
        <div class="switch" role="group" aria-label="${t.experiment}">
          <button type="button" data-select="copy" aria-pressed="false">${t.copies}</button>
          <button type="button" data-select="hardlink" aria-pressed="true">${t.linked}</button>
        </div>
      </div>
      ${diagram(t)}
      <div class="metrics">
        <div aria-live="polite" aria-atomic="true">
          <small>${t.ids}</small>
          <div class="number"><b class="when-hardlink">${format(data.hardlink.uniqueFileBytes)}</b><b class="when-copy">${format(data.copy.uniqueFileBytes)}</b> MiB</div>
        </div>
        <div class="delta"><span class="when-hardlink">${top}</span><span class="when-copy">${t.resultBase}</span></div>
      </div>
      <div class="metadata"><span>${t.source}</span><span>${data.hardlink.files} ${t.paths}</span>
        <a class="when-hardlink" href="hardlink.html">${t.report} ${arrow}</a>
        <a class="when-copy" href="copy.html">${t.report} ${arrow}</a></div>
    </figure>
  </section>
  <section class="band" id="inspect">
    <div class="text">
      <div class="kicker">${t.readOnly} / ${release.bytes.toLocaleString('en-US')} B</div>
      <h2>${t.compare}</h2>
      <p>${t.scanIntro}</p>
      <div class="actions"><a class="button" href="${download+name}">${t.download} ${down}</a>
        <a class="simple" href="${docs}/blob/main/docs/releases.md#verify-a-download">${t.verify} ${arrow}</a></div>
      <details><summary>${t.hashLabel}</summary><code>${release.inspect}</code></details>
      <p class="fine"><a href="${docs}/blob/main/docs/inspect.md#use-the-single-file-as-a-library">${t.library} ${arrow}</a></p>
    </div>
    <div class="try">
      <div class="options" role="group" aria-label="${t.command}">
        ${commandEntries.map(([id,args],i)=>`<button type="button" aria-pressed="${i===0}" id="${id}"${supportsHtml(args) ? ' data-html' : ''}${supportsAllocation(args) ? ' data-blocks' : ''}${hashesFiles(args) ? ' data-hash' : ''}>${t[id]}</button>`).join('')}
      </div>
      ${budgetControl(t, data, 'budget', 'limit', t.limitLabel, 1, initialLimit, store => store.combinedUniqueFileBytes)}
      ${budgetControl(t, data, 'matches', 'copy-limit', t.copyLimit, 0, 0, store => store.separateCopies.bytes)}
      <div class="terminal">
        <div><span class="term-icon" aria-hidden="true">&gt;_</span> <span>${t.command}</span>
          <button type="button" id="copy" data-done="${t.copied}" data-fail="${t.failed}">${copy}<span aria-live="polite">${t.copy}</span></button></div>
        ${commandEntries.map(([id,args],i)=>`<code id="cmd-${id}"${localFlags(args)}${i?' hidden':''}>node ${name} ${args}</code>`).join('')}
      </div>
      <div class="redaction">
        <label><input id="redact" type="checkbox" autocomplete="off" checked disabled>${t.redact}</label>
        <label><input id="exclude" type="checkbox" autocomplete="off" disabled>${t.exclude}</label>
        <label><input id="allocation" type="checkbox" autocomplete="off" aria-describedby="block-note" disabled><span id="block-label" data-project="${t.allocation}" data-store="${t.storeAllocation}">${t.allocation}</span></label>
        <label><input id="limit-reads" type="checkbox" autocomplete="off" value="--max-read-bytes ${hashLimitMiB * 1048576}" disabled>${t.limitReads} ${hashLimitMiB} MiB</label>
        <label><input id="html" type="checkbox" autocomplete="off" disabled>${t.offlineHtml}</label>
        <a hidden id="save" href="${docs}/blob/main/docs/audit.md#offline-html-report">${t.save}</a>
        <a hidden id="excluded" href="${docs}/blob/main/docs/audit.md#exclude-project-folders">${t.excluded}</a>
        <a hidden id="read-note" href="${docs}/blob/main/docs/audit.md#limit-content-reads">${t.readNote}</a>
        <a hidden id="block-note" href="${docs}/blob/main/docs/${zh ? 'zh-CN/performance.md#项目文件分配量' : 'audit.md#project-file-allocation'}">${t.blockNote}</a>
        <a hidden id="store-block-note" href="${docs}/blob/main/docs/${zh ? 'zh-CN/performance.md#合计项目和仓库的分配量' : 'audit.md#project-and-store-allocation'}">${t.storeBlockNote}</a>
        <span id="scope" role="status" data-hidden="${t.private}" data-visible="${t.local}">${t.private}</span>
      </div>
      <div class="hints" aria-live="polite">${commandEntries.map(([id],i)=>`<p id="hint-${id}"${i?' hidden':''}>${t[id+'Hint']}</p>`).join('')}</div>
      <small>${t.privacy}</small>
    </div>
  </section>
  <section class="band" id="optimize">
    <div class="text">
      <div class="kicker">N27 CLI / GitHub ${version}</div>
      <h2>${t.optimizeTitle}</h2>
      <p>${t.optimizeLead}</p>
      <div class="actions"><a class="button" href="${tag}">${t.cliPreview} ${arrow}</a>
        <a class="simple" href="${docs}/blob/main/docs/${zh ? 'zh-CN/' : ''}optimize.md">${t.undoGuide} ${arrow}</a>
        <a class="simple" href="${docs}/blob/main/docs/${zh ? 'zh-CN/performance.md#已有-npm-项目的净节省' : 'performance.md#existing-npm-installs'}">${t.recoveryTest}</a></div>
    </div>
    <div class="setup">
      <div class="terminal">
        <div><span>${t.noWrite}</span></div>
        <code>n27 optimize ./projects --preview</code>
      </div>
      <p class="fine">${t.confirm}</p>
      <details><summary>${t.personal}</summary>
        <p>${t.personalLead}</p><code>n27 optimize ./projects --personal --consolidate --preview</code></details>
      <details><summary>${t.tryUndo}</summary>
        <p>${t.demoShare}</p><code>n27 demo --share</code></details>
    </div>
  </section>
  <section class="band" id="agents">
    <div class="text">
      <div class="kicker">Codex / Claude Code</div>
      <h2>${t.agentTitle}</h2>
      <p>${t.agentLead}</p>
      <div class="actions"><a class="button" href="#offline">${t.agentInstall} ${arrow}</a>
        <a class="simple" href="${docs}/blob/main/docs/${zh ? 'zh-CN/' : ''}agents.md">${t.agentGuide} ${arrow}</a></div>
      <p class="fine">${t.agentNote}</p>
    </div>
    <div class="setup" data-copy="${t.copyShort}">
      <fieldset class="range">
        <legend>${t.agents}</legend>
        <label><input type="radio" name="agent" value="codex" autocomplete="off" checked>Codex</label>
        <label><input type="radio" name="agent" value="claude" autocomplete="off">Claude Code</label>
      </fieldset>
      <div class="instructions">
        <span>1 · ${t.previewSkill}</span>
        <code><span class="codex">n27 skill install</span><span class="claude">n27 skill install --agent claude</span></code>
        <details><summary>2 · ${t.applySkill}</summary>
          <code><span class="codex">n27 skill install --apply</span><span class="claude">n27 skill install --agent claude --apply</span></code></details>
        <details><summary>3 · ${t.statusSkill}</summary>
          <code><span class="codex">n27 skill status</span><span class="claude">n27 skill status --agent claude</span></code></details>
        <details><summary>${t.updatePreview}</summary>
          <code><span class="codex">n27 skill update</span><span class="claude">n27 skill update --agent claude</span></code></details>
      </div>
      <strong>${t.tryPrompt}</strong>
      <blockquote>${t.demoPrompt}</blockquote>
      <p class="fine">${t.demoResult}</p>
      <details><summary>${t.createPrompt}</summary><blockquote>${t.prompt}</blockquote></details>
      <details id="agent-scan"><summary>${t.checkPrompt}</summary>
        <p class="fine">${t.agentPaths}</p>
        <div class="redaction">
          <label><input type="checkbox" id="agent-skip" autocomplete="off" disabled>${t.exclude}</label>
          <label><input type="checkbox" id="agent-hash" autocomplete="off" value="--duplicates --top-packages 5 --max-read-bytes ${hashLimitMiB * 1048576}" disabled>${t.agentCompare} ${hashLimitMiB} MiB</label>
        </div>
        <blockquote>${t.agentScope} scan ./projects --summary --json --measure --largest-packages 5</blockquote>
      </details>
      <details id="agent-projects"><summary>${t.projectPrompt}</summary>
        <p class="fine">${t.projectPaths}</p>
        <blockquote>${t.projectScope} audit --links-only --allocation --project-sharing --link-scope --redact --json ./web ./api</blockquote>
      </details>
      <details id="agent-store"><summary>${t.storePrompt}</summary>
        <p class="fine">${t.storePaths}</p>
        <blockquote>${t.storeScope} audit --links-only --allocation --include-store ./store --redact --json ./web ./api</blockquote>
      </details>
    </div>
  </section>
  <section class="band" id="benchmark">
    <div class="text">
      <div class="kicker">Windows · NTFS · Node.js ${data.node.slice(1)}</div>
      <h2>${t.benchTitle}</h2>
      <p>${t.benchLead}</p>
      <p class="fine">${t.scope}</p>
      <div class="actions">
        <a class="simple" href="${docs}/blob/main/docs/${zh ? 'zh-CN/performance.md#复制与硬链接' : 'performance.md#file-sharing'}">${t.reproduce}</a>
        <a class="simple" href="${docs}/blob/main/docs/${zh ? 'zh-CN/performance.md#两个-typescript-版本' : 'performance.md#two-typescript-versions'}">${t.versions}</a>
      </div>
    </div>
    <div class="numbers">
      <fieldset class="range">
        <legend>${t.chooseScope}</legend>
        <label><input type="radio" name="range" checked>${t.only}</label>
        <label><input type="radio" name="range" id="including-store">${t.withStore}</label>
      </fieldset>
      <div class="measures" aria-live="polite">
        ${results(t,data,false)}
        ${results(t,data,true)}
      </div>
      <div class="report-links"><a href="copy.html">${t.copies} ${arrow}</a><a href="hardlink.html">${t.linked} ${arrow}</a></div>
    </div>
  </section>
  <section class="band" id="ci">
    <div class="text">
      <div class="kicker">GitHub Actions / v1.1.0</div>
      <h2>${t.ciTitle}</h2>
      <p>${t.ciLead}</p>
      <div class="actions"><a class="button" href="https://github.com/marketplace/actions/n27-dependency-disk-audit">GitHub Marketplace ${arrow}</a>
        <a class="simple" href="${docs}/blob/main/docs/github-action.md">${t.ciGuide} ${arrow}</a></div>
    </div>
    <div class="setup">
      <div class="terminal">
        <div><span>YAML</span>
          <button type="button" id="copy-step" data-done="${t.copied}" data-fail="${t.failed}">${copy}<span aria-live="polite">${t.copyStep}</span></button></div>
        <code id="step">- name: Measure node_modules
  uses: 9527SI/n27-action@7cb1e8982299b61ccabf892bd045160a1c09f107 # v1.1.0</code>
      </div>
      <p class="fine">${t.ciNote}</p>
    </div>
  </section>
  <section class="closing" id="offline">
    <div><div class="kicker">N27 / ${t.edition} ${version}</div>
    <h2>${t.full}</h2>
    <p><a href="https://www.npmjs.com/package/@9527si/n27/v/${packageVersion}">npm ↗</a> · ${t.checkName}<br>
      <code id="npm-install">npm install -g --ignore-scripts @9527si/n27@${packageVersion}</code></p>
    <p>${t.offline.replace('{cmd}', '<code>n27 demo</code>')}</p>
    <p id="runtime">${t.runtime.replace('{cmd}', '<code>n27 runtime ../runtime --report-size</code>')}
      <a href="${docs}/blob/main/docs/migration.md#prepare-an-offline-runtime">${t.runtimeGuide} ${arrow}</a></p>
    <p class="fine">${t.fullBody}</p></div>
    <div class="buttons"><a class="button" href="${guide}">${t.more} ${arrow}</a>
    <a class="simple" href="${tag}">${t.release} ${arrow}</a></div>
  </section>
</main>
<footer class="shell">${brand}<a href="#ci">${t.actions}</a><a href="${docs}/issues/new/choose">${t.issue}</a><a href="${docs}/blob/main/LICENSE">${t.license}</a><a href="${prefix}sitemap.xml">${t.sitemap}</a></footer>
</body>
</html>`;
}
