import type { ThinkingBlockState } from '../rendering/ThinkingBlockRenderer';
import type { WriteEditState } from '../rendering/WriteEditRenderer';
import type { PendingToolCall } from './types';

/**
 * DOM references used during active streaming.
 *
 * These are intentionally separated from the pure {@link ChatStateData}
 * so that state snapshots, persistence logic, and tests never need to
 * reason about HTMLElement references.
 */
export interface StreamingDomState {
  /** Root element for the currently-streaming message content. */
  currentContentEl: HTMLElement | null;

  /** Text element within the streaming message. */
  currentTextEl: HTMLElement | null;

  /** Thinking block element for the streaming message. */
  thinkingEl: HTMLElement | null;

  /** Queue indicator element shown above the input. */
  queueIndicatorEl: HTMLElement | null;

  /** Debounce timeout for showing thinking indicator after inactivity. */
  thinkingIndicatorTimeout: ReturnType<typeof setTimeout> | null;

  /** Timer interval for the response-flavor text. */
  flavorTimerInterval: ReturnType<typeof setInterval> | null;

  /** Active thinking block state (contains DOM references). */
  currentThinkingState: ThinkingBlockState | null;

  /** Map of tool-call IDs to their rendered DOM elements. */
  toolCallElements: Map<string, HTMLElement>;

  /** Map of write/edit IDs to their state (contains DOM references). */
  writeEditStates: Map<string, WriteEditState>;

  /** Pending tool calls buffered until input is complete. */
  pendingTools: Map<string, PendingToolCall>;
}

/** Creates a fresh empty {@link StreamingDomState}. */
export function createStreamingDomState(): StreamingDomState {
  return {
    currentContentEl: null,
    currentTextEl: null,
    thinkingEl: null,
    queueIndicatorEl: null,
    thinkingIndicatorTimeout: null,
    flavorTimerInterval: null,
    currentThinkingState: null,
    toolCallElements: new Map(),
    writeEditStates: new Map(),
    pendingTools: new Map(),
  };
}
