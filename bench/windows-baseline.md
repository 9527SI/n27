# Windows installation timings

## 0.1.0-alpha.10

`npm run bench -- 3` on Windows x64, Node.js 26.13.0 and pnpm 10.34.10. All three rounds started with an isolated metadata cache. The benchmark checked that `n27 lock` left the manifest unchanged and created no `node_modules`. The install store was still absent when the first install started.

| Phase | Sample times (ms) | Median (ms) |
| --- | --- | ---: |
| First lockfile | 1975, 3101, 1321 | 1975 |
| Frozen install, empty store | 1727, 2315, 1574 | 1727 |
| Offline frozen install, populated store | 525, 493, 494 | 494 |
| Read-only audit, two projects | 139, 160, 139 | 139 |

Both projects ran with the same frozen lockfile. Each pair shared 31,458 bytes by hard link. Times include CLI startup. Registry latency, filesystem caching and system load can change the results substantially.

## Historical sample from 0.1.0-alpha.1

Measured on Windows x64, Node.js 26.13.0 and pnpm 10.32.1. The earlier benchmark used a different resolution path and did not isolate metadata caches. Treat each table as a separate experiment.

| Phase | Sample times (ms) | Median (ms) |
| --- | --- | --- |
| Lockfile generation, fresh store | 1119, 1004, 947 | 1004 |
| Frozen install, empty store | 1093, 1091, 1079 | 1091 |
| Offline frozen install, populated store | 412, 426, 419 | 419 |
| Read-only audit, two projects | 103, 126, 108 | 108 |

Both samples use is-odd 3.0.1, is-number 7.0.0 and picocolors 1.1.1. The earlier runs also reported 31,458 bytes of hard-link reuse.
