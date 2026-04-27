import type { HostnameCliPaths } from '../types/settings';

/**
 * Normalizes a hostname-keyed CLI paths map from unknown storage values.
 * Strips empty/whitespace entries and validates value types.
 */
export function normalizeHostnameCliPaths(value: unknown): HostnameCliPaths {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  const result: HostnameCliPaths = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string' && entry.trim()) {
      result[key] = entry.trim();
    }
  }
  return result;
}
