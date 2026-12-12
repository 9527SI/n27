export function parseBudget(value) {
  if (typeof value !== 'string' || !/^(?:0|[1-9][0-9]{0,29})$/.test(value)) {
    throw new Error('Pass a nonnegative decimal byte count with up to 30 digits and no leading zeros.');
  }
  return BigInt(value);
}

// A missing measurement is never zero. Both file-ID budgets work without
// reading file contents. Only the combined one includes the selected store.
export function checkBudgets(report, { limit, uniqueLimit, combinedLimit } = {}) {
  if (limit !== undefined && report.sameVolumeDuplicateBytes === null) {
    throw new Error('A duplicate budget requires a full audit.');
  }
  if (combinedLimit !== undefined && report.store?.combinedUniqueFileBytes == null) {
    throw new Error('A combined budget requires a store measurement.');
  }
  const duplicate = limit !== undefined && BigInt(report.sameVolumeDuplicateBytes) > limit;
  const unique = uniqueLimit !== undefined && BigInt(report.uniqueFileBytes) > uniqueLimit;
  const combined = combinedLimit !== undefined && BigInt(report.store.combinedUniqueFileBytes) > combinedLimit;
  return { duplicate, unique, combined, over: duplicate || unique || combined };
}
