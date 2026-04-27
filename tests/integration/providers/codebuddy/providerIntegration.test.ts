import { ProviderRegistry } from '@/core/providers/ProviderRegistry';
import { ProviderWorkspaceRegistry } from '@/core/providers/ProviderWorkspaceRegistry';
import { codebuddyWorkspaceRegistration } from '@/providers/codebuddy/app/CodebuddyWorkspaceServices';
import { CodebuddyInlineEditService } from '@/providers/codebuddy/auxiliary/CodebuddyInlineEditService';
import { CodebuddyInstructionRefineService } from '@/providers/codebuddy/auxiliary/CodebuddyInstructionRefineService';
import { CodebuddyTaskResultInterpreter } from '@/providers/codebuddy/auxiliary/CodebuddyTaskResultInterpreter';
import { CodebuddyTitleGenerationService } from '@/providers/codebuddy/auxiliary/CodebuddyTitleGenerationService';
import { CODEBUDDY_PROVIDER_CAPABILITIES } from '@/providers/codebuddy/capabilities';
import { CodebuddyConversationHistoryService } from '@/providers/codebuddy/history/CodebuddyConversationHistoryService';
import { codebuddyProviderRegistration } from '@/providers/codebuddy/registration';
import { CodebuddyChatRuntime } from '@/providers/codebuddy/runtime/CodebuddyChatRuntime';
import { MessageChannel } from '@/providers/codebuddy/runtime/CodebuddyMessageChannel';
import { QueryOptionsBuilder } from '@/providers/codebuddy/runtime/CodebuddyQueryOptionsBuilder';
import { transformSDKMessage } from '@/providers/codebuddy/runtime/transformCodebuddyMessage';
import { getCodebuddyProviderSettings } from '@/providers/codebuddy/settings';
import { getCodebuddyState } from '@/providers/codebuddy/types';
import { getContextWindowSize, isDefaultCodebuddyModel } from '@/providers/codebuddy/types/models';

// Mock fs for integration tests
jest.mock('fs');

describe('CodeBuddy Provider Integration', () => {
  beforeAll(() => {
    // Ensure CodeBuddy is registered
    ProviderRegistry.register('codebuddy', codebuddyProviderRegistration);
    ProviderWorkspaceRegistry.register('codebuddy', codebuddyWorkspaceRegistration);
  });

  describe('Provider Registration', () => {
    it('should be registered in ProviderRegistry', () => {
      const providerIds = ProviderRegistry.getRegisteredProviderIds();
      expect(providerIds).toContain('codebuddy');
      expect(ProviderRegistry.getProviderDisplayName('codebuddy')).toBe('CodeBuddy');
    });

    it('should have correct capabilities', () => {
      const capabilities = ProviderRegistry.getCapabilities('codebuddy');
      expect(capabilities).toEqual(CODEBUDDY_PROVIDER_CAPABILITIES);
      expect(capabilities.providerId).toBe('codebuddy');
      expect(capabilities.supportsPersistentRuntime).toBe(true);
      expect(capabilities.supportsRewind).toBe(false);
      expect(capabilities.supportsTurnSteer).toBe(false);
      expect(capabilities.reasoningControl).toBe('effort');
    });

    it('should be disabled by default', () => {
      const settings = getCodebuddyProviderSettings({});
      expect(settings.enabled).toBe(false);
    });

    it('should be enabled when configured', () => {
      const settings = {
        providerConfigs: {
          codebuddy: { enabled: true },
        },
      };
      expect(getCodebuddyProviderSettings(settings).enabled).toBe(true);
    });
  });

  describe('Provider Services', () => {
    it('should create all auxiliary services', () => {
      const mockPlugin = {} as any;

      // Title generation service
      const titleService = ProviderRegistry.createTitleGenerationService(mockPlugin, 'codebuddy');
      expect(titleService).toBeInstanceOf(CodebuddyTitleGenerationService);

      // Instruction refine service
      const refineService = ProviderRegistry.createInstructionRefineService(mockPlugin, 'codebuddy');
      expect(refineService).toBeInstanceOf(CodebuddyInstructionRefineService);

      // Inline edit service
      const inlineEditService = ProviderRegistry.createInlineEditService(mockPlugin, 'codebuddy');
      expect(inlineEditService).toBeInstanceOf(CodebuddyInlineEditService);

      // History service
      const historyService = ProviderRegistry.getConversationHistoryService('codebuddy');
      expect(historyService).toBeInstanceOf(CodebuddyConversationHistoryService);

      // Task result interpreter
      const interpreter = ProviderRegistry.getTaskResultInterpreter('codebuddy');
      expect(interpreter).toBeInstanceOf(CodebuddyTaskResultInterpreter);
    });

    it('should create runtime with correct capabilities', () => {
      const mockPlugin = {
        settings: {},
        app: {
          vault: {
            adapter: { basePath: '/test/vault' },
          },
        },
        getActiveEnvironmentVariables: () => ({}),
        getResolvedProviderCliPath: () => '/usr/bin/codebuddy',
      } as any;

      // Runtime creation requires workspace services which may not be available in test
      // So we test the runtime class directly
      const mockMcpManager = {
        loadServers: jest.fn(),
        getAllDisallowedMcpTools: jest.fn().mockReturnValue([]),
        getActiveServers: jest.fn().mockReturnValue({}),
        getDisallowedMcpTools: jest.fn().mockReturnValue([]),
      };

      const runtime = new CodebuddyChatRuntime(mockPlugin, { mcpManager: mockMcpManager as any });
      expect(runtime.providerId).toBe('codebuddy');
      expect(runtime.getCapabilities()).toEqual(CODEBUDDY_PROVIDER_CAPABILITIES);
      expect(runtime.getCapabilities().supportsRewind).toBe(false);
      expect(runtime.getCapabilities().supportsTurnSteer).toBe(false);
    });
  });

  describe('Settings Reconciler', () => {
    it('should reconcile model from environment variables', () => {
      const settings = {
        providerConfigs: {
          codebuddy: {
            environmentVariables: 'CODEBUDDY_MODEL=kimi-k2.6-ioa',
          },
        },
      };

      const codebuddySettings = getCodebuddyProviderSettings(settings);
      expect(codebuddySettings.environmentVariables).toContain('CODEBUDDY_MODEL=kimi-k2.6-ioa');
    });

    it('should resolve CLI path from settings', () => {
      const settings = {
        providerConfigs: {
          codebuddy: {
            cliPath: '/usr/local/bin/codebuddy',
          },
        },
      };

      const codebuddySettings = getCodebuddyProviderSettings(settings);
      expect(codebuddySettings.cliPath).toBe('/usr/local/bin/codebuddy');
    });
  });

  describe('Conversation History Service', () => {
    const historyService = new CodebuddyConversationHistoryService();

    it('should resolve session ID from provider state', () => {
      const conversation = {
        id: 'conv-1',
        sessionId: 'session-1',
        providerState: {
          providerSessionId: 'sdk-session-1',
        },
      } as any;

      const sessionId = historyService.resolveSessionIdForConversation(conversation);
      expect(sessionId).toBe('sdk-session-1');
    });

    it('should fallback to conversation sessionId', () => {
      const conversation = {
        id: 'conv-1',
        sessionId: 'session-1',
        providerState: {},
      } as any;

      const sessionId = historyService.resolveSessionIdForConversation(conversation);
      expect(sessionId).toBe('session-1');
    });

    it('should detect pending fork conversations', () => {
      const conversation = {
        id: 'conv-1',
        providerState: {
          forkSource: { sessionId: 'source-session', resumeAt: 'msg-1' },
        },
      } as any;

      expect(historyService.isPendingForkConversation(conversation)).toBe(true);
    });

    it('should build fork provider state', () => {
      const sourceState = {
        providerSessionId: 'session-1',
        previousProviderSessionIds: [],
      };

      const forkState = historyService.buildForkProviderState(
        'source-session',
        'msg-1',
        sourceState as any,
      );

      expect(forkState).toMatchObject({
        providerSessionId: 'session-1',
        previousProviderSessionIds: [],
        forkSource: {
          sessionId: 'source-session',
          resumeAt: 'msg-1',
        },
      });
    });
  });

  describe('Message Transform Pipeline', () => {
    it('should transform system init message to session_init event', () => {
      const message = {
        type: 'system',
        subtype: 'init',
        uuid: 'uuid-1',
        session_id: 'test-session',
        tools: [],
        model: 'kimi-k2.6-ioa',
        permissionMode: 'default',
      } as any;

      const events = [...transformSDKMessage(message)];

      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: 'session_init',
        sessionId: 'test-session',
        permissionMode: 'default',
      });
    });

    it('should transform assistant message with text content', () => {
      const message = {
        type: 'assistant',
        uuid: 'uuid-1',
        session_id: 'test-session',
        message: {
          id: 'msg-1',
          type: 'message',
          role: 'assistant',
          model: 'kimi-k2.6-ioa',
          content: [{ type: 'text', text: 'Hello!' }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 5 },
        },
        parent_tool_use_id: null,
      } as any;

      const events = [...transformSDKMessage(message)];

      expect(events).toContainEqual({ type: 'text', content: 'Hello!' });
    });

    it('should transform assistant message with tool_use', () => {
      const message = {
        type: 'assistant',
        uuid: 'uuid-1',
        session_id: 'test-session',
        message: {
          id: 'msg-1',
          type: 'message',
          role: 'assistant',
          model: 'kimi-k2.6-ioa',
          content: [{
            type: 'tool_use',
            id: 'tool-1',
            name: 'Read',
            input: { file_path: '/test.md' },
          }],
          stop_reason: 'tool_use',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 5 },
        },
        parent_tool_use_id: null,
      } as any;

      const events = [...transformSDKMessage(message)];

      expect(events).toContainEqual({
        type: 'tool_use',
        id: 'tool-1',
        name: 'Read',
        input: { file_path: '/test.md' },
      });
    });

    it('should transform error result message', () => {
      const message = {
        type: 'result',
        subtype: 'error_during_execution',
        uuid: 'uuid-1',
        session_id: 'test-session',
        duration_ms: 1000,
        duration_api_ms: 800,
        is_error: true,
        num_turns: 1,
        total_cost_usd: 0,
        usage: { input_tokens: 10, output_tokens: 5 },
        permission_denials: [],
        errors: ['Execution failed'],
      } as any;

      const events = [...transformSDKMessage(message)];

      expect(events).toContainEqual({
        type: 'error',
        content: 'Execution failed',
      });
    });
  });

  describe('MessageChannel Integration', () => {
    it('should queue and yield messages asynchronously', async () => {
      const channel = new MessageChannel();
      const message = {
        type: 'user',
        message: {
          role: 'user',
          content: 'Hello',
        },
        parent_tool_use_id: null,
        session_id: '',
      } as any;

      channel.enqueue(message);

      const iterator = channel[Symbol.asyncIterator]();
      const result = await iterator.next();

      expect(result.done).toBe(false);
      expect((result.value as any).message.content).toBe('Hello');
    });

    it('should merge consecutive text messages', async () => {
      const channel = new MessageChannel();

      channel.enqueue({
        type: 'user',
        message: { role: 'user', content: 'First' },
        parent_tool_use_id: null,
        session_id: '',
      } as any);

      const iterator = channel[Symbol.asyncIterator]();
      await iterator.next();

      channel.enqueue({
        type: 'user',
        message: { role: 'user', content: 'Second' },
        parent_tool_use_id: null,
        session_id: '',
      } as any);

      channel.onTurnComplete();

      const result = await iterator.next();
      expect((result.value as any).message.content).toBe('Second');
    });
  });

  describe('QueryOptionsBuilder Integration', () => {
    it('should detect config changes requiring restart', () => {
      const config1 = {
        model: 'kimi-k2.6-ioa',
        thinkingTokens: null,
        effortLevel: null,
        permissionMode: 'normal',
        codebuddySdkPermissionMode: 'default',
        systemPromptKey: 'prompt-1',
        disallowedToolsKey: '',
        mcpServersKey: '',
        pluginsKey: '',
        externalContextPaths: [],
        settingSources: 'project',
        codebuddyCliPath: '/usr/bin/codebuddy',
        enableChrome: false,
      };

      const config2 = { ...config1, systemPromptKey: 'prompt-2' };

      expect(QueryOptionsBuilder.needsRestart(config1 as any, config2 as any)).toBe(true);
    });

    it('should not require restart for model changes', () => {
      const config1 = {
        model: 'kimi-k2.6-ioa',
        thinkingTokens: null,
        effortLevel: null,
        permissionMode: 'normal',
        codebuddySdkPermissionMode: 'default',
        systemPromptKey: 'prompt-1',
        disallowedToolsKey: '',
        mcpServersKey: '',
        pluginsKey: '',
        externalContextPaths: [],
        settingSources: 'project',
        codebuddyCliPath: '/usr/bin/codebuddy',
        enableChrome: false,
      };

      const config2 = { ...config1, model: 'glm-5.1-ioa' };

      expect(QueryOptionsBuilder.needsRestart(config1 as any, config2 as any)).toBe(false);
    });
  });

  describe('Model Configuration', () => {
    it('should have default model configured', () => {
      expect(isDefaultCodebuddyModel('kimi-k2.6-ioa')).toBe(true);
    });

    it('should return correct context window sizes', () => {
      expect(getContextWindowSize('kimi-k2.6-ioa')).toBe(256000);
      expect(getContextWindowSize('claude-sonnet-4.6')).toBe(200000);
      expect(getContextWindowSize('gemini-3.1-pro')).toBe(1000000);
    });
  });

  describe('Provider State Management', () => {
    it('should extract state from providerState', () => {
      const state = getCodebuddyState({
        sessionId: 'session-1',
        providerSessionId: 'sdk-session-1',
        previousProviderSessionIds: ['sdk-session-0'],
      });

      expect(state.sessionId).toBe('session-1');
      expect(state.providerSessionId).toBe('sdk-session-1');
      expect(state.previousProviderSessionIds).toEqual(['sdk-session-0']);
    });

    it('should return defaults for empty state', () => {
      const state = getCodebuddyState({});

      expect(state.sessionId).toBeNull();
      expect(state.providerSessionId).toBeNull();
      expect(state.previousProviderSessionIds).toEqual([]);
    });
  });

  describe('End-to-End Message Flow', () => {
    it('should handle complete message transformation pipeline', () => {
      // Simulate a complete turn: system init -> assistant text -> result success
      const messages = [
        {
          type: 'system',
          subtype: 'init',
          uuid: 'uuid-1',
          session_id: 'session-123',
          tools: ['Read', 'Write'],
          model: 'kimi-k2.6-ioa',
          permissionMode: 'default',
        },
        {
          type: 'assistant',
          uuid: 'uuid-2',
          session_id: 'session-123',
          message: {
            id: 'msg-1',
            type: 'message',
            role: 'assistant',
            model: 'kimi-k2.6-ioa',
            content: [
              { type: 'text', text: 'I will help you!' },
            ],
            stop_reason: 'end_turn',
            stop_sequence: null,
            usage: { input_tokens: 50, output_tokens: 20 },
          },
          parent_tool_use_id: null,
        },
        {
          type: 'result',
          subtype: 'success',
          uuid: 'uuid-3',
          session_id: 'session-123',
          duration_ms: 2000,
          duration_api_ms: 1500,
          is_error: false,
          num_turns: 1,
          result: 'completed',
          total_cost_usd: 0.001,
          usage: { input_tokens: 50, output_tokens: 20 },
          permission_denials: [],
        },
      ];

      const allEvents = messages.flatMap(m => [...transformSDKMessage(m as any)]);

      // Should have session_init + text + usage
      expect(allEvents).toHaveLength(3);
      expect(allEvents[0]).toMatchObject({ type: 'session_init', sessionId: 'session-123' });
      expect(allEvents[1]).toMatchObject({ type: 'text', content: 'I will help you!' });
      expect(allEvents[2]).toMatchObject({ type: 'usage' });
    });

    it('should handle error result in pipeline', () => {
      const messages = [
        {
          type: 'assistant',
          uuid: 'uuid-1',
          session_id: 'session-123',
          message: {
            id: 'msg-1',
            type: 'message',
            role: 'assistant',
            model: 'kimi-k2.6-ioa',
            content: [{ type: 'text', text: 'Working...' }],
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 5 },
          },
          parent_tool_use_id: null,
        },
        {
          type: 'result',
          subtype: 'error_max_turns',
          uuid: 'uuid-2',
          session_id: 'session-123',
          duration_ms: 5000,
          duration_api_ms: 4000,
          is_error: true,
          num_turns: 10,
          total_cost_usd: 0.01,
          usage: { input_tokens: 1000, output_tokens: 500 },
          permission_denials: [],
          errors: ['Maximum turns exceeded'],
        },
      ];

      const allEvents = messages.flatMap(m => [...transformSDKMessage(m as any)]);

      expect(allEvents).toContainEqual({
        type: 'error',
        content: 'Maximum turns exceeded',
      });
    });
  });
});
