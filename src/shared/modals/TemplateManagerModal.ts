import { App, Modal, setIcon } from 'obsidian';

import type { PromptTemplate } from '../../core/types/settings';
import type ClaudianPlugin from '../../main';

export class TemplateManagerModal extends Modal {
  private plugin: ClaudianPlugin;
  private templates: PromptTemplate[];

  constructor(app: App, plugin: ClaudianPlugin) {
    super(app);
    this.plugin = plugin;
    this.templates = [...(plugin.settings.promptTemplates ?? [])];
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass('claudian-template-modal');

    contentEl.createEl('h2', { text: 'Prompt Templates' });

    // Template list
    const listEl = contentEl.createDiv({ cls: 'claudian-template-list' });
    this.renderList(listEl);

    // Add new template form
    const addSection = contentEl.createDiv({ cls: 'claudian-template-add' });
    addSection.createEl('h3', { text: 'Add New Template' });

    const nameInput = addSection.createEl('input', {
      type: 'text',
      placeholder: 'Template name',
      cls: 'claudian-template-name-input',
    });

    const contentInput = addSection.createEl('textarea', {
      placeholder: 'Template content (supports $ARGUMENTS placeholder)',
      cls: 'claudian-template-content-input',
    });

    const addBtn = addSection.createEl('button', { text: 'Add Template', cls: 'claudian-template-add-btn' });
    addBtn.addEventListener('click', async () => {
      const name = nameInput.value.trim();
      const content = contentInput.value.trim();
      if (!name || !content) {
        return;
      }

      const template: PromptTemplate = {
        id: `tpl-${Date.now()}`,
        name,
        content,
        createdAt: Date.now(),
      };

      this.templates.push(template);
      await this.saveTemplates();
      this.renderList(listEl);
      nameInput.value = '';
      contentInput.value = '';
    });
  }

  private renderList(listEl: HTMLElement): void {
    listEl.empty();

    if (this.templates.length === 0) {
      listEl.createDiv({ cls: 'claudian-template-empty', text: 'No templates yet. Add one below.' });
      return;
    }

    for (const template of this.templates) {
      const item = listEl.createDiv({ cls: 'claudian-template-item' });

      const header = item.createDiv({ cls: 'claudian-template-item-header' });
      header.createSpan({ cls: 'claudian-template-item-name', text: template.name });

      const actions = header.createDiv({ cls: 'claudian-template-item-actions' });

      const deleteBtn = actions.createEl('button', {
        cls: 'claudian-template-item-delete',
        attr: { 'aria-label': 'Delete template' },
      });
      setIcon(deleteBtn, 'trash-2');
      deleteBtn.addEventListener('click', async () => {
        this.templates = this.templates.filter(t => t.id !== template.id);
        await this.saveTemplates();
        this.renderList(listEl);
      });

      const preview = item.createDiv({ cls: 'claudian-template-item-preview' });
      preview.textContent = template.content.length > 100
        ? template.content.slice(0, 100) + '...'
        : template.content;
    }
  }

  private async saveTemplates(): Promise<void> {
    this.plugin.settings.promptTemplates = this.templates;
    await this.plugin.saveSettings();
  }

  onClose(): void {
    const { contentEl } = this;
    contentEl.empty();
  }
}
