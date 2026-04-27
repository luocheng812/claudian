import type { UserMessage as SDKUserMessage } from '@tencent-ai/agent-sdk';

import type { ImageAttachment, StreamChunk } from '../../../core/types';
import type { PermissionMode } from '../../../core/types/settings';
import type { EffortLevel } from '../types/models';

export type TransformEvent =
  | StreamChunk
  | { type: 'session_init'; sessionId: string; agents?: string[]; permissionMode?: string }
  | { type: 'context_window'; contextWindow: number }
  | { type: 'context_compacted' };

export interface TextContentBlock {
  type: 'text';
  text: string;
}

export interface ImageContentBlock {
  type: 'image';
  source: {
    type: 'base64';
    media_type: ImageAttachment['mediaType'];
    data: string;
  };
}

export type UserContentBlock = TextContentBlock | ImageContentBlock;

export const MESSAGE_CHANNEL_CONFIG = {
  MAX_QUEUED_MESSAGES: 8,
  MAX_MERGED_CHARS: 12000,
} as const;

export interface PendingTextMessage {
  type: 'text';
  content: string;
}

export interface PendingAttachmentMessage {
  type: 'attachment';
  message: SDKUserMessage;
}

export type PendingMessage = PendingTextMessage | PendingAttachmentMessage;

export interface ClosePersistentQueryOptions {
  preserveHandlers?: boolean;
}

export interface ResponseHandler {
  readonly id: string;
  onChunk: (chunk: StreamChunk | TransformEvent) => void;
  onDone: () => void;
  onError: (error: Error) => void;
  readonly sawStreamText: boolean;
  readonly sawStreamThinking: boolean;
  readonly sawAnyChunk: boolean;
  markStreamTextSeen(): void;
  markStreamThinkingSeen(): void;
  resetStreamText(): void;
  resetStreamThinking(): void;
  markChunkSeen(): void;
}

export interface ResponseHandlerOptions {
  id: string;
  onChunk: (chunk: StreamChunk | TransformEvent) => void;
  onDone: () => void;
  onError: (error: Error) => void;
}

export function createResponseHandler(options: ResponseHandlerOptions): ResponseHandler {
  let _sawStreamText = false;
  let _sawStreamThinking = false;
  let _sawAnyChunk = false;

  return {
    id: options.id,
    onChunk: options.onChunk,
    onDone: options.onDone,
    onError: options.onError,
    get sawStreamText() { return _sawStreamText; },
    get sawStreamThinking() { return _sawStreamThinking; },
    get sawAnyChunk() { return _sawAnyChunk; },
    markStreamTextSeen() { _sawStreamText = true; },
    markStreamThinkingSeen() { _sawStreamThinking = true; },
    resetStreamText() { _sawStreamText = false; },
    resetStreamThinking() { _sawStreamThinking = false; },
    markChunkSeen() { _sawAnyChunk = true; },
  };
}

export interface PersistentQueryConfig {
  model: string | null;
  thinkingTokens: number | null;
  effortLevel: EffortLevel;
  permissionMode: PermissionMode | null;
  codebuddySdkPermissionMode: string | null;
  systemPromptKey: string;
  disallowedToolsKey: string;
  mcpServersKey: string;
  pluginsKey: string;
  externalContextPaths: string[];
  settingSources: string;
  codebuddyCliPath: string;
  enableChrome: boolean;
}

export interface SessionState {
  sessionId: string | null;
  sessionModel: string | null;
  pendingSessionModel: string | null;
  wasInterrupted: boolean;
  needsHistoryRebuild: boolean;
  sessionInvalidated: boolean;
}

export const UNSUPPORTED_SDK_TOOLS = [] as const;

export const DISABLED_BUILTIN_SUBAGENTS = [
  'Task(statusline-setup)',
] as const;

export function isTurnCompleteMessage(message: { type: string }): boolean {
  return message.type === 'result';
}
