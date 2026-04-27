import type { Plugin } from 'obsidian';

import { McpServerManager } from '../../../core/mcp/McpServerManager';
import type { ProviderCommandCatalog } from '../../../core/providers/commands/ProviderCommandCatalog';
import { ProviderWorkspaceRegistry } from '../../../core/providers/ProviderWorkspaceRegistry';
import type {
  AppMcpStorage,
  ProviderWorkspaceRegistration,
  ProviderWorkspaceServices,
} from '../../../core/providers/types';
import type { VaultFileAdapter } from '../../../core/storage/VaultFileAdapter';
import type ClaudianPlugin from '../../../main';
import { CodebuddyCommandCatalog } from '../commands/CodebuddyCommandCatalog';
import { CodebuddyCliResolver } from '../env/CodebuddySettingsReconciler';
import { StorageService } from '../storage/StorageService';
import { codebuddySettingsTabRenderer } from '../ui/CodebuddySettingsTab';

export interface CodebuddyWorkspaceServices extends ProviderWorkspaceServices {
  codebuddyStorage: StorageService;
  cliResolver: CodebuddyCliResolver;
  mcpStorage: AppMcpStorage;
  mcpManager: McpServerManager;
  commandCatalog: ProviderCommandCatalog;
}

export async function createCodebuddyWorkspaceServices(
  plugin: ClaudianPlugin,
  adapter: VaultFileAdapter,
): Promise<CodebuddyWorkspaceServices> {
  const codebuddyStorage = new StorageService(plugin as Plugin, adapter);
  await codebuddyStorage.ensureDirectories();

  const cliResolver = new CodebuddyCliResolver();
  const mcpStorage = codebuddyStorage.mcp;
  const mcpManager = new McpServerManager(mcpStorage);
  await mcpManager.loadServers();

  const commandCatalog = new CodebuddyCommandCatalog(codebuddyStorage.commands);

  return {
    codebuddyStorage,
    cliResolver,
    mcpStorage,
    mcpServerManager: mcpManager,
    mcpManager,
    commandCatalog,
    settingsTabRenderer: codebuddySettingsTabRenderer,
  };
}

export const codebuddyWorkspaceRegistration: ProviderWorkspaceRegistration<CodebuddyWorkspaceServices> = {
  initialize: async ({ plugin, vaultAdapter }) => createCodebuddyWorkspaceServices(plugin, vaultAdapter),
};

export function maybeGetCodebuddyWorkspaceServices(): CodebuddyWorkspaceServices | null {
  return ProviderWorkspaceRegistry.getServices('codebuddy') as CodebuddyWorkspaceServices | null;
}

export function getCodebuddyWorkspaceServices(): CodebuddyWorkspaceServices {
  return ProviderWorkspaceRegistry.requireServices('codebuddy') as CodebuddyWorkspaceServices;
}
