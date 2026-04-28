import { ProviderRegistry } from './ProviderRegistry';
import type { SettingsBag } from './settings/SettingsBag';
import type { ProviderId } from './types';

export function getProviderForModel(model: string, settings?: SettingsBag): ProviderId {
  return ProviderRegistry.resolveProviderForModel(model, settings);
}

export function getEnabledProviderForModel(
  model: string,
  settings: SettingsBag,
  fallbackProviderId?: ProviderId,
): ProviderId {
  return ProviderRegistry.resolveProviderForModel(model, settings, {
    onlyEnabledProviders: true,
    fallbackProviderId,
  });
}
