import type { Options, PermissionMode as SDKPermissionMode } from '@tencent-ai/agent-sdk';

import type { McpServerManager } from '../../../core/mcp/McpServerManager';
import {
  buildSystemPrompt,
  computeSystemPromptKey,
  type SystemPromptSettings,
} from '../../../core/prompt/mainAgent';
import type { ClaudianSettings, PermissionMode } from '../../../core/types/settings';
import {
  type CodebuddySafeMode,
  getCodebuddyProviderSettings,
} from '../settings';
import { toSettingsBag } from '../../../core/providers/settings/SettingsBag';
import {
  resolveAdaptiveEffortLevel,
  resolveThinkingTokens,
} from '../types/models';
import {
  DISABLED_BUILTIN_SUBAGENTS,
  type PersistentQueryConfig,
  UNSUPPORTED_SDK_TOOLS,
} from './types';

export interface QueryOptionsContext {
  vaultPath: string;
  cliPath: string;
  settings: ClaudianSettings;
  customEnv: Record<string, string>;
  enhancedPath: string;
  mcpManager: McpServerManager;
}

export interface PersistentQueryContext extends QueryOptionsContext {
  abortController?: AbortController;
  resume?: {
    sessionId: string;
    sessionAt?: string;
    fork?: boolean;
  };
  canUseTool?: Options['canUseTool'];
  hooks?: Options['hooks'];
  externalContextPaths?: string[];
}

export interface ColdStartQueryContext extends QueryOptionsContext {
  abortController?: AbortController;
  sessionId?: string;
  modelOverride?: string;
  canUseTool?: Options['canUseTool'];
  hooks?: Options['hooks'];
  mcpMentions?: Set<string>;
  enabledMcpServers?: Set<string>;
  allowedTools?: string[];
  hasEditorContext: boolean;
  externalContextPaths?: string[];
}

export class QueryOptionsBuilder {
  static needsRestart(
    currentConfig: PersistentQueryConfig | null,
    newConfig: PersistentQueryConfig,
  ): boolean {
    if (!currentConfig) return true;

    if (currentConfig.systemPromptKey !== newConfig.systemPromptKey) return true;
    if (currentConfig.disallowedToolsKey !== newConfig.disallowedToolsKey) return true;
    if (currentConfig.pluginsKey !== newConfig.pluginsKey) return true;
    if (currentConfig.settingSources !== newConfig.settingSources) return true;
    if (currentConfig.codebuddyCliPath !== newConfig.codebuddyCliPath) return true;

    if (currentConfig.enableChrome !== newConfig.enableChrome) return true;

    if (QueryOptionsBuilder.pathsChanged(currentConfig.externalContextPaths, newConfig.externalContextPaths)) {
      return true;
    }

    return false;
  }

  static buildPersistentQueryConfig(
    ctx: QueryOptionsContext,
    externalContextPaths?: string[],
  ): PersistentQueryConfig {
    const codebuddySettings = getCodebuddyProviderSettings(toSettingsBag(ctx.settings));
    const systemPromptSettings: SystemPromptSettings = {
      mediaFolder: ctx.settings.mediaFolder,
      customPrompt: ctx.settings.systemPrompt,
      vaultPath: ctx.vaultPath,
      userName: ctx.settings.userName,
    };

    const sdkPermissionMode = QueryOptionsBuilder.resolveCodebuddySdkPermissionMode(
      ctx.settings.permissionMode,
      codebuddySettings.safeMode,
    );

    const disallowedToolsKey = ctx.mcpManager.getAllDisallowedMcpTools().join('|');

    return {
      model: ctx.settings.model,
      thinkingTokens: resolveThinkingTokens(ctx.settings.model, ctx.settings.thinkingBudget),
      effortLevel: resolveAdaptiveEffortLevel(ctx.settings.model, ctx.settings.effortLevel),
      permissionMode: ctx.settings.permissionMode,
      codebuddySdkPermissionMode: sdkPermissionMode,
      systemPromptKey: codebuddySettings.systemPromptMode + '::' + computeSystemPromptKey(systemPromptSettings),
      disallowedToolsKey,
      mcpServersKey: '',
      pluginsKey: '',
      externalContextPaths: externalContextPaths || [],
      settingSources: codebuddySettings.loadUserSettings ? 'user,project' : 'project',
      codebuddyCliPath: ctx.cliPath,
      enableChrome: false,
    };
  }

  static buildPersistentQueryOptions(ctx: PersistentQueryContext): Options {
    const { options, codebuddySettings } = QueryOptionsBuilder.buildBaseOptions(
      ctx,
      ctx.settings.model,
      ctx.abortController,
    );

    options.disallowedTools = [
      ...ctx.mcpManager.getAllDisallowedMcpTools(),
      ...UNSUPPORTED_SDK_TOOLS,
      ...DISABLED_BUILTIN_SUBAGENTS,
    ];

    QueryOptionsBuilder.applyPermissionMode(
      options,
      ctx.settings.permissionMode,
      codebuddySettings.safeMode,
      ctx.canUseTool,
    );
    QueryOptionsBuilder.applyThinking(options, ctx.settings, ctx.settings.model);
    if (ctx.hooks) {
      options.hooks = ctx.hooks;
    }

    options.enableFileCheckpointing = true;

    if (ctx.resume) {
      options.resume = ctx.resume.sessionId;
      if (ctx.resume.sessionAt) {
        options.resumeSessionAt = ctx.resume.sessionAt;
      }
      if (ctx.resume.fork) {
        options.forkSession = true;
      }
    }

    if (ctx.externalContextPaths && ctx.externalContextPaths.length > 0) {
      options.additionalDirectories = ctx.externalContextPaths;
    }

    return options;
  }

  static buildColdStartQueryOptions(ctx: ColdStartQueryContext): Options {
    const selectedModel = ctx.modelOverride ?? ctx.settings.model;
    const { options, codebuddySettings } = QueryOptionsBuilder.buildBaseOptions(
      ctx,
      selectedModel,
      ctx.abortController,
    );

    const mcpMentions = ctx.mcpMentions || new Set<string>();
    const uiEnabledServers = ctx.enabledMcpServers || new Set<string>();
    const combinedMentions = new Set([...mcpMentions, ...uiEnabledServers]);
    const mcpServers = ctx.mcpManager.getActiveServers(combinedMentions);

    if (Object.keys(mcpServers).length > 0) {
      options.mcpServers = mcpServers;
    }

    const disallowedMcpTools = ctx.mcpManager.getDisallowedMcpTools(combinedMentions);
    options.disallowedTools = [
      ...disallowedMcpTools,
      ...UNSUPPORTED_SDK_TOOLS,
      ...DISABLED_BUILTIN_SUBAGENTS,
    ];

    QueryOptionsBuilder.applyPermissionMode(
      options,
      ctx.settings.permissionMode,
      codebuddySettings.safeMode,
      ctx.canUseTool,
    );
    if (ctx.hooks) {
      options.hooks = ctx.hooks;
    }
    QueryOptionsBuilder.applyThinking(options, ctx.settings, ctx.modelOverride ?? ctx.settings.model);

    if (ctx.allowedTools !== undefined && ctx.allowedTools.length > 0) {
      options.allowedTools = ctx.allowedTools;
    }

    if (ctx.sessionId) {
      options.resume = ctx.sessionId;
    }

    if (ctx.externalContextPaths && ctx.externalContextPaths.length > 0) {
      options.additionalDirectories = ctx.externalContextPaths;
    }

    return options;
  }

  static resolveCodebuddySdkPermissionMode(
    permissionMode: PermissionMode,
    codebuddySafeMode: CodebuddySafeMode = 'acceptEdits',
  ): SDKPermissionMode {
    if (permissionMode === 'yolo') return 'bypassPermissions';
    if (permissionMode === 'plan') return 'plan';
    return codebuddySafeMode;
  }

  private static applyPermissionMode(
    options: Options,
    permissionMode: PermissionMode,
    codebuddySafeMode: CodebuddySafeMode,
    canUseTool?: Options['canUseTool'],
  ): void {
    options.allowDangerouslySkipPermissions = true;

    if (canUseTool) {
      options.canUseTool = canUseTool;
    }

    options.permissionMode = QueryOptionsBuilder.resolveCodebuddySdkPermissionMode(
      permissionMode,
      codebuddySafeMode,
    );
  }

  private static buildBaseOptions(
    ctx: QueryOptionsContext,
    model: string,
    abortController?: AbortController,
  ): { options: Options; codebuddySettings: ReturnType<typeof getCodebuddyProviderSettings> } {
    const codebuddySettings = getCodebuddyProviderSettings(toSettingsBag(ctx.settings));
    const systemPromptSettings: SystemPromptSettings = {
      mediaFolder: ctx.settings.mediaFolder,
      customPrompt: ctx.settings.systemPrompt,
      vaultPath: ctx.vaultPath,
      userName: ctx.settings.userName,
    };

    const env: Record<string, string> = {
      ...process.env as Record<string, string>,
      ...ctx.customEnv,
      PATH: ctx.enhancedPath,
    };

    if (codebuddySettings.internetEnvironment) {
      env.CODEBUDDY_INTERNET_ENVIRONMENT = codebuddySettings.internetEnvironment;
    }

    const options: Options = {
      cwd: ctx.vaultPath,
      systemPrompt: codebuddySettings.systemPromptMode === 'append'
        ? { append: ctx.settings.systemPrompt || '' }
        : buildSystemPrompt(systemPromptSettings),
      model,
      abortController,
      pathToCodebuddyCode: ctx.cliPath,
      settingSources: codebuddySettings.loadUserSettings ? ['user', 'project'] : ['project'],
      env,
      includePartialMessages: true,
    };

    return { options, codebuddySettings };
  }

  private static applyThinking(
    options: Options,
    settings: ClaudianSettings,
    model: string,
  ): void {
    const effortLevel = resolveAdaptiveEffortLevel(model, settings.effortLevel);
    const thinkingTokens = resolveThinkingTokens(model, settings.thinkingBudget);
    if (effortLevel !== null && thinkingTokens !== null) {
      options.maxThinkingTokens = thinkingTokens;
      return;
    }

    if (thinkingTokens !== null) {
      options.maxThinkingTokens = thinkingTokens;
    }
  }

  private static pathsChanged(a?: string[], b?: string[]): boolean {
    const aKey = [...(a || [])].sort().join('|');
    const bKey = [...(b || [])].sort().join('|');
    return aKey !== bKey;
  }
}
