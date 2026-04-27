import { Setting } from 'obsidian';

import type { ProviderSettingsTabRenderer } from '../../../core/providers/types';
import { McpSettingsManager } from '../../../features/settings/ui/McpSettingsManager';
import { getCodebuddyWorkspaceServices } from '../app/CodebuddyWorkspaceServices';
import { getCodebuddyProviderSettings, updateCodebuddyProviderSettings } from '../settings';

export const codebuddySettingsTabRenderer: ProviderSettingsTabRenderer = {
  render(container: HTMLElement, context): void {
    const codebuddyWorkspace = getCodebuddyWorkspaceServices();
    const settingsBag = context.plugin.settings as unknown as Record<string, unknown>;
    const codebuddySettings = getCodebuddyProviderSettings(settingsBag);

    // --- Setup ---

    new Setting(container).setName('Setup').setHeading();

    new Setting(container)
      .setName('Enable CodeBuddy provider')
      .setDesc('When enabled, CodeBuddy models appear in the model selector for new conversations. Existing CodeBuddy sessions are preserved.')
      .addToggle((toggle) =>
        toggle
          .setValue(codebuddySettings.enabled)
          .onChange(async (value) => {
            updateCodebuddyProviderSettings(settingsBag, { enabled: value });
            await context.plugin.saveSettings();
            context.refreshModelSelectors();
          })
      );

    new Setting(container)
      .setName('CodeBuddy CLI path')
      .setDesc('Custom path to the local CodeBuddy CLI. Leave empty for auto-detection from PATH.')
      .addText((text) =>
        text
          .setPlaceholder('Auto-detect from PATH')
          .setValue(codebuddySettings.cliPath)
          .onChange(async (value) => {
            updateCodebuddyProviderSettings(settingsBag, { cliPath: value });
            await context.plugin.saveSettings();
          })
      );

    // --- Safety ---

    new Setting(container).setName('Safety').setHeading();

    new Setting(container)
      .setName('Safe mode')
      .setDesc('Controls how CodeBuddy asks for permission before executing tools.')
      .addDropdown((dropdown) =>
        dropdown
          .addOption('default', 'Default — ask for dangerous operations')
          .addOption('acceptEdits', 'Accept edits — auto-approve file edits')
          .addOption('plan', 'Plan — read-only, no tool execution')
          .setValue(codebuddySettings.safeMode)
          .onChange(async (value) => {
            updateCodebuddyProviderSettings(settingsBag, {
              safeMode: value as 'default' | 'acceptEdits' | 'plan',
            });
            await context.plugin.saveSettings();
          })
      );

    new Setting(container)
      .setName('Load user settings')
      .setDesc('Load CodeBuddy user settings from the CLI configuration.')
      .addToggle((toggle) =>
        toggle
          .setValue(codebuddySettings.loadUserSettings)
          .onChange(async (value) => {
            updateCodebuddyProviderSettings(settingsBag, { loadUserSettings: value });
            await context.plugin.saveSettings();
          })
      );

    // --- Models ---

    new Setting(container).setName('Models').setHeading();

    new Setting(container)
      .setName('Custom models')
      .setDesc('Additional model IDs to show in the model selector, one per line.')
      .addTextArea((text) =>
        text
          .setPlaceholder('my-custom-model')
          .setValue(codebuddySettings.customModels)
          .onChange(async (value) => {
            updateCodebuddyProviderSettings(settingsBag, { customModels: value });
            await context.plugin.saveSettings();
            context.refreshModelSelectors();
          })
      );

    // --- MCP Servers ---

    new Setting(container).setName('MCP Servers').setHeading();

    const mcpDesc = container.createDiv({ cls: 'claudian-mcp-settings-desc' });
    mcpDesc.createEl('p', {
      text: 'Configure Model Context Protocol servers that CodeBuddy can connect to for additional tools and data sources.',
      cls: 'setting-item-description',
    });

    const mcpContainer = container.createDiv({ cls: 'claudian-mcp-container' });
    new McpSettingsManager(mcpContainer, {
      app: context.plugin.app,
      mcpStorage: codebuddyWorkspace.mcpStorage,
      broadcastMcpReload: async () => {
        for (const view of context.plugin.getAllViews()) {
          await view.getTabManager()?.broadcastToAllTabs(
            (service) => service.reloadMcpServers(),
          );
        }
      },
    });

    // --- Environment ---

    new Setting(container).setName('Environment').setHeading();

    new Setting(container)
      .setName('Environment variables')
      .setDesc('Provider-specific environment variables, one per line (e.g. CODEBUDDY_INTERNET_ENVIRONMENT=ioa).')
      .addTextArea((text) =>
        text
          .setPlaceholder('CODEBUDDY_INTERNET_ENVIRONMENT=ioa')
          .setValue(codebuddySettings.environmentVariables)
          .onChange(async (value) => {
            updateCodebuddyProviderSettings(settingsBag, { environmentVariables: value });
            await context.plugin.saveSettings();
          })
      );

    // --- Authentication ---

    new Setting(container).setName('Authentication').setHeading();

    new Setting(container)
      .setName('Login status')
      .setDesc('Make sure you are logged in via the CodeBuddy CLI. Run "codebuddy" in your terminal to authenticate.')
      .addButton((btn) =>
        btn
          .setButtonText('Open docs')
          .setClass('mod-cta')
          .onClick(() => {
            window.open('https://www.codebuddy.cn/docs/cli/quickstart', '_blank');
          })
      );
  },
};
