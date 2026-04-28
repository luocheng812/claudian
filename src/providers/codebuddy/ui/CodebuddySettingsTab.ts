import { Setting } from 'obsidian';

import type { ProviderSettingsTabRenderer } from '../../../core/providers/types';
import type { SystemPromptMode } from '../../../core/types/settings';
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
import { t } from '../../../i18n/i18n';
import { getCodebuddyWorkspaceServices } from '../app/CodebuddyWorkspaceServices';
import { getCodebuddyProviderSettings, updateCodebuddyProviderSettings } from '../settings';
import { toSettingsBag } from '../../../core/providers/settings/SettingsBag';

export const codebuddySettingsTabRenderer: ProviderSettingsTabRenderer = {
  render(container: HTMLElement, context): void {
    const codebuddyWorkspace = getCodebuddyWorkspaceServices();
    const settingsBag = toSettingsBag(context.plugin.settings);
    const codebuddySettings = getCodebuddyProviderSettings(settingsBag);

    // --- Setup ---

    new Setting(container).setName(t('settings.setup')).setHeading();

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

    new Setting(container).setName(t('settings.safety')).setHeading();

    renderProviderSafeModeSetting({
      container,
      name: t('settings.codebuddySafeMode.name'),
      description: t('settings.codebuddySafeMode.desc'),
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

    new Setting(container)
      .setName(t('settings.systemPromptMode.name'))
      .setDesc(t('settings.systemPromptMode.desc'))
      .addDropdown((dropdown) => {
        dropdown
          .addOption('custom', t('settings.systemPromptMode.custom'))
          .addOption('append', t('settings.systemPromptMode.append'))
          .setValue(codebuddySettings.systemPromptMode || 'custom')
          .onChange(async (value) => {
            updateCodebuddyProviderSettings(settingsBag, { systemPromptMode: value as SystemPromptMode });
            await context.plugin.saveSettings();
            const view = context.plugin.getView();
            await view?.getTabManager()?.broadcastToAllTabs(
              async (service) => { await service.ensureReady({ force: true }); },
            );
          });
      });

    renderProviderLoadUserSettingsToggle({
      container,
      name: t('settings.codebuddyLoadUserSettings.name'),
      description: t('settings.codebuddyLoadUserSettings.desc'),
      currentValue: codebuddySettings.loadUserSettings,
      onChange: async (value) => {
        updateCodebuddyProviderSettings(settingsBag, { loadUserSettings: value });
        await context.plugin.saveSettings();
      },
    });

    // --- Models ---

    new Setting(container).setName(t('settings.models')).setHeading();

    renderProviderCustomModelsSetting({
      container,
      currentValue: codebuddySettings.customModels,
      placeholder: 'my-custom-model',
      onCommit: async (value) => {
        updateCodebuddyProviderSettings(settingsBag, { customModels: value });
        await context.plugin.saveSettings();
        context.refreshModelSelectors();
      },
    });

    // --- MCP Servers ---

    renderProviderMcpSection({
      container,
      description: t('settings.codebuddyMcpServers.desc'),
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
      heading: t('settings.environment'),
      name: t('settings.codebuddyEnvironment.name'),
      desc: t('settings.codebuddyEnvironment.desc'),
      placeholder: t('settings.codebuddyEnvironment.placeholder'),
      renderCustomContextLimits: (target) => context.renderCustomContextLimits(target, 'codebuddy'),
    });

    // --- Authentication ---

    new Setting(container).setName(t('settings.codebuddyAuth.name')).setHeading();

    new Setting(container)
      .setName(t('settings.codebuddyAuth.name'))
      .setDesc(t('settings.codebuddyAuth.desc'))
      .addButton((btn) =>
        btn
          .setButtonText(t('settings.codebuddyAuth.btn'))
          .setClass('mod-cta')
          .onClick(() => {
            window.open('https://www.codebuddy.cn/docs/cli/quickstart', '_blank');
          })
      );
  },
};
