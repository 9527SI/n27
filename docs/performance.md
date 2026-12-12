# Benchmark

Run `npm run bench -- 3` from N27. Each iteration times (1) lockfile creation against a fresh store, (2) frozen install against a different empty store, (3) offline frozen install in a second clean directory using the now-populated install store, and (4) the read-only audit of both installations. Fixture package versions are fixed, lifecycle scripts/cache are disabled, and each iteration checks runtime output. The times include subprocess startup; internet/DNS, antivirus, OS caches and disk conditions can vary. “Cold” means empty project/store, not cold OS or network caches.

[Windows baseline](../bench/windows-baseline.md)
