// The order also defines the lines of SHA256SUMS. Preserve the original
// inventories so newer download checks can still validate older previews.
export function releaseFiles(version) {
  const match = typeof version === 'string' && /^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(?:-alpha\.(0|[1-9]\d*))?$/.exec(version);
  if (!match) throw new Error('Invalid N27 release version.');
  const revision = match[1] === '0.1.0' && match[2] !== undefined ? Number(match[2]) : Infinity;
  const inspect = 'n27-inspect-' + version;
  const files = [];
  if (revision >= 5) files.push(inspect + '.mjs');
  if (revision >= 16) files.push(inspect + '.d.mts');
  files.push('n27-' + version + '.tgz', 'n27-windows-' + version + '.zip');
  return files;
}
