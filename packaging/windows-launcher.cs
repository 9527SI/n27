using System;
using System.Diagnostics;
using System.IO;
using System.Text;

internal static class N27Launcher {
    private static string Quote(string value) {
        var b = new StringBuilder("\"");
        int slashes = 0;
        foreach (char c in value) {
            if (c == '\\') { slashes++; continue; }
            if (c == '"') {
                b.Append('\\', slashes * 2 + 1);
                b.Append('"');
            } else {
                b.Append('\\', slashes);
                b.Append(c);
            }
            slashes = 0;
        }
        b.Append('\\', slashes * 2);
        return b.Append('"').ToString();
    }
    private static int Main(string[] args) {
        try {
            var bin = AppDomain.CurrentDomain.BaseDirectory;
            var lines = File.ReadAllLines(Path.Combine(bin, "n27-launcher.conf"), Encoding.UTF8);
            if (lines.Length != 3 || lines[0] != "N27 managed launcher" || !Path.IsPathRooted(lines[1])) {
                throw new InvalidDataException("Invalid N27 launcher configuration.");
            }
            var installs = Path.GetFullPath(Path.Combine(bin, "..", "releases")) + Path.DirectorySeparatorChar;
            var cli = Path.GetFullPath(lines[2]);
            if (!cli.StartsWith(installs, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("N27 entry is outside the install folder.");
            var commandLine = new StringBuilder(Quote(cli));
            foreach (string arg in args) commandLine.Append(' ').Append(Quote(arg));
            var start = new ProcessStartInfo(lines[1], commandLine.ToString()) {
                UseShellExecute = false,
                WorkingDirectory = Environment.CurrentDirectory,
            };
            using (var child = Process.Start(start)) { child.WaitForExit(); return child.ExitCode; }
        } catch (Exception error) {
            Console.Error.WriteLine("n27: " + error.Message);
            return 1;
        }
    }
}
