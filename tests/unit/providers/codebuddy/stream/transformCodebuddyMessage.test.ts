import type { AssistantMessage, Message as SDKMessage, PartialAssistantMessage, ResultMessage,SystemMessage, UserMessage } from '@tencent-ai/agent-sdk';

import { createTransformStreamState,transformSDKMessage } from '@/providers/codebuddy/runtime/transformCodebuddyMessage';

const TEST_UUID = '00000000-0000-4000-8000-000000000001';
const TEST_SESSION_ID = 'test-session';

function buildSystemInitMessage(overrides: Partial<Omit<SystemMessage, 'type' | 'subtype'>> = {}): SystemMessage {
  return {
    type: 'system',
    subtype: 'init',
    uuid: TEST_UUID,
    session_id: TEST_SESSION_ID,
    apiKeySource: 'user',
    cwd: '/test/cwd',
    tools: [],
    model: 'kimi-k2.6-ioa',
    permissionMode: 'default',
    ...overrides,
  } as SystemMessage;
}

function buildAssistantMessage(overrides: Partial<Omit<AssistantMessage, 'type'>> = {}): AssistantMessage {
  return {
    type: 'assistant',
    uuid: TEST_UUID,
    session_id: TEST_SESSION_ID,
    message: {
      id: 'msg-1',
      type: 'message',
      role: 'assistant',
      model: 'kimi-k2.6-ioa',
      content: [],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: {
        input_tokens: 10,
        output_tokens: 20,
      },
    },
    parent_tool_use_id: null,
    ...overrides,
  } as AssistantMessage;
}

function buildUserMessage(overrides: Partial<Omit<UserMessage, 'type'>> = {}): UserMessage {
  return {
    type: 'user',
    uuid: TEST_UUID,
    session_id: TEST_SESSION_ID,
    message: {
      role: 'user',
      content: [],
    },
    parent_tool_use_id: null,
    ...overrides,
  } as UserMessage;
}

function buildStreamEventMessage(overrides: Partial<Omit<PartialAssistantMessage, 'type'>> = {}): PartialAssistantMessage {
  return {
    type: 'stream_event',
    uuid: TEST_UUID,
    session_id: TEST_SESSION_ID,
    event: {
      type: 'content_block_delta',
      index: 0,
      delta: { type: 'text_delta', text: '' },
    } as unknown as PartialAssistantMessage['event'],
    parent_tool_use_id: null,
    ...overrides,
  } as PartialAssistantMessage;
}

function buildResultMessage(overrides: Partial<Omit<ResultMessage, 'type'>> = {}): ResultMessage {
  return {
    type: 'result',
    subtype: 'success',
    uuid: TEST_UUID,
    session_id: TEST_SESSION_ID,
    duration_ms: 1000,
    duration_api_ms: 800,
    is_error: false,
    num_turns: 1,
    result: 'completed',
    total_cost_usd: 0,
    usage: {
      input_tokens: 10,
      output_tokens: 20,
    },
    permission_denials: [],
    ...overrides,
  } as ResultMessage;
}

describe('transformSDKMessage', () => {
  describe('system messages', () => {
    it('yields session_init event for init subtype with session_id', () => {
      const message = buildSystemInitMessage({
        session_id: 'test-session-123',
      });

      const results = [...transformSDKMessage(message)];

      expect(results).toEqual([
        {
          type: 'session_init',
          sessionId: 'test-session-123',
          agents: undefined,
          permissionMode: 'default',
        },
      ]);
    });

    it('yields nothing for system messages without init subtype', () => {
      const message = {
        type: 'system',
        subtype: 'status',
        status: null,
        uuid: TEST_UUID,
        session_id: TEST_SESSION_ID,
      } as SDKMessage;

      const results = [...transformSDKMessage(message)];

      expect(results).toEqual([]);
    });

    it('yields context_compacted event for compact_boundary subtype', () => {
      const message = {
        type: 'system',
        subtype: 'compact_boundary',
        uuid: TEST_UUID,
        session_id: TEST_SESSION_ID,
        compact_metadata: {
          trigger: 'manual',
          pre_tokens: 0,
        },
      } as SDKMessage;

      const results = [...transformSDKMessage(message)];

      expect(results).toEqual([
        { type: 'context_compacted' },
      ]);
    });
  });

  describe('assistant messages', () => {
    it('yields text content block', () => {
      const message = buildAssistantMessage({
        message: {
          id: 'msg-1',
          type: 'message',
          role: 'assistant',
          model: 'kimi-k2.6-ioa',
          content: [{ type: 'text', text: 'Hello, world!' }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 20 },
        },
      });

      const results = [...transformSDKMessage(message)];

      expect(results).toContainEqual({ type: 'text', content: 'Hello, world!' });
    });

    it('yields tool_use content block with all fields', () => {
      const message = buildAssistantMessage({
        message: {
          id: 'msg-1',
          type: 'message',
          role: 'assistant',
          model: 'kimi-k2.6-ioa',
          content: [{
            type: 'tool_use',
            id: 'tool-123',
            name: 'Read',
            input: { file_path: '/test/file.ts' },
          }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 20 },
        },
      });

      const results = [...transformSDKMessage(message)];

      expect(results).toContainEqual({
        type: 'tool_use',
        id: 'tool-123',
        name: 'Read',
        input: { file_path: '/test/file.ts' },
      });
    });

    it('generates fallback id for tool_use without id', () => {
      const message = buildAssistantMessage({
        message: {
          id: 'msg-1',
          type: 'message',
          role: 'assistant',
          model: 'kimi-k2.6-ioa',
          content: [{ type: 'tool_use', id: 'tool-fallback', name: 'Bash', input: {} }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 20 },
        },
      });

      const results = [...transformSDKMessage(message)];

      const toolUseResult = results.find(r => r.type === 'tool_use');
      expect(toolUseResult).toBeDefined();
      expect((toolUseResult as any).id).toMatch(/^tool-/);
      expect((toolUseResult as any).name).toBe('Bash');
    });

    it('yields usage info for assistant messages', () => {
      const message = buildAssistantMessage({
        message: {
          id: 'msg-1',
          type: 'message',
          role: 'assistant',
          model: 'kimi-k2.6-ioa',
          content: [{ type: 'text', text: 'Done' }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: {
            input_tokens: 100,
            output_tokens: 50,
            cache_read_input_tokens: 10,
            cache_creation_input_tokens: 20,
          },
        },
      });

      const results = [...transformSDKMessage(message)];

      const usageEvent = results.find(r => r.type === 'usage');
      expect(usageEvent).toBeDefined();
      expect((usageEvent as any).usage.inputTokens).toBe(100);
      expect((usageEvent as any).usage.cacheReadInputTokens).toBe(10);
      expect((usageEvent as any).usage.cacheCreationInputTokens).toBe(20);
    });
  });

  describe('user messages', () => {
    it('yields subagent_tool_result from tool_use_result with parent', () => {
      const message = buildUserMessage({
        parent_tool_use_id: 'parent-tool-123',
        tool_use_result: 'File content here',
      });

      const results = [...transformSDKMessage(message)];

      expect(results).toContainEqual({
        type: 'subagent_tool_result',
        subagentId: 'parent-tool-123',
        id: 'parent-tool-123',
        content: 'File content here',
        isError: false,
        toolUseResult: 'File content here',
      });
    });

    it('yields tool_result from content blocks', () => {
      const message = buildUserMessage({
        parent_tool_use_id: null,
        message: {
          role: 'user',
          content: [{
            type: 'tool_result',
            tool_use_id: 'tool-456',
            content: 'Result content',
            is_error: false,
          }],
        },
      });

      const results = [...transformSDKMessage(message)];

      expect(results).toContainEqual({
        type: 'tool_result',
        id: 'tool-456',
        content: 'Result content',
        isError: false,
      });
    });
  });

  describe('stream_event messages', () => {
    it('yields text from content_block_start text event', () => {
      const message = buildStreamEventMessage({
        event: {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: 'Hello' },
        } as unknown as PartialAssistantMessage['event'],
      });

      const results = [...transformSDKMessage(message)];

      expect(results).toContainEqual({ type: 'text', content: 'Hello' });
    });

    it('yields tool_use from content_block_start tool_use event', () => {
      const message = buildStreamEventMessage({
        event: {
          type: 'content_block_start',
          index: 0,
          content_block: {
            type: 'tool_use',
            id: 'tool-789',
            name: 'Write',
            input: {},
          },
        } as unknown as PartialAssistantMessage['event'],
      });

      const results = [...transformSDKMessage(message)];

      expect(results).toContainEqual({
        type: 'tool_use',
        id: 'tool-789',
        name: 'Write',
        input: {},
      });
    });

    it('yields text delta from content_block_delta event', () => {
      const message = buildStreamEventMessage({
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: ' world' },
        } as unknown as PartialAssistantMessage['event'],
      });

      const results = [...transformSDKMessage(message)];

      expect(results).toContainEqual({ type: 'text', content: ' world' });
    });
  });

  describe('result messages', () => {
    it('yields error for result with error subtype', () => {
      const message = {
        type: 'result',
        subtype: 'error_during_execution',
        uuid: TEST_UUID,
        session_id: TEST_SESSION_ID,
        duration_ms: 1000,
        duration_api_ms: 800,
        is_error: true,
        num_turns: 1,
        total_cost_usd: 0,
        usage: { input_tokens: 10, output_tokens: 20 },
        permission_denials: [],
        errors: ['Something went wrong'],
      } as SDKMessage;

      const results = [...transformSDKMessage(message)];

      expect(results).toContainEqual({
        type: 'error',
        content: 'Something went wrong',
      });
    });

    it('yields nothing for successful result', () => {
      const message = buildResultMessage();

      const results = [...transformSDKMessage(message)];

      expect(results).toEqual([]);
    });
  });

  describe('tool_progress messages', () => {
    it('ignores tool_progress messages', () => {
      const message = {
        type: 'tool_progress',
        tool_use_id: 'tool-1',
        tool_name: 'Bash',
        parent_tool_use_id: null,
        elapsed_time_seconds: 0,
        uuid: TEST_UUID,
        session_id: TEST_SESSION_ID,
      } as SDKMessage;

      const results = [...transformSDKMessage(message)];

      expect(results).toEqual([]);
    });
  });
});

describe('createTransformStreamState', () => {
  it('registers and retrieves tool use fields', () => {
    const state = createTransformStreamState();

    state.registerToolUse(null, 0, { id: 'tool-1', name: 'Read', input: {} });

    const fields = state.applyInputJsonDelta(null, 0, '{"file_path": "/test.ts"}');

    expect(fields).toBeDefined();
    expect(fields?.input).toEqual({ file_path: '/test.ts' });
  });

  it('clears all state', () => {
    const state = createTransformStreamState();

    state.registerToolUse(null, 0, { id: 'tool-1', name: 'Read', input: {} });
    state.clearAll();

    const fields = state.applyInputJsonDelta(null, 0, '{"key": "value"}');

    expect(fields).toBeNull();
  });
});
