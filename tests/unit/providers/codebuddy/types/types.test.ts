import { getCodebuddyState } from '@/providers/codebuddy/types';
import {
  getContextWindowSize,
  isDefaultCodebuddyModel,
  resolveAdaptiveEffortLevel,
  resolveThinkingTokens,
} from '@/providers/codebuddy/types/models';

describe('Codebuddy models', () => {
  describe('isDefaultCodebuddyModel', () => {
    it('returns true for known models', () => {
      expect(isDefaultCodebuddyModel('kimi-k2.6-ioa')).toBe(true);
      expect(isDefaultCodebuddyModel('glm-5.1-ioa')).toBe(true);
      expect(isDefaultCodebuddyModel('claude-sonnet-4.6')).toBe(true);
    });

    it('returns false for unknown models', () => {
      expect(isDefaultCodebuddyModel('unknown-model')).toBe(false);
    });
  });

  describe('getContextWindowSize', () => {
    it('returns correct size for known models', () => {
      expect(getContextWindowSize('kimi-k2.6-ioa')).toBe(256000);
      expect(getContextWindowSize('claude-sonnet-4.6')).toBe(200000);
    });

    it('returns default size for unknown models', () => {
      expect(getContextWindowSize('unknown-model')).toBe(128000);
    });

    it('uses custom context limits when provided', () => {
      expect(getContextWindowSize('kimi-k2.6-ioa', { 'kimi-k2.6-ioa': 512000 })).toBe(512000);
    });
  });

  describe('resolveAdaptiveEffortLevel', () => {
    it('returns effort level for adaptive thinking', () => {
      expect(resolveAdaptiveEffortLevel('kimi-k2.6-ioa', 'low')).toBe('low');
      expect(resolveAdaptiveEffortLevel('kimi-k2.6-ioa', 'high')).toBe('high');
    });

    it('returns null for non-adaptive effort', () => {
      expect(resolveAdaptiveEffortLevel('kimi-k2.6-ioa', null)).toBe(null);
    });
  });

  describe('resolveThinkingTokens', () => {
    it('returns thinking budget when set', () => {
      expect(resolveThinkingTokens('kimi-k2.6-ioa', '4096')).toBe(4096);
    });

    it('returns null when thinking budget is not set', () => {
      expect(resolveThinkingTokens('kimi-k2.6-ioa', null)).toBe(null);
    });
  });
});

describe('getCodebuddyState', () => {
  it('returns default state for undefined providerState', () => {
    const state = getCodebuddyState(undefined);
    expect(state.sessionId).toBeNull();
    expect(state.providerSessionId).toBeNull();
    expect(state.previousProviderSessionIds).toEqual([]);
    expect(state.forkSource).toBeUndefined();
  });

  it('extracts values from providerState', () => {
    const state = getCodebuddyState({
      sessionId: 'session-1',
      providerSessionId: 'sdk-session-1',
      previousProviderSessionIds: ['sdk-session-0'],
      forkSource: { sessionId: 'fork-session', resumeAt: 'msg-1' },
    });

    expect(state.sessionId).toBe('session-1');
    expect(state.providerSessionId).toBe('sdk-session-1');
    expect(state.previousProviderSessionIds).toEqual(['sdk-session-0']);
    expect(state.forkSource).toEqual({ sessionId: 'fork-session', resumeAt: 'msg-1' });
  });
});
