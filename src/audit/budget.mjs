export function parseBudget(value) {
  if (typeof value !== 'string' || !/^(?:0|[1-9][0-9]{0,29})$/.test(value)) {
    throw new Error('Pass a nonnegative decimal byte count with up to 30 digits and no leading zeros.');
  }
  return BigInt(value);
}

export function exceedsBudget(report, limit) {
  if (limit === undefined) return false;
  if (report.sameVolumeDuplicateBytes === null) throw new Error('A duplicate budget requires a full audit.');
  return BigInt(report.sameVolumeDuplicateBytes) > limit;
}
