import { formatDurationMmSs } from '../../../../utils/date';
import { FLAVOR_TEXTS } from '../../constants';
import type { ChatState } from '../../state/ChatState';
import type { StreamControllerDeps } from '../StreamController';

export interface ThinkingIndicatorManagerDeps extends Pick<StreamControllerDeps,
  | 'state'
  | 'plugin'
  | 'getMessagesEl'
  | 'updateQueueIndicator'
> {}

export class ThinkingIndicatorManager {
  private deps: ThinkingIndicatorManagerDeps;
  private static readonly THINKING_INDICATOR_DELAY = 400;

  constructor(deps: ThinkingIndicatorManagerDeps) {
    this.deps = deps;
  }

  showThinkingIndicator(overrideText?: string, overrideCls?: string): void {
    const { state } = this.deps;

    if (!state.currentContentEl) return;

    if (state.thinkingIndicatorTimeout) {
      clearTimeout(state.thinkingIndicatorTimeout);
      state.thinkingIndicatorTimeout = null;
    }

    if (state.currentThinkingState) {
      return;
    }

    if (state.thinkingEl) {
      state.currentContentEl.appendChild(state.thinkingEl);
      this.deps.updateQueueIndicator();
      return;
    }

    state.thinkingIndicatorTimeout = setTimeout(() => {
      state.thinkingIndicatorTimeout = null;
      if (!state.currentContentEl || state.thinkingEl || state.currentThinkingState) return;

      const cls = overrideCls
        ? `claudian-thinking ${overrideCls}`
        : 'claudian-thinking';
      state.thinkingEl = state.currentContentEl.createDiv({ cls });
      const text = overrideText || FLAVOR_TEXTS[Math.floor(Math.random() * FLAVOR_TEXTS.length)];
      state.thinkingEl.createSpan({ text });

      const timerSpan = state.thinkingEl.createSpan({ cls: 'claudian-thinking-hint' });
      const updateTimer = () => {
        if (!state.responseStartTime) return;
        if (!timerSpan.isConnected) {
          state.clearFlavorTimerInterval();
          return;
        }
        const elapsedSeconds = Math.floor((performance.now() - state.responseStartTime) / 1000);
        timerSpan.setText(` (esc to interrupt \u00B7 ${formatDurationMmSs(elapsedSeconds)})`);
      };
      updateTimer();

      state.clearFlavorTimerInterval();
      state.flavorTimerInterval = setInterval(updateTimer, 1000);
    }, ThinkingIndicatorManager.THINKING_INDICATOR_DELAY);
  }

  hideThinkingIndicator(): void {
    const { state } = this.deps;

    if (state.thinkingIndicatorTimeout) {
      clearTimeout(state.thinkingIndicatorTimeout);
      state.thinkingIndicatorTimeout = null;
    }

    state.clearFlavorTimerInterval();

    if (state.thinkingEl) {
      state.thinkingEl.remove();
      state.thinkingEl = null;
    }
  }
}
