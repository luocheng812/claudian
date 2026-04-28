import { Notice } from 'obsidian';

import type { ChatMessage } from '../../../../core/types';
import type { QueuedMessage } from '../../state/types';
import type { InputControllerDeps } from '../InputController';

export interface QueueManagerDeps extends Pick<InputControllerDeps,
  | 'state'
  | 'getInputEl'
  | 'getImageContextManager'
  | 'getAgentService'
  | 'getFileContextManager'
  | 'getSubagentManager'
> {
  getActiveCapabilities: () => { supportsTurnSteer: boolean };
  onSteerClick: () => void;
}

export class QueueManager {
  private deps: QueueManagerDeps;
  steerInFlight = false;
  pendingSteerMessage: QueuedMessage | null = null;

  constructor(deps: QueueManagerDeps) {
    this.deps = deps;
  }

  updateQueueIndicator(): void {
    const { state } = this.deps;
    const indicatorEl = state.queueIndicatorEl;
    if (!indicatorEl) return;

    indicatorEl.empty();

    const visibleQueuedMessage = state.queuedMessage ?? this.pendingSteerMessage;
    if (visibleQueuedMessage) {
      const isPendingSteerOnly = !state.queuedMessage && !!this.pendingSteerMessage;
      indicatorEl.createSpan({
        cls: 'claudian-queue-indicator-text',
        text: `${isPendingSteerOnly ? '\u2319 Steering: ' : '\u2319 Queued: '}${this.getQueuedMessageDisplay(visibleQueuedMessage)}`,
      });

      if (state.queuedMessage && this.canSteerQueuedMessage()) {
        const steerButton = indicatorEl.createEl('button', {
          cls: 'claudian-queue-indicator-action',
          text: this.steerInFlight ? 'Steering...' : 'Steer Now',
        });
        steerButton.setAttribute('type', 'button');
        if (this.steerInFlight) {
          steerButton.setAttribute('disabled', 'true');
        } else {
          steerButton.addEventListener('click', (event) => {
            event.stopPropagation();
            this.deps.onSteerClick();
          });
        }
      }

      indicatorEl.style.display = 'flex';
      return;
    }

    indicatorEl.style.display = 'none';
  }

  clearQueuedMessage(): void {
    this.deps.state.queuedMessage = null;
    this.updateQueueIndicator();
  }

  restoreMessageToInput(message: QueuedMessage | null): void {
    if (!message) return;

    const { content, images } = message;
    const inputEl = this.deps.getInputEl();
    inputEl.value = content;
    if (images && images.length > 0) {
      this.deps.getImageContextManager()?.setImages(images);
    }
  }

  restorePendingMessagesToInput(): void {
    const { state } = this.deps;
    const combinedMessage = this.mergePendingMessages(
      this.pendingSteerMessage,
      state.queuedMessage,
    );
    this.restoreMessageToInput(combinedMessage);
    state.queuedMessage = null;
    this.clearPendingSteerState();
    this.updateQueueIndicator();
  }

  processQueuedMessage(onSend: (opts: {
    editorContextOverride?: unknown;
    browserContextOverride?: unknown | null;
    canvasContextOverride?: unknown;
  }) => void): void {
    const { state } = this.deps;
    if (!state.queuedMessage) return;

    const { content, images, editorContext, browserContext, canvasContext } = state.queuedMessage;
    state.queuedMessage = null;
    this.updateQueueIndicator();

    const inputEl = this.deps.getInputEl();
    inputEl.value = content;
    if (images && images.length > 0) {
      this.deps.getImageContextManager()?.setImages(images);
    }

    setTimeout(
      () => onSend({
        editorContextOverride: editorContext,
        browserContextOverride: browserContext ?? null,
        canvasContextOverride: canvasContext,
      }),
      0,
    );
  }

  private canSteerQueuedMessage(): boolean {
    const agentService = this.deps.getAgentService?.() ?? null;
    return this.deps.state.isStreaming
      && this.deps.getActiveCapabilities().supportsTurnSteer === true
      && typeof agentService?.steer === 'function';
  }

  private getQueuedMessageDisplay(message: QueuedMessage | null): string {
    if (!message) {
      return '';
    }

    const rawContent = message.content.trim();
    const preview = rawContent.length > 40
      ? rawContent.slice(0, 40) + '...'
      : rawContent;
    const hasImages = (message.images?.length ?? 0) > 0;

    if (hasImages) {
      return preview ? `${preview} [images]` : '[images]';
    }

    return preview;
  }

  private cloneQueuedMessage(message: QueuedMessage): QueuedMessage {
    return {
      ...message,
      images: message.images ? [...message.images] : undefined,
    };
  }

  mergePendingMessages(
    first: QueuedMessage | null,
    second: QueuedMessage | null,
  ): QueuedMessage | null {
    if (first && second) {
      return this.mergeQueuedMessages(first, second);
    }

    if (first) {
      return this.cloneQueuedMessage(first);
    }

    if (second) {
      return this.cloneQueuedMessage(second);
    }

    return null;
  }

  clearPendingSteerState(): void {
    this.pendingSteerMessage = null;
    this.steerInFlight = false;
  }

  restorePendingSteerMessageToQueue(): void {
    if (!this.pendingSteerMessage) {
      return;
    }

    const { state } = this.deps;
    const pendingSteerMessage = this.cloneQueuedMessage(this.pendingSteerMessage);
    this.clearPendingSteerState();
    state.queuedMessage = state.queuedMessage
      ? this.mergeQueuedMessages(pendingSteerMessage, state.queuedMessage)
      : pendingSteerMessage;
    this.updateQueueIndicator();
  }

  mergeQueuedMessages(
    existing: QueuedMessage | null,
    incoming: QueuedMessage,
  ): QueuedMessage {
    if (!existing) {
      return {
        ...incoming,
        images: incoming.images ? [...incoming.images] : undefined,
      };
    }

    const contentParts = [existing.content, incoming.content].filter(part => part.length > 0);

    return {
      content: contentParts.join('\n\n'),
      images: [...(existing.images || []), ...(incoming.images || [])].filter(Boolean).length > 0
        ? [...(existing.images || []), ...(incoming.images || [])]
        : undefined,
      editorContext: incoming.editorContext,
      browserContext: incoming.browserContext,
      canvasContext: incoming.canvasContext,
    };
  }

  async steerQueuedMessage(
    buildTurn: (opts: {
      content: string;
      images?: ChatMessage['images'];
      editorContextOverride?: unknown;
      browserContextOverride?: unknown | null;
      canvasContextOverride?: unknown;
    }) => { displayContent: string; turnRequest: { text: string; images?: ChatMessage['images'] } },
    onSteerSuccess: (displayContent: string, persistedContent: string | undefined, currentNote: string | undefined, images: ChatMessage['images']) => void,
  ): Promise<void> {
    if (this.steerInFlight) {
      return;
    }

    const { state } = this.deps;
    const agentService = this.deps.getAgentService?.() ?? null;
    if (!state.queuedMessage || !this.canSteerQueuedMessage() || !agentService?.steer) {
      return;
    }

    const queuedMessage = this.cloneQueuedMessage(state.queuedMessage);
    state.queuedMessage = null;
    this.pendingSteerMessage = queuedMessage;
    this.steerInFlight = true;
    this.updateQueueIndicator();

    try {
      const { displayContent, turnRequest } = buildTurn({
        content: queuedMessage.content,
        images: queuedMessage.images,
        editorContextOverride: queuedMessage.editorContext,
        browserContextOverride: queuedMessage.browserContext ?? null,
        canvasContextOverride: queuedMessage.canvasContext,
      });

      const preparedTurn = agentService.prepareTurn(turnRequest);
      const accepted = await agentService.steer(preparedTurn);
      if (state.cancelRequested || !this.pendingSteerMessage) {
        return;
      }
      if (!accepted) {
        this.restoreQueuedMessageAfterSteerFailure(queuedMessage);
        return;
      }

      this.deps.getFileContextManager()?.markCurrentNoteSent();
      onSteerSuccess(displayContent, preparedTurn.persistedContent, preparedTurn.request.currentNotePath, queuedMessage.images);
    } catch {
      this.restoreQueuedMessageAfterSteerFailure(queuedMessage);
      new Notice('Failed to steer the queued Codex message. It is still available.');
    }
  }

  private restoreQueuedMessageAfterSteerFailure(
    message: QueuedMessage,
  ): void {
    const { state } = this.deps;
    this.clearPendingSteerState();
    if (state.cancelRequested) {
      this.updateQueueIndicator();
      return;
    }

    if (state.isStreaming) {
      state.queuedMessage = state.queuedMessage
        ? this.mergeQueuedMessages(message, state.queuedMessage)
        : message;
      this.updateQueueIndicator();
      return;
    }

    this.restoreMessageToInput(message);
    this.updateQueueIndicator();
  }
}
