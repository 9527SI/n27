/** Exact byte count encoded in base 10. Use BigInt(value) for arithmetic. */
export type ByteCount = string;

export interface AuditOptions {
  /** Count files under an exact package directory name, including scopes. */
  package?: string;
  /** Replace project paths and omit example paths and filesystem error details. */
  redact?: boolean;
  /** Skip reading file contents. Cannot be combined with top. */
  linksOnly?: boolean;
  /** Include up to 100 groups, ordered by extra bytes. */
  top?: number;
  /** Cancel pending work and close files before rejecting the Promise. */
  signal?: AbortSignal;
}

export interface DuplicateGroup {
  fileBytes: ByteCount;
  duplicateBytes: ByteCount;
  copies: number;
  example?: string;
}

export interface AuditReport {
  projects: Array<{ root: string; files: number; logicalBytes: ByteCount; matchedFolders?: number }>;
  /** Physical package directories in the scan. Only present for a package filter. */
  matchedFolders?: number;
  logicalBytes: ByteCount;
  uniqueFileBytes: ByteCount;
  hardlinkReuseBytes: ByteCount;
  /** null when linksOnly was requested. */
  sameVolumeDuplicateBytes: ByteCount | null;
  topDuplicates?: DuplicateGroup[];
}

export interface DoctorOptions {
  redact?: boolean;
  /** An absolute store path. Defaults to N27_STORE_DIR when present. */
  store?: string;
}

export interface Finding {
  code: string;
  severity: 'review' | 'blocked';
  message: string;
}

export interface ProjectCheck {
  root: string;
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
  projects: ProjectCheck[];
  volumeCount: number;
  blocked: boolean;
}

export function audit(paths: readonly string[], options?: AuditOptions): Promise<AuditReport>;
export function doctor(paths: readonly string[], options?: DoctorOptions): DoctorReport;
