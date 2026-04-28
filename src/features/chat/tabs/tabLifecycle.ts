import type { AutoTurnResult } from '../../../core/runtime/types';
import type { ChatMessage } from '../../../core/types';
import { toSettingsBag } from '../../../core/providers/settings/SettingsBag';
import type ClaudianPlugin from '../../../main';
import { cleanupThinkingBlock } from '../rendering/ThinkingBlockRenderer';
import type { TabData } from './types';
import type { ProviderCapabilities } from '../../../core/providers/types';
import { ProviderRegistry } from '../../../core/providers/ProviderRegistry';
import { getTabProviderId } from './providerResolution';

function getTabCapabilities(tab: TabData, plugin: ClaudianPlugin): ProviderCapabilities {
  const providerId = getTabProviderId(tab, plugin);
  if (tab.service?.providerId === providerId) {
    return tab.service.getCapabilities();
  }
  return ProviderRegistry.getCapabilities(providerId);
}

export function generateMessageId(): string {
  return `msg-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

/**
 * Renders an auto-triggered turn (e.g., agent response to task-notification)
 * that arrives after the main handler has completed.
 */
function renderAutoTriggeredTurn(tab: TabData, result: AutoTurnResult): void {
  if (!tab.dom.contentEl.isConnected) {
    return;
  }

  const { chunks, metadata } = result;
  const hasToolActivity = chunks.some(
    chunk => chunk.type === 'tool_use' || chunk.type === 'tool_result'
  );
  let textContent = '';

  for (const chunk of chunks) {
    if (chunk.type === 'text') {
      textContent += chunk.content;
    }
  }

  if (!textContent.trim() && !hasToolActivity) return;

  const content = textContent.trim() || '(background task completed)';

  const assistantMsg: ChatMessage = {
    id: metadata.assistantMessageId ?? generateMessageId(),
    role: 'assistant',
    content,
    timestamp: Date.now(),
    contentBlocks: [{ type: 'text', content }],
    ...(metadata.assistantMessageId && { assistantMessageId: metadata.assistantMessageId }),
  };

  tab.state.addMessage(assistantMsg);
  tab.renderer?.renderStoredMessage(assistantMsg);
  tab.renderer?.scrollToBottom();
}

/** Shared between Tab.ts and TabManager.ts to avoid duplication. */
export function setupServiceCallbacks(tab: TabData, plugin: ClaudianPlugin): void {
  if (tab.service && tab.controllers.inputController) {
    tab.service.setApprovalCallback(
      async (toolName, input, description, options) =>
        await tab.controllers.inputController?.handleApprovalRequest(toolName, input, description, options)
        ?? 'cancel'
    );
    tab.service.setApprovalDismisser(
      () => tab.controllers.inputController?.dismissPendingApprovalPrompt()
    );
    tab.service.setAskUserQuestionCallback(
      async (input, signal) =>
        await tab.controllers.inputController?.handleAskUserQuestion(input, signal)
        ?? null
    );
    tab.service.setExitPlanModeCallback(
      async (input, signal) => {
        const decision = await tab.controllers.inputController?.handleExitPlanMode(input, signal) ?? null;
        // Revert only on approve; feedback and cancel keep plan mode active.
        if (decision !== null && decision.type !== 'feedback') {
          // Only restore permission mode if still in plan mode — user may have toggled out via Shift+Tab
          if (plugin.settings.permissionMode === 'plan') {
            const restoreMode = tab.state.prePlanPermissionMode ?? 'normal';
            tab.state.prePlanPermissionMode = null;
            updatePlanModeUI(tab, plugin, restoreMode);
          }
          if (decision.type === 'approve-new-session') {
            tab.state.pendingNewSessionPlan = decision.planContent;
            tab.state.cancelRequested = true;
          }
        }
        return decision;
      }
    );
    tab.service.setSubagentHookProvider(
      () => ({
        hasRunning: tab.services.subagentManager.hasRunningSubagents(),
      })
    );
    tab.service.setAutoTurnCallback((result: AutoTurnResult) => {
      renderAutoTriggeredTurn(tab, result);
    });
    tab.service.setPermissionModeSyncCallback((sdkMode) => {
      let mode: string;
      if (sdkMode === 'bypassPermissions') mode = 'yolo';
      else if (sdkMode === 'plan') mode = 'plan';
      else mode = 'normal';

      if (plugin.settings.permissionMode !== mode) {
        // Save pre-plan mode when entering plan (for Shift+Tab toggle restore)
        if (mode === 'plan' && tab.state.prePlanPermissionMode === null) {
          tab.state.prePlanPermissionMode = plugin.settings.permissionMode;
        }
        updatePlanModeUI(tab, plugin, mode);
      }
    });
  }
}

export function updatePlanModeUI(tab: TabData, plugin: ClaudianPlugin, mode: string): void {
  (toSettingsBag(plugin.settings)).permissionMode = mode;
  void plugin.saveSettings();
  tab.ui.permissionToggle?.updateDisplay();
  tab.dom.inputWrapper.toggleClass(
    'claudian-input-plan-mode',
    mode === 'plan' && getTabCapabilities(tab, plugin).supportsPlanMode,
  );
}

/**
 * Activates a tab (shows it and starts services).
 */
export function activateTab(tab: TabData): void {
  tab.dom.contentEl.style.display = 'flex';
  tab.controllers.selectionController?.start();
  tab.controllers.browserSelectionController?.start();
  tab.controllers.canvasSelectionController?.start();
  // Refresh navigation sidebar visibility (dimensions now available after display)
  tab.ui.navigationSidebar?.updateVisibility();
}

/**
 * Deactivates a tab (hides it and stops services).
 */
export function deactivateTab(tab: TabData): void {
  tab.dom.contentEl.style.display = 'none';
  tab.controllers.selectionController?.stop();
  tab.controllers.browserSelectionController?.stop();
  tab.controllers.canvasSelectionController?.stop();
}

/**
 * Cleans up a tab and releases all resources.
 * Made async to ensure proper cleanup ordering.
 */
export async function destroyTab(tab: TabData): Promise<void> {
  tab.lifecycleState = 'closing';

  tab.controllers.selectionController?.stop();
  tab.controllers.selectionController?.clear();
  tab.controllers.browserSelectionController?.stop();
  tab.controllers.browserSelectionController?.clear();
  tab.controllers.canvasSelectionController?.stop();
  tab.controllers.canvasSelectionController?.clear();
  tab.controllers.navigationController?.dispose();

  cleanupThinkingBlock(tab.state.streamingDom.currentThinkingState);
  tab.state.streamingDom.currentThinkingState = null;

  // Dismiss pending inline prompts before DOM teardown
  tab.controllers.inputController?.dismissPendingApproval();

  tab.controllers.inputController?.destroyResumeDropdown();
  tab.ui.fileContextManager?.destroy();
  tab.ui.slashCommandDropdown?.destroy();
  tab.ui.slashCommandDropdown = null;
  tab.ui.instructionModeManager?.destroy();
  tab.ui.instructionModeManager = null;
  tab.ui.bangBashModeManager?.destroy();
  tab.ui.bangBashModeManager = null;
  tab.services.instructionRefineService?.cancel();
  tab.services.instructionRefineService?.resetConversation();
  tab.services.instructionRefineService = null;
  tab.services.titleGenerationService?.cancel();
  tab.services.titleGenerationService = null;
  tab.ui.statusPanel?.destroy();
  tab.ui.statusPanel = null;
  tab.ui.navigationSidebar?.destroy();
  tab.ui.navigationSidebar = null;
  tab.ui.taskMonitorPanel?.destroy();
  tab.ui.taskMonitorPanel = null;

  tab.services.subagentManager.orphanAllActive();
  tab.services.subagentManager.clear();

  for (const cleanup of tab.dom.eventCleanups) {
    cleanup();
  }
  tab.dom.eventCleanups.length = 0;

  // Clean up renderer and runtime before removing DOM
  tab.renderer?.destroy();
  tab.renderer = null;
  tab.service?.cleanup();
  tab.service = null;
  tab.dom.contentEl.remove();
}

/**
 * Gets the display title for a tab.
 * Uses synchronous access since we only need the title, not messages.
 */
export function getTabTitle(tab: TabData, plugin: ClaudianPlugin): string {
  if (tab.conversationId) {
    const conversation = plugin.getConversationSync(tab.conversationId);
    if (conversation?.title) {
      return conversation.title;
    }
  }
  return 'New Chat';
}
