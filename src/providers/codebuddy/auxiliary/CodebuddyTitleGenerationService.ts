import type { TitleGenerationCallback, TitleGenerationService } from '../../../core/providers/types';
import type ClaudianPlugin from '../../../main';

export class CodebuddyTitleGenerationService implements TitleGenerationService {
  private plugin: ClaudianPlugin;
  private abortController: AbortController | null = null;

  constructor(plugin: ClaudianPlugin) {
    this.plugin = plugin;
  }

  async generateTitle(
    _conversationId: string,
    userMessage: string,
    callback: TitleGenerationCallback,
  ): Promise<void> {
    this.cancel();
    this.abortController = new AbortController();

    try {
      const truncatedMessage = userMessage.slice(0, 500);
      const title = await this.generateTitleFromMessage(truncatedMessage);

      await callback(_conversationId, {
        success: true,
        title: title.slice(0, 50),
      });
    } catch (error) {
      await callback(_conversationId, {
        success: false,
        error: String(error),
      });
    }
  }

  private async generateTitleFromMessage(message: string): Promise<string> {
    // For now, return a simple truncated title
    // In a full implementation, this would call the CodeBuddy SDK
    const words = message.split(/\s+/).slice(0, 6);
    let title = words.join(' ');
    title = title.replace(/[^\w\s-]/g, '');
    title = title.trim();
    return title || 'New Chat';
  }

  cancel(): void {
    this.abortController?.abort();
    this.abortController = null;
  }
}
