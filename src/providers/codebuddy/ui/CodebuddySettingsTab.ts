import { Setting } from 'obsidian';

import type { ProviderSettingsTabRenderer } from '../../../core/providers/types';
import { renderEnvironmentSettingsSection } from '../../../features/settings/ui/EnvironmentSettingsSection';
import { McpSettingsManager } from '../../../features/settings/ui/McpSettingsManager';
import {
  renderProviderCliPathSetting,
  renderProviderCustomModelsSetting,
  renderProviderEnableToggle,
  renderProviderLoadUserSettingsToggle,
  renderProviderMcpSection,
  renderProviderSafeModeSetting,
} from '../../../features/settings/ui/ProviderSettingsHelpers';
import { getCodebuddyWorkspaceServices } from '../app/CodebuddyWorkspaceServices';
import { getCodebuddyProviderSettings, updateCodebuddyProviderSettings } from '../settings';

export const codebuddySettingsTabRenderer: ProviderSettingsTabRenderer = {
  render(container: HTMLElement, context): void {
    const codebuddyWorkspace = getCodebuddyWorkspaceServices();
    const settingsBag = context.plugin.settings as unknown as Record<string, unknown>;
    const codebuddySettings = getCodebuddyProviderSettings(settingsBag);

    // --- Setup ---

    new Setting(container).setName('Setup').setHeading();

    renderProviderEnableToggle({
      container,
      providerId: 'codebuddy',
      settingsBag,
      context,
      currentValue: codebuddySettings.enabled,
      onUpdate: (value) => {
        updateCodebuddyProviderSettings(settingsBag, { enabled: value });
      },
    });

    renderProviderCliPathSetting({
      container,
      providerId: 'codebuddy',
      settingsBag,
      context,
      cliPathsByHost: codebuddySettings.cliPathsByHost,
      legacyCliPath: codebuddySettings.cliPath,
      onUpdateCliPathsByHost: (cliPathsByHost) => {
        updateCodebuddyProviderSettings(settingsBag, { cliPathsByHost });
      },
      onAfterPersist: async () => {
        codebuddyWorkspace.cliResolver.reset();
        const view = context.plugin.getView();
        await view?.getTabManager()?.broadcastToAllTabs(
          (service) => Promise.resolve(service.cleanup())
        );
      },
    });

    // --- Safety ---

    new Setting(container).setName('Safety').setHeading();

    renderProviderSafeModeSetting({
      container,
      name: 'Safe mode',
      description: 'Controls how CodeBuddy asks for permission before executing tools.',
      currentValue: codebuddySettings.safeMode,
      choices: [
        { value: 'default', label: 'Default — ask for dangerous operations' },
        { value: 'acceptEdits', label: 'Accept edits — auto-approve file edits' },
        { value: 'plan', label: 'Plan — read-only, no tool execution' },
      ],
      onChange: async (value) => {
        updateCodebuddyProviderSettings(settingsBag, {
          safeMode: value as 'default' | 'acceptEdits' | 'plan',
        });
        await context.plugin.saveSettings();
      },
    });

    renderProviderLoadUserSettingsToggle({
      container,
      name: 'Load user settings',
      description: 'Load CodeBuddy user settings from the CLI configuration.',
      currentValue: codebuddySettings.loadUserSettings,
      onChange: async (value) => {
        updateCodebuddyProviderSettings(settingsBag, { loadUserSettings: value });
        await context.plugin.saveSettings();
      },
    });

    // --- Models ---

    new Setting(container).setName('Models').setHeading();

    renderProviderCustomModelsSetting({
      container,
      currentValue: codebuddySettings.customModels,
      onCommit: async (value) => {
        updateCodebuddyProviderSettings(settingsBag, { customModels: value });
        await context.plugin.saveSettings();
        context.refreshModelSelectors();
      },
    });

    // --- MCP Servers ---

    renderProviderMcpSection({
      container,
      description: 'Configure Model Context Protocol servers that CodeBuddy can connect to for additional tools and data sources.',
      mcpContent: (mcpContainer) => {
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
      },
    });

    // --- Environment ---

    renderEnvironmentSettingsSection({
      container,
      plugin: context.plugin,
      scope: 'provider:codebuddy',
      heading: 'Environment',
      name: 'CodeBuddy environment',
      desc: 'CodeBuddy-owned runtime variables only. Use this for CODEBUDDY_* and CodeBuddy-specific toggles.',
      placeholder: 'CODEBUDDY_INTERNET_ENVIRONMENT=ioa\nCODEBUDDY_MODEL=custom-model',
      renderCustomContextLimits: (target) => context.renderCustomContextLimits(target, 'codebuddy'),
    });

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
