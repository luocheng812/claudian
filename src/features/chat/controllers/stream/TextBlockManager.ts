import type { ChatMessage } from '../../../../core/types';
import type { ChatState } from '../../state/ChatState';
import type { MessageRenderer } from '../../rendering/MessageRenderer';

export interface TextBlockManagerDeps {
  state: ChatState;
  renderer: MessageRenderer;
  hideThinkingIndicator: () => void;
}

export class TextBlockManager {
  private deps: TextBlockManagerDeps;

  constructor(deps: TextBlockManagerDeps) {
    this.deps = deps;
  }

  async appendText(text: string): Promise<void> {
    const { state, renderer } = this.deps;
    if (!state.currentContentEl) return;

    this.deps.hideThinkingIndicator();

    if (!state.currentTextEl) {
      state.currentTextEl = state.currentContentEl.createDiv({ cls: 'claudian-text-block' });
      state.currentTextContent = '';
    }

    state.currentTextContent += text;
    await renderer.renderContent(state.currentTextEl, state.currentTextContent);
  }

  finalizeCurrentTextBlock(msg?: ChatMessage): void {
    const { state, renderer } = this.deps;
    if (msg && state.currentTextContent) {
      msg.contentBlocks = msg.contentBlocks || [];
      msg.contentBlocks.push({ type: 'text', content: state.currentTextContent });
      if (state.currentTextEl) {
        renderer.addTextCopyButton(state.currentTextEl, state.currentTextContent);
      }
    }
    state.currentTextEl = null;
    state.currentTextContent = '';
  }
}
