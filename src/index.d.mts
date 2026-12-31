/** Exact byte count encoded in base 10. Use BigInt(value) for arithmetic. */
export type ByteCount = string;

/** Path-free totals observed so far. The phase order depends on the selected checks. */
export interface AuditProgress {
  readonly phase: 'projects' | 'comparing' | 'store' | 'verifying' | 'complete';
  readonly projectFiles: number;
  readonly storeFiles: number;
  /** Bytes read for hashing. Includes prefix checks and repeated reads. */
  readonly contentBytesRead: ByteCount;
}

export interface AuditOptions {
  /** Count allocation once per ID. Add linkScope and projectSharing for per-project values, or includeStore for store overlap. */
  allocation?: boolean;
  /** Count files under an exact package directory name, including scopes. */
  package?: string;
  /** Replace project paths and omit package names, example paths and filesystem error details. */
  redact?: boolean;
  /** Skip reading file contents. Compatible with largestPackages but excludes top and topPackages. */
  linksOnly?: boolean;
  /** Limit content bytes read for hashing. Requires a content audit. */
  maxReadBytes?: number | bigint;
  /** Group file IDs by whether more hard links exist outside the selected paths. */
  linkScope?: boolean;
  /** Measure files common to multiple selected projects, independently of any store. */
  projectSharing?: boolean;
  /** Explicit pnpm 10 store root or its v10 directory. Measures metadata only unless compareStore is enabled. */
  includeStore?: string;
  /** Verify separate copies against same-volume pnpm content. Requires includeStore and a full scan. */
  compareStore?: boolean;
  /** Probe selected content addresses only. Excludes includeStore, compareStore and linksOnly. */
  lookupStore?: string;
  /** Include up to 100 groups, ordered by extra bytes. */
  top?: number;
  /** Rank up to 100 package names by unambiguous extra bytes. Incompatible with package. */
  topPackages?: number;
  /** Rank up to 100 package names by unique file bytes. Incompatible with package. */
  largestPackages?: number;
  /** Called at phase boundaries and up to once per second within a phase. A rejected callback stops the scan. */
  onProgress?: (event: AuditProgress) => void | Promise<void>;
  /** Cancel pending work and close files before rejecting the Promise. */
  signal?: AbortSignal;
}

export interface DuplicateGroup {
  fileBytes: ByteCount;
  duplicateBytes: ByteCount;
  copies: number;
  example?: string;
}

export interface DuplicatePackage {
  /** Physical directory name, omitted when redacted. */
  name?: string;
  duplicateBytes: ByteCount;
  duplicateGroups: number;
  extraFiles: number;
}

export interface PackageFootprint {
  /** Physical directory name, omitted when redacted. */
  name?: string;
  /** File IDs, including empty files. */
  files: number;
  uniqueFileBytes: ByteCount;
  /** Subset also present in the explicit store. Requires includeStore or lookupStore. */
  storeSharedBytes?: ByteCount;
  /** Distinct project IDs matching verified store contents. With compareStore or lookupStore. */
  storeCopyBytes?: ByteCount;
}

export interface LinkCounts {
  files: number;
  bytes: ByteCount;
}

export interface LinkScope {
  /** All hard links were observed in the scan, including single-link files. */
  withinScan: LinkCounts;
  /** The filesystem reported more hard links than paths observed. */
  alsoOutside: LinkCounts;
  /** File ID or link count unavailable. Each path is counted individually. */
  unknown: LinkCounts;
}

export interface StoreLookup {
  /** Distinct same-volume SHA-512 addresses for selected nonempty project files. */
  addresses: number;
  /** Existing canonical paths at those addresses, including executable variants. */
  files: number;
  sharedFiles: number;
  sharedBytes: ByteCount;
  separateCopies: LinkCounts;
}

export interface StoreMeasurement {
  files: number;
  logicalBytes: ByteCount;
  uniqueFileBytes: ByteCount;
  /** File IDs also present in the selected project files. */
  sharedFiles: number;
  sharedBytes: ByteCount;
  /** Project bytes plus store bytes after counting every shared ID once. */
  combinedUniqueFileBytes: ByteCount;
  /** With allocation. Null if a project or store file lacks a reliable ID or block count. */
  allocation?: {
    /** Distinct file IDs in the selected store, including empty files. */
    uniqueFiles: number;
    /** Allocated bytes for the entire selected store. */
    bytes: ByteCount;
    /** Store allocation also counted in the selected project files. */
    sharedBytes: ByteCount;
    /** Project and store allocation after counting each shared ID once. */
    combinedBytes: ByteCount;
  } | null;
  /** Nonempty project file IDs also found by content but not by ID in this store. */
  separateCopies?: LinkCounts;
}

export interface ProjectSharing {
  /** File lengths after counting each ID once in this project. */
  uniqueFileBytes: ByteCount;
  /** File IDs also seen in one or more other selected projects. */
  sharedBytes: ByteCount;
  /** Seen only in this project within the selection. Links elsewhere may exist. */
  onlyHereBytes: ByteCount;
  /** Allocated bytes for IDs with every link in this project selection. Requires allocation, linkScope
   * and projectSharing. Null for unreliable project metadata. Does not predict space freed. */
  withinProjectAllocatedBytes?: ByteCount | null;
  /** Disjoint parts of onlyHereBytes. Requires linkScope and projectSharing. */
  onlyHereLinks?: {
    /** All hard links observed in this one selected tree, including single-link files. */
    withinScanBytes: ByteCount;
    /** The file system reports at least one link outside the selected project files. */
    alsoOutsideBytes: ByteCount;
    /** Missing file ID or link count. */
    unknownBytes: ByteCount;
  };
  /** Part of onlyHereBytes already sharing file IDs with the explicit store. */
  onlyHereStoreSharedBytes?: ByteCount;
  /** Part of onlyHereBytes verified as separate store matches with compareStore or lookupStore. */
  onlyHereStoreCopyBytes?: ByteCount;
}

/** Same-volume extra copies grouped by file content, without double counting. */
export interface CopyBreakdown {
  projectDuplicatesOnlyBytes: ByteCount;
  storeMatchesOnlyBytes: ByteCount;
  overlapBytes: ByteCount;
  /** Sum of the three disjoint parts, not an estimate of free space. */
  totalBytes: ByteCount;
}

export interface AuditReport {
  /** Absent unless requested. Null when allocation or identity is unavailable. */
  allocation?: { uniqueFiles: number; bytes: ByteCount } | null;
  projects: Array<{
    root: string;
    files: number;
    logicalBytes: ByteCount;
    matchedFolders?: number;
    sharing?: ProjectSharing;
  }>;
  /** File IDs present in at least two selected projects. Each ID counts once overall. */
  sharedAcrossProjects?: LinkCounts & {
    /** Shared across projects and also present in the store by ID. */
    storeSharedBytes?: ByteCount;
    /** Shared across projects and verified as separate matches in the store. */
    storeCopyBytes?: ByteCount;
  };
  /** Physical package directories in the scan. Only present for a package filter. */
  matchedFolders?: number;
  logicalBytes: ByteCount;
  uniqueFileBytes: ByteCount;
  hardlinkReuseBytes: ByteCount;
  /** When requested, the three byte counts sum to uniqueFileBytes. */
  linkScope?: LinkScope;
  /** Optional store measurement. Project totals and budgets stay separate. */
  store?: StoreMeasurement;
  /** Targeted address checks instead of a full store measurement. No combined size. */
  storeLookup?: StoreLookup;
  /** Present when comparing to a store. Null for nonempty files without reliable identities. */
  copyBreakdown?: CopyBreakdown | null;
  /** null when linksOnly was requested. */
  sameVolumeDuplicateBytes: ByteCount | null;
  topDuplicates?: DuplicateGroup[];
  topPackages?: DuplicatePackage[];
  /** Extra bytes attributed to packages below the topPackages cutoff. */
  otherPackageDuplicateBytes?: ByteCount;
  /** Extra bytes in groups with multiple or unknown package names. */
  unattributedDuplicateBytes?: ByteCount;
  largestPackages?: PackageFootprint[];
  /** Unique bytes attributed to packages below the largestPackages cutoff. */
  otherPackageUniqueFileBytes?: ByteCount;
  /** Unique bytes belonging to mixed or unknown package names. */
  unattributedUniqueFileBytes?: ByteCount;
  /** With a store and largestPackages, shared bytes below the cutoff. */
  otherPackageStoreSharedBytes?: ByteCount;
  /** With a store and largestPackages, shared bytes with mixed or unknown names. */
  unattributedStoreSharedBytes?: ByteCount;
  /** With a content comparison and largestPackages, separate matches below the cutoff. */
  otherPackageStoreCopyBytes?: ByteCount;
  /** With a content comparison and largestPackages, separate matches with mixed or unknown names. */
  unattributedStoreCopyBytes?: ByteCount;
}

export interface DoctorOptions {
  redact?: boolean;
  /** Require an installed pnpm layout and check required direct entries. */
  installed?: boolean;
  /** Check eligibility for a frozen install without development dependencies. */
  production?: boolean;
  /** Check eligibility for a frozen install without optional dependencies. */
  omitOptional?: boolean;
  /** An absolute store path. Defaults to N27_STORE_DIR when present. */
  store?: string;
}

export interface Finding {
  code: string;
  severity: 'review' | 'blocked';
  message: string;
}

export interface DirectCheck {
  required: number;
  verified: number;
  /** Declared local links whose targets were not opened. */
  external: number;
  failed: number;
  /** First twelve failures. A redacted report omits names. */
  problems: Array<{
    name?: string;
    reason: 'declaration' | 'missing' | 'layout' | 'target' | 'manifest' | 'identity' | 'version' | 'unreadable';
  }>;
  omitted: number;
}

export interface ProjectCheck {
  /** Present when an installed check could inspect a recognized layout. */
  direct?: DirectCheck;
  root: string;
  /** Dependency categories recorded by a recognized pnpm install. */
  included?: { dependencies: boolean; devDependencies: boolean; optionalDependencies: boolean };
  status: 'ready' | 'review' | 'blocked';
  volume: string | null;
  store: {
    source: 'engine' | 'N27_STORE_DIR';
    volume: 'same' | 'different' | 'unknown';
  } | null;
  migration: boolean;
  findings: Finding[];
}

export interface DoctorReport {
  installed?: true;
  /** Only present for a production preflight. */
  production?: true;
  /** Only present when checking a selection without optional dependencies. */
  omitOptional?: true;
  projects: ProjectCheck[];
  volumeCount: number;
  blocked: boolean;
}

export interface BackupOptions {
  /** Replace backup names and omit filesystem error details. */
  redact?: boolean;
  /** Measure the retained original dependency trees. */
  measure?: boolean;
  /** Compare originals with active dependencies, including shared file IDs. Implies measure. */
  compare?: boolean;
  signal?: AbortSignal;
}

export interface BackupEntry {
  name: string;
  /** Covers the saved manifest and npm lockfile only. */
  integrity: 'verified' | 'unverified' | 'changed' | 'unavailable';
  lockfile: 'package-lock.json' | 'npm-shrinkwrap.json' | null;
  originalModules: boolean | null;
  partialModules: boolean | null;
  size?: { files: number; logicalBytes: ByteCount };
}

export interface DependencySize {
  logicalBytes: ByteCount;
  uniqueFileBytes: ByteCount;
  hardlinkReuseBytes: ByteCount;
}

export interface BackupComparison {
  active: DependencySize & { files: number };
  /** The three regions sum to combinedUniqueFileBytes. Links elsewhere may exist. */
  onlyActiveBytes: ByteCount;
  sharedBytes: ByteCount;
  onlyBackupBytes: ByteCount;
  combinedUniqueFileBytes: ByteCount;
}

export type BackupComparisonIssue = 'no-originals' | 'operation-marker' | 'backup-unavailable' |
  'backup-changed' | 'active-missing' | 'active-unavailable' | 'selection-changed' | 'scan-failed';

export interface BackupReport {
  backups: BackupEntry[];
  markerPresent: boolean;
  needsAttention: boolean;
  /** Absent without measure or compare. Null if totals are unavailable. */
  originals?: DependencySize | null;
  comparison?: BackupComparison | null;
  /** Present when a requested comparison is unavailable. */
  comparisonIssue?: BackupComparisonIssue;
}

export type ScanMode = 'discover' | 'measure' | 'duplicates';
export type ScanLockfile = 'npm' | 'pnpm' | 'yarn' | 'bun' | 'mixed' | 'none';
export type ScanProgress = AuditProgress | {
  readonly phase: 'discovery';
  readonly directories: number;
  readonly projects: number;
};

interface ScanSettings {
  /** Required for a literal volume root. Omit for folders. */
  volume?: boolean;
  /** Up to 32 existing, non-overlapping physical folders relative to the scan root. */
  exclude?: readonly string[];
  /** Maximum nesting below the selected folder, 0–128. */
  maxDepth?: number;
  /** Discovery limit, 1–5000. */
  maxProjects?: number;
  /** Directory limit, 1–1000000. */
  maxDirs?: number;
  onProgress?: (event: ScanProgress) => void | Promise<void>;
  signal?: AbortSignal;
}

type ScanRows = { summary?: false; paths?: boolean };
type ScanDisplay = { summary: true; paths?: false; top?: never } | (ScanRows & { top?: number });

type ScanStore =
  | { lookupStore?: never; topStoreCopies?: never }
  | { mode: 'duplicates'; lookupStore: string; topStoreCopies?: never }
  | (ScanRows & { mode: 'duplicates'; lookupStore: string; topStoreCopies: number; topCopies?: never; top?: never });

type ScanPackages =
  | { package?: string; largestPackages?: never; topPackages?: never; packageNames?: false }
  | { package?: never; largestPackages: number; topPackages?: never; packageNames?: boolean }
  | { mode: 'duplicates'; package?: never; largestPackages?: number; topPackages: number; packageNames?: boolean };

/** Discovery is the default. Comparing file contents requires mode 'duplicates'. */
export type ScanOptions = ScanSettings & ScanStore & (
  | { allocation?: false }
  | { mode: 'measure' | 'duplicates'; allocation: boolean }
) & (
  | { maxReadBytes?: never }
  | { mode: 'duplicates'; maxReadBytes: number | bigint }
) & (
  | (ScanDisplay & { mode?: 'discover'; package?: never; top?: never; topCopies?: never;
      topPackages?: never; largestPackages?: never; packageNames?: false })
  | (ScanDisplay & ScanPackages & { mode: 'measure' | 'duplicates'; topCopies?: never })
  | (ScanRows & ScanPackages & { mode: 'duplicates'; top?: never; topCopies: number })
);

export interface ScanProject {
  /** Stable only within one scan. */
  id: string;
  /** Relative to the selected folder. Requires paths: true. */
  path?: string;
  state: 'installed' | 'missing' | 'skipped';
  lockfile: ScanLockfile;
  review: boolean;
  files?: number;
  logicalBytes?: ByteCount;
  matchedFolders?: number;
  uniqueFileBytes?: ByteCount;
  sharedBytes?: ByteCount;
  onlyHereBytes?: ByteCount;
  /** Measured with allocation. Counts only files whose links are all in this project's selected files. */
  withinProjectAllocatedBytes?: ProjectSharing['withinProjectAllocatedBytes'];
  onlyHereLinks?: ProjectSharing['onlyHereLinks'];
  /** Present with lookupStore. Both exclude IDs shared with other selected projects. */
  onlyHereStoreSharedBytes?: ByteCount;
  onlyHereStoreCopyBytes?: ByteCount;
  /** Present for rows ranked by topCopies. */
  extraCopyBytes?: ByteCount;
}

export interface ScanSummary {
  discovered: number;
  missing: number;
  skippedInstalls: number;
  review: number;
  lockfiles: Record<ScanLockfile, number>;
}

export interface ScanRanking {
  by: 'onlyHereLinks.withinScanBytes' | 'extraCopyBytes' | 'onlyHereStoreCopyBytes';
  limit: number;
  discovered: number;
  omitted: number;
  review: number;
  /** With topCopies or topStoreCopies, includes assignments to rows outside the display limit. */
  assignedBytes?: ByteCount;
  unassignedBytes?: ByteCount;
}

export interface ScanReport {
  unavailableByCode?: Record<string, number>;
  /** Up to 1,000 relative paths, only when paths is true. */
  unavailablePaths?: Array<{ phase: 'discovery' | 'dependencies'; code: string; path: string }>;
  mode: ScanMode;
  directories: number;
  installed: number;
  skipped: { excluded: number; links: number; otherVolumes: number; unavailable: number; depth: number };
  limits: { depth: number; projects: number; directories: number };
  partial: boolean;
  stoppedBy?: 'projects' | 'directories';
  /** Empty when summary is requested. */
  projects: ScanProject[];
  matchedProjects?: number;
  ranking?: ScanRanking;
  summary?: ScanSummary;
  /** Absent for discovery and when no installation was measured. */
  totals?: DependencySize & Pick<AuditReport,
    'allocation' | 'storeLookup' | 'copyBreakdown' | 'otherPackageStoreSharedBytes' | 'otherPackageStoreCopyBytes' |
    'unattributedStoreSharedBytes' | 'unattributedStoreCopyBytes' | 'largestPackages' | 'otherPackageUniqueFileBytes' | 'unattributedUniqueFileBytes' |
    'topPackages' | 'otherPackageDuplicateBytes' | 'unattributedDuplicateBytes'> & {
    linkScope: LinkScope;
    sharedAcrossProjects: NonNullable<AuditReport['sharedAcrossProjects']>;
    sameVolumeDuplicateBytes: ByteCount | null;
    matchedFolders?: number;
  };
}

export function scan(directory: string, options?: ScanOptions): Promise<ScanReport>;
export function backups(project: string, options?: BackupOptions): Promise<BackupReport>;
export function audit(paths: readonly string[], options?: AuditOptions): Promise<AuditReport>;
export function doctor(paths: readonly string[], options?: DoctorOptions): DoctorReport;
