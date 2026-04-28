import type { ChatMessage } from '../../../../core/types';
import type { ChatState } from '../../state/ChatState';
import type { MessageRenderer } from '../../rendering/MessageRenderer';
import {
  appendThinkingContent,
  createThinkingBlock,
  finalizeThinkingBlock,
} from '../../rendering/ThinkingBlockRenderer';

export interface ThinkingBlockManagerDeps {
  state: ChatState;
  renderer: MessageRenderer;
  hideThinkingIndicator: () => void;
}

export class ThinkingBlockManager {
  private deps: ThinkingBlockManagerDeps;

  constructor(deps: ThinkingBlockManagerDeps) {
    this.deps = deps;
  }

  async appendThinking(content: string): Promise<void> {
    const { state, renderer } = this.deps;
    if (!state.currentContentEl) return;

    this.deps.hideThinkingIndicator();

    if (!state.currentThinkingState) {
      state.currentThinkingState = createThinkingBlock(
        state.currentContentEl,
        (el, md) => renderer.renderContent(el, md)
      );
    }

    await appendThinkingContent(state.currentThinkingState, content, (el, md) => renderer.renderContent(el, md));
  }

  finalizeCurrentThinkingBlock(msg?: ChatMessage): void {
    const { state } = this.deps;
    if (!state.currentThinkingState) return;

    const durationSeconds = finalizeThinkingBlock(state.currentThinkingState);

    if (msg && state.currentThinkingState.content) {
      msg.contentBlocks = msg.contentBlocks || [];
      msg.contentBlocks.push({
        type: 'thinking',
        content: state.currentThinkingState.content,
        durationSeconds,
      });
    }

    state.currentThinkingState = null;
  }
}
