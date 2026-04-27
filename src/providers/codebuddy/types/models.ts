export type CodebuddyModel = string;

// Default models for iOA environment
export const DEFAULT_CODEBUDDY_MODELS = [
  { id: 'kimi-k2.6-ioa', name: 'Kimi K2.6', contextWindow: 256000 },
  { id: 'kimi-k2.5-ioa', name: 'Kimi K2.5', contextWindow: 256000 },
  { id: 'glm-5.1-ioa', name: 'GLM 5.1', contextWindow: 128000 },
  { id: 'glm-5.0-turbo-ioa', name: 'GLM 5.0 Turbo', contextWindow: 128000 },
  { id: 'glm-5v-turbo-ioa', name: 'GLM 5V Turbo', contextWindow: 128000 },
  { id: 'glm-5.0-ioa', name: 'GLM 5.0', contextWindow: 128000 },
  { id: 'glm-4.7-ioa', name: 'GLM 4.7', contextWindow: 128000 },
  { id: 'minimax-m2.7-ioa', name: 'MiniMax M2.7', contextWindow: 128000 },
  { id: 'minimax-m2.5-ioa', name: 'MiniMax M2.5', contextWindow: 128000 },
  { id: 'hy3-preview-ioa', name: 'HY3 Preview', contextWindow: 128000 },
  { id: 'hunyuan-2.0-thinking-ioa', name: 'Hunyuan 2.0 Thinking', contextWindow: 128000 },
  { id: 'deepseek-v3-2-volc-ioa', name: 'DeepSeek V3.2 Volc', contextWindow: 128000 },
] as const;

// General models (non-iOA)
export const GENERAL_CODEBUDDY_MODELS = [
  { id: 'claude-sonnet-4.6', name: 'Claude Sonnet 4.6', contextWindow: 200000 },
  { id: 'claude-sonnet-4.6-1m', name: 'Claude Sonnet 4.6 (1M)', contextWindow: 1000000 },
  { id: 'claude-4.5', name: 'Claude 4.5', contextWindow: 200000 },
  { id: 'claude-opus-4.7', name: 'Claude Opus 4.7', contextWindow: 200000 },
  { id: 'claude-opus-4.7-1m', name: 'Claude Opus 4.7 (1M)', contextWindow: 1000000 },
  { id: 'claude-opus-4.6', name: 'Claude Opus 4.6', contextWindow: 200000 },
  { id: 'claude-opus-4.6-1m', name: 'Claude Opus 4.6 (1M)', contextWindow: 1000000 },
  { id: 'claude-opus-4.5', name: 'Claude Opus 4.5', contextWindow: 200000 },
  { id: 'claude-haiku-4.5', name: 'Claude Haiku 4.5', contextWindow: 200000 },
  { id: 'gemini-3.1-pro', name: 'Gemini 3.1 Pro', contextWindow: 1000000 },
  { id: 'gemini-3.0-flash', name: 'Gemini 3.0 Flash', contextWindow: 1000000 },
  { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', contextWindow: 1000000 },
  { id: 'gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash Lite', contextWindow: 1000000 },
  { id: 'gpt-5.4', name: 'GPT 5.4', contextWindow: 128000 },
  { id: 'gpt-5.2', name: 'GPT 5.2', contextWindow: 128000 },
  { id: 'gpt-5.3-codex', name: 'GPT 5.3 Codex', contextWindow: 128000 },
  { id: 'gpt-5.2-codex', name: 'GPT 5.2 Codex', contextWindow: 128000 },
  { id: 'gpt-5.1', name: 'GPT 5.1', contextWindow: 128000 },
  { id: 'gpt-5.1-codex', name: 'GPT 5.1 Codex', contextWindow: 128000 },
  { id: 'gpt-5.1-codex-max', name: 'GPT 5.1 Codex Max', contextWindow: 128000 },
  { id: 'gpt-5.1-codex-mini', name: 'GPT 5.1 Codex Mini', contextWindow: 128000 },
] as const;

export const ALL_CODEBUDDY_MODELS = [...DEFAULT_CODEBUDDY_MODELS, ...GENERAL_CODEBUDDY_MODELS];

export const DEFAULT_CODEBUDDY_PRIMARY_MODEL: CodebuddyModel = 'kimi-k2.6-ioa';
export const FAST_TIER_CODEBUDDY_MODEL: CodebuddyModel = 'gemini-3.0-flash';

export function isDefaultCodebuddyModel(model: string): boolean {
  return ALL_CODEBUDDY_MODELS.some(m => m.id === model);
}

export function getContextWindowSize(model: string, customLimits?: Record<string, number>): number {
  if (customLimits?.[model]) {
    return customLimits[model];
  }
  const known = ALL_CODEBUDDY_MODELS.find(m => m.id === model);
  if (known) {
    return known.contextWindow;
  }
  // Fallback for unknown models
  return 128000;
}

export type EffortLevel = 'low' | 'medium' | 'high' | 'xhigh' | null;

export function resolveAdaptiveEffortLevel(model: string, effortLevel: string | null): EffortLevel {
  if (!effortLevel || effortLevel === 'none') {
    return null;
  }
  return effortLevel as EffortLevel;
}

export function resolveThinkingTokens(model: string, budget: string | null): number | null {
  if (!budget || budget === 'none') {
    return null;
  }
  const num = parseInt(budget, 10);
  return isNaN(num) ? null : num;
}
