import { Setting } from 'obsidian';

import { ProviderSettingsCoordinator } from '../../../core/providers/ProviderSettingsCoordinator';
import type { ProviderSettingsTabRenderer } from '../../../core/providers/types';
import type { SystemPromptMode } from '../../../core/types/settings';
import { renderEnvironmentSettingsSection } from '../../../features/settings/ui/EnvironmentSettingsSection';
import { McpSettingsManager } from '../../../features/settings/ui/McpSettingsManager';
import {
	renderProviderCliPathSetting,
	renderProviderLoadUserSettingsToggle,
	renderProviderMcpSection,
	renderProviderSafeModeSetting,
} from '../../../features/settings/ui/ProviderSettingsHelpers';
import { t } from '../../../i18n/i18n';
import { toSettingsBag } from '../../../core/providers/settings/SettingsBag';
import { getClaudeWorkspaceServices } from '../app/ClaudeWorkspaceServices';
import { resolveClaudeModelSelection } from '../modelOptions';
import { getClaudeProviderSettings, updateClaudeProviderSettings } from '../settings';
import { AgentSettings } from './AgentSettings';
import { claudeChatUIConfig } from './ClaudeChatUIConfig';
import { PluginSettingsManager } from './PluginSettingsManager';
import { PermissionRuleSettings } from './PermissionRuleSettings';
import { SlashCommandSettings } from './SlashCommandSettings';

export const claudeSettingsTabRenderer: ProviderSettingsTabRenderer = {
  render(container, context) {
    const claudeWorkspace = getClaudeWorkspaceServices();
    const settingsBag = toSettingsBag(context.plugin.settings);
    const claudeSettings = getClaudeProviderSettings(settingsBag);

    const reconcileActiveClaudeModelSelection = (): void => {
      const activeProvider = settingsBag.settingsProvider;
      if (activeProvider !== undefined && activeProvider !== 'claude') {
        return;
      }

      const currentModel = typeof settingsBag.model === 'string' ? settingsBag.model : '';
      const nextModel = resolveClaudeModelSelection(settingsBag, currentModel);
      if (!nextModel || nextModel === currentModel) {
        return;
      }

      settingsBag.model = nextModel;
      claudeChatUIConfig.applyModelDefaults(nextModel, settingsBag);
    };

    // --- Setup ---

    new Setting(container).setName(t('settings.setup')).setHeading();

    const platformDesc = process.platform === 'win32'
      ? t('settings.cliPath.descWindows')
      : t('settings.cliPath.descUnix');
    const cliPathDescription = `${t('settings.cliPath.desc')} ${platformDesc}`;
    const cliPathPlaceholder = process.platform === 'win32'
      ? 'D:\\nodejs\\node_global\\node_modules\\@anthropic-ai\\claude-code\\cli.js'
      : '/usr/local/lib/node_modules/@anthropic-ai/claude-code/cli.js';

    renderProviderCliPathSetting({
      container,
      providerId: 'claude',
      settingsBag,
      context,
      cliPathsByHost: claudeSettings.cliPathsByHost,
      onUpdateCliPathsByHost: (cliPathsByHost) => {
        updateClaudeProviderSettings(settingsBag, { cliPathsByHost });
      },
      onAfterPersist: async () => {
        claudeWorkspace.cliResolver.reset();
        const view = context.plugin.getView();
        await view?.getTabManager()?.broadcastToAllTabs(
          (service) => Promise.resolve(service.cleanup())
        );
      },
      description: cliPathDescription,
      placeholder: cliPathPlaceholder,
    });

    // --- Safety ---

    new Setting(container).setName(t('settings.safety')).setHeading();

    renderProviderSafeModeSetting({
      container,
      name: t('settings.claudeSafeMode.name'),
      description: t('settings.claudeSafeMode.desc'),
      currentValue: claudeSettings.safeMode,
      choices: [
        { value: 'acceptEdits', label: 'acceptEdits' },
        { value: 'default', label: 'default' },
      ],
      onChange: async (value) => {
        updateClaudeProviderSettings(settingsBag, { safeMode: value as 'acceptEdits' | 'default' });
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
          .setValue(claudeSettings.systemPromptMode || 'custom')
          .onChange(async (value) => {
            updateClaudeProviderSettings(settingsBag, { systemPromptMode: value as SystemPromptMode });
            await context.plugin.saveSettings();
            const view = context.plugin.getView();
            await view?.getTabManager()?.broadcastToAllTabs(
              async (service) => { await service.ensureReady({ force: true }); },
            );
          });
      });

    renderProviderLoadUserSettingsToggle({
      container,
      name: t('settings.loadUserSettings.name'),
      description: t('settings.loadUserSettings.desc'),
      currentValue: claudeSettings.loadUserSettings,
      onChange: async (value) => {
        updateClaudeProviderSettings(settingsBag, { loadUserSettings: value });
        await context.plugin.saveSettings();
      },
    });

    // --- Permission Rules ---

    new Setting(container).setName('Permission Rules').setHeading();

    const permRulesContainer = container.createDiv({ cls: 'claudian-perm-rules-container' });
    new PermissionRuleSettings(permRulesContainer, context.plugin);

    // --- Models ---

    new Setting(container).setName(t('settings.models')).setHeading();

    new Setting(container)
      .setName(t('settings.enableOpus1M.name'))
      .setDesc(t('settings.enableOpus1M.desc'))
      .addToggle((toggle) =>
        toggle
          .setValue(claudeSettings.enableOpus1M)
          .onChange(async (value) => {
            updateClaudeProviderSettings(settingsBag, { enableOpus1M: value });
            context.plugin.normalizeModelVariantSettings();
            await context.plugin.saveSettings();
            context.refreshModelSelectors();
          })
      );

    new Setting(container)
      .setName(t('settings.enableSonnet1M.name'))
      .setDesc(t('settings.enableSonnet1M.desc'))
      .addToggle((toggle) =>
        toggle
          .setValue(claudeSettings.enableSonnet1M)
          .onChange(async (value) => {
            updateClaudeProviderSettings(settingsBag, { enableSonnet1M: value });
            context.plugin.normalizeModelVariantSettings();
            await context.plugin.saveSettings();
            context.refreshModelSelectors();
          })
      );

    new Setting(container)
      .setName(t('settings.customModels.name'))
      .setDesc(t('settings.customModels.desc'))
      .addTextArea((text) => {
        let pendingCustomModels = claudeSettings.customModels;
        let savedCustomModels = claudeSettings.customModels;

        const commitCustomModels = async (): Promise<void> => {
          const previousCustomModels = savedCustomModels;
          const previousModel = typeof settingsBag.model === 'string' ? settingsBag.model : '';
          const previousTitleModel = typeof settingsBag.titleGenerationModel === 'string'
            ? settingsBag.titleGenerationModel
            : '';

          if (pendingCustomModels !== savedCustomModels) {
            updateClaudeProviderSettings(settingsBag, { customModels: pendingCustomModels });
            savedCustomModels = pendingCustomModels;
          }

          reconcileActiveClaudeModelSelection();
          const didReconcileTitleModel = ProviderSettingsCoordinator
            .reconcileTitleGenerationModelSelection(settingsBag);
          const nextModel = typeof settingsBag.model === 'string' ? settingsBag.model : '';
          const nextTitleModel = typeof settingsBag.titleGenerationModel === 'string'
            ? settingsBag.titleGenerationModel
            : '';
          const didModelSelectionChange = previousModel !== nextModel;
          const didCustomModelsChange = previousCustomModels !== savedCustomModels;

          if (!didCustomModelsChange && !didModelSelectionChange && !didReconcileTitleModel
            && previousTitleModel === nextTitleModel) {
            return;
          }

          await context.plugin.saveSettings();
          context.refreshModelSelectors();
        };

        text
          .setPlaceholder(t('settings.customModels.placeholder'))
          .setValue(claudeSettings.customModels)
          .onChange((value) => {
            pendingCustomModels = value;
          });
        text.inputEl.rows = 6;
        text.inputEl.cols = 40;
        text.inputEl.addEventListener('blur', () => {
          void commitCustomModels();
        });
      });

    // --- Slash Commands ---

    new Setting(container).setName(t('settings.slashCommands.name')).setHeading();

    const slashCommandsDesc = container.createDiv({ cls: 'claudian-sp-settings-desc' });
    const descP = slashCommandsDesc.createEl('p', { cls: 'setting-item-description' });
    descP.appendText(t('settings.slashCommands.desc') + ' ');
    descP.createEl('a', {
      text: 'Learn more',
      href: 'https://code.claude.com/docs/en/skills',
    });

    const slashCommandsContainer = container.createDiv({ cls: 'claudian-slash-commands-container' });
    new SlashCommandSettings(
      slashCommandsContainer,
      context.plugin.app,
      claudeWorkspace.commandCatalog,
    );

    context.renderHiddenProviderCommandSetting(container, 'claude', {
      name: t('settings.hiddenSlashCommands.name'),
      desc: t('settings.hiddenSlashCommands.desc'),
      placeholder: t('settings.hiddenSlashCommands.placeholder'),
    });

    // --- Subagents ---

    new Setting(container).setName(t('settings.subagents.name')).setHeading();

    const agentsDesc = container.createDiv({ cls: 'claudian-sp-settings-desc' });
    agentsDesc.createEl('p', {
      text: t('settings.subagents.desc'),
      cls: 'setting-item-description',
    });

    const agentsContainer = container.createDiv({ cls: 'claudian-agents-container' });
    new AgentSettings(agentsContainer, {
      app: context.plugin.app,
      agentManager: claudeWorkspace.agentManager,
      agentStorage: claudeWorkspace.agentStorage,
    });

    // --- MCP Servers ---

    renderProviderMcpSection({
      container,
      heading: t('settings.mcpServers.name'),
      description: t('settings.mcpServers.desc'),
      mcpContent: (mcpContainer) => {
        new McpSettingsManager(mcpContainer, {
          app: context.plugin.app,
          mcpStorage: claudeWorkspace.mcpStorage,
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

    // --- Plugins ---

    new Setting(container).setName(t('settings.plugins.name')).setHeading();

    const pluginsDesc = container.createDiv({ cls: 'claudian-plugin-settings-desc' });
    pluginsDesc.createEl('p', {
      text: t('settings.plugins.desc'),
      cls: 'setting-item-description',
    });

    const pluginsContainer = container.createDiv({ cls: 'claudian-plugins-container' });
    new PluginSettingsManager(pluginsContainer, {
      pluginManager: claudeWorkspace.pluginManager,
      agentManager: claudeWorkspace.agentManager,
      restartTabs: async () => {
        const view = context.plugin.getView();
        const tabManager = view?.getTabManager();
        if (!tabManager) {
          return;
        }

        await tabManager.broadcastToAllTabs(
          async (service) => { await service.ensureReady({ force: true }); },
        );
      },
    });

    // --- Environment ---

    renderEnvironmentSettingsSection({
      container,
      plugin: context.plugin,
      scope: 'provider:claude',
      heading: t('settings.environment'),
      name: t('settings.customVariables.name'),
      desc: 'Claude-owned runtime variables only. Use this for ANTHROPIC_* and Claude-specific toggles.',
      placeholder: 'ANTHROPIC_API_KEY=your-key\nANTHROPIC_BASE_URL=https://api.example.com\nANTHROPIC_MODEL=custom-model\nCLAUDE_CODE_USE_BEDROCK=1',
      renderCustomContextLimits: (target) => context.renderCustomContextLimits(target, 'claude'),
    });

    // --- Experimental ---

    new Setting(container).setName(t('settings.experimental')).setHeading();

    new Setting(container)
      .setName(t('settings.enableChrome.name'))
      .setDesc(t('settings.enableChrome.desc'))
      .addToggle((toggle) =>
        toggle
          .setValue(claudeSettings.enableChrome)
          .onChange(async (value) => {
            updateClaudeProviderSettings(settingsBag, { enableChrome: value });
            await context.plugin.saveSettings();
          })
      );

    new Setting(container)
      .setName(t('settings.enableBangBash.name'))
      .setDesc(t('settings.enableBangBash.desc'))
      .addToggle((toggle) =>
        toggle
          .setValue(claudeSettings.enableBangBash)
          .onChange(async (value) => {
            bangBashValidationEl.style.display = 'none';
            if (value) {
              const { findNodeExecutable, getEnhancedPath } = await import('../../../utils/env');
              const nodePath = findNodeExecutable(getEnhancedPath());
              if (!nodePath) {
                bangBashValidationEl.setText(t('settings.enableBangBash.validation.noNode'));
                bangBashValidationEl.style.display = 'block';
                toggle.setValue(false);
                return;
              }
            }
            updateClaudeProviderSettings(settingsBag, { enableBangBash: value });
            await context.plugin.saveSettings();
          })
      );

    const bangBashValidationEl = container.createDiv({ cls: 'claudian-bang-bash-validation' });
    bangBashValidationEl.style.color = 'var(--text-error)';
    bangBashValidationEl.style.fontSize = '0.85em';
    bangBashValidationEl.style.marginTop = '-0.5em';
    bangBashValidationEl.style.marginBottom = '0.5em';
    bangBashValidationEl.style.display = 'none';
  },
};
