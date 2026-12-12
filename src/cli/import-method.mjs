const methods = ['auto', 'hardlink', 'copy', 'clone', 'clone-or-copy'];
export const methodUsage = '--import-method ' + methods.join('|');

// Extract the N27 option before validating package specs and forwarded flags.
// Only a known enum can reach the package manager's configuration.
export function splitImportMethod(input, volume) {
  const args = [];
  let method;
  for (let i = 0; i < input.length; i++) {
    const arg = input[i];
    if (arg !== '--import-method' && !arg.startsWith('--import-method=')) {
      args.push(arg);
      continue;
    }
    if (method) throw new Error('Pass --import-method only once.');
    method = arg === '--import-method' ? input[++i] : arg.slice('--import-method='.length);
    if (!methods.includes(method)) throw new Error('Use ' + methodUsage + '.');
  }
  if (method === 'hardlink' && volume === 'different') {
    throw new Error('Hard links require a store on the project volume. Check N27_STORE_DIR with n27 doctor.');
  }
  return { args, method };
}
