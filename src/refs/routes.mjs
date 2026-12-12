import { isPackageName } from '../package-name.mjs';

const maxOrigins = 5;
const maxNames = 8;

// Keep one link per visited edge while descending, even for deep graphs.
// Only the keys pnpm used to introduce the dependency belong in a route.
// The report already shows the resolved name and version of the target.
export function step(parent, section, key) {
  const name = isPackageName(key) ? key : null;
  return {
    parent, name, section: parent ? parent.section : section,
    origin: parent ? parent.origin : name, depth: parent ? parent.depth + 1 : 1,
  };
}

function example(last) {
  const names = [];
  let cursor = last;
  while (cursor.parent && names.length < maxNames - 1) {
    names.push(cursor.name);
    cursor = cursor.parent;
  }
  names.push(last.origin);
  names.reverse();
  return { section: last.section, names, omitted: last.depth - names.length };
}

function compare(a, b) {
  const diff = (a.omitted + a.names.length) - (b.omitted + b.names.length);
  if (diff) return diff;
  const left = a.section + ':' + a.names.join('>');
  const right = b.section + ':' + b.names.join('>');
  return left < right ? -1 : left > right ? 1 : 0;
}

// Retain a short example per top-level declaration. Limit both the number
// and length of examples without cutting off the underlying graph traversal.
export class Routes {
  #examples = [];
  #more = false;

  add(last) {
    const row = example(last);
    const rows = this.#examples;
    const index = rows.findIndex(r => r.section === row.section && r.names[0] === row.names[0]);
    if (index >= 0) {
      if (compare(rows[index], row) <= 0) return;
      rows[index] = row;
    } else rows.push(row);
    rows.sort(compare);
    if (rows.length > maxOrigins) {
      rows.pop();
      this.#more = true;
    }
  }

  report(label) {
    return {
      via: this.#examples.map(({ section, names, omitted }) => ({
        section, names: names.map(name => name && label(name)), omitted,
      })),
      moreVia: this.#more,
    };
  }
}

export function describeRoutes(use) {
  const lines = [];
  for (const { section, names, omitted } of use.via) {
    const steps = names.map(name => name ?? '?');
    if (omitted) steps.splice(1, 0, '[' + omitted + ' omitted]');
    lines.push('    ' + section + '  ' + steps.join(' > '));
  }
  if (use.moreVia) lines.push('    More top-level dependencies omitted.');
  return lines;
}
