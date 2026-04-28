import type { App } from 'obsidian';
import { Modal, Notice, Setting } from 'obsidian';

import { createPermissionRule, type PermissionRule } from '../types/settings';

type Behavior = 'allow' | 'deny' | 'ask';

const TOOL_OPTIONS: { value: string; label: string }[] = [
	{ value: 'Bash', label: 'Bash' },
	{ value: 'Read', label: 'Read' },
	{ value: 'Write', label: 'Write' },
	{ value: 'Edit', label: 'Edit' },
	{ value: 'Glob', label: 'Glob' },
	{ value: 'Grep', label: 'Grep' },
	{ value: 'LS', label: 'LS' },
	{ value: 'WebFetch', label: 'WebFetch' },
	{ value: 'WebSearch', label: 'WebSearch' },
	{ value: 'Agent', label: 'Agent' },
	{ value: 'Task', label: 'Task' },
	{ value: 'MCP', label: 'MCP' },
	{ value: 'NotebookEdit', label: 'NotebookEdit' },
	{ value: 'apply_patch', label: 'apply_patch' },
	{ value: '__custom__', label: 'Custom...' },
];

const PATTERN_PLACEHOLDERS: Record<string, string> = {
	Bash: 'e.g., git *',
	Read: 'e.g., *.md or src/**/*.ts',
	Write: 'e.g., *.md or src/**/*.ts',
	Edit: 'e.g., *.md or src/**/*.ts',
	Glob: 'e.g., **/*.test.ts',
	Grep: 'e.g., **/*.test.ts',
	WebFetch: 'e.g., example.com/*',
};

const DEFAULT_PLACEHOLDER = 'e.g., * or specific pattern';

export interface PermissionRuleModalResult {
	behavior: Behavior;
	rule: PermissionRule;
}

export class PermissionRuleModal extends Modal {
	private existingBehavior: Behavior | null;
	private existingRule: PermissionRule | null;
	private onSave: (result: PermissionRuleModalResult) => Promise<void>;

	constructor(
		app: App,
		existingBehavior: Behavior | null,
		existingRule: PermissionRule | null,
		onSave: (result: PermissionRuleModalResult) => Promise<void>,
	) {
		super(app);
		this.existingBehavior = existingBehavior;
		this.existingRule = existingRule;
		this.onSave = onSave;
	}

	onOpen(): void {
		this.setTitle(this.existingRule ? 'Edit Permission Rule' : 'Add Permission Rule');
		this.modalEl.addClass('claudian-sp-modal');

		const { contentEl } = this;

		// Parse existing rule for pre-filling
		let prefillTool = '';
		let prefillPattern = '';
		if (this.existingRule) {
			const match = this.existingRule.match(/^(\w+)(?:\((.+)\))?$/);
			if (match) {
				prefillTool = match[1] ?? '';
				prefillPattern = match[2] ?? '';
			} else {
				prefillTool = this.existingRule;
			}
		}

		let selectedBehavior: Behavior = this.existingBehavior ?? 'allow';
		let selectedToolOption = TOOL_OPTIONS.some(o => o.value === prefillTool) ? prefillTool : '__custom__';
		let customToolName = TOOL_OPTIONS.some(o => o.value === prefillTool) ? '' : prefillTool;

		let patternInput: HTMLInputElement;
		let customToolInput: HTMLInputElement;
		let customToolSetting: Setting;

		// Behavior dropdown
		new Setting(contentEl)
			.setName('Behavior')
			.setDesc('How to handle matching tool actions')
			.addDropdown(dropdown => {
				dropdown
					.addOption('allow', 'Allow')
					.addOption('deny', 'Deny')
					.addOption('ask', 'Ask')
					.setValue(selectedBehavior)
					.onChange(value => {
						selectedBehavior = value as Behavior;
					});
			});

		// Tool name dropdown
		new Setting(contentEl)
			.setName('Tool')
			.setDesc('Which tool this rule applies to')
			.addDropdown(dropdown => {
				for (const opt of TOOL_OPTIONS) {
					dropdown.addOption(opt.value, opt.label);
				}
				dropdown
					.setValue(selectedToolOption)
					.onChange(value => {
						selectedToolOption = value;
						const isCustom = value === '__custom__';
						customToolSetting.settingEl.style.display = isCustom ? '' : 'none';
						if (isCustom && customToolInput) {
							customToolInput.focus();
						}
						updatePatternPlaceholder();
					});
			});

		// Custom tool name (hidden by default)
		customToolSetting = new Setting(contentEl)
			.setName('Custom tool name')
			.setDesc('Enter a custom tool name')
			.addText(text => {
				customToolInput = text.inputEl;
				text.setValue(customToolName)
					.setPlaceholder('MyCustomTool');
			});
		customToolSetting.settingEl.style.display = selectedToolOption === '__custom__' ? '' : 'none';

		// Pattern input
		const patternSetting = new Setting(contentEl)
			.setName('Pattern')
			.setDesc('Glob pattern for matching. Leave empty to match all.')
			.addText(text => {
				patternInput = text.inputEl;
				text.setValue(prefillPattern);
			});

		const updatePatternPlaceholder = (): void => {
			const tool = selectedToolOption === '__custom__' ? '' : selectedToolOption;
			patternInput.placeholder = PATTERN_PLACEHOLDERS[tool] ?? DEFAULT_PLACEHOLDER;
		};
		updatePatternPlaceholder();

		// Buttons
		const buttonContainer = contentEl.createDiv({ cls: 'claudian-sp-modal-buttons' });

		const cancelBtn = buttonContainer.createEl('button', {
			text: 'Cancel',
			cls: 'claudian-cancel-btn',
		});
		cancelBtn.addEventListener('click', () => this.close());

		const saveBtn = buttonContainer.createEl('button', {
			text: 'Save',
			cls: 'claudian-save-btn',
		});
		saveBtn.addEventListener('click', async () => {
			const toolName = selectedToolOption === '__custom__'
				? customToolInput.value.trim()
				: selectedToolOption;

			if (!toolName) {
				new Notice('Tool name is required');
				return;
			}

			const pattern = patternInput.value.trim();
			const ruleString = pattern ? `${toolName}(${pattern})` : toolName;
			const rule = createPermissionRule(ruleString);

			try {
				await this.onSave({ behavior: selectedBehavior, rule });
			} catch {
				new Notice('Failed to save permission rule');
				return;
			}
			this.close();
		});

		const handleKeyDown = (e: KeyboardEvent): void => {
			if (e.key === 'Escape') {
				e.preventDefault();
				this.close();
			}
		};
		contentEl.addEventListener('keydown', handleKeyDown);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
