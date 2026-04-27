import type { ProviderRegistration } from '../../core/providers/types';
import { getCodebuddyWorkspaceServices } from './app/CodebuddyWorkspaceServices';
import { CodebuddyInlineEditService } from './auxiliary/CodebuddyInlineEditService';
import { CodebuddyInstructionRefineService } from './auxiliary/CodebuddyInstructionRefineService';
import { CodebuddyTaskResultInterpreter } from './auxiliary/CodebuddyTaskResultInterpreter';
import { CodebuddyTitleGenerationService } from './auxiliary/CodebuddyTitleGenerationService';
import { CODEBUDDY_PROVIDER_CAPABILITIES } from './capabilities';
import { codebuddySettingsReconciler } from './env/CodebuddySettingsReconciler';
import { CodebuddyConversationHistoryService } from './history/CodebuddyConversationHistoryService';
import { CodebuddyChatRuntime } from './runtime/CodebuddyChatRuntime';
import { getCodebuddyProviderSettings } from './settings';
import { codebuddyChatUIConfig } from './ui/CodebuddyChatUIConfig';

export const codebuddyProviderRegistration: ProviderRegistration = {
  displayName: 'CodeBuddy',
  blankTabOrder: 15,
  isEnabled: (settings) => getCodebuddyProviderSettings(settings).enabled,
  capabilities: CODEBUDDY_PROVIDER_CAPABILITIES,
  environmentKeyPatterns: [/^CODEBUDDY_/i, /^TENCENT_AI_/i],
  chatUIConfig: codebuddyChatUIConfig,
  settingsReconciler: codebuddySettingsReconciler,
  createRuntime: ({ plugin }) => {
    const workspace = getCodebuddyWorkspaceServices();
    return new CodebuddyChatRuntime(plugin, {
      mcpManager: workspace.mcpManager,
    });
  },
  createTitleGenerationService: (plugin) => new CodebuddyTitleGenerationService(plugin),
  createInstructionRefineService: (plugin) => new CodebuddyInstructionRefineService(plugin),
  createInlineEditService: (plugin) => new CodebuddyInlineEditService(plugin),
  historyService: new CodebuddyConversationHistoryService(),
  taskResultInterpreter: new CodebuddyTaskResultInterpreter(),
};
