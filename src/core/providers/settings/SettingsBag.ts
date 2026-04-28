import type { ClaudianSettings } from '../../types/settings';

/**
 * Opaque settings bag type used by provider-facing APIs.
 *
 * Providers never see `ClaudianSettings` directly — they receive this
 * type instead, which allows them to read/write their own keys via
 * the index signature without the core types knowing about every
 * provider's fields.
 *
 * Use {@link toSettingsBag} to convert from `ClaudianSettings`.
 */
export type SettingsBag = Record<string, unknown>;

/**
 * Converts a typed `ClaudianSettings` into the opaque `SettingsBag`
 * accepted by provider-facing APIs.
 *
 * This is a type-only conversion at runtime (the object is the same
 * reference). Centralising the cast here eliminates the scattered
 * `as unknown as Record<string, unknown>` double-casts across the
 * codebase and provides a single point of control for future type
 * improvements.
 */
export function toSettingsBag(settings: ClaudianSettings): SettingsBag {
  return settings as unknown as SettingsBag;
}
