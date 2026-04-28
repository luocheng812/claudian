import type {
  ProviderChatUIConfig,
  ProviderIconSvg,
  ProviderPermissionModeToggleConfig,
  ProviderReasoningOption,
  ProviderUIOption,
} from '../../../core/providers/types';
import { getCodebuddyProviderSettings } from '../settings';
import { ALL_CODEBUDDY_MODELS, getContextWindowSize } from '../types/models';

const CODEBUDDY_ICON: ProviderIconSvg = {
  viewBox: '0 0 24 24',
  path: 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z',
};

export const codebuddyChatUIConfig: ProviderChatUIConfig = {
  getModelOptions(settings: Record<string, unknown>): ProviderUIOption[] {
    const codebuddySettings = getCodebuddyProviderSettings(settings);
    const customModels = codebuddySettings.customModels.split('\n').filter(Boolean);

    const defaultOptions: ProviderUIOption[] = ALL_CODEBUDDY_MODELS.map((model) => ({
      value: model.id,
      label: model.name,
      providerIcon: CODEBUDDY_ICON,
    }));

    const customOptions: ProviderUIOption[] = customModels.map((id) => ({
      value: id.trim(),
      label: id.trim(),
      providerIcon: CODEBUDDY_ICON,
    }));

    return [...defaultOptions, ...customOptions];
  },

  ownsModel(model: string, settings: Record<string, unknown>): boolean {
    const codebuddySettings = getCodebuddyProviderSettings(settings);
    return ALL_CODEBUDDY_MODELS.some((m) => m.id === model) ||
      codebuddySettings.customModels.split('\n').some((m) => m.trim() === model && m.trim() !== '');
  },

  isAdaptiveReasoningModel(_model: string): boolean {
    return true;
  },

  getReasoningOptions(_model: string): ProviderReasoningOption[] {
    return [
      { value: 'low', label: 'Low', tokens: 0 },
      { value: 'medium', label: 'Medium', tokens: 0 },
      { value: 'high', label: 'High', tokens: 0 },
      { value: 'xhigh', label: 'Max', tokens: 0 },
    ];
  },

  getDefaultReasoningValue(_model: string): string {
    return 'medium';
  },

  getContextWindowSize(model: string, customLimits?: Record<string, number>): number {
    return getContextWindowSize(model, customLimits);
  },

  isDefaultModel(model: string): boolean {
    return ALL_CODEBUDDY_MODELS.some((m) => m.id === model);
  },

  applyModelDefaults(model: string, settings: unknown): void {
    const s = settings as Record<string, unknown>;
    s.model = model;
    s.effortLevel = s.effortLevel ?? 'medium';
  },

  normalizeModelVariant(model: string, _settings: Record<string, unknown>): string {
    return model;
  },

  getCustomModelIds(envVars: Record<string, string>): Set<string> {
    const envModel = envVars.CODEBUDDY_MODEL;
    if (envModel) {
      return new Set([envModel]);
    }
    return new Set();
  },

  getPermissionModeToggle(): ProviderPermissionModeToggleConfig | null {
    return {
      inactiveValue: 'default',
      inactiveLabel: 'Default',
      activeValue: 'acceptEdits',
      activeLabel: 'Accept Edits',
      planValue: 'plan',
      planLabel: 'Plan',
    };
  },

  getProviderIcon(): ProviderIconSvg | null {
    return CODEBUDDY_ICON;
  },
};
