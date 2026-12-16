import { isAbsolute, relative, resolve, sep } from 'node:path';
import { ntfsCommon, runNtfs, fileTime } from './ntfs.mjs';

// The directory grants full control to its owner. Objects inherit only
// read/execute, delete, synchronize and write-attributes. A tool may replace a
// dependency path but cannot truncate shared data by opening it for writing.
// Never set an ACL on an existing object or change a project's permissions.
const program = ntfsCommon + String.raw`
  [StructLayout(LayoutKind.Sequential)]
  struct Attributes {
    public int Length;
    public IntPtr Descriptor;
    public int Inherit;
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
  static extern bool CreateDirectoryW(string path, ref Attributes attrs);
  [DllImport("advapi32.dll")]
  static extern bool GetKernelObjectSecurity(SafeFileHandle h, uint flags, [Out] byte[] data, int length, out int needed);

  static SecurityIdentifier user;
  const int objectMask = 0x1301a9;
  static byte[] security = new byte[65536];
  static RawSecurityDescriptor Descriptor(SafeFileHandle h, out string fingerprint) {
    int length;
    if (!GetKernelObjectSecurity(h, 7, security, security.Length, out length)) {
      fingerprint = null;
      return null;
    }
    using (var sha = SHA256.Create()) {
      fingerprint = BitConverter.ToString(sha.ComputeHash(security, 0, length)).Replace("-", "").ToLowerInvariant();
    }
    return new RawSecurityDescriptor(security, 0);
  }

  static bool Private(RawSecurityDescriptor sd, bool dir) {
    if (sd == null || sd.Owner != user || sd.DiscretionaryAcl == null ||
        sd.DiscretionaryAcl.Count != (dir ? 2 : 1)) return false;
    if (dir && (sd.ControlFlags & ControlFlags.DiscretionaryAclProtected) == 0) return false;
    bool control = false, file = false;
    foreach (GenericAce ace in sd.DiscretionaryAcl) {
      var rule = ace as CommonAce;
      if (rule == null || rule.AceType != AceType.AccessAllowed || rule.SecurityIdentifier != user) return false;
      if (dir && rule.AccessMask == 0x1f01ff && rule.AceFlags == AceFlags.None) control = true;
      else if (rule.AccessMask == objectMask &&
        (dir ? rule.AceFlags == (AceFlags.ObjectInherit | AceFlags.InheritOnly) :
          rule.AceFlags == AceFlags.Inherited || rule.AceFlags == AceFlags.None)) file = true;
      else return false;
    }
    return file && (!dir || control);
  }

  static bool Ordinary(RawSecurityDescriptor sd) {
    if (sd == null || sd.DiscretionaryAcl == null || sd.DiscretionaryAcl.Count == 0 ||
        (sd.ControlFlags & ControlFlags.DiscretionaryAclProtected) != 0) return false;
    foreach (GenericAce ace in sd.DiscretionaryAcl) {
      if (ace.AceType != AceType.AccessAllowed) return false;
    }
    return true;
  }

  static bool DirectoryMatches(SafeFileHandle h, string path, uint volume, out Info info) {
    if (!GetFileInformationByHandle(h, out info) || info.Volume != volume ||
        (info.Attr & 0x410) != 0x10) return false;
    var full = new StringBuilder(path.Length + 8);
    uint n = GetFinalPathNameByHandleW(h, full, (uint)full.Capacity, 0);
    return n > 0 && n < full.Capacity && full.ToString() == @"\\?\" + path;
  }

  static string Store(string path, bool create, uint volume) {
    if (create) {
      string sid = user.Value;
      var sd = new RawSecurityDescriptor("O:" + sid + "D:P(A;;FA;;;" + sid + ")(A;OIIO;0x1301a9;;;" + sid + ")");
      var bytes = new byte[sd.BinaryLength];
      sd.GetBinaryForm(bytes, 0);
      var p = GCHandle.Alloc(bytes, GCHandleType.Pinned);
      try {
        var attrs = new Attributes { Length = Marshal.SizeOf(typeof(Attributes)), Descriptor = p.AddrOfPinnedObject() };
        if (!CreateDirectoryW(@"\\?\" + path, ref attrs)) return "access";
      } finally { p.Free(); }
    }
    using (var h = CreateFileW(@"\\?\" + path, 0x20082, 7, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero)) {
      Info dir;
      string fingerprint;
      if (h.IsInvalid || !DirectoryMatches(h, path, volume, out dir) || (dir.Attr & 0x4800) != 0 ||
          !Private(Descriptor(h, out fingerprint), true)) return "unsafe";
      return Join(dir.IdHi, dir.IdLo) + " " + fingerprint;
    }
  }

  static string Inspect(string[] fields, uint volume, bool blob) {
    string path = fields[0];
    if (!blob) {
      string parent = path.Substring(0, path.LastIndexOf('\\'));
      using (var d = CreateFileW(@"\\?\" + parent, 0x82, 7, IntPtr.Zero, 3, 0x02200000, IntPtr.Zero)) {
        Info dir;
        if (d.IsInvalid) return "access";
        if (!DirectoryMatches(d, parent, volume, out dir) || Join(dir.IdHi, dir.IdLo) != ulong.Parse(fields[6]))
          return "metadata";
      }
    }
    using (var h = CreateFileW(@"\\?\" + path, 0x80010000, 1, IntPtr.Zero, 3, 0x00200000, IntPtr.Zero)) {
      if (h.IsInvalid) return "access";
      Info s;
      if (!Matches(h, fields, volume, false, out s)) return "special";
      if ((s.Attr & Compressed) != 0) return "compressed";
      string securityHash;
      var sd = Descriptor(h, out securityHash);
      if (blob ? !Private(sd, false) : !Ordinary(sd)) return "metadata";
      using (var file = new FileStream(h, FileAccess.Read)) {
        long gain;
        return Hash(file, false, out gain) + " " + securityHash + " " + s.Attr;
      }
    }
  }

  public static void Run() {
    var header = Console.ReadLine().Split('\t');
    uint volume = uint.Parse(header[1]);
    CheckVolume(header[0], volume);
    using (var identity = WindowsIdentity.GetCurrent()) {
      user = identity.User;
      if (user == null) throw new IOException();
      if (identity.Owner != user) {
        if (header[2] != "user") throw new IOException();
        Console.WriteLine("owner-mismatch");
        return;
      }
    }
    string op = header[2];
    if (op == "user") { Console.WriteLine(user.Value); return; }
    if (header[3] != user.Value) throw new IOException();
    string line;
    while ((line = Console.ReadLine()) != null) {
      var fields = line.Split('\t');
      if (!fields[0].StartsWith(header[0], StringComparison.Ordinal)) throw new IOException();
      try {
        if (op == "create" || op == "store") Console.WriteLine(Store(fields[0], op == "create", volume));
        else Console.WriteLine(Inspect(fields, volume, op == "blob"));
      } catch (UnauthorizedAccessException) { Console.WriteLine("access"); }
    }
  }
}
'@
[N27Ntfs]::Run()
`;

function header(root, device, op, user) {
  if (process.platform !== 'win32' || !/^[a-z]:\\/i.test(root)) throw new Error('Personal sharing requires a local Windows NTFS drive.');
  return [root.slice(0, 3), device, op, user].join('\t');
}

export function account(root, device) {
  const [sid] = runNtfs(program, [header(root, device, 'user')], 1);
  if (sid === 'owner-mismatch') {
    throw new Error('Personal sharing requires your account as the default owner. Retry in a non-elevated terminal.');
  }
  if (!/^S-1-[0-9-]{5,160}$/.test(sid)) throw new Error('Cannot determine the current Windows account.');
  return sid;
}

const unsafe = path => !isAbsolute(path) || resolve(path) !== path || /[\x00-\x1f]/.test(path) || path.slice(2).includes(':');

export function storeSecurity({ root, device, user, store }, create = false) {
  if (unsafe(store)) throw new Error('Invalid personal store location.');
  const [result] = runNtfs(program, [header(root, device, create ? 'create' : 'store', user), store], 1);
  if (!/^\d+ [a-f0-9]{64}$/.test(result)) throw new Error('Cannot create or verify a private store for this account. Select a new --personal-store on the same drive.');
  return result;
}

export function inspectFiles({ root, device, user, store }, rows, blob = false) {
  if (!rows.length) return [];
  const lines = [header(root, device, blob ? 'blob' : 'inspect', user)];
  for (const { path, stat: s, parent } of rows) {
    const rel = relative(root, path);
    if (unsafe(path) || s.dev !== device || !s.ino || (blob ? !/^sha256-[0-9a-f]{64}$/.test(relative(store, path)) :
        isAbsolute(rel) || rel.split(sep).includes('..') || !rel.split(sep).includes('node_modules') || !parent?.ino)) {
      throw new Error('Invalid personal file selection.');
    }
    lines.push([path, s.ino, s.nlink, s.size, fileTime(s.mtimeNs), fileTime(s.birthtimeNs), parent?.ino].join('\t'));
  }
  return runNtfs(program, lines, rows.length);
}
