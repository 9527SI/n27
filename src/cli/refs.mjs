import { parseRefsArgs, printRefs, refs } from '../refs/index.mjs';
import { childProjects } from './children.mjs';

export async function runRefs(args) {
  const options = parseRefsArgs(args);
  let report;
  try {
    const roots = options.children ? childProjects(options.roots, { pnpm: true }) : options.roots;
    report = await refs(roots, options.filter, undefined, options);
  } catch (error) {
    if (!options.redact) throw error;
    throw new Error('Reference check failed. Check installed pnpm projects and the engine. Omit --redact locally for details.');
  }
  console.log(options.json ? JSON.stringify(report, null, 2) : printRefs(report));
}
