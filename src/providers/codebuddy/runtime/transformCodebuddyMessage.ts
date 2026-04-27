import type { Message as SDKMessage } from '@tencent-ai/agent-sdk';

import type { SDKToolUseResult, StreamChunk, UsageInfo } from '../../../core/types';
import { isBlockedMessage } from '../../claude/sdk/messages';
import { extractToolResultContent } from '../../claude/sdk/toolResultContent';
import { createTransformStreamState, type TransformStreamState } from '../../claude/stream/toolInputStreamState';
import { getContextWindowSize } from '../types/models';
import type { TransformEvent } from './types';

export { createTransformStreamState };

interface ToolUseFields { id: string; name: string; input: Record<string, unknown> }
interface ToolResultFields { id: string; content: string; isError?: boolean; toolUseResult?: SDKToolUseResult }

function getToolInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }
  return input as Record<string, unknown>;
}

function emitToolUse(parentToolUseId: string | null, fields: ToolUseFields): StreamChunk {
  if (parentToolUseId === null) {
    return { type: 'tool_use', ...fields };
  }
  return { type: 'subagent_tool_use', subagentId: parentToolUseId, ...fields };
}

function emitToolResult(parentToolUseId: string | null, fields: ToolResultFields): StreamChunk {
  if (parentToolUseId === null) {
    return { type: 'tool_result', ...fields };
  }
  return { type: 'subagent_tool_result', subagentId: parentToolUseId, ...fields };
}

export interface TransformOptions {
  intendedModel?: string;
  customContextLimits?: Record<string, number>;
  streamState?: TransformStreamState;
}

interface MessageUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

function isResultError(message: { type: string; subtype: string }): boolean {
  return !!message.subtype && message.subtype !== 'success';
}

export function* transformSDKMessage(
  message: SDKMessage,
  options?: TransformOptions,
): Generator<TransformEvent> {
  switch (message.type) {
    case 'system': {
      if (message.subtype === 'init' && message.session_id) {
        yield {
          type: 'session_init',
          sessionId: message.session_id,
          agents: (message as unknown as { agents?: string[] }).agents,
          permissionMode: message.permissionMode,
        };
      } else if (message.subtype === 'compact_boundary') {
        yield { type: 'context_compacted' };
      }
      break;
    }

    case 'assistant': {
      const parentToolUseId = message.parent_tool_use_id ?? null;

      if (message.error) {
        yield { type: 'error', content: message.error };
      }

      if (message.message?.content && Array.isArray(message.message.content)) {
        for (const block of message.message.content) {
          const blockType = (block as { type?: string }).type;
          if (blockType === 'thinking') {
            const thinkingContent = (block as { thinking?: string }).thinking;
            if (parentToolUseId === null && thinkingContent) {
              yield { type: 'thinking', content: thinkingContent };
            }
          } else if (block.type === 'text' && block.text && block.text.trim() !== '(no content)') {
            if (parentToolUseId === null) {
              yield { type: 'text', content: block.text };
            }
          } else if (block.type === 'tool_use') {
            yield emitToolUse(parentToolUseId, {
              id: block.id || `tool-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`,
              name: block.name || 'unknown',
              input: getToolInput(block.input),
            });
          }
        }
      }

      options?.streamState?.clearParent(parentToolUseId);

      const usage = (message.message as { usage?: MessageUsage } | undefined)?.usage;
      if (parentToolUseId === null && usage) {
        const inputTokens = usage.input_tokens ?? 0;
        const cacheCreationInputTokens = usage.cache_creation_input_tokens ?? 0;
        const cacheReadInputTokens = usage.cache_read_input_tokens ?? 0;
        const contextTokens = inputTokens + cacheCreationInputTokens + cacheReadInputTokens;

        const model = options?.intendedModel ?? 'kimi-k2.6-ioa';
        const contextWindow = getContextWindowSize(model, options?.customContextLimits);
        const percentage = Math.min(100, Math.max(0, Math.round((contextTokens / contextWindow) * 100)));

        const usageInfo: UsageInfo = {
          model,
          inputTokens,
          cacheCreationInputTokens,
          cacheReadInputTokens,
          contextWindow,
          contextTokens,
          percentage,
        };
        yield { type: 'usage', usage: usageInfo };
      }
      break;
    }

    case 'user': {
      const parentToolUseId = message.parent_tool_use_id ?? null;

      // Check for blocked tool calls (from hook denials)
      if (isBlockedMessage(message as { type: string })) {
        yield {
          type: 'notice',
          content: (message as { _blockReason?: string })._blockReason ?? 'Blocked by hook',
          level: 'warning',
        };
        break;
      }

      if (message.tool_use_result !== undefined && message.parent_tool_use_id) {
        const toolUseResult = (message.tool_use_result ?? undefined) as SDKToolUseResult | undefined;
        yield emitToolResult(parentToolUseId, {
          id: message.parent_tool_use_id,
          content: extractToolResultContent(message.tool_use_result, { fallbackIndent: 2 }),
          isError: false,
          ...(toolUseResult !== undefined ? { toolUseResult } : {}),
        });
      }

      if (message.message?.content && Array.isArray(message.message.content)) {
        for (const block of message.message.content) {
          if (block.type === 'tool_result') {
            const toolUseResult = (message.tool_use_result ?? undefined) as SDKToolUseResult | undefined;
            yield emitToolResult(parentToolUseId, {
              id: block.tool_use_id || message.parent_tool_use_id || '',
              content: extractToolResultContent(block.content, { fallbackIndent: 2 }),
              isError: block.is_error || false,
              ...(toolUseResult !== undefined ? { toolUseResult } : {}),
            });
          }
        }
      }
      break;
    }

    case 'stream_event': {
      const parentToolUseId = message.parent_tool_use_id ?? null;
      const event = message.event;

      if (event?.type === 'content_block_start' && event.content_block?.type === 'tool_use') {
        const toolUseFields: ToolUseFields = {
          id: event.content_block.id || `tool-${Date.now()}`,
          name: event.content_block.name || 'unknown',
          input: getToolInput(event.content_block.input),
        };
        if (typeof event.index === 'number') {
          options?.streamState?.registerToolUse(parentToolUseId, event.index, toolUseFields);
        }
        yield emitToolUse(parentToolUseId, toolUseFields);
      } else if (event?.type === 'content_block_start' && event.content_block?.type === 'text') {
        if (parentToolUseId === null && event.content_block.text) {
          yield { type: 'text', content: event.content_block.text };
        }
      } else if (event?.type === 'content_block_start' && (event.content_block as { type?: string })?.type === 'thinking') {
        const thinkingBlock = event.content_block as { thinking?: string };
        if (parentToolUseId === null && thinkingBlock.thinking) {
          yield { type: 'thinking', content: thinkingBlock.thinking };
        }
      } else if (event?.type === 'content_block_delta') {
        if (event.delta?.type === 'input_json_delta' && typeof event.index === 'number') {
          const toolUseFields = options?.streamState?.applyInputJsonDelta(
            parentToolUseId,
            event.index,
            event.delta.partial_json,
          );
          if (toolUseFields) {
            yield emitToolUse(parentToolUseId, toolUseFields);
          }
        } else if (parentToolUseId === null && event.delta?.type === 'text_delta' && event.delta.text) {
          yield { type: 'text', content: event.delta.text };
        } else if (parentToolUseId === null && (event.delta as { type?: string })?.type === 'thinking_delta') {
          const thinkingDelta = event.delta as { thinking?: string };
          if (thinkingDelta.thinking) {
            yield { type: 'thinking', content: thinkingDelta.thinking };
          }
        }
      } else if (event?.type === 'content_block_stop' && typeof event.index === 'number') {
        options?.streamState?.clearContentBlock(parentToolUseId, event.index);
      }
      break;
    }

    case 'result': {
      options?.streamState?.clearAll();
      if (isResultError(message)) {
        const errors = 'errors' in message ? (message.errors as string[]).filter((e) => e.trim().length > 0) : [];
        const content = errors.join('\n');
        yield {
          type: 'error',
          content: content || `Result error: ${message.subtype}`,
        };
      }

      // Extract context window from modelUsage in result message
      if ('modelUsage' in message && message.modelUsage) {
        const modelUsage = message.modelUsage as Record<string, { contextWindow?: number }>;
        const entries = Object.entries(modelUsage)
          .flatMap(([model, usage]) =>
            typeof usage?.contextWindow === 'number' && usage.contextWindow > 0
              ? [{ model, contextWindow: usage.contextWindow }]
              : []
          );

        if (entries.length === 1) {
          yield { type: 'context_window', contextWindow: entries[0].contextWindow };
        } else if (entries.length > 1 && options?.intendedModel) {
          // Try to find exact match for intended model
          const exactMatch = entries.find(e => e.model === options.intendedModel);
          if (exactMatch) {
            yield { type: 'context_window', contextWindow: exactMatch.contextWindow };
          }
        }
      }
      break;
    }

    case 'tool_progress':
      // Ignore tool progress messages
      break;

    default:
      break;
  }
}
