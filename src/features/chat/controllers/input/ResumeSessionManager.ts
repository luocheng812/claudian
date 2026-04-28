import { Notice } from 'obsidian';

import type { InputControllerDeps } from '../InputController';
import { ResumeSessionDropdown } from '../../../../shared/components/ResumeSessionDropdown';

export interface ResumeSessionManagerDeps extends Pick<InputControllerDeps,
  | 'plugin'
  | 'state'
  | 'getInputContainerEl'
  | 'getInputEl'
  | 'openConversation'
  | 'conversationController'
> {}

export class ResumeSessionManager {
  private deps: ResumeSessionManagerDeps;
  activeResumeDropdown: ResumeSessionDropdown | null = null;

  constructor(deps: ResumeSessionManagerDeps) {
    this.deps = deps;
  }

  handleResumeKeydown(e: KeyboardEvent): boolean {
    if (!this.activeResumeDropdown?.isVisible()) return false;
    return this.activeResumeDropdown.handleKeydown(e);
  }

  isResumeDropdownVisible(): boolean {
    return this.activeResumeDropdown?.isVisible() ?? false;
  }

  destroyResumeDropdown(): void {
    if (this.activeResumeDropdown) {
      this.activeResumeDropdown.destroy();
      this.activeResumeDropdown = null;
    }
  }

  showResumeDropdown(): void {
    const { plugin, state, conversationController } = this.deps;

    this.destroyResumeDropdown();

    const conversations = plugin.getConversationList();
    if (conversations.length === 0) {
      new Notice('No conversations to resume');
      return;
    }

    const openConversation = this.deps.openConversation
      ?? ((id: string) => conversationController.switchTo(id));

    this.activeResumeDropdown = new ResumeSessionDropdown(
      this.deps.getInputContainerEl(),
      this.deps.getInputEl(),
      conversations,
      state.currentConversationId,
      {
        onSelect: (id) => {
          this.destroyResumeDropdown();
          openConversation(id).catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            new Notice(`Failed to open conversation: ${msg}`);
          });
        },
        onDismiss: () => {
          this.destroyResumeDropdown();
        },
      }
    );
  }
}
