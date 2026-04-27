import type { ProviderCliResolver, ProviderSettingsReconciler } from '../../../core/providers/types';
import type { Conversation } from '../../../core/types';
import { getHostnameKey } from '../../../utils/env';
import { resolveCodebuddyCliPath } from '../runtime/CodebuddyBinaryLocator';
import { getCodebuddyProviderSettings } from '../settings';

export class CodebuddyCliResolver implements ProviderCliResolver {
  private cachedPath: string | null = null;
  private cacheKey = '';
  private readonly cachedHostname = getHostnameKey();

  resolveFromSettings(settings: Record<string, unknown>): string | null {
    const codebuddySettings = getCodebuddyProviderSettings(settings);
    const hostnamePath = codebuddySettings.cliPathsByHost[this.cachedHostname];

    const cacheKey = `${hostnamePath ?? ''}|${codebuddySettings.cliPath}|${codebuddySettings.environmentVariables}`;

    if (this.cachedPath !== null && this.cacheKey === cacheKey) {
      return this.cachedPath;
    }

    const resolved = resolveCodebuddyCliPath(
      hostnamePath,
      codebuddySettings.cliPath,
      codebuddySettings.environmentVariables,
    );

    this.cachedPath = resolved;
    this.cacheKey = cacheKey;
    return resolved;
  }

  reset(): void {
    this.cachedPath = null;
    this.cacheKey = '';
  }
}

export const codebuddySettingsReconciler: ProviderSettingsReconciler = {
  reconcileModelWithEnvironment(
    settings: Record<string, unknown>,
    conversations: Conversation[],
  ): { changed: boolean; invalidatedConversations: Conversation[] } {
    const codebuddySettings = getCodebuddyProviderSettings(settings);
    const envModel = codebuddySettings.environmentVariables.match(/CODEBUDDY_MODEL=(\S+)/)?.[1];

    if (!envModel || codebuddySettings.customModels.includes(envModel)) {
      return { changed: false, invalidatedConversations: [] };
    }

    return { changed: false, invalidatedConversations: [] };
  },

  normalizeModelVariantSettings(settings: Record<string, unknown>): boolean {
    const codebuddySettings = getCodebuddyProviderSettings(settings);
    return codebuddySettings.enabled;
  },
};
