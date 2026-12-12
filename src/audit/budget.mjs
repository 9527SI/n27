export function parseBudget(value) {
  if (typeof value !== 'string' || !/^(?:0|[1-9][0-9]{0,29})$/.test(value)) {
    throw new Error('Pass a nonnegative decimal byte count with up to 30 digits and no leading zeros.');
  }
  return BigInt(value);
}

// A skipped content comparison is unknown, never zero. The file-ID budget
// only needs stat metadata, so it remains available in links-only mode.
export function checkBudgets(report, { limit, uniqueLimit } = {}) {
  if (limit !== undefined && report.sameVolumeDuplicateBytes === null) {
    throw new Error('A duplicate budget requires a full audit.');
  }
  const duplicate = limit !== undefined && BigInt(report.sameVolumeDuplicateBytes) > limit;
  const unique = uniqueLimit !== undefined && BigInt(report.uniqueFileBytes) > uniqueLimit;
  return { duplicate, unique, over: duplicate || unique };
}
