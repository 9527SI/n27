import { isPackageName } from './package-name.mjs';

const decoder = new TextDecoder('utf-8', { fatal: true });

export function plainVersion(version) {
  return typeof version === 'string' && /^[A-Za-z0-9][A-Za-z0-9._+-]{0,149}$/.test(version) ? version : null;
}

export function packageIdentity(data, local = false) {
  let installed;
  try { installed = JSON.parse(decoder.decode(data)); }
  catch { return { issue: 'invalid-json' }; }
  const version = plainVersion(installed?.version);
  return (version || (local && installed?.version === undefined)) && isPackageName(installed?.name)
    ? { name: installed.name, version } : { issue: 'invalid-identity' };
}

// Only accept potential DOS short names in place of known components
// on the same drive. The caller must verify each alias before using it.
export function shortPrefix(parts, path) {
  if (path.length > 32767) return null;
  const names = path.split(/[\\/]/);
  if (!/^[a-z]:$/i.test(parts[0]) || names.length <= parts.length ||
      names[0].toLowerCase() !== parts[0].toLowerCase() || names.includes('..')) return null;
  const prefix = names.slice(0, parts.length);
  if (prefix.some((name, i) => name.toLowerCase() !== parts[i].toLowerCase() &&
      !/^(?=.{1,8}(?:\.|$))[^. :"*?<>|]{1,6}~[0-9]{1,6}(?:\.[^. :"*?<>|]{1,3})?$/.test(name))) return null;
  return { prefix, tail: names.slice(parts.length) };
}
