import { Notice, setIcon } from 'obsidian';

import type ClaudianPlugin from '../../../main';
import { maybeGetClaudeWorkspaceServices } from '../app/ClaudeWorkspaceServices';
import { parseCCPermissionRule, type CCPermissions, type PermissionRule } from '../types/settings';
import { type PermissionRuleModalResult, PermissionRuleModal } from './PermissionRuleModal';

type Behavior = 'allow' | 'deny' | 'ask';

const BEHAVIOR_LABELS: Record<Behavior, string> = {
	allow: 'Allow',
	deny: 'Deny',
	ask: 'Ask',
};

export class PermissionRuleSettings {
	private containerEl: HTMLElement;
	private plugin: ClaudianPlugin;

	constructor(containerEl: HTMLElement, plugin: ClaudianPlugin) {
		this.containerEl = containerEl;
		this.plugin = plugin;
		void this.loadAndRender();
	}

	private async loadAndRender(): Promise<void> {
		const storage = this.getStorage();
		if (!storage) {
			this.renderUnavailable();
			return;
		}

		const permissions = await storage.getPermissions();
		this.render(permissions);
	}

	private getStorage() {
		return maybeGetClaudeWorkspaceServices()?.claudeStorage ?? null;
	}

	private renderUnavailable(): void {
		this.containerEl.empty();
		const emptyEl = this.containerEl.createDiv({ cls: 'claudian-sp-empty-state' });
		emptyEl.setText('Claude storage is unavailable.');
	}

	private render(permissions: CCPermissions): void {
		this.containerEl.empty();

		// Header
		const headerEl = this.containerEl.createDiv({ cls: 'claudian-sp-header' });
		headerEl.createSpan({ text: 'Permission Rules', cls: 'claudian-sp-label' });

		const actionsEl = headerEl.createDiv({ cls: 'claudian-sp-header-actions' });

		const addBtn = actionsEl.createEl('button', {
			cls: 'claudian-settings-action-btn',
			attr: { 'aria-label': 'Add permission rule' },
		});
		setIcon(addBtn, 'plus');
		addBtn.addEventListener('click', () => this.openRuleModal(null, null));

		// Info text
		const infoEl = this.containerEl.createDiv({ cls: 'claudian-sp-settings-desc' });
		infoEl.createEl('p', {
			text: 'Control which tool actions are automatically allowed, denied, or require confirmation.',
			cls: 'setting-item-description',
		});

		// Collapsible groups
		const behaviors: Behavior[] = ['allow', 'deny', 'ask'];
		for (const behavior of behaviors) {
			const rules = permissions[behavior] ?? [];
			this.renderGroup(behavior, rules, permissions);
		}
	}

	private renderGroup(behavior: Behavior, rules: PermissionRule[], permissions: CCPermissions): void {
		const groupEl = this.containerEl.createEl('details', {
			cls: 'claudian-permission-group',
			attr: rules.length > 0 ? { open: '' } : undefined,
		});

		const summaryEl = groupEl.createEl('summary', {
			cls: 'claudian-permission-group-summary',
		});
		summaryEl.createSpan({ text: `${BEHAVIOR_LABELS[behavior]} (${rules.length})` });

		if (rules.length === 0) {
			const emptyEl = groupEl.createDiv({ cls: 'claudian-sp-empty-state' });
			emptyEl.setText(`No ${behavior} rules configured.`);
			return;
		}

		const listEl = groupEl.createDiv({ cls: 'claudian-sp-list' });

		for (const rule of rules) {
			this.renderRuleItem(listEl, behavior, rule, permissions);
		}
	}

	private renderRuleItem(listEl: HTMLElement, behavior: Behavior, rule: PermissionRule, permissions: CCPermissions): void {
		const itemEl = listEl.createDiv({ cls: 'claudian-sp-item' });

		const infoEl = itemEl.createDiv({ cls: 'claudian-sp-info' });

		const headerRow = infoEl.createDiv({ cls: 'claudian-sp-item-header' });

		const parsed = parseCCPermissionRule(rule);
		const nameEl = headerRow.createSpan({ cls: 'claudian-sp-item-name' });
		nameEl.setText(parsed.tool);

		if (parsed.pattern) {
			const patternEl = headerRow.createSpan({ cls: 'claudian-slash-item-hint' });
			patternEl.setText(parsed.pattern);
		}

		const actionsEl = itemEl.createDiv({ cls: 'claudian-sp-item-actions' });

		// Edit button
		const editBtn = actionsEl.createEl('button', {
			cls: 'claudian-settings-action-btn',
			attr: { 'aria-label': 'Edit' },
		});
		setIcon(editBtn, 'pencil');
		editBtn.addEventListener('click', () => this.openRuleModal(behavior, rule));

		// Delete button
		const deleteBtn = actionsEl.createEl('button', {
			cls: 'claudian-settings-action-btn claudian-settings-delete-btn',
			attr: { 'aria-label': 'Delete' },
		});
		setIcon(deleteBtn, 'trash-2');
		deleteBtn.addEventListener('click', async () => {
			try {
				await this.deleteRule(behavior, rule, permissions);
			} catch {
				new Notice('Failed to delete permission rule');
			}
		});
	}

	private openRuleModal(existingBehavior: Behavior | null, existingRule: PermissionRule | null): void {
		const modal = new PermissionRuleModal(
			this.plugin.app,
			existingBehavior,
			existingRule,
			async (result: PermissionRuleModalResult) => {
				await this.saveRule(result, existingBehavior, existingRule);
			},
		);
		modal.open();
	}

	private async saveRule(
		result: PermissionRuleModalResult,
		existingBehavior: Behavior | null,
		existingRule: PermissionRule | null,
	): Promise<void> {
		const storage = this.getStorage();
		if (!storage) return;

		const permissions = await storage.getPermissions();

		// If editing, remove the old rule from its previous group
		if (existingBehavior && existingRule) {
			permissions[existingBehavior] = permissions[existingBehavior]?.filter(r => r !== existingRule);
		}

		// Add the rule to the new behavior group (avoid duplicates)
		const rules = permissions[result.behavior] ?? [];
		if (!rules.includes(result.rule)) {
			permissions[result.behavior] = [...rules, result.rule];
		}

		await storage.updatePermissions(permissions);
		this.render(permissions);
		new Notice('Permission rule saved');
	}

	private async deleteRule(behavior: Behavior, rule: PermissionRule, permissions: CCPermissions): Promise<void> {
		const storage = this.getStorage();
		if (!storage) return;

		permissions[behavior] = permissions[behavior]?.filter(r => r !== rule);
		await storage.updatePermissions(permissions);
		this.render(permissions);
		new Notice('Permission rule deleted');
	}

	public refresh(): void {
		void this.loadAndRender();
	}
}
