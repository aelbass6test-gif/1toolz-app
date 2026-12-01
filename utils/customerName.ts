/**
 * Removes legacy trailing separators from customer names for UI use.
 * This is intentionally non-mutating and does not alter persisted records.
 */
export const cleanCustomerName = (name?: string | null): string =>
  String(name || '').replace(/\s*[-–—]+\s*$/u, '').trim();
