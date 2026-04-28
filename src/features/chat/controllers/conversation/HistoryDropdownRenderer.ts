import { Menu, Notice, setIcon } from 'obsidian';

import type { ConversationControllerDeps, HistoryConversationOpenState, HistoryRenderOptions } from '../ConversationController';
import type { ConversationMeta } from '../../../../core/types';
import { t } from '../../../../i18n/i18n';
import { confirm } from '../../../../shared/modals/ConfirmModal';

export interface HistoryDropdownRendererDeps extends Pick<ConversationControllerDeps,
  | 'plugin'
  | 'state'
  | 'getHistoryDropdown'
> {}

export class HistoryDropdownRenderer {
  private deps: HistoryDropdownRendererDeps;

  constructor(deps: HistoryDropdownRendererDeps) {
    this.deps = deps;
  }

  toggleHistoryDropdown(onUpdate: () => void): void {
    const dropdown = this.deps.getHistoryDropdown();
    if (!dropdown) return;

    const isVisible = dropdown.hasClass('visible');
    if (isVisible) {
      dropdown.removeClass('visible');
    } else {
      onUpdate();
      dropdown.addClass('visible');
    }
  }

  renderHistoryItems(
    container: HTMLElement,
    allConversations: ConversationMeta[],
    options: HistoryRenderOptions,
  ): void {
    const { state } = this.deps;

    container.empty();

    const dropdownHeader = container.createDiv({ cls: 'claudian-history-header' });
    dropdownHeader.createSpan({ text: 'Conversations' });

    const list = container.createDiv({ cls: 'claudian-history-list' });

    if (allConversations.length === 0) {
      list.createDiv({ cls: 'claudian-history-empty', text: 'No conversations' });
      return;
    }

    const conversations = [...allConversations].sort((a, b) => {
      return (b.lastResponseAt ?? b.createdAt) - (a.lastResponseAt ?? a.createdAt);
    });

    for (const conv of conversations) {
      const isCurrent = conv.id === state.currentConversationId;
      const item = list.createDiv({
        cls: `claudian-history-item${isCurrent ? ' active' : ''}`,
      });

      const iconEl = item.createDiv({ cls: 'claudian-history-item-icon' });
      setIcon(iconEl, isCurrent ? 'message-square-dot' : 'message-square');

      const content = item.createDiv({ cls: 'claudian-history-item-content' });
      const titleEl = content.createDiv({ cls: 'claudian-history-item-title', text: conv.title });
      titleEl.setAttribute('title', conv.title);
      content.createDiv({
        cls: 'claudian-history-item-date',
        text: isCurrent ? 'Current session' : this.formatDate(conv.lastResponseAt ?? conv.createdAt),
      });

      if (!isCurrent) {
        content.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (this.isNewTabModifierClick(e) && options.onOpenConversationInNewTab) {
            e.preventDefault();
            await this.runAction(
              async () => { await options.onOpenConversationInNewTab?.(conv.id, true); },
              'Failed to load conversation',
            );
            return;
          }
          await this.runAction(
            () => options.onSelectConversation(conv.id),
            'Failed to load conversation',
          );
        });
      }

      const actions = item.createDiv({ cls: 'claudian-history-item-actions' });

      const pinBtn = actions.createDiv({ cls: 'claudian-history-item-action' });
      setIcon(pinBtn, conv.isPinned ? 'pin' : 'pin-off');
      pinBtn.setAttribute('title', conv.isPinned ? 'Unpin' : 'Pin');
      pinBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await this.runAction(
          async () => {
            await this.deps.plugin.updateConversation(conv.id, { isPinned: !conv.isPinned });
            options.onRerender();
          },
          'Failed to update pin',
        );
      });

      const renameBtn = actions.createDiv({ cls: 'claudian-history-item-action' });
      setIcon(renameBtn, 'pencil');
      renameBtn.setAttribute('title', 'Rename');
      renameBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await this.runAction(
          async () => {
            const newTitle = await this.promptRename(conv.title);
            if (newTitle !== null) {
              await this.deps.plugin.renameConversation(conv.id, newTitle);
              options.onRerender();
            }
          },
          'Failed to rename',
        );
      });

      const deleteBtn = actions.createDiv({ cls: 'claudian-history-item-action' });
      setIcon(deleteBtn, 'trash-2');
      deleteBtn.setAttribute('title', 'Delete');
      deleteBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (this.deps.state.isStreaming) return;
        const confirmed = await confirm(
          this.deps.plugin.app,
          `This will permanently delete "${conv.title}".`,
          t('common.delete'),
        );
        if (!confirmed) return;
        await this.runAction(
          async () => {
            await this.deps.plugin.deleteConversation(conv.id);
            options.onRerender();
          },
          'Failed to delete',
        );
      });

      const menuBtn = actions.createDiv({ cls: 'claudian-history-item-action' });
      setIcon(menuBtn, 'more-vertical');
      menuBtn.setAttribute('title', 'More');
      menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const menu = new Menu();
        menu.addItem((item) => {
          item.setTitle('Export to markdown');
          item.setIcon('download');
          item.onClick(async () => {
            await this.runAction(
              async () => {
                const markdown = await this.deps.plugin.exportConversationToMarkdown(conv.id);
                if (markdown) {
                  await navigator.clipboard.writeText(markdown);
                  new Notice('Exported to clipboard');
                }
              },
              'Failed to export',
            );
          });
        });
        menu.showAtMouseEvent(e as MouseEvent);
      });
    }
  }

  private async promptRename(currentTitle: string): Promise<string | null> {
    return new Promise((resolve) => {
      const modal = document.createElement('div');
      modal.className = 'claudian-rename-modal';
      const input = modal.createEl('input', {
        type: 'text',
        value: currentTitle,
      });
      input.focus();
      input.select();

      const confirmBtn = modal.createEl('button', { text: 'Rename' });
      const cancelBtn = modal.createEl('button', { text: 'Cancel' });

      confirmBtn.addEventListener('click', () => {
        resolve(input.value.trim() || null);
        modal.remove();
      });
      cancelBtn.addEventListener('click', () => {
        resolve(null);
        modal.remove();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          resolve(input.value.trim() || null);
          modal.remove();
        } else if (e.key === 'Escape') {
          resolve(null);
          modal.remove();
        }
      });

      document.body.appendChild(modal);
    });
  }

  private async runAction(action: () => Promise<void>, errorMessage: string): Promise<void> {
    try {
      await action();
    } catch (err) {
      new Notice(`${errorMessage}: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }

  private isNewTabModifierClick(e: MouseEvent): boolean {
    return e.metaKey || e.ctrlKey || e.button === 1;
  }

  private formatDate(timestamp: number): string {
    const date = new Date(timestamp);
    const now = new Date();

    if (date.toDateString() === now.toDateString()) {
      return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false });
    }
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
}
