/**
 * Claudian Plugin API — @experimental
 *
 * Public API surface for other Obsidian plugins to integrate with Claudian.
 * Access via: app.plugins.getPlugin('claudian')?.api
 *
 * Stability: This API is experimental and may change in future versions.
 */

import type { ChatMessage, Conversation, SlashCommand } from '../types';
import type ClaudianPlugin from '../../main';

export interface ClaudianPluginAPI {
  /** @experimental Register a custom slash command available in chat. */
  registerSlashCommand(command: SlashCommand): void;

  /** @experimental Send a message in the active conversation. */
  sendMessage(content: string): Promise<void>;

  /** @experimental Listen to new messages in conversations. Returns an unsubscribe function. */
  onMessage(callback: (msg: ChatMessage) => void): () => void;

  /** @experimental Get the currently active conversation (or null). */
  getActiveConversation(): Conversation | null;
}

export class ClaudianPluginAPIImpl implements ClaudianPluginAPI {
  private plugin: ClaudianPlugin;
  private messageListeners: Set<(msg: ChatMessage) => void> = new Set();

  constructor(plugin: ClaudianPlugin) {
    this.plugin = plugin;
  }

  registerSlashCommand(command: SlashCommand): void {
    // Store the command in plugin settings so it appears in the slash command dropdown
    const templates = this.plugin.settings.promptTemplates ?? [];
    const template = {
      id: command.id || `plugin-${Date.now()}`,
      name: command.name,
      content: command.content,
      createdAt: Date.now(),
    };
    templates.push(template);
    this.plugin.settings.promptTemplates = templates;
    void this.plugin.saveSettings();
  }

  async sendMessage(content: string): Promise<void> {
    const view = this.plugin.getView();
    if (!view) {
      throw new Error('No active Claudian view');
    }

    const tabManager = view.getTabManager();
    if (!tabManager) {
      throw new Error('No active tab manager');
    }

    const activeTab = tabManager.getActiveTab();
    if (!activeTab) {
      throw new Error('No active tab');
    }

    const inputController = activeTab.controllers.inputController;
    if (!inputController) {
      throw new Error('No input controller');
    }

    // Preserve existing input — append with newline separator if non-empty
    const existing = activeTab.dom.inputEl.value.trimEnd();
    activeTab.dom.inputEl.value = existing ? `${existing}\n\n${content}` : content;
    await inputController.sendMessage();
  }

  onMessage(callback: (msg: ChatMessage) => void): () => void {
    this.messageListeners.add(callback);
    return () => {
      this.messageListeners.delete(callback);
    };
  }

  /** Notify all registered listeners of a new message. */
  notifyMessageListeners(msg: ChatMessage): void {
    for (const listener of this.messageListeners) {
      try {
        listener(msg);
      } catch {
        // Swallow errors in listener callbacks
      }
    }
  }

  getActiveConversation(): Conversation | null {
    const view = this.plugin.getView();
    if (!view) return null;

    const tabManager = view.getTabManager();
    if (!tabManager) return null;

    const activeTab = tabManager.getActiveTab();
    if (!activeTab?.conversationId) return null;

    return this.plugin.getConversationSync(activeTab.conversationId);
  }
}
