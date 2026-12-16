import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { existsSync } from 'node:fs';

// Node's Windows stat omits ACLs and named streams. Keep path data out of
// command text, profiles and module searches, and don't parse localized output.
const windows = String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
$paths=ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
$user=[Security.Principal.WindowsIdentity]::GetCurrent().User
foreach($p in $paths) {
  try {
    $f=[IO.FileInfo]::new($p)
    if (($f.Attributes -band (-bnot 160)) -ne 0) { [Console]::WriteLine('-'); continue }
    $security=[IO.File]::GetAccessControl($p)
    $owned=$user.Equals($security.GetOwner([Security.Principal.SecurityIdentifier]))
    if ($security.AreAccessRulesProtected -or
        $security.GetAccessRules($true,$false,[Security.Principal.SecurityIdentifier]).Count) {
      [Console]::WriteLine('-'); continue
    }
    $streams=@(Get-Item -LiteralPath $p -Force -Stream '*')
    if ($streams.Length -ne 1 -or $streams[0].Stream -ne ':$DATA') { [Console]::WriteLine('-'); continue }
    $acl=$security.GetSecurityDescriptorBinaryForm()
    $access=$security.GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Access)
    [Console]::WriteLine(([int]$owned).ToString()+'|'+([int]$f.Attributes).ToString()+'-'+$access+'|'+[Convert]::ToBase64String($acl))
  } catch { [Console]::WriteLine('-') }
}
`;

const unix = String.raw`
import json, os, sys
for p in json.load(sys.stdin.buffer):
    try:
        s = os.lstat(p)
        print('-' if s.st_uid != os.geteuid() or s.st_gid != os.getegid() or os.listxattr(p, follow_symlinks=False) else 'plain')
    except OSError:
        print('-')
`;

// Fail closed instead of dropping an ACL, an alternate stream or an xattr.
// A system Python is only needed on POSIX for the apply/undo metadata check.
export function metadata(paths, foreign = false) {
  if (!paths.length) return [];
  const win = process.platform === 'win32';
  const tool = win ? join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') :
    ['/usr/bin/python3', '/usr/local/bin/python3'].find(path => existsSync(path));
  if (!tool) throw new Error('Sharing requires system Python 3 to check extended attributes.');
  const args = win ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', windows] : ['-I', '-S', '-c', unix];
  const result = spawnSync(tool, args, {
    input: JSON.stringify(paths), encoding: 'utf8', windowsHide: true, timeout: 120000,
    maxBuffer: 16 * 1024 * 1024, cwd: dirname(tool),
    ...(win && { env: { ...process.env, PSModulePath: join(dirname(tool), 'Modules') } }),
  });
  const values = result.stdout?.trim().split(/\r?\n/);
  if (result.status !== 0 || result.error || values?.length !== paths.length || values.some(s => !s)) {
    throw new Error('Unable to verify file permissions and alternate data. No unverified files will be shared.');
  }
  return values.map(v => v === '-' || (!foreign && v.startsWith('0|')) ? null : v);
}

export const foreignOwner = value => value?.startsWith('0|');
export const access = value => value?.split('|')[1] ?? value;
