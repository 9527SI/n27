const releaseId = /^[a-z0-9.-]+-[a-z0-9]{6}$/i;

export function renderCommand(id) {
  if (!releaseId.test(id)) throw new Error('Invalid release folder.');
  return "// N27 managed entry point\nimport '../releases/" + id + "/bin/n27.mjs';\n";
}

export function parseCommand(text) {
  const id = text.split('/releases/')[1]?.split('/')[0];
  if (!id || !releaseId.test(id) || text !== renderCommand(id)) {
    throw new Error('Not overwriting an unmanaged or edited n27.mjs. Choose a separate --dir.');
  }
  return id;
}
