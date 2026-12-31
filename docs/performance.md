# Reproduce the measurements

Use Node.js 22+ in the N27 checkout. The scanner benchmark works offline without dependencies. The install benchmarks require `npm ci --ignore-scripts` and access to the public npm registry for the initial downloads. The package manager runs with a temporary home, configuration, store and caches. Registry examples use the public npm registry directly. They do not inherit private registry credentials or proxy settings.

## Existing npm installs

**How much do you keep after paying for undo?** In three existing npm installs of TypeScript 5.9.3, sharing cut the allocation for dependency files by 45.01 MiB. The recovery files took 4.24 MiB. That left **40.77 MiB less allocated** on this NTFS volume.

~~~sh
npm run --silent bench:optimize
~~~

Run this in the N27 source checkout on a local volume with hard links and file block counts. The [benchmark](https://github.com/9527SI/n27/blob/main/bench/optimize.mjs) takes no project paths. It creates three temporary projects with the same manifest and npm v3 lockfile. The first `npm ci` fetches a SHA-512 pinned tarball into an empty private cache. The other two installs use that cache offline. All three disable scripts, executable links, audit requests and funding notices. No pnpm or N27 store is created.

Two runs on Windows x64, NTFS, Node.js 26.13.0, npm 11.20.0 and N27 0.1.0 gave these results in bytes.

| Measurement | Independent copies | Shared | After undo |
| --- | ---: | ---: | ---: |
| Logical length of all paths in `node_modules` | 70,876,551 | 70,876,551 | 70,876,551 |
| Length counted once per file ID | 70,876,551 | 23,894,169 | 70,876,551 |
| Allocated blocks for those IDs | 71,786,496 | 24,592,384 | 71,786,496 |
| Allocated blocks for recovery data and index | 0 | 4,444,160 | 4,444,160 |
| **Allocation including recovery** | **71,786,496** | **29,036,544** | **76,230,656** |

The benchmark previews [`n27 optimize`](optimize.md), confirms that plan, then previews and confirms undo separately. It checks SHA-256 hashes of every project file, including both npm lockfiles, at all three stages. All 92 replacements were reversed. Undo restores independent files and **keeps the recovery folder**, so leave space for both. Only the disposable example is cleaned up at the end.

The net change is `71,786,496 − 24,592,384 − 4,444,160 = 42,749,952` bytes. The script checks this independently against `netAllocationReduction`. It counts 512-byte units from `stat.blocks` once per file ID. The recovery files varied by one byte in length across runs, with identical allocation. The unchanged setup cache, root manifests and lockfiles, directories and filesystem metadata are outside the totals. Free space can change differently with compression, snapshots or other writes. Results depend on the shared files and how well the recovery copy compresses.

## Scanner throughput

~~~sh
node bench/audit.mjs 512
~~~

This creates 512 synthetic packages in each of three temporary projects. For each package the projects share one file by hard link, hold three independent copies of another file and hold three different files of the same size. This gives 4,608 paths, 3,584 file IDs, 1,056,256 already shared bytes and 1,056,256 duplicate bytes. The benchmark checks every total, including for the top 100 groups.

Each mode runs three times, rotating the starting mode. JSON output includes individual times, median milliseconds and paths per second. Fixture creation and cleanup are outside the timings. Use a hard-link-capable local volume and compare results on the same machine. Caching and antivirus scanning can affect timings. Omit the count for 256 packages or pass a number from 1 to 2,048.

### Report size for an agent

Run `npm run bench:scan` on a local volume that supports hard links. The offline fixture creates 500 temporary projects with one 4 KiB dependency file each. The first 250 share a file ID. Each of the other 250 holds a separate copy. The benchmark checks the same totals with and without [`--summary`](audit.md#summarize-a-large-folder).

| JSON report | All project rows | Summary |
| --- | ---: | ---: |
| Discovery | 57,699 B | 536 B |
| File IDs | 191,430 B | 1,017 B |
| Duplicate contents | 191,438 B | 1,025 B |

Measured on Windows with Node.js 26.13.0 using two-space JSON indentation and the final newline. The table measures output size. Scan coverage and file reads stay the same. The content comparison found 1,024,000 bytes of separate copies in both reports.

### Large files of equal size

~~~sh
npm run bench:large
~~~

This offline benchmark creates seven groups of eight 2 MiB files each. It records `contentBytesRead` during a separate warm-up, then rotates all seven workloads over nine timed rounds. Every timed scan checks duplicate totals and both rankings. Fixture writes and cleanup are outside the timer.

For a file of at least 1 MiB with a same-length peer on its volume, alpha.19 reads the first and last 8 KiB and 4 KiB around the midpoint. A difference in any window rules out a match. When samples agree, N27 reopens each file, checks identity, size and timestamps, then computes a whole-file SHA-256 digest. Store content comparisons still use complete file digests.

| File contents | Alpha.15–18, two ends | Alpha.19, ends and middle | Extra copies found |
| --- | ---: | ---: | ---: |
| Eight different first bytes | 128 KiB | 160 KiB | 0 |
| Only the last byte differs | 128 KiB | 160 KiB | 0 |
| Only byte at offset 6 KiB differs | 128 KiB | 160 KiB | 0 |
| Three equal headers, two complete matches | 4 MiB + 128 KiB | 4 MiB + 160 KiB | 2 MiB |
| Only the middle byte differs | 16 MiB + 128 KiB | 160 KiB | 0 |
| Only the byte one quarter of the way in differs | 16 MiB + 128 KiB | 16 MiB + 160 KiB | 0 |
| Eight identical files | 16 MiB + 128 KiB | 16 MiB + 160 KiB | 14 MiB |

On Windows x64 with Node.js 26.13.0 the median time for the middle-byte case was 11.25–11.30 ms with two samples and 1.88–2.00 ms with three across two runs each. In the seven-group comparison, a difference at offset 6 KiB took 2.06 ms with two samples and 2.41–2.56 ms with three. This synthetic case illustrates when the extra seek helps. Each file costs another 4 KiB when the middle adds no information, and seeks can cost more on spinning disks. Changes between sample windows still require full reads. The table counts file content supplied to N27. Physical I/O depends on caching and the filesystem.

### Targeted store lookup

Run `npm run bench:lookup -- 4096` on a volume supporting hard links. The offline fixture contains 64 different 1 KiB files in one package and 4,096 unrelated store files. It warms each mode once, alternates the order and reports the median of five scans. Fixture creation and cleanup are outside the timer.

| Windows, Node.js 26.13.0 | Store paths found | Median |
| --- | ---: | ---: |
| `--include-store` with `--compare-store` | 4,160 | 108.65 ms |
| [`--lookup-store`](audit.md#look-up-a-package-in-a-large-store) | 64 | 25.36 ms |

Both counted 16 KiB shared and 48 KiB in verified separate copies. Only the first mode measures the entire store. Timing varies with storage and the fraction selected. Try `npm run bench:lookup -- 0` to remove unrelated files.

From alpha.17, the same benchmark checks [folder discovery with a selected store](audit.md#find-project-copies-already-in-a-store) outside the timer. The project and store are siblings. The scan opens two directories for discovery (their parent and the app), then finds the same 64 store files. No two files inside the project match each other. The store still holds separate matches for 48 KiB. This is why a zero project duplicate count can coexist with separate copies in a store.

## Two TypeScript versions

**Can two apps share dependencies without agreeing on a version?** We pinned TypeScript 5.9.2 in one app and 5.9.3 in another. With hard links, the two installs shared **127 of 132 files** in each package. The compiler entry points had different contents. Neither app changed versions.

Those 127 files account for **7,687,169 bytes (7.33 MiB)** counted twice in separate copies. Counting each file ID once reduced the two packages from 47,247,935 to 39,560,766 bytes, a **16.3%** reduction. A few large files changed, so file counts alone overstate the savings.

This measures fresh installs. Use hard links for dependencies that stay unchanged. If your tools patch installed files in place, [choose `clone-or-copy`](migration.md#choose-how-dependencies-are-shared) to keep writes separate.

### Repeat the comparison

Run in a fresh source checkout on a local volume with hard links and file block counts.

~~~sh
npm ci --ignore-scripts
npm run --silent bench:versions
~~~

The [benchmark](https://github.com/9527SI/n27/blob/main/bench/versions.mjs) accepts no project paths. It seeds an isolated pnpm store with TypeScript 5.9.2, measures a [second project with the same version](#adding-a-second-project), then fetches 5.9.3. Both downloads are pinned by SHA-512. All six measured installs run offline with scripts disabled. For each version, the copy and hard-link installs use identical manifests and frozen lockfiles. The benchmark checks Node’s resolution, compares every package file by relative path and SHA-256, and checks that the file IDs shared between projects agree with the content matches. It does not execute either compiler.

Two runs on Windows x64, NTFS, Node.js 26.13.0, npm 11.20.0, N27 0.1.0 and pnpm 10.34.10 returned the same results. The following table covers both complete `node_modules` trees, including generated files.

| Bytes | Copy | Hard link |
| --- | ---: | ---: |
| Logical length of project files | 47,268,053 | 47,268,053 |
| Project length by file ID | 47,268,053 | 39,580,884 |
| Projects and store by file ID | 86,879,139 | 39,631,204 |
| Allocated to projects | 47,919,104 | 39,936,000 |
| Allocated to the same store | 39,927,808 | 39,927,808 |
| Allocated to IDs in both, subtract once | 0 | 39,870,464 |
| **Combined allocation** | **87,846,912** | **39,993,344** |

The difference was **7.61 MiB** in project allocation alone. Including the same store in both groups gave **45.64 MiB** because even files specific to one version could share an ID with the store. The store added only 57,344 bytes to the linked projects. These comparisons overlap. Use the one that matches your setup.

[Allocated blocks](#allocated-file-blocks) exclude directories, seed projects, root lockfiles and caches outside the store. Free space can vary with filesystem metadata, compression and snapshots. Results depend on package contents. To [check your own two installed projects](audit.md#compare-sharing-across-projects) by file ID without comparing contents, replace the paths below.

~~~sh
n27 audit --package typescript --links-only --project-sharing --redact ../web ../api
~~~

## Adding a second project

**How much does one more checkout cost?** With TypeScript 5.9.2 already installed, another 5.9.2 project added **32 KiB** with hard links or **22.85 MiB** with copies. Choosing 5.9.3 for the new project instead added **15.27 MiB** or **38.09 MiB**, respectively. These are changes in allocated file blocks on NTFS, including growth in the pnpm store.

~~~sh
npm run --silent bench:versions
~~~

After [setup](#repeat-the-comparison), look for `secondProject`. Each method starts with one 5.9.2 project and its store. That baseline occupied 47,910,912 bytes for copies and 23,986,176 for hard links. Both `sameVersion` and `differentVersion` subtract their own method’s baseline. Each measures **one** additional project. The 5.9.3 package entered the store only after the same-version measurement.

| Additional bytes | 5.9.2 copy | 5.9.2 hard link | 5.9.3 copy | 5.9.3 hard link |
| --- | ---: | ---: | ---: | ---: |
| Logical length in projects | 23,632,928 | 23,632,928 | 23,635,125 | 23,635,125 |
| Project length by file ID | 23,632,928 | 10,059 | 23,635,125 | 15,947,956 |
| Project and store length by file ID | 23,632,928 | 10,059 | 39,598,182 | 15,973,116 |
| Project allocation | 23,957,504 | 32,768 | 23,961,600 | 15,978,496 |
| Store allocation | 0 | 0 | 15,974,400 | 15,974,400 |
| Overlap to subtract | 0 | 0 | 0 | 15,945,728 |
| **Combined allocation** | 23,957,504 | 32,768 | 39,936,000 | 16,007,168 |

All 132 package files could be linked again for 5.9.2. Generated files still added 10,059 bytes by file ID, occupying 32,768 bytes in blocks. With 5.9.3, the new app and store shared most of their new blocks. Count that overlap once by computing `15,978,496 + 15,974,400 − 15,945,728 = 16,007,168` bytes.

We reproduced these figures on Windows x64, NTFS, N27 0.1.0 and pnpm 10.34.10 with both Node.js 26.13.0 (npm 11.20.0) and Node.js 24.22.3 (npm 11.19.1). Both groups use pnpm with an explicit import method. The figures cover regular files in `node_modules` and the selected store, excluding app source code, seed apps, root lockfiles, external caches and filesystem metadata. Your dependency mix, existing store contents and [filesystem](#allocated-file-blocks) affect the result.

## File sharing

~~~sh
npm run bench:sharing
~~~

One seed project populates a temporary store and generates a single lockfile for TypeScript 5.9.3, is-odd 3.0.1 and is-number 7.0.0. Six fresh projects then install offline and frozen from that store. The first three use `--import-method copy`. The others use `--import-method hardlink`. A hard-link-capable volume is required.

The scanner measures each group separately after all six installs finish. By default the seed, store and any external caches are outside both scans. The comparison isolates the file import method within the same pnpm engine.

Run `npm run --silent bench:sharing -- --detail` to include numbered project totals, up to five duplicate groups and package rankings by size and duplicate bytes. Add `--include-store --compare-store --allocation` to match the format of the [redacted sample](https://github.com/9527SI/n27/blob/main/site/benchmark.json) used to build the [interactive comparison](https://9527si.github.io/n27/#benchmark) and offline reports. It omits paths, package names in the rankings and example filenames.

### Windows sample

Windows x64, NTFS, Node.js 26.13.0, pnpm 10.34.10. Each group had 459 file paths.

| Bytes in the three project directories | Copy | Hard link |
| --- | ---: | ---: |
| Logical | 70,982,778 | 70,983,222 |
| By unique file ID | 70,982,778 | 23,682,920 |
| Already shared by hard link | 0 | 47,300,302 |
| Equal content in separate files | 47,302,682 | 2,380 |

The difference by unique file ID was **47,299,858 bytes (45.11 MiB)**. The logical totals differ slightly because generated files can include paths and configuration. Physical free space also depends on allocation, external stores, compression and copy-on-write behavior. N27 leaves the default import method on auto unless configured. Results depend on filesystem support and project overlap.

### Which project has a separate copy?

The [per-project comparison](audit.md#compare-sharing-across-projects) found no common file IDs in the copy group. In the hard-link group, all three projects shared 144 files totaling 23,650,151 bytes. Each project also had 10,923 bytes seen in that project alone. Count the shared files once and add the three individual amounts to get 23,682,920 bytes.

### Including the store

~~~sh
npm run --silent bench:sharing -- --detail --include-store
~~~

This source benchmark adds the **same** temporary [pnpm store](audit.md#include-a-shared-store) to each group in turn. Both scans saw 148 store paths. The two runs on Windows gave the same results.

| Bytes by unique file ID | Copy | Hard link |
| --- | ---: | ---: |
| Three projects | 70,982,778 | 23,682,920 |
| Store | 23,677,591 | 23,677,591 |
| Overlap to subtract | 0 | 23,650,151 |
| Projects and store combined | 94,660,369 | 23,710,360 |

The difference grows to **70,950,009 bytes (67.66 MiB)** when both groups include the store. In the hard-link group, 144 files were already counted in the projects, so the store adds only 27,440 bytes. In the copy group it adds the full 23,677,591 bytes. These are two views of the same experiment. Do not add the differences together or interpret them as free space. A long-lived store can include unrelated packages.

### Allocated file blocks

How much space does the filesystem assign to those files? With the store included, NTFS reported **91.61 MiB for copies and 23.02 MiB for hard links**. The difference in allocated blocks was 68.59 MiB. The 67.66 MiB above measures the same files by length. Use one measure at a time.

Run the source benchmark in a fresh N27 checkout on a local volume that supports hard links. The initial seed needs the public npm registry. All six measured installs run offline with scripts disabled.

~~~sh
npm ci --ignore-scripts
npm run --silent bench:sharing -- --detail --include-store --compare-store --allocation
~~~

| Bytes on Windows x64, NTFS | Copy | Hard link |
| --- | ---: | ---: |
| Logical length, all 459 project and 148 store paths | 94,660,369 | 94,660,813 |
| Length by file ID, including the store | 94,660,369 | 23,710,360 |
| Allocated to three `node_modules` trees | 72,035,328 | 24,096,768 |
| Allocated to the store | 24,027,136 | 24,027,136 |
| Allocated to IDs in both, subtract once | 0 | 23,986,176 |
| **Combined allocation** | **96,062,464** | **24,137,728** |

For the hard-linked apps, counting the store adds only **40,960 bytes**. The other 23,986,176 bytes already appear in the three projects. Each group has an `allocation` object. Subtract `sharedBytes` from `projectsBytes + storeBytes` to get `combinedBytes`. The difference between groups is `combinedAllocationDifferenceBytes`.

Open the [copy report](https://9527si.github.io/n27/copy.html#store-summary) or [hard-link report](https://9527si.github.io/n27/hardlink.html#store-summary) and switch to exact bytes. The last column shows allocated blocks in bytes. The benchmark cross-checks all four rows against an independent count by device and file ID using the same file metadata.

Two independent runs used N27 0.2.0, Node.js 26.13.0, npm 11.20.0 and pnpm 10.34.10 with the [same three dependencies](#file-sharing). Both returned the table above and the same lockfile SHA-256 (`af94ab3140770504876f37d60870ab808dae0c71a9a7c9d7005445a70bfe2f76`). The benchmark checks every manifest and frozen lockfile after installation.

The benchmark counts [file blocks](https://nodejs.org/api/fs.html#statsblocks) in 512-byte units on [Windows](https://github.com/libuv/libuv/blob/v1.x/src/win/fs.c), [Linux](https://man7.org/linux/man-pages/man3/stat.3type.html) and [macOS](https://developer.apple.com/library/archive/documentation/System/Conceptual/ManPages_iPhoneOS/man2/stat.2.html). Each device and file ID pair counts once per selection. Only regular files in the dependency trees and selected store data count. Directory entries, the seed installation and other caches are outside the totals. Compression, sparse files and shared copy-on-write blocks can change the relationship to physical storage. These figures cannot predict how much deleting a project would free.

### Allocation within one project

All three projects use the same TypeScript compiler. How much of the allocation belongs to files with **no hard link outside their own project**? Run the [allocation benchmark above](#allocated-file-blocks) with N27 0.3.0. Read `projects[].sharing.withinProjectAllocatedBytes` under each installation method.

| One project, bytes | [Copies](https://9527si.github.io/n27/copy.html#links-by-project) | [Hard links](https://9527si.github.io/n27/hardlink.html#links-by-project) |
| --- | ---: | ---: |
| File lengths by ID, including shared files | 23,660,926 | 23,661,074 |
| File lengths with all links in this project | 23,660,926 | 10,923 |
| Allocated blocks for those files | 24,011,776 | 36,864 |

Two runs on Windows x64, NTFS with 4,096-byte clusters, Node.js 24.22.3, npm 11.19.1 and pnpm 10.34.10 gave the same result for each of the three projects. Both used the lockfile hash above. A separate counter checked each file's link count against the paths found per project. The 144 IDs shared with the store stay out of the last two rows in the linked group. The projects and store together still occupy 24,137,728 allocated bytes. Small files and allocation rounding contribute to the gap between length and blocks. These figures cannot predict the free space after deleting a project.

### Separate copies in the store

~~~sh
npm run --silent bench:sharing -- --detail --include-store --compare-store
~~~

The [content check](audit.md#find-separate-copies-of-store-files) measures how many project files also exist as separate files in the store. Here are the Windows results with the same dependencies, store and three projects per group.

| Counted by project file ID | Copy | Hard link |
| --- | ---: | ---: |
| Separate nonempty files matching the store | 432 | 0 |
| Bytes in those files | 70,950,453 | 0 |
| Bytes with an ID already shared with the store | 0 | 23,650,151 |
| Other project bytes | 32,325 | 32,769 |

In the [breakdown by project](audit.md#store-matches-by-project), each of the three independent installs contributes 23,650,151 matching bytes. In the hard-link group the same 144 files are shared by the projects and store. They contribute 23,650,151 bytes once in the shared row and zero separate copies.

The [package breakdown](audit.md#store-matches-by-package) puts TypeScript first. It accounted for **70,875,198 of the 70,950,453 bytes** in the copy group. The next two rows account for 55,725 and 19,530 bytes. All three rows show zero separate matches in the hard-link group. The [sample report](https://9527si.github.io/n27/copy.html#largest-packages) hides names. A separate TypeScript scan confirms the first row.

**How much do the two counts overlap?** The [copy report](https://9527si.github.io/n27/copy.html#copy-breakdown) shows 47,302,682 bytes of project duplicates. Of those, 47,300,302 also match the store. Combining the 2,380 bytes found only in the projects with the 70,950,453 bytes of store matches gives **70,952,833 bytes counted once**. The [hard-link report](https://9527si.github.io/n27/hardlink.html#copy-breakdown) shows just 2,380 duplicate bytes and zero separate matches. Reproduce both reports with `npm run bench:sharing -- --detail --include-store --compare-store`.

Why are the 70,950,453 matching bytes slightly larger than the combined difference of 70,950,009? The hard-link group has **444 more bytes** in other project files. The observed difference includes that change. A count of matching contents alone cannot predict disk space savings.

The [TypeScript integration test](https://github.com/9527SI/n27/blob/main/scripts/check-typescript.mjs) also checked one project on its own. With `clone-or-copy`, all 132 TypeScript files matched separate store files, totaling 23,625,066 bytes. With `hardlink`, all 132 already shared IDs with the store.

A mixed test in the same script uses two hard-linked installs of the compiler and one `clone-or-copy` install. The store breakdown counts 23,625,066 bytes once in the shared group. All 132 separate matches belong to the independent project. No other project contributes separate TypeScript matches.

From alpha.18 the same test checks [how these figures overlap](audit.md#count-overlapping-copies-once). The independent compiler files account for both 23,625,066 project duplicate bytes and 23,625,066 bytes of separate store matches. They overlap completely. The combined count is **23,625,066 bytes**. Actual allocated space depends on the filesystem.

### Read each shared compiler file once

Run `npm run test:typescript` to reproduce the mixed installation with TypeScript 5.9.3. The test reads the hash byte count from `--progress` and checks the full store comparison and the targeted lookup independently. Both found the same 132 separate matches on Windows with Node.js 24.23.0.

| Bytes read for hashing | Full comparison | Targeted lookup |
| --- | ---: | ---: |
| Reading the matching store files again | 70,875,198 | 70,875,198 |
| Reusing verified file IDs in alpha.17 | 47,250,132 | 47,250,132 |

The two methods each read **one third fewer bytes** in this case. A project file already supplied the full digest. N27 verifies that the store entry still has the same device, file ID, size and timestamps at the matching content address. A separate store file still requires a content check. These counts measure bytes supplied to the hash functions. Filesystem caches and storage layout affect physical I/O and elapsed time.

From alpha.19 the same test also sets a [read ceiling](audit.md#limit-content-reads) equal to the byte count by file ID. The folder lookup completed with `--max-read-bytes 47250132`. Reducing the allowance by just one byte stopped it with exit code 1 and no output on stdout. The two matching amounts still overlap completely at the exact limit.

### TypeScript alone

The source benchmark also measures [only the TypeScript directories](audit.md#measure-one-package). Each group had three physical package folders containing 396 file paths and 70,875,198 logical bytes.

| TypeScript files | Copy | Hard link |
| --- | ---: | ---: |
| Bytes by unique file ID | 70,875,198 | 23,625,066 |
| Bytes already shared | 0 | 47,250,132 |
| Equal content in separate files | 47,250,132 | 0 |
| Bytes also in the store by file ID | 0 | 23,625,066 |

TypeScript ranked first in both [package size reports](audit.md#find-the-largest-packages). In the hard-link group all 132 distinct TypeScript files were also in the store. The other two package rows contributed 18,575 and 6,510 shared bytes, bringing the overlap to 23,650,151. These rows describe a subset of the full result. Do not add the tables together.

### One checkout at a time

Run `npm run test:typescript` from the source checkout. It builds with TypeScript 5.9.3 and scans each installed project separately using [hard-link counts](audit.md#check-for-links-outside-a-scan). The Windows sample showed zero hard-link reuse **within** each individual package scan. Checking the filesystem's total link count made the difference visible.

| One TypeScript installation | Hard link | Clone or copy |
| --- | ---: | ---: |
| File IDs with links outside the selection | 132 | 0 |
| Bytes in those files | 23,625,066 | 0 |
| Bytes also observed in the explicit store | 23,625,066 | 0 |

Each scan selected only one project. A second hard-linked checkout existed during this test. The first two rows use link counts. The final row independently matches file IDs against the test store. Neither method detects blocks shared through cloning.

## Runtime-only installation

~~~sh
npm run --silent bench:runtime
~~~

This benchmark needs registry access and a local volume that supports hard links. It starts two projects with identical manifests. Both use `is-odd@3.0.1` at runtime and `typescript@5.9.3` during development. Each project has a fresh pnpm store and metadata cache. Both generate a [first lockfile](migration.md#create-the-first-lockfile) and compare it byte for byte. One installs the full tree and the other passes `--prod`. Both run the same `is-odd` check.

Two runs on Windows x64 with NTFS, Node.js 26.13.0 and pnpm 10.34.10 returned the same values.

| Bytes | Full | Runtime only |
| --- | ---: | ---: |
| First lockfile | 946 | 946 |
| Registry metadata cache, logical | 8,849,130 | 8,849,130 |
| Project dependency files by ID | 23,651,136 | 17,557 |
| Store data by ID | 23,667,215 | 16,989 |
| Shared between project and store | 23,640,536 | 15,470 |
| **Project and store, counted once** | **23,677,815** | **19,076** |

The combined difference was **23,658,739 bytes (22.56 MiB)**. The last row adds project and store file sizes and subtracts their overlap. It excludes the lockfile, manifest and metadata cache. Registry metadata changes over time, even for pinned versions. File lengths cannot measure filesystem allocation. If your store already contains the compiler for another project, skipping it in a new install will have a smaller effect.

### Add a runtime to a warm build

~~~sh
npm run --silent bench:runtime -- --stage
~~~

From alpha.11, add two [offline runtimes](migration.md#prepare-an-offline-runtime) to the same full build above. Each runs `is-odd` and excludes TypeScript. The benchmark measures the build plus store alone, then adds each runtime separately. All three scans see the same store. Two runs on the same Windows setup gave these file lengths in bytes.

| Additional runtime | Copy | Hard link |
| --- | ---: | ---: |
| Dependency files by ID in the runtime alone | 17,564 | 17,568 |
| Already present in the build by file ID | 0 | 15,470 |
| Added to the build and store | 17,564 | 2,098 |
| Manifest, lockfile and two ignore files | 1,066 | 1,066 |
| **Total added by file ID** | **18,630** | **3,164** |

In alpha.15+, the benchmark also checks [`runtime --report-size`](migration.md#compare-runtime-and-build-sizes) against the independent audit. The first two rows are enough to calculate the file lengths that the runtime adds to the build alone. Counting the store too requires checking for links to the store that the build does not already have.

Sharing package files reduced the extra cost by **15,466 bytes** in this small example. Generated pnpm metadata differed by four bytes. The compiler stays in the build and in the store in both cases. The totals exclude application files, directories, link entries, filesystem allocation and temporary caches. Generated metadata can vary with paths and platform.

## Install timing

~~~sh
npm run bench -- 3
~~~

Each round uses the public CLI with a fresh metadata cache. `n27 lock` resolves the fixture in one store. Before timing installation, the benchmark verifies the original manifest, the absence of `node_modules` and the absence of the separate install store. The first frozen install populates that store. The second uses it offline. The benchmark runs both apps, verifies their lockfiles and audits both projects. Times include subprocess startup. Filesystem caching, antivirus, DNS and network conditions can affect them.

Starting in alpha.10 the benchmark checks the separation between lock generation and installation. Earlier measurements may include package installation in the resolution phase. Compare timings from the same benchmark version.

## Windows setup

Run `npm run test:windows -- --archive` on Windows after `npm ci --ignore-scripts`. The test builds an isolated bundle, runs optional setup and checks both the launcher and engine. It repeats setup, changes a byte in the test application's license file, and runs setup again. This forces a second app folder while leaving the pinned engine unchanged.

For pnpm 10.34.10 on Windows x64, the second app reused **20,020,974 bytes (19.09 MiB)** in the managed `node_modules`. The test checks that the engine file ID stays unchanged, both applications resolve the same pnpm and the engine entry still has a single hard link. Changing one byte of the managed pnpm license forces a new engine directory and preserves the edit in the original.

These are file lengths under the managed release directory. The ZIP, the extracted bundle, the launcher and filesystem metadata are outside that count. [Engine reuse](install-windows.zh-CN.md#engine-reuse) applies to optional setup from alpha.12 onwards. Running the extracted CLI directly creates no second installation.

[Windows timing samples](../bench/windows-baseline.md) · [Audit fields](audit.md)
