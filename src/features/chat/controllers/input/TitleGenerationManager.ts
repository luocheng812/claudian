import type { ProviderId } from '../../../../core/providers/types';
import type { InputControllerDeps } from '../InputController';

export interface TitleGenerationManagerDeps extends Pick<InputControllerDeps,
  | 'plugin'
  | 'state'
  | 'conversationController'
  | 'getTitleGenerationService'
  | 'getAgentService'
> {
  getActiveProviderId: () => ProviderId;
}

export class TitleGenerationManager {
  private deps: TitleGenerationManagerDeps;

  constructor(deps: TitleGenerationManagerDeps) {
    this.deps = deps;
  }

  async triggerTitleGeneration(): Promise<void> {
    const { plugin, state, conversationController } = this.deps;

    if (state.messages.length !== 1) {
      return;
    }

    if (!state.currentConversationId) {
      const sessionId = this.deps.getAgentService?.()?.getSessionId() ?? undefined;
      const conversation = await plugin.createConversation({
        providerId: this.deps.getActiveProviderId(),
        sessionId,
      });
      state.currentConversationId = conversation.id;
    }

    const firstUserMsg = state.messages.find(m => m.role === 'user');
    if (!firstUserMsg) {
      return;
    }

    const userContent = firstUserMsg.displayContent || firstUserMsg.content;

    const fallbackTitle = conversationController.generateFallbackTitle(userContent);
    await plugin.renameConversation(state.currentConversationId, fallbackTitle);

    if (!plugin.settings.enableAutoTitleGeneration) {
      return;
    }

    const titleService = this.deps.getTitleGenerationService();
    if (!titleService) {
      return;
    }

    await plugin.updateConversation(state.currentConversationId, { titleGenerationStatus: 'pending' });
    conversationController.updateHistoryDropdown();

    const convId = state.currentConversationId;
    const expectedTitle = fallbackTitle;

    titleService.generateTitle(
      convId,
      userContent,
      async (conversationId, result) => {
        const currentConv = await plugin.getConversationById(conversationId);
        if (!currentConv) return;

        const userManuallyRenamed = currentConv.title !== expectedTitle;

        if (result.success && !userManuallyRenamed) {
          await plugin.renameConversation(conversationId, result.title);
          await plugin.updateConversation(conversationId, { titleGenerationStatus: 'success' });
        } else if (!userManuallyRenamed) {
          await plugin.updateConversation(conversationId, { titleGenerationStatus: 'failed' });
        } else {
          await plugin.updateConversation(conversationId, { titleGenerationStatus: undefined });
        }
        conversationController.updateHistoryDropdown();
      }
    ).catch(() => {
      // Silently ignore title generation errors
    });
  }
}
