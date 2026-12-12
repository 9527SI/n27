// Keep npm's own retries scoped to registry reads, with room left in
// the build timeout. A failed install or integrity check fails the job.
export const buildInstallArgs = [
  'ci', '--omit=optional', '--no-bin-links', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline',
  '--fetch-retries=4', '--fetch-retry-factor=2', '--fetch-retry-mintimeout=2000',
  '--fetch-retry-maxtimeout=16000', '--fetch-timeout=25000', '--loglevel=error', '--color=false',
];

// Never print arbitrary diagnostics, URLs, local paths or spawn arguments.
const known = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'ENOTFOUND', 'ETIMEDOUT', 'ESOCKETTIMEDOUT',
  'ERR_SOCKET_TIMEOUT', 'FETCH_ERROR', 'ENETUNREACH', 'EHOSTUNREACH', 'CERT_HAS_EXPIRED',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN', 'EINTEGRITY', 'EUSAGE',
  'EACCES', 'EPERM', 'ENOSPC', 'ENOBUFS', 'ENOENT', 'EBADENGINE', 'ERESOLVE', 'ENOTCACHED',
]);

export function buildInstallError({ status, stderr, error }) {
  const code = error?.code ?? /^npm (?:error|ERR!) code ([A-Z0-9_]+)\r?$/m.exec(stderr)?.[1];
  const reason = known.has(code) || /^E[45]\d\d$/.test(code) ? code :
    Number.isInteger(status) ? 'exit ' + status : 'interrupted';
  return new Error('Could not install the locked Inspect build tools (' + reason + ').');
}
