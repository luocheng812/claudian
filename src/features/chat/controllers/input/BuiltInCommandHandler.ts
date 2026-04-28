import { Notice } from 'obsidian';

import {
  type BuiltInCommand,
  isBuiltInCommandSupported,
} from '../../../../core/commands/builtInCommands';
import { ProviderWorkspaceRegistry } from '../../../../core/providers/ProviderWorkspaceRegistry';
import type { ProviderCapabilities, ProviderId } from '../../../../core/providers/types';
import type { InputControllerDeps } from '../InputController';

export interface BuiltInCommandHandlerDeps extends Pick<InputControllerDeps,
  | 'plugin'
  | 'state'
  | 'renderer'
  | 'conversationController'
  | 'getInputEl'
  | 'getExternalContextSelector'
  | 'getAgentService'
  | 'openConversation'
  | 'onForkAll'
  | 'generateId'
> {
  getActiveProviderId: () => ProviderId;
  getActiveCapabilities: () => ProviderCapabilities;
  showResumeDropdown: () => void;
}

export class BuiltInCommandHandler {
  private deps: BuiltInCommandHandlerDeps;

  constructor(deps: BuiltInCommandHandlerDeps) {
    this.deps = deps;
  }

  async execute(command: BuiltInCommand, args: string): Promise<void> {
    const { conversationController } = this.deps;
    const capabilities = this.deps.getActiveCapabilities();

    if (!isBuiltInCommandSupported(command, capabilities)) {
      new Notice(`/${command.name} is not supported by this provider.`);
      return;
    }

    switch (command.action) {
      case 'clear':
        await conversationController.createNew();
        break;
      case 'add-dir': {
        const externalContextSelector = this.deps.getExternalContextSelector();
        if (!externalContextSelector) {
          new Notice('External context selector not available.');
          return;
        }
        const result = externalContextSelector.addExternalContext(args);
        if (result.success) {
          new Notice(`Added external context: ${result.normalizedPath}`);
        } else {
          new Notice(result.error);
        }
        break;
      }
      case 'resume':
        this.deps.showResumeDropdown();
        break;
      case 'fork': {
        if (!this.deps.getActiveCapabilities().supportsFork) {
          new Notice('Fork is not supported by this provider.');
          return;
        }
        if (!this.deps.onForkAll) {
          new Notice('Fork not available.');
          return;
        }
        await this.deps.onForkAll();
        break;
      }
      case 'help': {
        await this.handleHelpCommand();
        break;
      }
      case 'model': {
        await this.handleModelCommand(args);
        break;
      }
      case 'export': {
        await this.handleExportCommand();
        break;
      }
      case 'template': {
        await this.handleTemplateCommand(args);
        break;
      }
      case 'search': {
        await this.handleSearchCommand(args);
        break;
      }
      default:
        new Notice(`Unknown command: ${command.action}`);
    }
  }

  private async handleHelpCommand(): Promise<void> {
    const providerId = this.deps.getActiveProviderId();
    const lines: string[] = [];

    lines.push('## Built-in Commands');
    const { getBuiltInCommandsForDropdown } = await import('../../../../core/commands/builtInCommands');
    const builtinCmds = getBuiltInCommandsForDropdown(providerId);
    for (const cmd of builtinCmds) {
      lines.push(`- **/${cmd.name}** — ${cmd.description}`);
    }

    const catalog = ProviderWorkspaceRegistry.getCommandCatalog(providerId);
    if (catalog) {
      const entries = await catalog.listDropdownEntries({ includeBuiltIns: false });
      if (entries.length > 0) {
        lines.push('');
        lines.push('## Provider Commands');
        for (const entry of entries.slice(0, 20)) {
          lines.push(`- **/${entry.name}** — ${entry.description || 'No description'}`);
        }
        if (entries.length > 20) {
          lines.push(`- ... and ${entries.length - 20} more`);
        }
      }
    }

    const helpText = lines.join('\n');
    this.deps.renderer.addMessage({
      id: this.deps.generateId(),
      role: 'assistant',
      content: helpText,
      timestamp: Date.now(),
    });
  }

  private async handleModelCommand(args: string): Promise<void> {
    const runtime = this.deps.getAgentService?.();

    if (!runtime) {
      new Notice('Agent service not available.');
      return;
    }

    if (!args.trim()) {
      const currentModel = this.deps.plugin.settings.model;
      new Notice(`Current model: ${currentModel}`);
      return;
    }

    try {
      // @ts-expect-error — setModel may exist on runtime
      if (typeof runtime.setModel === 'function') {
        // @ts-expect-error
        await runtime.setModel(args.trim());
        new Notice(`Model switched to: ${args.trim()}`);
      } else {
        new Notice('Model switching not supported by this provider.');
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      new Notice(`Failed to switch model: ${msg}`);
    }
  }

  private async handleExportCommand(): Promise<void> {
    const conversationId = this.deps.state.currentConversationId;
    if (!conversationId) {
      new Notice('No active conversation to export.');
      return;
    }

    const markdown = await this.deps.plugin.exportConversationToMarkdown(conversationId);
    if (!markdown) {
      new Notice('Failed to export conversation.');
      return;
    }

    const conversation = this.deps.plugin.getConversationSync(conversationId);
    const safeTitle = (conversation?.title || 'conversation')
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .slice(0, 50);
    const fileName = `claudian-export/${safeTitle}-${Date.now()}.md`;

    try {
      const folder = this.deps.plugin.app.vault.getAbstractFileByPath('claudian-export');
      if (!folder) {
        await this.deps.plugin.app.vault.createFolder('claudian-export');
      }
      await this.deps.plugin.app.vault.create(fileName, markdown);
      new Notice(`Exported to ${fileName}`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      new Notice(`Export failed: ${msg}`);
    }
  }

  private async handleTemplateCommand(args: string): Promise<void> {
    const { plugin } = this.deps;
    const templates = plugin.settings.promptTemplates ?? [];

    if (templates.length === 0) {
      new Notice('No templates saved. Add templates in Settings > Prompt Templates.');
      return;
    }

    if (args) {
      const match = templates.find(t => t.name.toLowerCase() === args.toLowerCase())
        ?? templates.find(t => t.name.toLowerCase().includes(args.toLowerCase()));
      if (match) {
        const inputEl = this.deps.getInputEl();
        inputEl.value = match.content;
        inputEl.focus();
        return;
      }
      new Notice(`Template "${args}" not found. Available: ${templates.map(t => t.name).join(', ')}`);
      return;
    }

    const lines = templates.map((t, i) => `${i + 1}. ${t.name}`);
    new Notice(`Templates:\n${lines.join('\n')}\n\nUse /template <name> to insert.`, 8000);
  }

  private async handleSearchCommand(args: string): Promise<void> {
    if (!args.trim()) {
      new Notice('Usage: /search <query>');
      return;
    }

    const { plugin } = this.deps;
    const apiKey = plugin.settings.webSearchApiKey;
    const provider = plugin.settings.webSearchProvider ?? 'tavily';

    if (!apiKey) {
      new Notice('Web search not configured. Add an API key in Settings > Web Search.');
      return;
    }

    new Notice('Searching...');
    try {
      const { searchWeb } = await import('../../../../core/tools/WebSearchTool');
      const results = await searchWeb(args, apiKey, provider);
      if (results.length === 0) {
        new Notice('No results found.');
        return;
      }

      const formatted = results.map((r, i) =>
        `[${i + 1}] ${r.title}\n${r.url}\n${r.snippet}`
      ).join('\n\n');

      const searchContent = `Web search results for "${args}":\n\n${formatted}`;
      const inputEl = this.deps.getInputEl();
      inputEl.value = searchContent;
      inputEl.focus();
    } catch (err) {
      new Notice(`Search failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }
}
