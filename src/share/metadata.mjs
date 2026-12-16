import { spawnSync } from 'node:child_process';
import { dirname, isAbsolute, join } from 'node:path';
import { existsSync } from 'node:fs';

// Node's Windows stat omits ACLs and named streams. Keep path data out of
// command text, profiles and module searches, and don't parse localized output.
const windows = String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
$paths=ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())
# Match the default owner for a file created by this token. Elevated
# processes can create files owned by a group instead of the user SID.
$owner=[Security.Principal.WindowsIdentity]::GetCurrent().Owner
$core=$PSVersionTable.PSEdition -eq 'Core'
foreach($p in $paths) {
  try {
    $f=[IO.FileInfo]::new($p)
    if (($f.Attributes -band (-bnot 160)) -ne 0) { [Console]::WriteLine('-'); continue }
    $security=if ($core) { [IO.FileSystemAclExtensions]::GetAccessControl($f) }
              else { [IO.File]::GetAccessControl($p) }
    $owned=$owner.Equals($security.GetOwner([Security.Principal.SecurityIdentifier]))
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
if sys.platform == 'darwin':
    # Apple Python does not expose os.listxattr. Check native attributes,
    # file flags and extended ACLs independently without following links.
    import ctypes as c, errno
    libc = c.CDLL(None, use_errno=True)
    libc.listxattr.argtypes = [c.c_char_p, c.c_void_p, c.c_size_t, c.c_int]
    libc.listxattr.restype = c.c_ssize_t
    libc.acl_get_link_np.argtypes = [c.c_char_p, c.c_int]
    libc.acl_get_link_np.restype = c.c_void_p
    libc.acl_free.argtypes = [c.c_void_p]
    XATTR_NOFOLLOW, ACL_TYPE_EXTENDED = 1, 0x100
    def special(p, s):
        path = os.fsencode(p)
        if s.st_flags or libc.listxattr(path, None, 0, XATTR_NOFOLLOW) != 0:
            return True
        c.set_errno(0)
        acl = libc.acl_get_link_np(path, ACL_TYPE_EXTENDED)
        if acl:
            libc.acl_free(acl)
            return True
        return c.get_errno() != errno.ENOENT
else:
    def special(p, s):
        return not hasattr(os, 'listxattr') or os.listxattr(p, follow_symlinks=False)
for p in json.load(sys.stdin.buffer):
    try:
        s = os.lstat(p)
        print('-' if s.st_uid != os.geteuid() or s.st_gid != os.getegid() or special(p, s) else 'plain')
    except OSError:
        print('-')
`;

// Windows PowerShell can take over 20 seconds to start on Arm64.
// Never search PATH or resolve a PowerShell executable in a project.
export function windowsShell() {
  const pf = process.env.ProgramFiles;
  if (process.arch === 'arm64' && pf && isAbsolute(pf)) {
    const modern = join(pf, 'PowerShell', '7', 'pwsh.exe');
    if (existsSync(modern)) return modern;
  }
  return join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

// Fail closed instead of dropping an ACL, an alternate stream or an xattr.
// A system Python is only needed on POSIX for the apply/undo metadata check.
export function metadata(paths, foreign = false) {
  if (!paths.length) return [];
  const win = process.platform === 'win32';
  const tool = win ? windowsShell() :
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
