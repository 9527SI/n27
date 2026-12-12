// A declared optional dependency can replace a required entry. Repeated
// names across production and development still refer to one direct link.
export function* requiredPackages(pkg) {
  for (const kind of ['dependencies', 'devDependencies']) {
    for (const [name, spec] of Object.entries(pkg[kind] ?? {})) {
      if (!Object.hasOwn(pkg.optionalDependencies ?? {}, name)) yield { kind, name, spec };
    }
  }
}
