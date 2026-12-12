import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { checkStandalone } from '../project.mjs';

// Only generated examples use this environment. Normal installations must
// keep the project's registry, credentials and user configuration.
export function fixtureEnvironment(root, { online = false } = {}) {
  checkStandalone(root, {});
  const home = join(root, 'home');
  mkdirSync(home);
  const user = join(home, 'user.npmrc');
  const global = join(home, 'global.npmrc');
  for (const path of [user, global]) writeFileSync(path, '', { flag: 'wx' });
  return {
    ...(process.platform === 'win32' && { SystemRoot: process.env.SystemRoot }),
    PATH: dirname(process.execPath), CI: 'true', NODE_DISABLE_COMPILE_CACHE: '1',
    HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, XDG_CONFIG_HOME: home,
    XDG_CACHE_HOME: home, XDG_DATA_HOME: home, XDG_STATE_HOME: home,
    TMP: home, TEMP: home, TMPDIR: home, N27_STORE_DIR: join(root, 'store'),
    npm_config_userconfig: user, npm_config_globalconfig: global,
    npm_config_cache_dir: join(home, 'metadata'), npm_config_cache: join(home, 'cache'),
    ...(online
      ? { npm_config_registry: 'https://registry.npmjs.org/', npm_config_fetch_retries: '2' }
      : { npm_config_offline: 'true', npm_config_fetch_retries: '0' }),
  };
}
