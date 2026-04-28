import type {
  AgentMentionProvider,
  ProviderCliResolver,
  ProviderId,
  ProviderSettingsTabRenderer,
  ProviderWorkspaceServices,
} from './types';

/**
 * Interface for the provider workspace/bootstrap registry.
 *
 * Extracted so tests can inject mock workspace services
 * without relying on the global static class.
 */
export interface IProviderWorkspaceRegistry {
  getServices(providerId: ProviderId): ProviderWorkspaceServices | null;
  requireServices(providerId: ProviderId): ProviderWorkspaceServices;
  getCommandCatalog(providerId: ProviderId): import('./commands/ProviderCommandCatalog').ProviderCommandCatalog | null;
  getAgentMentionProvider(providerId: ProviderId): AgentMentionProvider | null;
  refreshAgentMentions(providerId: ProviderId): Promise<void>;
  getCliResolver(providerId: ProviderId): ProviderCliResolver | null;
  getMcpServerManager(providerId: ProviderId): import('../mcp/McpServerManager').McpServerManager | null;
  getSettingsTabRenderer(providerId: ProviderId): ProviderSettingsTabRenderer | null;
}
