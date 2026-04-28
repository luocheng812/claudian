import type { ConversationControllerDeps } from '../ConversationController';

export interface TitleServiceDeps extends Pick<ConversationControllerDeps,
  | 'plugin'
  | 'getTitleGenerationService'
> {}

export class TitleService {
  private deps: TitleServiceDeps;

  constructor(deps: TitleServiceDeps) {
    this.deps = deps;
  }

  /** Generates a fallback title from the first message (used when AI fails). */
  static generateFallbackTitle(firstMessage: string): string {
    const firstSentence = firstMessage.split(/[.!?\n]/)[0].trim();
    const autoTitle = firstSentence.substring(0, 50);
    const suffix = firstSentence.length > 50 ? '...' : '';
    return `${autoTitle}${suffix}`;
  }

  /** Regenerates AI title for a conversation. */
  async regenerateTitle(conversationId: string, onUpdate: () => void): Promise<void> {
    const { plugin } = this.deps;
    if (!plugin.settings.enableAutoTitleGeneration) return;

    const fullConv = await plugin.getConversationById(conversationId);
    if (!fullConv || fullConv.messages.length < 1) return;

    const titleService = this.deps.getTitleGenerationService();
    if (!titleService) return;

    const firstUserMsg = fullConv.messages.find(m => m.role === 'user');
    if (!firstUserMsg) return;

    const userContent = firstUserMsg.displayContent || firstUserMsg.content;
    const expectedTitle = fullConv.title;

    await plugin.updateConversation(conversationId, { titleGenerationStatus: 'pending' });
    onUpdate();

    await titleService.generateTitle(
      conversationId,
      userContent,
      async (convId, result) => {
        const currentConv = await plugin.getConversationById(convId);
        if (!currentConv) return;

        const userManuallyRenamed = currentConv.title !== expectedTitle;

        if (result.success && !userManuallyRenamed) {
          await plugin.renameConversation(convId, result.title);
          await plugin.updateConversation(convId, { titleGenerationStatus: 'success' });
        } else if (!userManuallyRenamed) {
          await plugin.updateConversation(convId, { titleGenerationStatus: 'failed' });
        } else {
          await plugin.updateConversation(convId, { titleGenerationStatus: undefined });
        }
        onUpdate();
      }
    );
  }
}
