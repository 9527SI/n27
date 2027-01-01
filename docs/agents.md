# Use N27 with a coding agent

[简体中文](zh-CN/agents.md) · [Skill instructions](../skills/n27/SKILL.md) · [Manual CLI](../README.md#commands)

**Ask for a new app. Keep its own lockfile. Share matching dependency files with your other apps.** The N27 skill gives an agent the same read-only checks and install choices you can use in a terminal. N27 needs no background service or separate agent account.

## Set up once

Already using the skill? [Check for an update](#update-the-instructions) after upgrading the CLI in place. A new project can use N27 locally while retaining its npm or pnpm production workflow. Review the [folder plan and recovery costs](optimize.md) before authorizing changes to existing installs.

Use Node.js 22+ and the [full CLI](releases.md). If the `n27` command is free, install the pinned [npm package](https://www.npmjs.com/package/@9527si/n27/v/0.3.0) from a trusted directory.

~~~sh
npm install -g --ignore-scripts @9527si/n27@0.3.0
n27 --version
~~~

Expect `0.3.0` for this release. Keep the CLI in place. Each skill launcher points to that installation, so avoid a temporary `npx` cache. Inspect can scan but cannot install a skill. For reviewed source, run `npm ci --ignore-scripts` in the N27 checkout and use `node bin/n27.mjs` there in place of `n27`.

Pick your agent in the [interactive setup guide](https://9527si.github.io/n27/#agents) to copy one command at a time. Paste commands into a terminal and prompts into your agent. The first command previews the plan. The second creates three files under the current user's home. No administrator permissions are needed.

**[Codex](https://developers.openai.com/codex/skills/) · `~/.agents/skills/n27`**

~~~sh
n27 skill install
~~~

Check the Codex destination before installing.

~~~sh
n27 skill install --apply
~~~

**[Claude Code](https://code.claude.com/docs/en/skills) · `~/.claude/skills/n27`**

~~~sh
n27 skill install --agent claude
~~~

Check the Claude Code destination before installing.

~~~sh
n27 skill install --agent claude --apply
~~~

Start a new session. Try `$n27` in Codex or `/n27` in Claude Code. Agents can also select a skill from its description. Selection depends on the agent and its settings. The skill does not intercept shell commands, change PATH or force existing projects to migrate.

## Check the installation

From alpha.15, run this after changing the CLI location or updating N27. Use the full CLI you intend to keep. The check compares the instructions, agent metadata and launcher with the files that CLI would create. It never runs the installed launcher, writes files or outputs local paths.

~~~sh
n27 skill status
n27 skill status --agent claude --json
~~~

| Status | Exit | What to do |
| --- | --- | --- |
| `ready` | 0 | Start a new session. The files match this CLI. Check agent discovery separately. |
| `missing` | 2 | Preview `skill install` for the same agent. |
| `different` | 2 | Review `issues`. If `updateAvailable` is true, [preview an update](#update-the-instructions). Preserve local edits. |
| `blocked` | 2 | Check access, physical directories and the N27 installation. Avoid running an unverified launcher. |

The JSON report includes `agent` and `status`. Differences can include `launcher` (for example after moving the CLI), `instructions`, `metadata` or `layout` for missing or unexpected entries. Links and unreadable files can prevent verification. Invalid arguments exit 1. A match checks local files only. It cannot tell whether an agent has loaded the skill or whether a project shares dependencies.

## Try the skill without a project

After `ready`, open a new session and paste the line for your agent. The [interactive guide](https://9527si.github.io/n27/#agents) adds the selected agent’s prefix when you copy the prompt.

> $n27 Use this skill’s launcher to run only `demo --json` offline. Skip my projects. Show `runtimeResult` and `uniqueFileDifferenceBytes`, including `null`.

> /n27 Use this skill’s launcher to run only `demo --json` offline. Skip my projects. Show `runtimeResult` and `uniqueFileDifferenceBytes`, including `null`.

Check that the agent used the installed `scripts/n27.mjs`. If it cannot find the skill, test the matching launcher in PowerShell or a POSIX shell. This checks the local CLI independently of agent discovery.

**Codex**

~~~sh
node "$HOME/.agents/skills/n27/scripts/n27.mjs" demo --json
~~~

**Claude Code**

~~~sh
node "$HOME/.claude/skills/n27/scripts/n27.mjs" demo --json
~~~

The [offline demo](quick-start.md) uses temporary apps and its own store. Look for `offline: true` and `runtimeResult: 42`. A `null` difference means the temporary volume could not run the hard-link comparison. Leave it unknown.

With [N27 0.1.0](releases.md) on Windows NTFS, both launchers returned `42`. For the demo dependency, two independent copies counted as 131,314 bytes and the two hard-linked installs counted as 65,657 bytes. The difference, `uniqueFileDifferenceBytes`, was **65,657 bytes**. This counts each file ID once within each pair of apps. Physical allocation and store overhead are separate measurements.

## Prompts to try

> Create a small TypeScript app in a new folder. Use N27 for dependency sharing, run a test and tell me how you verified reuse.

For a new standalone project with no selected package manager, the agent can run `n27 doctor`, install from the reviewed manifest and check required packages with `n27 doctor --installed --redact`. Each project has its own `node_modules`. Immutable files can share hard links with a same-volume store. Choose `clone-or-copy` if a build modifies dependencies. Install scripts are disabled. See [how import methods work](migration.md#choose-how-dependencies-are-shared).

> Check the projects under ./work. Which installations are the largest, and which files are already shared? Keep names hidden and make no changes.

The agent can run the following commands. The first discovers candidate directories. The second reads file metadata. The third also reads file contents to compare potential duplicates, so use it when you want that comparison.

~~~sh
n27 scan ./work --json
n27 scan ./work --measure --progress --json
n27 scan ./work --duplicates --progress --json
~~~

### Copy a read-only folder prompt

In the [agent guide](https://9527si.github.io/n27/#agents), choose Codex or Claude Code and open **Check a folder without changing it**. Select **Skip archive/** to exclude an existing subfolder. Copy the prompt into your agent and review the paths before sending. The examples assume a `projects` folder under the current directory and an existing `projects/archive`. Use relative names you are comfortable sharing with your agent.

**By default**, the launcher measures by file ID and ranks up to five packages by size. Here is the equivalent CLI command with the exclusion enabled.

~~~sh
n27 scan ./projects --summary --json --measure --largest-packages 5 --exclude archive
~~~

**To compare contents**, select **Compare contents** instead. This ranks packages by duplicate bytes and sets one 64 MiB hashing allowance for the whole scan. If the next read would exceed the limit, N27 exits with code 1 without a report. Stop there. A retry would reset the allowance.

~~~sh
n27 scan ./projects --summary --json --duplicates --top-packages 5 --max-read-bytes 67108864 --exclude archive
~~~

Choose one command. Both hide names and paths. Keep [all exclusions](audit.md#exclude-project-folders) on every pass, for example `--exclude archive --exclude team/drafts`. An unverifiable exclusion stops the scan.

- Check `partial` and `skipped` before interpreting the rankings. Compare `summary.discovered` with `installed` to spot projects without an installation.
- If there are measured installations, `totals.sharedAcrossProjects.bytes` counts files already shared across projects once. Only the content comparison measures `totals.sameVolumeDuplicateBytes`. Treat a `null` as unknown. Duplicate file lengths alone cannot predict how much space you can recover.

To reproduce the launcher checks, run `npm run smoke` in a reviewed N27 checkout after setup. The [test](https://github.com/9527SI/n27/blob/main/scripts/smoke.mjs) uses a temporary home and a local registry. The Codex launcher installs the first app. The Claude Code launcher reuses its locked dependencies offline. With writes disabled, each launcher skips a fourth app, matches an explicit audit of three installed apps and stops without a report when the hashing allowance is zero. Agent discovery still depends on the host.

**Set a read allowance.** With alpha.19+, try “Compare TypeScript across ./work. Allow at most 64 MiB of file content reads. If that's too little, stop.” One command can do it with [`n27 scan ./work --duplicates --package typescript --max-read-bytes 67108864 --json`](audit.md#limit-content-reads). The allowance applies to one invocation. The skill tells the agent to stop on exhaustion and avoid retries that would reset the counter.

The report measures installed dependencies. Other files in the parent folder are outside its totals. Use [scan options](audit.md#find-projects-under-a-folder) for limits, partial results, an explicitly selected drive or local path display. Project numbers are specific to a scan. For large pnpm stores, [look up one package](audit.md#look-up-a-package-in-a-large-store) without walking the store.

With the full CLI from alpha.14, ask your agent to add [`--report-reuse`](migration.md#verify-reuse-after-installing) to `n27 install` or `n27 add`. You can see how many bytes are hard-linked to the selected store and how many match separate store files. The check reads dependency contents, so leave it off when you need a fast install.

## Which files are linked only inside one project?

With N27 0.3.0 or later, [check the launcher](#check-the-installation), then [copy the two-project prompt](https://9527si.github.io/n27/#agent-projects) for Codex or Claude Code. Replace both paths. The report labels them `project-1` and `project-2` in the order supplied. It uses link counts without scanning the store.

> Use the installed N27 skill. Run `n27 audit --links-only --allocation --project-sharing --link-scope --redact --json ./web ./api` only on these two projects. Compare `onlyHereLinks.withinScanBytes` with `withinProjectAllocatedBytes` under each project's `sharing`. Keep shared files separate and flag missing measurements. Read metadata only. Leave the projects unchanged.

Run `npm run test:registry` in a reviewed N27 checkout to reproduce this example with both launchers. On Windows x64 with NTFS, Node.js 24.22.3 and N27 0.3.0, the web app has two names for one local file. Its length counts once (**16,385 bytes**), and its allocated blocks total **20,480 bytes**. A second file has a link outside the projects and contributes to neither figure. The API shares its only file with the web app and the store, so both figures are **0**.

Treat missing or null values as unknown. These figures cannot predict how much space deleting a project would free. [See the TypeScript comparison](performance.md#allocation-within-one-project).

## How much space does the pnpm store add?

Select Codex or Claude Code on the [skill page](https://9527si.github.io/n27/#agents), then expand the [store prompt](https://9527si.github.io/n27/#agent-store). Use N27 0.2.0 or later. Replace all three paths before sending. Pause installs and only specify a pnpm 10 store you agree to measure in full. It may include packages used by other projects. You can also run this read-only command directly.

~~~sh
n27 audit --links-only --allocation --include-store ./store --redact --json ./web ./api
~~~

Read `store.allocation`. **Combined** is `combinedBytes`, which already counts shared file IDs once. **Extra** is `bytes` minus `sharedBytes`. These are decimal strings. Use `BigInt` for the subtraction. If the object is null or a required field is missing, report that result as unknown. Zero is valid. Other projects may still use the extra files.

To check both launchers, run `npm run test:registry` in a reviewed N27 checkout. It downloads the pinned npm package, verifies it, then tests offline in temporary folders with writes disabled for the audit. Two sample projects share one file with the store. The web app has one more file and the store has an index record.

On Windows x64 with NTFS, Node.js 24.22.3 and N27 0.2.0, both reports gave the same result. **32,768 project bytes + 8,192 extra bytes = 40,960 allocated bytes**. The test checks the calculation against file blocks on each system.

For real dependencies, see the separate [three-project TypeScript benchmark](performance.md#allocated-file-blocks). Neither measurement predicts how much deleting files would free.

## Review before cleanup

For large folders, ask for totals first. With alpha.16 or newer, [`n27 scan ./work --measure --summary --json`](audit.md#summarize-a-large-folder) gives an agent one short report. Check `summary.discovered`, `summary.review`, `installed` and `partial`. The empty `projects` list is intentional. Omit `--measure` for an inventory without measuring files.

When you do not know which package to investigate, ask for [the five largest packages](audit.md#rank-packages-across-a-folder) with `n27 scan ./work --measure --largest-packages 5 --summary --json`. For an authorized content comparison, use `--duplicates --top-packages 5` in place of `--measure --largest-packages 5`. Even a private package name can be sensitive. Only show names with `--package-names` if needed for local review.

For a long list, ask for the first ten projects to investigate. From alpha.14, `n27 scan ./work --measure --top 10 --json` ranks installed projects by the length of files with all hard links confined to that project. Check `partial` and `ranking.review` before drawing conclusions. Keep paths private. A high rank alone never justifies deletion.

To check just TypeScript from alpha.15, ask the agent to run [`n27 scan ./work --measure --package typescript --json`](audit.md#find-one-package-across-projects). Ask for the number of matching projects, physical folders and bytes shared across projects. The scan keeps the package name out of its report. A missing folder may still resolve through a workspace link.

To prioritize duplicate contents with permission to read the dependency files, use [`n27 scan ./work --duplicates --top-copies 10 --json`](audit.md#rank-independent-copies) from alpha.15. A high score can help select a project for migration testing. Ask for both assigned and unassigned bytes, including the projects below the display limit.

In alpha.14 and later, ask the agent to [separate files with outside links](audit.md#which-files-still-have-links-elsewhere). A project may be the only one using a tool in your selection while still sharing all its files with a store.

If the user has supplied a local pnpm 10 store and approved a content comparison, use [`n27 scan ./work --duplicates --lookup-store ./store --top-store-copies 5 --json`](audit.md#find-project-copies-already-in-a-store) from alpha.17. Replace both paths with the chosen locations. Report how many bytes match the store under separate IDs. Keep that figure separate from duplicates across projects. For a combined count, use [`totals.copyBreakdown.totalBytes`](audit.md#count-overlapping-copies-once) when present in alpha.18 or later. If the field is missing or the breakdown is null, report the two figures separately.

A duplicate is a lead for review. Equal contents can already share storage through copy-on-write, and hard links can extend outside the scan. A missing lockfile or an unbacked local patch can make a package hard to restore. Neither a clean preflight nor a backup status alone proves that deletion is safe.

- For a deployment preview in a trusted pnpm build, ask for [a read-only check](migration.md#check-a-runtime-before-installing) with `n27 runtime ../service --check --json`. The directory must stay absent. Offline availability remains unverified. When you request an actual production install, `n27 runtime ../service --report-size --json` creates the new directory and compares it with the build. If installation succeeds with `size: null`, repeat only the measurement.
- For an existing npm project, [test migration in a separate copy](migration.md#preview-then-decide). Keep the original and validate application behavior.
- For an old checkout, verify the exact location, uncommitted changes, required local inputs and recovery plan before deciding what to retain. Neither the scanner nor the installer removes dependency trees, backups or stores.

For a report you can review offline, ask the agent to [save a folder report](audit.md#save-a-folder-report) to a new file (alpha.17+). For example, “Scan only ./work, measure file sizes without reading dependency contents and save an anonymous HTML report. Tell me if any folders were inaccessible. Leave all projects in place.” The report omits names and paths. It still shows counts, byte totals and lockfile types.

## What gets installed

The installer copies the skill instructions and `agents/openai.yaml`. It generates a private `scripts/n27.mjs` launcher that loads the current CLI by absolute file URL. It reuses the same pnpm installation. Keep the launcher local because the URL can reveal your username or folder names. N27 processes files locally. Your agent may send prompts and command output to its provider, so use redacted reports and trusted projects.

## Update the instructions

After upgrading the CLI in the same location, check the skill for the agent you use. These examples use Codex. For Claude Code, replace `codex` with `claude` in each command.

~~~sh
n27 --version
n27 skill status --agent codex --json
~~~

CLI `0.3.0` recognizes the original instructions from `0.2.0`, `0.1.0`, npm `alpha.19` and GitHub `alpha.21`. If the instructions are the only difference, you’ll see this result. Several statuses share exit code **2**, so check the JSON before updating.

~~~json
{"agent":"codex","status":"different","issues":["instructions"],"updateAvailable":true}
~~~

- `ready` means no update is needed.
- If `updateAvailable` is `true`, run `n27 skill update --agent codex` to preview the change. N27 checks the old instructions by size and SHA-256 and requires a matching launcher, metadata and directory layout.
- For any other result, follow the [status table](#check-the-installation). Keep local edits and avoid running an unverified launcher.

After reviewing the preview, close sessions using the skill. To apply the update and verify it, run both commands separately.

~~~sh
n27 skill update --agent codex --apply
n27 skill status --agent codex --json
~~~

N27 moves the original to `~/.agents/n27-previous-…/instructions.md` (Claude Code uses `~/.claude/n27-previous-…/instructions.md`) before creating a fresh `SKILL.md`. Keep the backup. If interrupted, check both locations before resuming. Once the status is `ready`, open a new session and [test the launcher with temporary projects](#try-the-skill-without-a-project).

Repeating setup with identical files leaves them intact. If you moved the CLI, customized the skill or found a conflict, review the files and preserve a private copy outside skill discovery before setting up again. Do not write through links. To disable the skill, move just its folder out of the agent’s skills directory. Your projects and stores stay in place.
