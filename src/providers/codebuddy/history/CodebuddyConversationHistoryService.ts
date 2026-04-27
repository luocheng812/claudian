import type { ProviderConversationHistoryService } from '../../../core/providers/types';
import type { Conversation } from '../../../core/types';
import { getCodebuddyState } from '../types';

export class CodebuddyConversationHistoryService implements ProviderConversationHistoryService {
  async hydrateConversationHistory(
    conversation: Conversation,
    _vaultPath: string | null,
  ): Promise<void> {
    const state = getCodebuddyState(conversation.providerState as unknown as Record<string, unknown> | undefined);

    if (state.providerSessionId && conversation.sessionId !== state.providerSessionId) {
      // Session ID mismatch - history rebuild needed
    }
  }

  async deleteConversationSession(
    _conversation: Conversation,
    _vaultPath: string | null,
  ): Promise<void> {
    // Session cleanup handled by SDK
  }

  resolveSessionIdForConversation(conversation: Conversation | null): string | null {
    if (!conversation) return null;
    const state = getCodebuddyState(conversation.providerState as unknown as Record<string, unknown> | undefined);
    return state.providerSessionId ?? conversation.sessionId ?? null;
  }

  isPendingForkConversation(conversation: Conversation): boolean {
    const state = getCodebuddyState(conversation.providerState as unknown as Record<string, unknown> | undefined);
    return !!state.forkSource && !state.providerSessionId;
  }

  buildForkProviderState(
    sourceSessionId: string,
    resumeAt: string,
    sourceProviderState?: Record<string, unknown>,
  ): Record<string, unknown> {
    const existingState = getCodebuddyState(sourceProviderState as unknown as Record<string, unknown> | undefined);
    return {
      ...existingState,
      forkSource: {
        sessionId: sourceSessionId,
        resumeAt,
      },
    } as Record<string, unknown>;
  }

  buildPersistedProviderState(conversation: Conversation): Record<string, unknown> | undefined {
    const state = getCodebuddyState(conversation.providerState as unknown as Record<string, unknown> | undefined);
    return state as unknown as Record<string, unknown>;
  }
}
