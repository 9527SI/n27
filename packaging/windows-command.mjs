const releaseId = /^[a-z0-9][a-z0-9.-]*-[a-z0-9]{6}$/i;
const engineId = /^pnpm-\d+\.\d+\.\d+-[a-z0-9]{6}$/i;
const header = "// N27 managed entry point\nimport '../releases/";
const footer = "/bin/n27.mjs';\n";

// Earlier installers used a single directory. A managed engine adds one
// parent component. Never accept arbitrary path fragments from a launcher.
function valid(id) {
  if (typeof id !== 'string') return false;
  const parts = id.split('/');
  return releaseId.test(parts.at(-1)) &&
    (parts.length === 1 || (parts.length === 2 && engineId.test(parts[0])));
}

export function renderCommand(id) {
  if (!valid(id)) throw new Error('Invalid release folder.');
  return header + id + footer;
}

export function parseCommand(text) {
  const id = text.slice(header.length, -footer.length);
  if (!valid(id) || text !== renderCommand(id)) {
    throw new Error('Not overwriting an unmanaged or edited n27.mjs. Choose a separate --dir.');
  }
  return id;
}
