import type { Options } from '@tencent-ai/agent-sdk';
import { query as agentQuery } from '@tencent-ai/agent-sdk';

import { ProviderSettingsCoordinator } from '../../../core/providers/ProviderSettingsCoordinator';
import type ClaudianPlugin from '../../../main';
import { getEnhancedPath, getMissingNodeError, parseEnvironmentVariables } from '../../../utils/env';
import { getVaultPath } from '../../../utils/path';
import { extractAssistantText } from '../../claude/auxiliary/extractAssistantText';
import { getCodebuddyProviderSettings } from '../settings';
import { toSettingsBag } from '../../../core/providers/settings/SettingsBag';
import {
  resolveAdaptiveEffortLevel,
  resolveThinkingTokens,
} from '../types/models';

export interface ColdStartQueryConfig {
  plugin: ClaudianPlugin;
  systemPrompt: string;
  /** Tools available to the model. Omit for SDK default (all tools). */
  tools?: string[];
  hooks?: Options['hooks'];
  /** Override model. Default: provider setting. */
  model?: string;
  /**
   * Thinking configuration override:
   * - undefined: use provider settings (adaptive or budget-based)
   * - { disabled: true }: skip all thinking configuration
   */
  thinking?: { disabled: true };
  /** Default: SDK default (true). */
  persistSession?: boolean;
  resumeSessionId?: string;
  abortController?: AbortController;
  /** Pre-fetched provider settings snapshot. Avoids a redundant fetch when the caller already has one. */
  providerSettings?: Record<string, unknown>;
  /** Called with accumulated text after each chunk. */
  onTextChunk?: (accumulatedText: string) => void;
}

export interface ColdStartQueryResult {
  text: string;
  sessionId: string | null;
}

export async function runColdStartQuery(
  config: ColdStartQueryConfig,
  prompt: string,
): Promise<ColdStartQueryResult> {
  const vaultPath = getVaultPath(config.plugin.app);
  if (!vaultPath) {
    throw new Error('Could not determine vault path');
  }

  const resolvedCliPath = config.plugin.getResolvedProviderCliPath('codebuddy');
  if (!resolvedCliPath) {
    throw new Error('CodeBuddy CLI not found');
  }

  const customEnv = parseEnvironmentVariables(
    config.plugin.getActiveEnvironmentVariables('codebuddy')
  );
  const enhancedPath = getEnhancedPath(customEnv.PATH, resolvedCliPath);

  const missingNodeError = getMissingNodeError(resolvedCliPath, enhancedPath);
  if (missingNodeError) {
    throw new Error(missingNodeError);
  }

  const settings = config.providerSettings
    ?? ProviderSettingsCoordinator.getProviderSettingsSnapshot(
      toSettingsBag(config.plugin.settings),
      'codebuddy',
    );
  const codebuddySettings = getCodebuddyProviderSettings(settings);

  const selectedModel = config.model ?? (settings.model as string);

  const env: Record<string, string> = {
    ...process.env as Record<string, string>,
    ...customEnv,
    PATH: enhancedPath,
  };

  if (codebuddySettings.internetEnvironment) {
    env.CODEBUDDY_INTERNET_ENVIRONMENT = codebuddySettings.internetEnvironment;
  }

  const options: Options = {
    cwd: vaultPath,
    systemPrompt: config.systemPrompt,
    model: selectedModel,
    abortController: config.abortController,
    pathToCodebuddyCode: resolvedCliPath,
    settingSources: codebuddySettings.loadUserSettings ? ['user', 'project'] : ['project'],
    env,
    permissionMode: 'bypassPermissions',
    allowDangerouslySkipPermissions: true,
  };

  if (config.tools !== undefined) {
    options.allowedTools = config.tools;
  }

  if (config.hooks) {
    options.hooks = config.hooks;
  }

  if (config.persistSession === false) {
    options.persistSession = false;
  }

  if (config.resumeSessionId) {
    options.resume = config.resumeSessionId;
  }

  if (!config.thinking?.disabled) {
    const thinkingTokens = resolveThinkingTokens(selectedModel, settings.thinkingBudget as string);
    if (thinkingTokens !== null) {
      options.maxThinkingTokens = thinkingTokens;
    }
  }

  const response = agentQuery({ prompt, options });
  let responseText = '';
  let sessionId: string | null = null;

  for await (const message of response) {
    if (config.abortController?.signal.aborted) {
      await response.interrupt();
      throw new Error('Cancelled');
    }

    if (
      message.type === 'system' &&
      message.subtype === 'init' &&
      message.session_id
    ) {
      sessionId = message.session_id;
    }

    const text = extractAssistantText(message);
    if (text) {
      responseText += text;
      config.onTextChunk?.(responseText);
    }
  }

  return { text: responseText, sessionId };
}
