import { spawnSync } from 'node:child_process';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { windowsShell } from './metadata.mjs';

// No filenames in the script or command line. Each request addresses one
// previously enumerated file. The handle denies writes, deletion and renames
// from the first identity check through the final digest.
export const ntfsCommon = String.raw`
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.IO;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Security.AccessControl;
using Microsoft.Win32.SafeHandles;

public static class N27Ntfs {
  [StructLayout(LayoutKind.Sequential)]
  struct Info {
    public uint Attr, CreatedLo, CreatedHi, AccessLo, AccessHi, WrittenLo, WrittenHi;
    public uint Volume, SizeHi, SizeLo, Links, IdHi, IdLo;
  }
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
  static extern SafeFileHandle CreateFileW(string p, uint access, uint share, IntPtr security,
    uint disposition, uint flags, IntPtr template);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
  static extern uint GetFinalPathNameByHandleW(SafeFileHandle h, StringBuilder p, uint size, uint flags);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
  static extern bool GetVolumeInformationW(string p, IntPtr name, uint n, out uint serial,
    out uint max, out uint flags, StringBuilder type, uint length);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
  static extern bool GetDiskFreeSpaceW(string dir, out uint sectors, out uint bytes, out uint free, out uint total);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
  static extern uint GetDriveTypeW(string dir);
  [DllImport("kernel32.dll")]
  static extern bool GetFileInformationByHandle(SafeFileHandle h, out Info info);
  [DllImport("kernel32.dll")]
  static extern bool GetFileInformationByHandleEx(SafeFileHandle h, int type, [Out] byte[] buf, int len);
  [DllImport("kernel32.dll")]
  static extern bool DeviceIoControl(SafeFileHandle h, uint code, ref ushort format, int size,
    IntPtr output, int capacity, out int returned, IntPtr overlap);
  [DllImport("ntdll.dll")]
  static extern int RtlGetCompressionWorkSpaceSize(ushort fmt, out uint length, out uint chunk);
  [DllImport("ntdll.dll")]
  static extern int RtlCompressBuffer(ushort fmt, byte[] src, int len, [Out] byte[] dst, int capacity,
    int chunk, out int written, byte[] work);

  const uint Compressed = 0x800;
  static byte[] input = new byte[65536], output = new byte[66560], work;
  static ulong Join(uint hi, uint lo) { return ((ulong)hi << 32) | lo; }
  static long Round(long bytes) { return ((bytes + 4095) / 4096) * 4096; }

  static void CheckVolume(string drive, uint volume) {
    uint serial, max, flags, sectors, bytes, free, total, count, chunk;
    var type = new StringBuilder(64);
    if (GetDriveTypeW(drive) != 3 ||
        !GetVolumeInformationW(drive, IntPtr.Zero, 0, out serial, out max, out flags, type, 64) ||
        serial != volume || type.ToString() != "NTFS" || (flags & 16) == 0 ||
        !GetDiskFreeSpaceW(drive, out sectors, out bytes, out free, out total) || sectors * bytes != 4096 ||
        RtlGetCompressionWorkSpaceSize(2, out count, out chunk) != 0 || count > 1048576)
      throw new IOException();
    work = new byte[count];
  }

  static bool PlainStream(SafeFileHandle h) {
    byte[] streams = new byte[1024];
    return GetFileInformationByHandleEx(h, 7, streams, streams.Length) &&
      BitConverter.ToInt32(streams, 0) == 0 && BitConverter.ToInt32(streams, 4) == 14 &&
      Encoding.Unicode.GetString(streams, 24, 14) == "::$DATA";
  }

  static bool Matches(SafeFileHandle h, string[] fields, uint volume, bool write, out Info info) {
    if (!GetFileInformationByHandle(h, out info) || info.Volume != volume ||
        (info.Attr & ~(Compressed | 0x20u | 0x80u | 0x2000u)) != 0 ||
        info.Links != uint.Parse(fields[2]) || (write && info.Links != 1) ||
        Join(info.IdHi, info.IdLo) != ulong.Parse(fields[1]) ||
        Join(info.SizeHi, info.SizeLo) != ulong.Parse(fields[3]) ||
        Join(info.WrittenHi, info.WrittenLo) != ulong.Parse(fields[4]) ||
        Join(info.CreatedHi, info.CreatedLo) != ulong.Parse(fields[5]) || !PlainStream(h)) return false;
    var full = new StringBuilder(fields[0].Length + 8);
    uint n = GetFinalPathNameByHandleW(h, full, (uint)full.Capacity, 0);
    return n > 0 && n < full.Capacity && full.ToString() == @"\\?\" + fields[0];
  }

  // Estimate LZNT1 in 16-cluster units. NTFS can choose to keep a unit
  // uncompressed. Always measure the real allocation after changing state.
  static string Hash(FileStream file, bool estimate, out long gain) {
    gain = 0;
    file.Position = 0;
    using (var digest = SHA256.Create()) {
      while (file.Position < file.Length) {
        int want = (int)Math.Min(input.Length, file.Length - file.Position), pos = 0;
        while (pos < want) {
          int n = file.Read(input, pos, want - pos);
          if (n <= 0) throw new IOException();
          pos += n;
        }
        digest.TransformBlock(input, 0, pos, input, 0);
        if (estimate) {
          int written;
          int result = RtlCompressBuffer(2, input, pos, output, output.Length, 4096, out written, work);
          if (result == 0 && written > 0) gain += Math.Max(0L, Round(pos) - Round(written));
          else if (result == 0x117) gain += Round(pos);
        }
      }
      digest.TransformFinalBlock(input, 0, 0);
      return BitConverter.ToString(digest.Hash).Replace("-", "").ToLowerInvariant();
    }
  }

`;

const program = ntfsCommon + String.raw`
  static long Allocation(SafeFileHandle h) {
    byte[] buf = new byte[16];
    if (!GetFileInformationByHandleEx(h, 8, buf, buf.Length)) throw new IOException();
    return Round(BitConverter.ToInt64(buf, 0));
  }

  static bool Set(SafeFileHandle h, bool compress) {
    ushort format = (ushort)(compress ? 1 : 0);
    int result;
    return DeviceIoControl(h, 0x9C040, ref format, 2, IntPtr.Zero, 0, out result, IntPtr.Zero);
  }

  static string Process(string[] fields, int action, uint volume) {
    bool write = action != 0;
    using (var h = CreateFileW(@"\\?\" + fields[0], write ? 0xC0000000 : 0x80000000,
      1, IntPtr.Zero, 3, 0x00200000, IntPtr.Zero)) {
      if (h.IsInvalid) return "access";
      Info s;
      if (!Matches(h, fields, volume, write, out s)) return "metadata";
      bool compressed = (s.Attr & Compressed) != 0;
      if (write && compressed != (action == 2)) return "changed";
      using (var file = new FileStream(h, write ? FileAccess.ReadWrite : FileAccess.Read)) {
        long gain;
        string hash = Hash(file, !write && !compressed && s.Links == 1, out gain);
        if (!write) return hash + " " + gain + " " + (compressed ? 1 : 0);
        if (hash != fields[6]) return "changed";
        if (!Set(h, !compressed)) return "denied";
        if (!compressed && Allocation(h) >= Round(file.Length)) {
          if (!Set(h, false)) throw new IOException();
          if (!Matches(h, fields, volume, true, out s) || (s.Attr & Compressed) != 0 ||
              Hash(file, false, out gain) != hash) throw new IOException();
          return "noGain";
        }
        if (!Matches(h, fields, volume, true, out s) || ((s.Attr & Compressed) != 0) == compressed ||
            Hash(file, false, out gain) != hash) throw new IOException();
        return "ok";
      }
    }
  }

  public static void Run() {
    string[] header = Console.ReadLine().Split('\t');
    string drive = header[0];
    uint volume = uint.Parse(header[1]);
    int action = int.Parse(header[2]);
    CheckVolume(drive, volume);
    string line;
    while ((line = Console.ReadLine()) != null) {
      string[] fields = line.Split('\t');
      if (!fields[0].StartsWith(drive, StringComparison.Ordinal)) throw new IOException();
      Console.WriteLine(Process(fields, action, volume));
    }
  }
}
'@
[N27Ntfs]::Run()
`;

export const fileTime = ns => ns / 100n + 116444736000000000n;
export function ntfsBatch(root, device, rows, action = 'inspect') {
  if (!rows.length) return [];
  const op = ['inspect', 'compress', 'decompress'].indexOf(action);
  if (op < 0 || process.platform !== 'win32' || !/^[a-z]:\\/i.test(root)) throw new Error('Expected a Windows volume.');
  const lines = [[root.slice(0, 3), device, op].join('\t')];
  for (const { path, stat: s, hash } of rows) {
    const rel = relative(root, path);
    if (!isAbsolute(path) || isAbsolute(rel) || rel.split(sep).includes('..') || resolve(path) !== path ||
        !rel.split(sep).includes('node_modules') || /[\x00-\x1f]/.test(path) || path.slice(2).includes(':') ||
        s.dev !== device || !s.ino || (op && (s.nlink !== 1n || !/^[0-9a-f]{64}$/.test(hash)))) {
      throw new Error('Invalid NTFS file selection.');
    }
    lines.push([path, s.ino, s.nlink, s.size, fileTime(s.mtimeNs), fileTime(s.birthtimeNs), hash].join('\t'));
  }
  return runNtfs(program, lines, rows.length);
}

export function runNtfs(program, lines, count) {
  const tool = windowsShell();
  const result = spawnSync(tool, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', program], {
    input: lines.join('\n') + '\n', encoding: 'utf8', windowsHide: true, timeout: 240000,
    maxBuffer: 16 * 1024 * 1024, cwd: dirname(tool),
    env: { ...process.env, PSModulePath: join(dirname(tool), 'Modules') },
  });
  const values = result.stdout?.trim().split(/\r?\n/);
  if (result.status !== 0 || result.error || values?.length !== count) {
    throw new Error('NTFS verification failed. Check PowerShell, local NTFS and 4 KiB clusters. Keep any recovery data.');
  }
  return values;
}
