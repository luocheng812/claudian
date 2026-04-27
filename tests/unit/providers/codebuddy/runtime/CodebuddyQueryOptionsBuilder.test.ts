import { QueryOptionsBuilder } from '@/providers/codebuddy/runtime/CodebuddyQueryOptionsBuilder';
import type { PersistentQueryConfig } from '@/providers/codebuddy/runtime/types';

describe('QueryOptionsBuilder', () => {
  describe('needsRestart', () => {
    const baseConfig: PersistentQueryConfig = {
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

    it('returns true when current config is null', () => {
      expect(QueryOptionsBuilder.needsRestart(null, baseConfig)).toBe(true);
    });

    it('returns false when configs are identical', () => {
      expect(QueryOptionsBuilder.needsRestart(baseConfig, { ...baseConfig })).toBe(false);
    });

    it('returns true when systemPromptKey changes', () => {
      const newConfig = { ...baseConfig, systemPromptKey: 'prompt-2' };
      expect(QueryOptionsBuilder.needsRestart(baseConfig, newConfig)).toBe(true);
    });

    it('returns true when disallowedToolsKey changes', () => {
      const newConfig = { ...baseConfig, disallowedToolsKey: 'tool1|tool2' };
      expect(QueryOptionsBuilder.needsRestart(baseConfig, newConfig)).toBe(true);
    });

    it('returns true when pluginsKey changes', () => {
      const newConfig = { ...baseConfig, pluginsKey: 'plugin-1' };
      expect(QueryOptionsBuilder.needsRestart(baseConfig, newConfig)).toBe(true);
    });

    it('returns true when settingSources changes', () => {
      const newConfig = { ...baseConfig, settingSources: 'user,project' };
      expect(QueryOptionsBuilder.needsRestart(baseConfig, newConfig)).toBe(true);
    });

    it('returns true when codebuddyCliPath changes', () => {
      const newConfig = { ...baseConfig, codebuddyCliPath: '/usr/local/bin/codebuddy' };
      expect(QueryOptionsBuilder.needsRestart(baseConfig, newConfig)).toBe(true);
    });

    it('returns true when externalContextPaths change', () => {
      const newConfig = { ...baseConfig, externalContextPaths: ['/path/1'] };
      expect(QueryOptionsBuilder.needsRestart(baseConfig, newConfig)).toBe(true);
    });

    it('returns false when only model changes', () => {
      const newConfig = { ...baseConfig, model: 'glm-5.1-ioa' };
      expect(QueryOptionsBuilder.needsRestart(baseConfig, newConfig)).toBe(false);
    });

    it('returns false when only permissionMode changes', () => {
      const newConfig: PersistentQueryConfig = { ...baseConfig, permissionMode: 'yolo' };
      expect(QueryOptionsBuilder.needsRestart(baseConfig, newConfig)).toBe(false);
    });
  });

  describe('resolveCodebuddySdkPermissionMode', () => {
    it('maps yolo to bypassPermissions', () => {
      expect(QueryOptionsBuilder.resolveCodebuddySdkPermissionMode('yolo')).toBe('bypassPermissions');
    });

    it('maps plan to plan', () => {
      expect(QueryOptionsBuilder.resolveCodebuddySdkPermissionMode('plan')).toBe('plan');
    });

    it('maps normal to acceptEdits by default', () => {
      expect(QueryOptionsBuilder.resolveCodebuddySdkPermissionMode('normal')).toBe('acceptEdits');
    });

    it('uses codebuddySafeMode for normal when provided', () => {
      expect(QueryOptionsBuilder.resolveCodebuddySdkPermissionMode('normal', 'default')).toBe('default');
    });
  });
});
