import { getProviderConfig, setProviderConfig } from '../../core/providers/providerConfig';
import { getProviderEnvironmentVariables } from '../../core/providers/providerEnvironment';
import { normalizeHostnameCliPaths } from '../../core/providers/providerSettingsHelpers';
import type { SettingsBag } from '../../core/providers/settings/SettingsBag';
import type { HostnameCliPaths, SystemPromptMode } from '../../core/types/settings';

export interface CodebuddyProviderSettings {
  enabled: boolean;
  cliPath: string;
  cliPathsByHost: HostnameCliPaths;
  customModels: string;
  environmentVariables: string;
  environmentHash: string;
  safeMode: CodebuddySafeMode;
  systemPromptMode: SystemPromptMode;
  loadUserSettings: boolean;
  internetEnvironment: '' | 'internal' | 'ioa';
}

export type CodebuddySafeMode = 'default' | 'acceptEdits' | 'plan';

export const DEFAULT_CODEBUDDY_PROVIDER_SETTINGS: Readonly<CodebuddyProviderSettings> = Object.freeze({
  enabled: false,
  cliPath: '',
  cliPathsByHost: {},
  customModels: '',
  environmentVariables: '',
  environmentHash: '',
  safeMode: 'acceptEdits',
  systemPromptMode: 'custom',
  loadUserSettings: false,
  internetEnvironment: '',
});

export function getCodebuddyProviderSettings(
  settings: SettingsBag,
): CodebuddyProviderSettings {
  const config = getProviderConfig(settings, 'codebuddy');

  return {
    enabled: (config.enabled as boolean | undefined)
      ?? (settings.codebuddyEnabled as boolean | undefined)
      ?? DEFAULT_CODEBUDDY_PROVIDER_SETTINGS.enabled,
    cliPath: (config.cliPath as string | undefined)
      ?? (settings.codebuddyCliPath as string | undefined)
      ?? DEFAULT_CODEBUDDY_PROVIDER_SETTINGS.cliPath,
    cliPathsByHost: normalizeHostnameCliPaths(config.cliPathsByHost ?? settings.codebuddyCliPathsByHost),
    customModels: (config.customModels as string | undefined)
      ?? DEFAULT_CODEBUDDY_PROVIDER_SETTINGS.customModels,
    environmentVariables: (config.environmentVariables as string | undefined)
      ?? getProviderEnvironmentVariables(settings, 'codebuddy')
      ?? DEFAULT_CODEBUDDY_PROVIDER_SETTINGS.environmentVariables,
    environmentHash: (config.environmentHash as string | undefined)
      ?? (settings.lastCodebuddyEnvHash as string | undefined)
      ?? DEFAULT_CODEBUDDY_PROVIDER_SETTINGS.environmentHash,
    safeMode: (config.safeMode as CodebuddySafeMode | undefined)
      ?? (settings.codebuddySafeMode as CodebuddySafeMode | undefined)
      ?? DEFAULT_CODEBUDDY_PROVIDER_SETTINGS.safeMode,
    systemPromptMode: (config.systemPromptMode as SystemPromptMode | undefined)
      ?? DEFAULT_CODEBUDDY_PROVIDER_SETTINGS.systemPromptMode,
    loadUserSettings: (config.loadUserSettings as boolean | undefined)
      ?? DEFAULT_CODEBUDDY_PROVIDER_SETTINGS.loadUserSettings,
    internetEnvironment: (config.internetEnvironment as '' | 'internal' | 'ioa' | undefined)
      ?? DEFAULT_CODEBUDDY_PROVIDER_SETTINGS.internetEnvironment,
  };
}

export function updateCodebuddyProviderSettings(
  settings: SettingsBag,
  updates: Partial<CodebuddyProviderSettings>,
): CodebuddyProviderSettings {
  const next = {
    ...getCodebuddyProviderSettings(settings),
    ...updates,
  };
  setProviderConfig(settings, 'codebuddy', next);
  return next;
}
