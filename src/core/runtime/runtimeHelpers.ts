import type { StreamChunk } from '../types';
import type { ChatTurnMetadata } from './types';

/**
 * Creates a fresh transform stream state for SDK message transformation.
 *
 * Shared between Claude and CodeBuddy runtimes to track stream deduplication
 * and transform context.
 */
export interface TransformStreamState {
  /** Whether we have seen the first text block in this stream. */
  sawText: boolean;
  /** Whether we have seen the first thinking block in this stream. */
  sawThinking: boolean;
  /** Accumulated tool use blocks pending result pairing. */
  pendingToolUses: Array<{
    id: string;
    name: string;
    input: Record<string, unknown>;
  }>;
}

/** Creates a fresh transform stream state. */
export function createTransformStreamState(): TransformStreamState {
  return {
    sawText: false,
    sawThinking: false,
    pendingToolUses: [],
  };
}

/**
 * Resets turn metadata to empty state.
 *
 * Shared between Claude and CodeBuddy runtimes.
 */
export function resetTurnMetadata(metadata: ChatTurnMetadata): void {
  metadata.userMessageId = undefined;
  metadata.assistantMessageId = undefined;
  metadata.wasSent = undefined;
  metadata.planCompleted = undefined;
}

/**
 * Records turn metadata from a chunk.
 *
 * Shared between Claude and CodeBuddy runtimes.
 */
export function recordTurnMetadata(
  metadata: ChatTurnMetadata,
  chunk: { userMessageId?: string; assistantMessageId?: string },
): void {
  if (chunk.userMessageId) {
    metadata.userMessageId = chunk.userMessageId;
  }
  if (chunk.assistantMessageId) {
    metadata.assistantMessageId = chunk.assistantMessageId;
  }
}

/**
 * Checks if an error is a pipe/connection error that should trigger recovery.
 *
 * Shared between Claude and CodeBuddy runtimes.
 */
export function isPipeError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes('The pipe is being closed')
    || message.includes('Broken pipe')
    || message.includes('ECONNRESET')
    || message.includes('EPIPE');
}
