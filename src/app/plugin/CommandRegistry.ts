import type { Editor } from 'obsidian';
import { MarkdownView, Notice } from 'obsidian';

import { VIEW_TYPE_CLAUDIAN } from '../../core/types';
import { ClaudianView } from '../../features/chat/ClaudianView';
import { type InlineEditContext, InlineEditModal } from '../../features/inline-edit/ui/InlineEditModal';
import { buildCursorContext } from '../../utils/editor';
import type ClaudianPlugin from '../../main';

export class CommandRegistry {
  private plugin: ClaudianPlugin;

  constructor(plugin: ClaudianPlugin) {
    this.plugin = plugin;
  }

  registerAll(): void {
    this.registerOpenView();
    this.registerInlineEdit();
    this.registerNewTab();
    this.registerNewSession();
    this.registerCloseCurrentTab();
    this.registerFocusInput();
    this.registerCancelStreaming();
    this.registerScrollToBottom();
  }

  private registerOpenView(): void {
    this.plugin.addCommand({
      id: 'open-view',
      name: 'Open chat view',
      callback: () => {
        this.plugin.activateView();
      },
    });
  }

  private registerInlineEdit(): void {
    this.plugin.addCommand({
      id: 'inline-edit',
      name: 'Inline edit',
      editorCallback: async (editor: Editor, ctx) => {
        const view = ctx instanceof MarkdownView
          ? ctx
          : this.plugin.app.workspace.getActiveViewOfType(MarkdownView);
        if (!view) {
          new Notice('Inline edit unavailable: could not access the active markdown view.');
          return;
        }

        const selectedText = editor.getSelection();
        const notePath = view.file?.path || 'unknown';

        let editContext: InlineEditContext;
        if (selectedText.trim()) {
          editContext = { mode: 'selection', selectedText };
        } else {
          const cursor = editor.getCursor();
          const cursorContext = buildCursorContext(
            (line) => editor.getLine(line),
            editor.lineCount(),
            cursor.line,
            cursor.ch
          );
          editContext = { mode: 'cursor', cursorContext };
        }

        const modal = new InlineEditModal(
          this.plugin.app,
          this.plugin,
          editor,
          view,
          editContext,
          notePath,
          () => this.plugin.getView()?.getActiveTab()?.ui.externalContextSelector?.getExternalContexts() ?? []
        );
        const result = await modal.openAndWait();

        if (result.decision === 'accept' && result.editedText !== undefined) {
          new Notice(editContext.mode === 'cursor' ? 'Inserted' : 'Edit applied');
        }
      },
    });
  }

  private registerNewTab(): void {
    this.plugin.addCommand({
      id: 'new-tab',
      name: 'New tab',
      checkCallback: (checking: boolean) => {
        if (!this.plugin.canCreateNewTab()) return false;

        if (!checking) {
          void this.plugin.openNewTab();
        }
        return true;
      },
    });
  }

  private registerNewSession(): void {
    this.plugin.addCommand({
      id: 'new-session',
      name: 'New session (in current tab)',
      checkCallback: (checking: boolean) => {
        const leaf = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE_CLAUDIAN)[0];
        if (!leaf) return false;

        const view = leaf.view as ClaudianView;
        const tabManager = view.getTabManager();
        if (!tabManager) return false;

        const activeTab = tabManager.getActiveTab();
        if (!activeTab) return false;

        if (activeTab.state.isStreaming) return false;

        if (!checking) {
          tabManager.createNewConversation();
        }
        return true;
      },
    });
  }

  private registerCloseCurrentTab(): void {
    this.plugin.addCommand({
      id: 'close-current-tab',
      name: 'Close current tab',
      checkCallback: (checking: boolean) => {
        const leaf = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE_CLAUDIAN)[0];
        if (!leaf) return false;

        const view = leaf.view as ClaudianView;
        const tabManager = view.getTabManager();
        if (!tabManager) return false;

        if (!checking) {
          const activeTabId = tabManager.getActiveTabId();
          if (activeTabId) {
            tabManager.closeTab(activeTabId);
          }
        }
        return true;
      },
    });
  }

  private registerFocusInput(): void {
    this.plugin.addCommand({
      id: 'focus-input',
      name: 'Focus chat input',
      checkCallback: (checking: boolean) => {
        const view = this.plugin.getView();
        if (!view) return false;
        const tabManager = view.getTabManager();
        if (!tabManager) return false;
        const activeTab = tabManager.getActiveTab();
        if (!activeTab) return false;

        if (!checking) {
          const inputEl = activeTab.dom?.inputEl;
          if (inputEl) {
            inputEl.focus();
          }
        }
        return true;
      },
    });
  }

  private registerCancelStreaming(): void {
    this.plugin.addCommand({
      id: 'cancel-streaming',
      name: 'Cancel current streaming response',
      checkCallback: (checking: boolean) => {
        const view = this.plugin.getView();
        if (!view) return false;
        const tabManager = view.getTabManager();
        if (!tabManager) return false;
        const activeTab = tabManager.getActiveTab();
        if (!activeTab) return false;
        if (!activeTab.state?.isStreaming) return false;

        if (!checking) {
          activeTab.state.cancelRequested = true;
        }
        return true;
      },
    });
  }

  private registerScrollToBottom(): void {
    this.plugin.addCommand({
      id: 'scroll-to-bottom',
      name: 'Scroll chat to bottom',
      checkCallback: (checking: boolean) => {
        const view = this.plugin.getView();
        if (!view) return false;
        const tabManager = view.getTabManager();
        if (!tabManager) return false;
        const activeTab = tabManager.getActiveTab();
        if (!activeTab) return false;

        if (!checking) {
          const messagesEl = activeTab.dom?.messagesEl;
          if (messagesEl) {
            messagesEl.scrollTop = messagesEl.scrollHeight;
          }
        }
        return true;
      },
    });
  }
}
