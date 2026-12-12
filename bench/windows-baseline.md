# Windows baseline: 0.1.0-alpha.1

Measured on Windows x64, Node 26.13.0, pnpm 10.32.1. Project and test store were on D:. Three small-fixture runs; time includes CLI/process startup. OS and network caches were not cleared. No comparison with npm or Rust.

| Phase | Sample times (ms) | Median (ms) |
| --- | --- | --- |
| Lockfile generation, fresh store | 1119, 1004, 947 | 1004 |
| Frozen install, empty store | 1093, 1091, 1079 | 1091 |
| Offline frozen install, populated store | 412, 426, 419 | 419 |
| Read-only audit, two projects | 103, 126, 108 | 108 |

Fixture: is-odd 3.0.1, is-number 7.0.0, picocolors 1.1.1. The fixtures loaded successfully and retained identical lockfiles; audit reported 31458 bytes in hard-link reuse in all rounds. These figures describe this fixture only, not expected results on large projects.