import assert from 'node:assert/strict';
import test from 'node:test';
import { auditHtml } from '../../src/audit/html.mjs';
import { text } from '../../src/audit/html-text.mjs';
import { printAudit } from '../../src/cli/audit.mjs';

const hidden = 'private<script>untrusted()</script>';
const report = {
  projects: [{ root: 'project-1', files: 2, logicalBytes: '300' }],
  logicalBytes: '300', uniqueFileBytes: '300', hardlinkReuseBytes: '0', sameVolumeDuplicateBytes: null,
  allocation: { uniqueFiles: 2, bytes: '8192' },
  store: {
    files: 4, logicalBytes: '450', uniqueFileBytes: '350', sharedFiles: 1, sharedBytes: '100',
    combinedUniqueFileBytes: '550', path: hidden,
    allocation: { uniqueFiles: 3, bytes: '12288', sharedBytes: '4096', combinedBytes: '16384', name: hidden },
  },
};

function panel(input, language = 'en') {
  return auditHtml(input, { language }).split('id="store-summary"')[1].split('</section>')[0];
}

test('text separates combined length, allocated blocks and hard-link overlap', () => {
  const output = printAudit(report);
  assert.match(output, /Projects and store combined by unique file ID: 550 B/);
  assert.match(output, /Allocated in store files: 12288 B .* across 3 unique file IDs/);
  assert.match(output, /Allocation shared with projects: 4096 B/);
  assert.match(output, /Combined allocation for projects and store \(shared IDs counted once\): 16384 B/);
  assert.doesNotMatch(output, /private|untrusted/);
});

test('each language labels project, store, shared and combined allocation in order and hides names', () => {
  const input = { ...report, projects: [{ ...report.projects[0], root: hidden }] };
  for (const [language, t] of Object.entries(text)) {
    const html = panel(input, language);
    assert(html.includes('<th scope="col">' + t.allocatedById + '</th>'), language);
    const rows = html.split('<tbody>')[1].split('</tr>').slice(0, 4);
    for (const [i, value] of ['8192', '12288', '4096', '16384'].entries()) {
      assert(rows[i].includes(t.allocatedById) && rows[i].includes(value + ' B'), language);
    }
    assert.doesNotMatch(html, /private|untrusted|undefined|NaN/);
  }
  for (const key of ['bytes', 'sharedBytes', 'combinedBytes']) {
    const allocation = { ...report.store.allocation, [key]: hidden };
    assert.throws(() => panel({ ...report, store: { ...report.store, allocation } }));
  }
});

test('absent, unavailable and zero allocations render differently', () => {
  const input = structuredClone(report);
  delete input.store.allocation;
  assert(!panel(input).includes(text.en.allocatedById));
  assert.doesNotMatch(printAudit(input), /Allocated in store files|combined allocation/i);
  input.store.allocation = null;
  assert.match(printAudit(input), /Store and combined allocation unavailable/);
  const html = panel(input);
  assert.match(html, /8192\sB/);
  assert.equal(html.match(/Allocated by file ID<\/span>—/g).length, 3);
  input.store.allocation = { uniqueFiles: 3, bytes: '0', sharedBytes: '0', combinedBytes: '8192' };
  assert.match(printAudit(input), /Allocation shared with projects: 0 B/);
  assert.equal(panel(input).match(/Allocated by file ID<\/span>0\sB/g).length, 2);
});
