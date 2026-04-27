import type { Query } from '@tencent-ai/agent-sdk';

import type { McpServerManager } from '../../../core/mcp/McpServerManager';
import type {
  ChatRuntimeEnsureReadyOptions,
  ChatRuntimeQueryOptions,
} from '../../../core/runtime/types';
import type { ClaudianSettings, PermissionMode } from '../../../core/types/settings';
import {
  resolveAdaptiveEffortLevel,
  resolveThinkingTokens,
} from '../types/models';
import type {
  ClosePersistentQueryOptions,
  PersistentQueryConfig,
} from './types';

export interface CodebuddyDynamicUpdateDeps {
  getPersistentQuery: () => Query | null;
  getCurrentConfig: () => PersistentQueryConfig | null;
  mutateCurrentConfig: (mutate: (config: PersistentQueryConfig) => void) => void;
  getVaultPath: () => string | null;
  getCliPath: () => string | null;
  getScopedSettings: () => ClaudianSettings;
  getPermissionMode: () => PermissionMode;
  resolveCodebuddySdkPermissionMode: (mode: PermissionMode) => string;
  mcpManager: McpServerManager;
  buildPersistentQueryConfig: (
    vaultPath: string,
    cliPath: string,
    externalContextPaths?: string[],
  ) => PersistentQueryConfig;
  needsRestart: (newConfig: PersistentQueryConfig) => boolean;
  ensureReady: (options: ChatRuntimeEnsureReadyOptions) => Promise<boolean>;
  setCurrentExternalContextPaths: (paths: string[]) => void;
  notifyFailure: (message: string) => void;
}

export async function applyCodebuddyDynamicUpdates(
  deps: CodebuddyDynamicUpdateDeps,
  queryOptions?: ChatRuntimeQueryOptions,
  restartOptions?: ClosePersistentQueryOptions,
  allowRestart = true,
): Promise<void> {
  const persistentQuery = deps.getPersistentQuery();
  if (!persistentQuery) {
    return;
  }

  const vaultPath = deps.getVaultPath();
  if (!vaultPath) {
    return;
  }

  const cliPath = deps.getCliPath();
  if (!cliPath) {
    return;
  }

  const settings = deps.getScopedSettings();
  const selectedModel = queryOptions?.model || settings.model;
  const permissionMode = deps.getPermissionMode();

  // Dynamic model update
  const currentConfig = deps.getCurrentConfig();
  if (currentConfig && selectedModel !== currentConfig.model) {
    try {
      await persistentQuery.setModel(selectedModel);
      deps.mutateCurrentConfig(config => {
        config.model = selectedModel;
      });
    } catch {
      deps.notifyFailure('Failed to update model');
    }
  }

  // Dynamic thinking tokens update
  const thinkingTokens = resolveThinkingTokens(selectedModel, settings.thinkingBudget);
  const currentThinking = deps.getCurrentConfig()?.thinkingTokens ?? null;
  if (thinkingTokens !== currentThinking) {
    try {
      await persistentQuery.setMaxThinkingTokens(thinkingTokens);
      deps.mutateCurrentConfig(config => {
        config.thinkingTokens = thinkingTokens;
      });
    } catch {
      deps.notifyFailure('Failed to update thinking budget');
    }
  } else {
    deps.mutateCurrentConfig(config => {
      config.thinkingTokens = thinkingTokens;
    });
  }

  // Dynamic effort level update
  const effortLevel = resolveAdaptiveEffortLevel(selectedModel, settings.effortLevel);
  if (effortLevel !== null) {
    const currentEffort = deps.getCurrentConfig()?.effortLevel ?? null;
    if (effortLevel !== currentEffort) {
      try {
        // CodeBuddy SDK may not support applyFlagSettings; skip if unavailable
        if (typeof (persistentQuery as unknown as { applyFlagSettings?: unknown }).applyFlagSettings === 'function') {
          await (persistentQuery as unknown as { applyFlagSettings: (settings: unknown) => Promise<void> }).applyFlagSettings({ effortLevel });
        }
        deps.mutateCurrentConfig(config => {
          config.effortLevel = effortLevel;
        });
      } catch {
        deps.notifyFailure('Failed to update effort level');
      }
    }
  } else {
    deps.mutateCurrentConfig(config => {
      config.effortLevel = null;
    });
  }

  // Dynamic permission mode update
  const configBeforePermissionUpdate = deps.getCurrentConfig();
  if (configBeforePermissionUpdate) {
    const sdkMode = deps.resolveCodebuddySdkPermissionMode(permissionMode);
    const currentSdkMode = configBeforePermissionUpdate.codebuddySdkPermissionMode ?? null;
    if (sdkMode !== currentSdkMode) {
      try {
        await persistentQuery.setPermissionMode(sdkMode as Parameters<Query['setPermissionMode']>[0]);
        deps.mutateCurrentConfig(config => {
          config.permissionMode = permissionMode;
          config.codebuddySdkPermissionMode = sdkMode;
        });
      } catch {
        deps.notifyFailure('Failed to update permission mode');
      }
    } else {
      deps.mutateCurrentConfig(config => {
        config.permissionMode = permissionMode;
        config.codebuddySdkPermissionMode = sdkMode;
      });
    }
  }

  // Dynamic MCP server update — try setMcpServers() before falling back to restart
  const mcpMentions = queryOptions?.mcpMentions || new Set<string>();
  const uiEnabledServers = queryOptions?.enabledMcpServers || new Set<string>();
  const combinedMentions = new Set([...mcpMentions, ...uiEnabledServers]);
  const mcpServers = deps.mcpManager.getActiveServers(combinedMentions);
  const mcpServersKey = JSON.stringify(mcpServers);

  if (deps.getCurrentConfig() && mcpServersKey !== deps.getCurrentConfig()!.mcpServersKey) {
    try {
      // CodeBuddy SDK may support setMcpServers — try it first
      if (typeof (persistentQuery as unknown as { setMcpServers?: unknown }).setMcpServers === 'function') {
        await (persistentQuery as unknown as { setMcpServers: (servers: Record<string, unknown>) => Promise<void> }).setMcpServers(mcpServers);
      }
      deps.mutateCurrentConfig(config => {
        config.mcpServersKey = mcpServersKey;
      });
    } catch {
      deps.notifyFailure('Failed to update MCP servers');
    }
  }

  // External context paths require restart
  const newExternalContextPaths = queryOptions?.externalContextPaths || [];
  deps.setCurrentExternalContextPaths(newExternalContextPaths);

  if (!allowRestart) {
    return;
  }

  // Check if restart is needed for config changes that can't be applied dynamically
  const newConfig = deps.buildPersistentQueryConfig(
    vaultPath,
    cliPath,
    newExternalContextPaths,
  );
  // Override the dynamic fields that were already applied
  newConfig.model = deps.getCurrentConfig()?.model ?? newConfig.model;
  newConfig.thinkingTokens = deps.getCurrentConfig()?.thinkingTokens ?? newConfig.thinkingTokens;
  newConfig.effortLevel = deps.getCurrentConfig()?.effortLevel ?? newConfig.effortLevel;
  newConfig.permissionMode = deps.getCurrentConfig()?.permissionMode ?? newConfig.permissionMode;
  newConfig.codebuddySdkPermissionMode = deps.getCurrentConfig()?.codebuddySdkPermissionMode ?? newConfig.codebuddySdkPermissionMode;
  newConfig.mcpServersKey = mcpServersKey;

  if (!deps.needsRestart(newConfig)) {
    return;
  }

  const restarted = await deps.ensureReady({
    externalContextPaths: newExternalContextPaths,
    preserveHandlers: restartOptions?.preserveHandlers,
    force: true,
  });

  // Re-apply dynamic updates after restart (like Claude does)
  if (restarted && deps.getPersistentQuery()) {
    await applyCodebuddyDynamicUpdates(deps, queryOptions, restartOptions, false);
  }
}
