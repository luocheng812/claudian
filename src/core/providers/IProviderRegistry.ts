import type { ChatRuntime } from '../runtime/ChatRuntime';
import type { SettingsBag } from './settings/SettingsBag';
import type {
  CreateChatRuntimeOptions,
  InlineEditService,
  InstructionRefineService,
  ProviderCapabilities,
  ProviderChatUIConfig,
  ProviderConversationHistoryService,
  ProviderId,
  ProviderSettingsReconciler,
  ProviderSubagentLifecycleAdapter,
  ProviderTaskResultInterpreter,
  TitleGenerationService,
} from './types';

/**
 * Interface for the chat-facing provider registry.
 *
 * Extracted as an interface so tests can inject mock registries
 * without relying on the global static class.
 */
export interface IProviderRegistry {
  createChatRuntime(options: CreateChatRuntimeOptions): ChatRuntime;
  getCapabilities(providerId: ProviderId): ProviderCapabilities;
  getChatUIConfig(providerId: ProviderId): ProviderChatUIConfig;
  getSettingsReconciler(providerId: ProviderId): ProviderSettingsReconciler;
  getRegisteredProviderIds(): ProviderId[];
  getEnabledProviderIds(settings: SettingsBag): ProviderId[];
  isEnabled(providerId: ProviderId, settings: SettingsBag): boolean;
  resolveSettingsProviderId(settings: SettingsBag): ProviderId;
  resolveProviderForModel(
    model: string,
    settings?: SettingsBag,
    options?: {
      onlyEnabledProviders?: boolean;
      fallbackProviderId?: ProviderId;
    },
  ): ProviderId;
  getProviderDisplayName(providerId: ProviderId): string;
  getCustomModelIds(envVars: Record<string, string>): Set<string>;
  getEnvironmentKeyPatterns(providerId: ProviderId): RegExp[];
  getConversationHistoryService(providerId: ProviderId): ProviderConversationHistoryService;
  getTaskResultInterpreter(providerId: ProviderId): ProviderTaskResultInterpreter;
  getSubagentLifecycleAdapter(providerId: ProviderId): ProviderSubagentLifecycleAdapter | null;
  createTitleGenerationService(
    plugin: import('../../main').default,
    providerId: ProviderId,
  ): TitleGenerationService;
  createInstructionRefineService(
    plugin: import('../../main').default,
    providerId: ProviderId,
  ): InstructionRefineService;
  createInlineEditService(
    plugin: import('../../main').default,
    providerId: ProviderId,
  ): InlineEditService;
}
