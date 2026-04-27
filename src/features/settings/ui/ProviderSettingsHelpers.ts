import * as fs from 'fs';
import { Setting } from 'obsidian';

import type { ProviderSettingsTabRendererContext } from '../../../core/providers/types';
import type { HostnameCliPaths } from '../../../core/types/settings';
import { getHostnameKey } from '../../../utils/env';
import { expandHomePath } from '../../../utils/path';

// ---------------------------------------------------------------------------
// Enable toggle
// ---------------------------------------------------------------------------

export interface RenderEnableToggleOptions {
  container: HTMLElement;
  providerId: string;
  settingsBag: Record<string, unknown>;
  context: ProviderSettingsTabRendererContext;
  currentValue: boolean;
  onUpdate: (value: boolean) => void;
}

export function renderProviderEnableToggle(options: RenderEnableToggleOptions): void {
  const { container, providerId, context, currentValue, onUpdate } = options;
  const label = providerId.charAt(0).toUpperCase() + providerId.slice(1);

  new Setting(container)
    .setName(`Enable ${label} provider`)
    .setDesc(`When enabled, ${label} models appear in the model selector for new conversations. Existing ${label} sessions are preserved.`)
    .addToggle((toggle) =>
      toggle
        .setValue(currentValue)
        .onChange(async (value) => {
          onUpdate(value);
          await context.plugin.saveSettings();
          context.refreshModelSelectors();
        })
    );
}

// ---------------------------------------------------------------------------
// CLI path (hostname-scoped)
// ---------------------------------------------------------------------------

export interface RenderCliPathOptions {
  container: HTMLElement;
  providerId: string;
  settingsBag: Record<string, unknown>;
  context: ProviderSettingsTabRendererContext;
  cliPathsByHost: HostnameCliPaths;
  legacyCliPath?: string;
  onUpdateCliPathsByHost: (cliPathsByHost: HostnameCliPaths) => void;
  onAfterPersist?(): Promise<void>;
  description?: string;
  placeholder?: string;
  validatePath?: (value: string) => string | null;
}

export function renderProviderCliPathSetting(options: RenderCliPathOptions): {
  cliPathInputEl: HTMLInputElement;
  cliPathsByHost: HostnameCliPaths;
} {
  const {
    container,
    providerId,
    context,
    cliPathsByHost: initialCliPathsByHost,
    legacyCliPath,
    onUpdateCliPathsByHost,
    onAfterPersist,
    description,
    placeholder,
    validatePath: customValidatePath,
  } = options;

  const hostnameKey = getHostnameKey();
  const label = providerId.charAt(0).toUpperCase() + providerId.slice(1);

  const defaultDescription = `Custom path to the local ${label} CLI. Leave empty for auto-detection from PATH.`;
  const defaultPlaceholder = 'Auto-detect from PATH';

  const cliPathSetting = new Setting(container)
    .setName(`${label} CLI path (${hostnameKey})`)
    .setDesc(description ?? defaultDescription);

  const validationEl = container.createDiv({ cls: 'claudian-cli-path-validation' });
  validationEl.style.color = 'var(--text-error)';
  validationEl.style.fontSize = '0.85em';
  validationEl.style.marginTop = '-0.5em';
  validationEl.style.marginBottom = '0.5em';
  validationEl.style.display = 'none';

  const defaultValidatePath = (value: string): string | null => {
    const trimmed = value.trim();
    if (!trimmed) return null;

    const expandedPath = expandHomePath(trimmed);

    if (!fs.existsSync(expandedPath)) {
      return 'Path does not exist.';
    }
    const stat = fs.statSync(expandedPath);
    if (!stat.isFile()) {
      return 'Path is not a file.';
    }
    return null;
  };

  const validatePath = customValidatePath ?? defaultValidatePath;

  const updateCliPathValidation = (value: string, inputEl?: HTMLInputElement): boolean => {
    const error = validatePath(value);
    if (error) {
      validationEl.setText(error);
      validationEl.style.display = 'block';
      if (inputEl) {
        inputEl.style.borderColor = 'var(--text-error)';
      }
      return false;
    }

    validationEl.style.display = 'none';
    if (inputEl) {
      inputEl.style.borderColor = '';
    }
    return true;
  };

  const currentValue = initialCliPathsByHost[hostnameKey] || legacyCliPath || '';
  const cliPathsByHost = { ...initialCliPathsByHost };

  let cliPathInputEl: HTMLInputElement | null = null;

  const persistCliPath = async (value: string): Promise<boolean> => {
    const isValid = updateCliPathValidation(value, cliPathInputEl ?? undefined);
    if (!isValid) {
      return false;
    }

    const trimmed = value.trim();
    if (trimmed) {
      cliPathsByHost[hostnameKey] = trimmed;
    } else {
      delete cliPathsByHost[hostnameKey];
    }

    onUpdateCliPathsByHost({ ...cliPathsByHost });
    await context.plugin.saveSettings();
    await onAfterPersist?.();
    return true;
  };

  cliPathSetting.addText((text) => {
    text
      .setPlaceholder(placeholder ?? defaultPlaceholder)
      .setValue(currentValue)
      .onChange(async (value) => {
        await persistCliPath(value);
      });
    text.inputEl.addClass('claudian-settings-cli-path-input');
    text.inputEl.style.width = '100%';
    cliPathInputEl = text.inputEl;

    updateCliPathValidation(currentValue, text.inputEl);
  });

  return {
    cliPathInputEl: cliPathInputEl!,
    cliPathsByHost,
  };
}

// ---------------------------------------------------------------------------
// Safe mode dropdown
// ---------------------------------------------------------------------------

export interface SafeModeChoice {
  value: string;
  label: string;
}

export interface RenderSafeModeOptions {
  container: HTMLElement;
  name: string;
  description: string;
  currentValue: string;
  choices: SafeModeChoice[];
  onChange: (value: string) => void;
}

export function renderProviderSafeModeSetting(options: RenderSafeModeOptions): void {
  const { container, name, description, currentValue, choices, onChange } = options;

  new Setting(container)
    .setName(name)
    .setDesc(description)
    .addDropdown((dropdown) => {
      for (const choice of choices) {
        dropdown.addOption(choice.value, choice.label);
      }
      dropdown.setValue(currentValue);
      dropdown.onChange(async (value) => {
        onChange(value);
      });
    });
}

// ---------------------------------------------------------------------------
// Load user settings toggle
// ---------------------------------------------------------------------------

export interface RenderLoadUserSettingsOptions {
  container: HTMLElement;
  name: string;
  description: string;
  currentValue: boolean;
  onChange: (value: boolean) => void;
}

export function renderProviderLoadUserSettingsToggle(options: RenderLoadUserSettingsOptions): void {
  const { container, name, description, currentValue, onChange } = options;

  new Setting(container)
    .setName(name)
    .setDesc(description)
    .addToggle((toggle) =>
      toggle
        .setValue(currentValue)
        .onChange(async (value) => {
          onChange(value);
        })
    );
}

// ---------------------------------------------------------------------------
// Custom models textarea (blur-commit pattern)
// ---------------------------------------------------------------------------

export interface RenderCustomModelsOptions {
  container: HTMLElement;
  currentValue: string;
  placeholder?: string;
  onCommit: (value: string) => Promise<void>;
}

export function renderProviderCustomModelsSetting(options: RenderCustomModelsOptions): void {
  const { container, currentValue, placeholder, onCommit } = options;

  new Setting(container)
    .setName('Custom models')
    .setDesc('Additional model IDs to show in the model selector, one per line.')
    .addTextArea((text) => {
      let pendingValue = currentValue;
      let savedValue = currentValue;

      const commitValue = async (): Promise<void> => {
        if (pendingValue !== savedValue) {
          savedValue = pendingValue;
          await onCommit(pendingValue);
        }
      };

      text
        .setPlaceholder(placeholder ?? 'my-custom-model')
        .setValue(currentValue)
        .onChange((value) => {
          pendingValue = value;
        });
      text.inputEl.rows = 4;
      text.inputEl.cols = 40;
      text.inputEl.addEventListener('blur', () => {
        void commitValue();
      });
    });
}

// ---------------------------------------------------------------------------
// MCP section
// ---------------------------------------------------------------------------

export interface RenderMcpSectionOptions {
  container: HTMLElement;
  heading?: string;
  description?: string;
  mcpContent: (mcpContainer: HTMLElement) => void;
}

export function renderProviderMcpSection(options: RenderMcpSectionOptions): void {
  const { container, heading, description, mcpContent } = options;

  new Setting(container).setName(heading ?? 'MCP Servers').setHeading();

  if (description) {
    const mcpDesc = container.createDiv({ cls: 'claudian-mcp-settings-desc' });
    mcpDesc.createEl('p', {
      text: description,
      cls: 'setting-item-description',
    });
  }

  const mcpContainer = container.createDiv({ cls: 'claudian-mcp-container' });
  mcpContent(mcpContainer);
}
