import type { HostnameCliPaths } from '../types/settings';
import { getProviderConfig, setProviderConfig } from './providerConfig';
import type { ProviderId } from './types';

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

/**
 * Common provider settings shared across all providers.
 * Each provider extends this with its own specific fields.
 */
export interface CommonProviderSettings {
  cliPath: string;
  cliPathsByHost: HostnameCliPaths;
  customModels: string;
  environmentVariables: string;
  environmentHash: string;
}

/**
 * Extracts common provider settings using the 3-tier fallback pattern:
 * 1. providerConfigs[providerId].<field>
 * 2. settings.<legacyTopLevelField>
 * 3. defaults
 */
export function extractCommonProviderSettings(
  settings: Record<string, unknown>,
  providerId: ProviderId,
  legacyKeys: {
    cliPath?: string;
    cliPathsByHost?: string;
    customModels?: string;
    environmentVariables?: string;
    environmentHash?: string;
  },
  defaults: CommonProviderSettings,
): CommonProviderSettings {
  const config = getProviderConfig(settings, providerId);

  return {
    cliPath: (config.cliPath as string | undefined)
      ?? (legacyKeys.cliPath ? settings[legacyKeys.cliPath] as string | undefined : undefined)
      ?? defaults.cliPath,
    cliPathsByHost: normalizeHostnameCliPaths(
      config.cliPathsByHost ?? (legacyKeys.cliPathsByHost ? settings[legacyKeys.cliPathsByHost] : undefined),
    ),
    customModels: (config.customModels as string | undefined)
      ?? (legacyKeys.customModels ? settings[legacyKeys.customModels] as string | undefined : undefined)
      ?? defaults.customModels,
    environmentVariables: (config.environmentVariables as string | undefined)
      ?? (legacyKeys.environmentVariables ? settings[legacyKeys.environmentVariables] as string | undefined : undefined)
      ?? defaults.environmentVariables,
    environmentHash: (config.environmentHash as string | undefined)
      ?? (legacyKeys.environmentHash ? settings[legacyKeys.environmentHash] as string | undefined : undefined)
      ?? defaults.environmentHash,
  };
}

/**
 * Updates common provider fields in the settings bag.
 */
export function updateCommonProviderSettings(
  settings: Record<string, unknown>,
  providerId: ProviderId,
  currentFullSettings: Record<string, unknown>,
  updates: Partial<CommonProviderSettings>,
): void {
  setProviderConfig(settings, providerId, {
    ...currentFullSettings,
    ...updates,
  });
}
