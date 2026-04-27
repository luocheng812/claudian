import type { Message as SDKMessage, Options as SDKOptions, Query, UserMessage as SDKUserMessage } from '@tencent-ai/agent-sdk';
import { query as agentQuery } from '@tencent-ai/agent-sdk';
import { randomUUID } from 'crypto';

import type { McpServerManager } from '../../../core/mcp/McpServerManager';
import { Notice } from 'obsidian';
import { ProviderSettingsCoordinator } from '../../../core/providers/ProviderSettingsCoordinator';
import { ProviderWorkspaceRegistry } from '../../../core/providers/ProviderWorkspaceRegistry';
import type { ChatRuntime } from '../../../core/runtime/ChatRuntime';
import type {
  ApprovalCallback,
  AskUserQuestionCallback,
  AutoTurnResult,
  ChatRewindResult,
  ChatRuntimeConversationState,
  ChatRuntimeEnsureReadyOptions,
  ChatRuntimeQueryOptions,
  ChatTurnMetadata,
  ChatTurnRequest,
  ExitPlanModeCallback,
  PreparedChatTurn,
  SessionUpdateResult,
  SubagentRuntimeState,
} from '../../../core/runtime/types';
import { TOOL_ASK_USER_QUESTION, TOOL_ENTER_PLAN_MODE, TOOL_EXIT_PLAN_MODE, TOOL_SKILL } from '../../../core/tools/toolNames';
import { getActionDescription } from '../../../core/security/ApprovalManager';
import type {
  ChatMessage,
  Conversation,
  SlashCommand,
  StreamChunk,
  ToolCallInfo,
} from '../../../core/types';
import type { ClaudianSettings } from '../../../core/types/settings';
import type ClaudianPlugin from '../../../main';
import { getEnhancedPath, parseEnvironmentVariables } from '../../../utils/env';
import { getVaultPath } from '../../../utils/path';
import { buildContextFromHistory, isSessionExpiredError } from '../../../utils/session';
import { CODEBUDDY_PROVIDER_CAPABILITIES } from '../capabilities';
import { encodeCodebuddyTurn } from '../prompt/CodebuddyTurnEncoder';
import { getCodebuddyProviderSettings } from '../settings';
import { buildCodebuddyPermissionUpdates } from '../security/CodebuddyPermissionUpdates';
import { type CodebuddyProviderState, getCodebuddyState } from '../types';
import { applyCodebuddyDynamicUpdates } from './CodebuddyDynamicUpdates';
import { MessageChannel } from './CodebuddyMessageChannel';
import {
  type ColdStartQueryContext,
  QueryOptionsBuilder,
  type QueryOptionsContext,
} from './CodebuddyQueryOptionsBuilder';
import { createTransformStreamState, transformSDKMessage } from './transformCodebuddyMessage';
import {
  type ClosePersistentQueryOptions,
  createResponseHandler,
  isTurnCompleteMessage,
  type PersistentQueryConfig,
  type ResponseHandler,
  type TransformEvent,
} from './types';

const DEBUG = !!process.env.DEBUG_CODEBUDDY;

function debugLog(...args: unknown[]): void {
  if (DEBUG) {
    console.log('[CodebuddyChatRuntime]', ...args);
  }
}

export type { ApprovalCallback };
export type { ApprovalCallbackOptions, AskUserQuestionCallback } from '../../../core/runtime/types';

export interface CodebuddyRuntimeServices {
  mcpManager: McpServerManager;
}

type QueryOptions = ChatRuntimeQueryOptions;

type SDKSlashCommand = Awaited<ReturnType<Query['supportedCommands']>>[number];

export class CodebuddyChatRuntime implements ChatRuntime {
  readonly providerId = CODEBUDDY_PROVIDER_CAPABILITIES.providerId;
  private plugin: ClaudianPlugin;
  private abortController: AbortController | null = null;
  private approvalCallback: ApprovalCallback | null = null;
  private approvalDismisser: (() => void) | null = null;
  private askUserQuestionCallback: AskUserQuestionCallback | null = null;
  private exitPlanModeCallback: ExitPlanModeCallback | null = null;
  private permissionModeSyncCallback: ((sdkMode: string) => void) | null = null;
  private vaultPath: string | null = null;
  private currentExternalContextPaths: string[] = [];
  private readyStateListeners = new Set<(ready: boolean) => void>();

  private mcpManager: McpServerManager;

  private persistentQuery: Query | null = null;
  private messageChannel: MessageChannel | null = null;
  private queryAbortController: AbortController | null = null;
  private responseHandlers: ResponseHandler[] = [];
  private responseConsumerRunning = false;
  private responseConsumerPromise: Promise<void> | null = null;
  private shuttingDown = false;

  private currentConfig: PersistentQueryConfig | null = null;
  private currentAllowedTools: string[] | null = null;

  private pendingResumeAt?: string;
  private pendingForkSession = false;

  private lastSentMessage: SDKUserMessage | null = null;
  private lastSentQueryOptions: QueryOptions | null = null;
  private crashRecoveryAttempted = false;
  private coldStartInProgress = false;
  private _coldStartRetried = false;

  private cachedSdkCommands: SlashCommand[] = [];

  private _autoTurnBuffer: StreamChunk[] = [];
  private _autoTurnSawStreamText = false;
  private _autoTurnSawStreamThinking = false;
  private _autoTurnCallback: ((result: AutoTurnResult) => void) | null = null;
  private turnMetadata: ChatTurnMetadata = {};
  private bufferedUsageChunk: (StreamChunk & { type: 'usage' }) | null = null;
  private streamTransformState = createTransformStreamState();
  private sessionManager = new SessionManager();

  constructor(plugin: ClaudianPlugin, services: CodebuddyRuntimeServices) {
    this.plugin = plugin;
    this.mcpManager = services.mcpManager;
  }

  getCapabilities() {
    return CODEBUDDY_PROVIDER_CAPABILITIES;
  }

  prepareTurn(request: ChatTurnRequest): PreparedChatTurn {
    return encodeCodebuddyTurn(request, this.mcpManager);
  }

  consumeTurnMetadata(): ChatTurnMetadata {
    const metadata = { ...this.turnMetadata };
    this.turnMetadata = {};
    this.bufferedUsageChunk = null;
    return metadata;
  }

  onReadyStateChange(listener: (ready: boolean) => void): () => void {
    this.readyStateListeners.add(listener);
    try {
      listener(this.isReady());
    } catch {
      // Ignore listener errors
    }
    return () => {
      this.readyStateListeners.delete(listener);
    };
  }

  private notifyReadyStateChange(): void {
    if (this.readyStateListeners.size === 0) {
      return;
    }

    const isReady = this.isReady();
    for (const listener of this.readyStateListeners) {
      try {
        listener(isReady);
      } catch {
        // Ignore listener errors
      }
    }
  }

  private resetTurnMetadata(): void {
    this.turnMetadata = {};
    this.bufferedUsageChunk = null;
  }

  private recordTurnMetadata(update: Partial<ChatTurnMetadata>): void {
    this.turnMetadata = {
      ...this.turnMetadata,
      ...update,
    };
  }

  private bufferUsageChunk(chunk: Extract<StreamChunk, { type: 'usage' }>): Extract<StreamChunk, { type: 'usage' }> {
    this.bufferedUsageChunk = chunk;
    return chunk;
  }

  private updateBufferedUsageContextWindow(contextWindow: number): Extract<StreamChunk, { type: 'usage' }> | null {
    if (!this.bufferedUsageChunk || contextWindow <= 0) {
      return null;
    }

    const usage = this.bufferedUsageChunk.usage;
    const percentage = Math.min(
      100,
      Math.max(0, Math.round((usage.contextTokens / contextWindow) * 100)),
    );
    const nextChunk: Extract<StreamChunk, { type: 'usage' }> = {
      ...this.bufferedUsageChunk,
      usage: {
        ...usage,
        contextWindow,
        contextWindowIsAuthoritative: true,
        percentage,
      },
    };
    this.bufferedUsageChunk = nextChunk;
    return nextChunk;
  }

  setPendingResumeAt(uuid: string | undefined): void {
    this.pendingResumeAt = uuid;
  }

  setResumeCheckpoint(checkpointId: string | undefined): void {
    this.setPendingResumeAt(checkpointId);
  }

  private applyForkState(conv: ChatRuntimeConversationState): string | null {
    const state = getCodebuddyState(conv.providerState);
    const isPending = !conv.sessionId && !state.providerSessionId && !!state.forkSource;
    this.pendingForkSession = isPending;
    if (isPending) {
      this.pendingResumeAt = state.forkSource!.resumeAt;
    } else {
      this.pendingResumeAt = undefined;
    }
    return conv.sessionId ?? state.forkSource?.sessionId ?? null;
  }

  syncConversationState(
    conversation: ChatRuntimeConversationState | null,
    externalContextPaths?: string[],
  ): void {
    if (!conversation) {
      this.pendingForkSession = false;
      this.pendingResumeAt = undefined;
      this.setSessionId(null, externalContextPaths);
      return;
    }

    const resolvedSessionId = this.applyForkState(conversation);
    this.setSessionId(resolvedSessionId, externalContextPaths);
  }

  buildSessionUpdates({ conversation, sessionInvalidated }: {
    conversation: Conversation | null;
    sessionInvalidated: boolean;
  }): SessionUpdateResult {
    const sessionId = this.getSessionId();
    const existingState = getCodebuddyState(conversation?.providerState);

    const oldSdkSessionId = existingState.providerSessionId;
    const sessionChanged = sessionId && oldSdkSessionId && sessionId !== oldSdkSessionId;
    const previousProviderSessionIds = sessionChanged
      ? [...new Set([...(existingState.previousProviderSessionIds || []), oldSdkSessionId])]
      : existingState.previousProviderSessionIds;

    const isForkSourceOnly = !!existingState.forkSource &&
      !existingState.providerSessionId &&
      sessionId === existingState.forkSource.sessionId;

    let resolvedSessionId: string | null;
    if (sessionInvalidated) {
      resolvedSessionId = null;
    } else if (isForkSourceOnly) {
      resolvedSessionId = conversation?.sessionId ?? null;
    } else {
      resolvedSessionId = sessionId ?? conversation?.sessionId ?? null;
    }

    const newProviderState: CodebuddyProviderState = {
      ...existingState,
      providerSessionId: sessionId && !isForkSourceOnly ? sessionId : existingState.providerSessionId,
      previousProviderSessionIds,
    };

    if (existingState.forkSource && sessionId && sessionId !== existingState.forkSource.sessionId) {
      const { forkSource: _, ...rest } = newProviderState;
      void _;
      return {
        updates: {
          sessionId: resolvedSessionId,
          providerState: rest as unknown as Record<string, unknown>,
        },
      };
    }

    return {
      updates: {
        sessionId: resolvedSessionId,
        providerState: newProviderState as unknown as Record<string, unknown>,
      },
    };
  }

  resolveSessionIdForFork(conversation: Conversation | null): string | null {
    const sessionId = this.getSessionId();
    if (sessionId) return sessionId;
    if (!conversation) return null;
    const state = getCodebuddyState(conversation.providerState);
    return state.providerSessionId ?? conversation.sessionId ?? state.forkSource?.sessionId ?? null;
  }

  async reloadMcpServers(): Promise<void> {
    await this.mcpManager.loadServers();
  }

  async ensureReady(options?: ChatRuntimeEnsureReadyOptions): Promise<boolean> {
    const vaultPath = getVaultPath(this.plugin.app);

    if (options && options.externalContextPaths !== undefined) {
      this.currentExternalContextPaths = options.externalContextPaths;
    }

    const effectiveSessionId = options?.sessionId ?? this.sessionManager.getSessionId() ?? undefined;
    const externalContextPaths = options?.externalContextPaths ?? this.currentExternalContextPaths;

    if (!this.persistentQuery) {
      if (!vaultPath) return false;
      const cliPath = this.plugin.getResolvedProviderCliPath('codebuddy');
      if (!cliPath) return false;
      await this.startPersistentQuery(vaultPath, cliPath, effectiveSessionId, externalContextPaths);
      return true;
    }

    if (options?.force) {
      this.closePersistentQuery('forced restart', { preserveHandlers: options.preserveHandlers });
      if (!vaultPath) return false;
      const cliPath = this.plugin.getResolvedProviderCliPath('codebuddy');
      if (!cliPath) return false;
      await this.startPersistentQuery(vaultPath, cliPath, effectiveSessionId, externalContextPaths);
      return true;
    }

    if (!vaultPath) return false;
    const cliPath = this.plugin.getResolvedProviderCliPath('codebuddy');
    if (!cliPath) return false;

    const newConfig = this.buildPersistentQueryConfig(vaultPath, cliPath, externalContextPaths);
    if (this.needsRestart(newConfig)) {
      this.closePersistentQuery('config changed', { preserveHandlers: options?.preserveHandlers });
      const cliPathAfterClose = this.plugin.getResolvedProviderCliPath('codebuddy');
      if (cliPathAfterClose) {
        await this.startPersistentQuery(vaultPath, cliPathAfterClose, effectiveSessionId, externalContextPaths);
        return true;
      }
      return false;
    }

    return false;
  }

  private async startPersistentQuery(
    vaultPath: string,
    cliPath: string,
    resumeSessionId?: string,
    externalContextPaths?: string[],
  ): Promise<void> {
    if (this.persistentQuery) {
      return;
    }

    this.shuttingDown = false;
    this.vaultPath = vaultPath;

    this.messageChannel = new MessageChannel();

    if (resumeSessionId) {
      this.messageChannel.setSessionId(resumeSessionId);
      this.sessionManager.setSessionId(resumeSessionId, this.getScopedSettings().model);
    }

    this.queryAbortController = new AbortController();

    const config = this.buildPersistentQueryConfig(vaultPath, cliPath, externalContextPaths);
    this.currentConfig = config;

    const resumeAtMessageId = this.pendingResumeAt;
    const options = await this.buildPersistentQueryOptions(
      vaultPath,
      cliPath,
      resumeSessionId,
      resumeAtMessageId,
      externalContextPaths,
    );

    this.persistentQuery = agentQuery({
      prompt: this.messageChannel,
      options,
    });

    if (this.pendingResumeAt === resumeAtMessageId) {
      this.pendingResumeAt = undefined;
    }

    this.attachPersistentQueryStdinErrorHandler(this.persistentQuery);

    this.startResponseConsumer();
    this.notifyReadyStateChange();
  }

  private attachPersistentQueryStdinErrorHandler(query: Query): void {
    const stdin = (query as unknown as { transport?: { processStdin?: NodeJS.WritableStream } }).transport?.processStdin;
    if (!stdin || typeof stdin.on !== 'function' || typeof stdin.once !== 'function') {
      return;
    }

    const handler = (error: NodeJS.ErrnoException) => {
      if (this.shuttingDown || this.isPipeError(error)) {
        return;
      }
      this.closePersistentQuery('stdin error');
    };

    stdin.on('error', handler);
    stdin.once('close', () => {
      stdin.removeListener('error', handler);
    });
  }

  private isPipeError(error: unknown): boolean {
    if (!error || typeof error !== 'object') return false;
    const e = error as { code?: string; message?: string };
    return e.code === 'EPIPE' || (typeof e.message === 'string' && e.message.includes('EPIPE'));
  }

  private closePersistentQuery(_reason?: string, options?: ClosePersistentQueryOptions): void {
    if (!this.persistentQuery) {
      return;
    }

    const preserveHandlers = options?.preserveHandlers ?? false;

    this.shuttingDown = true;

    this.messageChannel?.close();

    void this.persistentQuery.interrupt().catch(() => {
      // Silence abort/interrupt errors during shutdown
    });

    this.queryAbortController?.abort();

    if (!preserveHandlers) {
      for (const handler of this.responseHandlers) {
        handler.onDone();
      }
    }

    this.shuttingDown = false;
    this.notifyReadyStateChange();

    this.persistentQuery = null;
    this.messageChannel = null;
    this.queryAbortController = null;
    this.responseConsumerRunning = false;
    this.responseConsumerPromise = null;
    this.currentConfig = null;
    this.cachedSdkCommands = [];
    this.streamTransformState.clearAll();
    this._autoTurnBuffer = [];
    this._autoTurnSawStreamText = false;
    this._autoTurnSawStreamThinking = false;
    if (!preserveHandlers) {
      this.responseHandlers = [];
      this.currentAllowedTools = null;
    }
  }

  private needsRestart(newConfig: PersistentQueryConfig): boolean {
    return QueryOptionsBuilder.needsRestart(this.currentConfig, newConfig);
  }

  private buildPersistentQueryConfig(
    vaultPath: string,
    cliPath: string,
    externalContextPaths?: string[],
  ): PersistentQueryConfig {
    return QueryOptionsBuilder.buildPersistentQueryConfig(
      this.buildQueryOptionsContext(vaultPath, cliPath),
      externalContextPaths,
    );
  }

  private getScopedSettings(): ClaudianSettings {
    return ProviderSettingsCoordinator.getProviderSettingsSnapshot(
      this.plugin.settings as unknown as Record<string, unknown>,
      this.providerId,
    ) as unknown as ClaudianSettings;
  }

  private buildQueryOptionsContext(vaultPath: string, cliPath: string): QueryOptionsContext {
    const customEnv = parseEnvironmentVariables(this.plugin.getActiveEnvironmentVariables(this.providerId));
    const enhancedPath = getEnhancedPath(customEnv.PATH, cliPath);

    return {
      vaultPath,
      cliPath,
      settings: this.getScopedSettings(),
      customEnv,
      enhancedPath,
      mcpManager: this.mcpManager,
    };
  }

  private async buildPersistentQueryOptions(
    vaultPath: string,
    cliPath: string,
    resumeSessionId?: string,
    resumeAtMessageId?: string,
    externalContextPaths?: string[],
  ): Promise<SDKOptions> {
    const ctx = this.buildQueryOptionsContext(vaultPath, cliPath);
    const canUseTool = this.buildCanUseTool();

    const resume = resumeSessionId ? {
      sessionId: resumeSessionId,
      sessionAt: resumeAtMessageId,
      fork: this.pendingForkSession,
    } : undefined;

    return QueryOptionsBuilder.buildPersistentQueryOptions({
      ...ctx,
      abortController: this.queryAbortController ?? undefined,
      resume,
      canUseTool,
      externalContextPaths,
    });
  }

  private async applyDynamicUpdates(
    queryOptions?: QueryOptions,
    restartOptions?: ClosePersistentQueryOptions,
  ): Promise<void> {
    await applyCodebuddyDynamicUpdates(
      {
        getPersistentQuery: () => this.persistentQuery,
        getCurrentConfig: () => this.currentConfig,
        mutateCurrentConfig: (mutate) => {
          if (this.currentConfig) {
            mutate(this.currentConfig);
          }
        },
        getVaultPath: () => this.vaultPath,
        getCliPath: () => this.plugin.getResolvedProviderCliPath('codebuddy'),
        getScopedSettings: () => this.getScopedSettings(),
        getPermissionMode: () => this.getScopedSettings().permissionMode,
        resolveCodebuddySdkPermissionMode: (mode) =>
          QueryOptionsBuilder.resolveCodebuddySdkPermissionMode(mode, getCodebuddyProviderSettings(
            this.plugin.settings as unknown as Record<string, unknown>,
          ).safeMode),
        mcpManager: this.mcpManager,
        buildPersistentQueryConfig: (vp, cp, ecp) =>
          this.buildPersistentQueryConfig(vp, cp, ecp),
        needsRestart: (nc) => this.needsRestart(nc),
        ensureReady: (opts) => this.ensureReady(opts),
        setCurrentExternalContextPaths: (paths) => {
          this.currentExternalContextPaths = paths;
        },
        notifyFailure: (msg) => {
          console.error(`[CodebuddyChatRuntime] ${msg}`);
          new Notice(msg);
        },
      },
      queryOptions,
      restartOptions,
    );
  }

  private buildCanUseTool(): SDKOptions['canUseTool'] {
    return async (toolName, input, options) => {
      const currentAllowedTools = this.currentAllowedTools;
      if (currentAllowedTools !== null) {
        if (!currentAllowedTools.includes(toolName) && toolName !== TOOL_SKILL) {
          const allowedList = currentAllowedTools.length > 0
            ? ` Allowed tools: ${currentAllowedTools.join(', ')}.`
            : ' No tools are allowed for this query type.';
          return {
            behavior: 'deny',
            message: `Tool "${toolName}" is not allowed for this query.${allowedList}`,
          };
        }
      }

      // Handle ExitPlanMode — auto-approve and sync permission mode
      if (toolName === TOOL_EXIT_PLAN_MODE) {
        if (this.exitPlanModeCallback) {
          try {
            const decision = await this.exitPlanModeCallback(input as Record<string, unknown>, options.signal);
            if (decision === null) {
              return { behavior: 'deny', message: 'User cancelled.', interrupt: true };
            }
            if (decision.type === 'feedback') {
              return { behavior: 'deny', message: decision.text, interrupt: false };
            }
          } catch (error) {
            return {
              behavior: 'deny',
              message: `Failed to handle plan mode exit: ${error instanceof Error ? error.message : 'Unknown error'}`,
              interrupt: true,
            };
          }
        }

        const permissionMode = this.getScopedSettings().permissionMode;
        const sdkMode = QueryOptionsBuilder.resolveCodebuddySdkPermissionMode(
          permissionMode,
          getCodebuddyProviderSettings(this.plugin.settings as unknown as Record<string, unknown>).safeMode,
        );

        if (this.currentConfig) {
          this.currentConfig.permissionMode = permissionMode;
          this.currentConfig.codebuddySdkPermissionMode = sdkMode;
        }

        return {
          behavior: 'allow',
          updatedInput: input,
          updatedPermissions: [
            { type: 'setMode' as const, mode: sdkMode, destination: 'session' as const },
          ],
        };
      }

      // Handle AskUserQuestion — delegate to askUserQuestionCallback
      if (toolName === TOOL_ASK_USER_QUESTION && this.askUserQuestionCallback) {
        try {
          const answers = await this.askUserQuestionCallback(input, options.signal);
          if (answers === null) {
            return { behavior: 'deny', message: 'User declined to answer.', interrupt: true };
          }
          return { behavior: 'allow', updatedInput: { ...input, answers } };
        } catch (error) {
          return {
            behavior: 'deny',
            message: `Failed to get user answers: ${error instanceof Error ? error.message : 'Unknown error'}`,
            interrupt: true,
          };
        }
      }

      if (!this.approvalCallback) {
        return { behavior: 'deny', message: 'No approval handler available.' };
      }

      try {
        const description = getActionDescription(toolName, input);
        const decision = await this.approvalCallback(toolName, input, description, {
          decisionReason: options.decisionReason,
          blockedPath: options.blockedPath,
          agentID: options.agentID,
        });

        if (decision === 'cancel') {
          return { behavior: 'deny', message: 'User interrupted.', interrupt: true };
        }

        if (decision === 'allow' || decision === 'allow-always') {
          const updatedPermissions = buildCodebuddyPermissionUpdates(
            toolName,
            input,
            decision,
            options.suggestions as Parameters<typeof buildCodebuddyPermissionUpdates>[3],
          );
          return { behavior: 'allow', updatedInput: input, updatedPermissions };
        }

        return { behavior: 'deny', message: 'User denied this action.', interrupt: false };
      } catch (error) {
        return {
          behavior: 'deny',
          message: `Approval request failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
          interrupt: false,
        };
      }
    };
  }

  // ---- Session ID ----

  getSessionId(): string | null {
    return this.sessionManager.getSessionId();
  }

  consumeSessionInvalidation(): boolean {
    return this.sessionManager.consumeSessionInvalidation();
  }

  private setSessionId(sessionId: string | null, externalContextPaths?: string[]): void {
    const currentId = this.sessionManager.getSessionId();
    const sessionChanged = currentId !== sessionId;

    // Close synchronously when session changes to prevent stale query from
    // receiving messages meant for the new session.
    if (sessionChanged) {
      this.closePersistentQuery('session switch');
      this.crashRecoveryAttempted = false;
    }

    this.sessionManager.setSessionId(sessionId, this.getScopedSettings().model);

    if (externalContextPaths !== undefined) {
      this.currentExternalContextPaths = externalContextPaths;
    }

    this.lastSentMessage = null;
    this.lastSentQueryOptions = null;
  }

  isReady(): boolean {
    return this.persistentQuery !== null && !this.shuttingDown;
  }

  resetSession(): void {
    this.closePersistentQuery('session reset');
    this.crashRecoveryAttempted = false;
    this.sessionManager.reset();
  }

  cleanup(): void {
    this.closePersistentQuery('cleanup');
  }

  // ---- Query ----

  async *query(
    turn: PreparedChatTurn,
    conversationHistory?: ChatMessage[],
    queryOptions?: QueryOptions,
  ): AsyncGenerator<StreamChunk> {
    this.resetTurnMetadata();
    this.coldStartInProgress = false;

    const sessionId = this.sessionManager.getSessionId();
    const hasPersistent = !!(this.persistentQuery && this.messageChannel && !this.shuttingDown);
    debugLog(`query: sessionId=${sessionId}, hasPersistent=${hasPersistent}, historyLen=${conversationHistory?.length ?? 0}`);

    if (this.sessionManager.wasSessionInterrupted()) {
      this.sessionManager.clearInterrupted();
    }

    // Session recovery: if the session needs a history rebuild or was lost,
    // inject history context into the prompt
    const needsRebuild = this.sessionManager.needsHistoryRebuildFlag();
    const noSessionButHasHistory = !this.sessionManager.getSessionId() &&
      conversationHistory && conversationHistory.length > 0;

    if (needsRebuild || noSessionButHasHistory) {
      debugLog(`Using cold-start: needsRebuild=${needsRebuild}, noSession=${noSessionButHasHistory}`);
      this.sessionManager.clearNeedsHistoryRebuild();
      const enrichedTurn = this.enrichTurnWithHistory(turn, conversationHistory);
      yield* this.queryViaColdStart(enrichedTurn, conversationHistory, queryOptions);
      return;
    }

    if (this.persistentQuery && this.messageChannel && !this.shuttingDown) {
      debugLog('Using persistent query path');
      try {
        yield* this.queryViaPersistent(turn, conversationHistory, queryOptions);
      } catch (error) {
        // Session expired — fall back to cold-start with history rebuild
        if (isSessionExpiredError(error) && conversationHistory && conversationHistory.length > 0) {
          debugLog('Session expired, falling back to cold-start');
          this.sessionManager.invalidateSession();
          const enrichedTurn = this.enrichTurnWithHistory(turn, conversationHistory);
          this.coldStartInProgress = true;
          try {
            yield* this.queryViaColdStart(enrichedTurn, conversationHistory, queryOptions);
          } finally {
            this.coldStartInProgress = false;
          }
          return;
        }
        throw error;
      }
    } else {
      debugLog('Using cold-start query path (no persistent query)');
      yield* this.queryViaColdStart(turn, conversationHistory, queryOptions);
    }
  }

  private enrichTurnWithHistory(
    turn: PreparedChatTurn,
    conversationHistory?: ChatMessage[],
  ): PreparedChatTurn {
    if (!conversationHistory || conversationHistory.length === 0) {
      return turn;
    }

    const context = buildContextFromHistory(conversationHistory);
    if (!context) {
      return turn;
    }

    return {
      ...turn,
      prompt: `${context}\n\n${turn.prompt}`,
    };
  }

  private async *queryViaPersistent(
    turn: PreparedChatTurn,
    _conversationHistory?: ChatMessage[],
    queryOptions?: QueryOptions,
  ): AsyncGenerator<StreamChunk> {
    if (!this.persistentQuery || !this.messageChannel) {
      throw new Error('Persistent query not available');
    }

    const vaultPath = this.vaultPath ?? getVaultPath(this.plugin.app);
    const cliPath = this.plugin.getResolvedProviderCliPath('codebuddy');

    const message = this.buildSDKUserMessage(turn);
    this.lastSentMessage = message;
    this.lastSentQueryOptions = queryOptions ?? null;

    this.currentAllowedTools = queryOptions?.allowedTools && queryOptions.allowedTools.length > 0
      ? [...queryOptions.allowedTools, TOOL_SKILL]
      : queryOptions?.allowedTools?.length === 0 ? [] : null;

    // Save allowedTools before applyDynamicUpdates - restart would clear it
    const savedAllowedTools = this.currentAllowedTools;

    // Apply dynamic updates (model, thinking, permission mode) before sending
    await this.applyDynamicUpdates(queryOptions);

    // Restore allowedTools in case restart cleared it
    this.currentAllowedTools = savedAllowedTools;

    // Fallback to cold-start if persistent query became unavailable after dynamic updates
    if (!this.persistentQuery || !this.messageChannel || this.shuttingDown) {
      if (vaultPath && cliPath) {
        this.coldStartInProgress = true;
        this.closePersistentQuery('fallback to cold-start');
        try {
          yield* this.queryViaColdStart(turn, _conversationHistory, queryOptions);
        } finally {
          this.coldStartInProgress = false;
        }
      } else {
        yield { type: 'error', content: 'Query restarted due to configuration change' } as StreamChunk;
        yield { type: 'done' } as StreamChunk;
      }
      this.currentAllowedTools = null;
      return;
    }

    if (!this.responseConsumerRunning) {
      if (vaultPath && cliPath) {
        this.coldStartInProgress = true;
        try {
          yield* this.queryViaColdStart(turn, _conversationHistory, queryOptions);
        } finally {
          this.coldStartInProgress = false;
        }
      } else {
        yield { type: 'error', content: 'Response consumer not running' } as StreamChunk;
        yield { type: 'done' } as StreamChunk;
      }
      this.currentAllowedTools = null;
      return;
    }

    // Use buffered state pattern (like Claude) instead of callback-patching
    const state = {
      chunks: [] as (StreamChunk | TransformEvent)[],
      resolveChunk: null as ((chunk: StreamChunk | TransformEvent | null) => void) | null,
      done: false,
      error: null as Error | null,
    };

    const handlerId = `handler-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const handler = createResponseHandler({
      id: handlerId,
      onChunk: (chunk) => {
        handler.markChunkSeen();
        if (state.resolveChunk) {
          state.resolveChunk(chunk);
          state.resolveChunk = null;
        } else {
          state.chunks.push(chunk);
        }
      },
      onDone: () => {
        state.done = true;
        if (state.resolveChunk) {
          state.resolveChunk(null);
          state.resolveChunk = null;
        }
      },
      onError: (err) => {
        state.error = err;
        state.done = true;
        if (state.resolveChunk) {
          state.resolveChunk(null);
          state.resolveChunk = null;
        }
      },
    });

    this.responseHandlers.push(handler);

    try {
      // Enqueue the message with race condition protection
      try {
        this.messageChannel.enqueue(message);
      } catch (enqueueError) {
        if (enqueueError instanceof Error && enqueueError.message.includes('closed')) {
          // Channel closed — fallback to cold-start
          if (vaultPath && cliPath) {
            yield* this.queryViaColdStart(turn, _conversationHistory, queryOptions);
          } else {
            yield { type: 'error', content: 'Message channel closed' } as StreamChunk;
            yield { type: 'done' } as StreamChunk;
          }
          return;
        }
        throw enqueueError;
      }

      this.recordTurnMetadata({
        userMessageId: (message as { uuid?: string }).uuid ?? undefined,
        wasSent: true,
      });

      this.crashRecoveryAttempted = false;

      // Yield chunks as they arrive
      while (!state.done) {
        // Drain auto-turn buffer first (chunks that arrived before handler was registered)
        while (this._autoTurnBuffer.length > 0) {
          const bufferedChunk = this._autoTurnBuffer.shift()!;
          if ((bufferedChunk as { type?: string }).type === 'session_init') {
            this.handleSessionInit((bufferedChunk as { sessionId?: string }).sessionId!);
            continue;
          }
          if ((bufferedChunk as { type?: string }).type === 'context_window') {
            const updated = this.updateBufferedUsageContextWindow((bufferedChunk as { contextWindow?: number }).contextWindow!);
            if (updated) {
              yield updated;
            }
            continue;
          }
          if (bufferedChunk.type === 'usage') {
            yield this.bufferUsageChunk(bufferedChunk);
            continue;
          }
          yield bufferedChunk;
        }

        if (state.chunks.length > 0) {
          const chunk = state.chunks.shift()!;
          if ((chunk as { type?: string }).type === 'session_init') {
            this.handleSessionInit((chunk as { sessionId?: string }).sessionId!);
            continue;
          }
          if ((chunk as { type?: string }).type === 'context_window') {
            const updated = this.updateBufferedUsageContextWindow((chunk as { contextWindow?: number }).contextWindow!);
            if (updated) {
              yield updated;
            }
            continue;
          }
          if (chunk.type === 'usage') {
            yield this.bufferUsageChunk(chunk as Extract<StreamChunk, { type: 'usage' }>);
            continue;
          }
          yield chunk as StreamChunk;
        } else {
          const chunk = await new Promise<StreamChunk | TransformEvent | null>((resolve) => {
            state.resolveChunk = resolve;
          });
          if (chunk) {
            if ((chunk as { type?: string }).type === 'session_init') {
              this.handleSessionInit((chunk as { sessionId?: string }).sessionId!);
              continue;
            }
            if ((chunk as { type?: string }).type === 'context_window') {
              const updated = this.updateBufferedUsageContextWindow((chunk as { contextWindow?: number }).contextWindow!);
              if (updated) {
                yield updated;
              }
              continue;
            }
            if (chunk.type === 'usage') {
              yield this.bufferUsageChunk(chunk as Extract<StreamChunk, { type: 'usage' }>);
              continue;
            }
            yield chunk as StreamChunk;
          }
        }
      }

      // Yield any remaining chunks
      while (state.chunks.length > 0) {
        const chunk = state.chunks.shift()!;
        if ((chunk as { type?: string }).type === 'session_init') {
          this.handleSessionInit((chunk as { sessionId?: string }).sessionId!);
          continue;
        }
        yield chunk as StreamChunk;
      }

      // Re-throw session expired errors for outer retry logic to handle
      if (state.error && isSessionExpiredError(state.error)) {
        throw state.error;
      }

      if (state.error) {
        yield { type: 'error', content: state.error.message } as StreamChunk;
      }

      this.lastSentMessage = null;
      this.lastSentQueryOptions = null;
    } catch (error) {
      // Re-throw session expired errors for the query() method to handle
      if (isSessionExpiredError(error)) {
        throw error;
      }
      const msg = error instanceof Error ? error.message : 'Unknown error';
      yield { type: 'error', content: msg } as StreamChunk;
    } finally {
      const idx = this.responseHandlers.findIndex(h => h.id === handlerId);
      if (idx >= 0) {
        this.responseHandlers.splice(idx, 1);
      }
      this.currentAllowedTools = null;
      this.crashRecoveryAttempted = false;

      if (this.bufferedUsageChunk) {
        yield this.bufferedUsageChunk;
        this.bufferedUsageChunk = null;
      }

      yield { type: 'done' } as StreamChunk;
    }
  }

  private async *queryViaColdStart(
    turn: PreparedChatTurn,
    conversationHistory?: ChatMessage[],
    queryOptions?: QueryOptions,
  ): AsyncGenerator<StreamChunk> {
    this.coldStartInProgress = true;
    this._coldStartRetried = false;
    this.sessionManager.setPendingModel(queryOptions?.model ?? this.getScopedSettings().model);

    let coldStartCtx: ColdStartQueryContext | undefined;
    let ctx: ReturnType<typeof this.buildQueryOptionsContext> | undefined;

    try {
      const vaultPath = getVaultPath(this.plugin.app);
      if (!vaultPath) {
        throw new Error('Vault path not available');
      }

      const cliPath = this.plugin.getResolvedProviderCliPath('codebuddy');
      if (!cliPath) {
        throw new Error('CodeBuddy CLI not found');
      }

      const abortController = new AbortController();
      this.queryAbortController = abortController;

      ctx = this.buildQueryOptionsContext(vaultPath, cliPath);
      const canUseTool = this.buildCanUseTool();

      coldStartCtx = {
        ...ctx,
        abortController,
        // Cold start must NOT resume a session — passing resume makes the SDK
        // ignore the new prompt and replay the old session. Session ID is only
        // meaningful for persistent queries.
        sessionId: undefined,
        modelOverride: queryOptions?.model,
        canUseTool,
        hooks: undefined,
        mcpMentions: turn.mcpMentions,
        enabledMcpServers: queryOptions?.enabledMcpServers,
        allowedTools: queryOptions?.allowedTools,
        hasEditorContext: !!turn.request.editorSelection,
        externalContextPaths: queryOptions?.externalContextPaths ?? this.currentExternalContextPaths,
      };

      const options = QueryOptionsBuilder.buildColdStartQueryOptions(coldStartCtx);

      const queryPrompt = this.buildColdStartPrompt(turn, conversationHistory);

      const response = agentQuery({
        prompt: queryPrompt,
        options,
      });

      // Use local variable, NOT this.persistentQuery — cold-start has no
      // response consumer so isReady() must stay false.
      const coldStartQuery = response;
      this.streamTransformState.clearAll();

      let sawStreamText = false;
      let sawStreamThinking = false;

      for await (const message of coldStartQuery) {
        if (abortController.signal.aborted) {
          break;
        }

        for (const event of transformSDKMessage(message as SDKMessage, {
          intendedModel: options.model ?? 'kimi-k2.6-ioa',
          customContextLimits: ctx.settings.customContextLimits,
          streamState: this.streamTransformState,
        })) {
          // Track stream content for dedup (only from stream_event messages)
          if ((message as { type?: string }).type === 'stream_event') {
            if (event.type === 'text') sawStreamText = true;
            else if (event.type === 'thinking') sawStreamThinking = true;
          }

          if (event.type === 'session_init') {
            this.handleSessionInit(event.sessionId);
            continue;
          }

          if (event.type === 'context_window') {
            const updated = this.updateBufferedUsageContextWindow(event.contextWindow);
            if (updated) {
              yield updated;
            }
            continue;
          }

          if (event.type === 'usage') {
            yield this.bufferUsageChunk(event);
            continue;
          }

          // Stream dedup: skip assistant message text/thinking if stream
          // events already delivered the same content
          if ((message as { type?: string }).type === 'assistant' && event.type === 'text' && sawStreamText) {
            continue;
          }
          if ((message as { type?: string }).type === 'assistant' && event.type === 'thinking' && sawStreamThinking) {
            continue;
          }

          yield event as StreamChunk;
        }

        if (isTurnCompleteMessage(message as SDKMessage)) {
          sawStreamText = false;
          sawStreamThinking = false;
          if (this.bufferedUsageChunk) {
            yield this.bufferedUsageChunk;
            this.bufferedUsageChunk = null;
          }
        }
      }
    } catch (error) {
      // If the session expired during cold-start, invalidate it and retry
      // with history rebuilt into the prompt (no resume).
      if (isSessionExpiredError(error)) {
        this.sessionManager.invalidateSession();

        // Retry once without session — inject history into prompt
        if (conversationHistory && conversationHistory.length > 0 && !this._coldStartRetried && coldStartCtx && ctx) {
          this._coldStartRetried = true;
          try {
            const enrichedTurn = this.enrichTurnWithHistory(turn, conversationHistory);
            const retryPrompt = this.buildColdStartPrompt(enrichedTurn);
            const retryOptions = QueryOptionsBuilder.buildColdStartQueryOptions({
              ...coldStartCtx,
              sessionId: undefined, // Never resume on retry
            });

            let retrySawStreamText = false;
            let retrySawStreamThinking = false;

            const retryResponse = agentQuery({ prompt: retryPrompt, options: retryOptions });
            for await (const retryMessage of retryResponse) {
              for (const retryEvent of transformSDKMessage(retryMessage as SDKMessage, {
                intendedModel: retryOptions.model ?? 'kimi-k2.6-ioa',
                customContextLimits: ctx.settings.customContextLimits,
                streamState: this.streamTransformState,
              })) {
                if ((retryMessage as { type?: string }).type === 'stream_event') {
                  if (retryEvent.type === 'text') retrySawStreamText = true;
                  else if (retryEvent.type === 'thinking') retrySawStreamThinking = true;
                }

                if (retryEvent.type === 'session_init') {
                  this.handleSessionInit(retryEvent.sessionId);
                  continue;
                }
                if (retryEvent.type === 'context_window') {
                  const updated = this.updateBufferedUsageContextWindow(retryEvent.contextWindow);
                  if (updated) {
                    yield updated;
                  }
                  continue;
                }
                if (retryEvent.type === 'usage') {
                  yield this.bufferUsageChunk(retryEvent);
                  continue;
                }

                // Stream dedup for retry
                if ((retryMessage as { type?: string }).type === 'assistant' && retryEvent.type === 'text' && retrySawStreamText) {
                  continue;
                }
                if ((retryMessage as { type?: string }).type === 'assistant' && retryEvent.type === 'thinking' && retrySawStreamThinking) {
                  continue;
                }

                yield retryEvent as StreamChunk;
              }
            }
          } catch (retryError) {
            const retryMsg = retryError instanceof Error ? retryError.message : String(retryError);
            yield { type: 'error', content: retryMsg } as StreamChunk;
          }
        } else {
          const msg = error instanceof Error ? error.message : String(error);
          yield { type: 'error', content: msg } as StreamChunk;
        }
      } else {
        const msg = error instanceof Error ? error.message : String(error);
        yield { type: 'error', content: msg } as StreamChunk;
      }
    } finally {
      this.queryAbortController = null;
      this.coldStartInProgress = false;
      this.sessionManager.clearPendingModel();
      this.streamTransformState.clearAll();
      yield { type: 'done' } as StreamChunk;
    }
  }

  private buildColdStartPrompt(
    turn: PreparedChatTurn,
    conversationHistory?: ChatMessage[],
  ): string {
    let prompt = turn.prompt;

    if (conversationHistory && conversationHistory.length > 0) {
      const context = buildContextFromHistory(conversationHistory);
      if (context) {
        prompt = `${context}\n\n${prompt}`;
      }
    }

    return prompt;
  }

  private buildSDKUserMessage(turn: PreparedChatTurn): SDKUserMessage {
    const contentBlocks: Array<{ type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }> = [];

    contentBlocks.push({ type: 'text', text: turn.prompt });

    if (turn.request.images && turn.request.images.length > 0) {
      for (const image of turn.request.images) {
        contentBlocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: image.mediaType,
            data: image.data,
          },
        });
      }
    }

    return {
      type: 'user',
      message: {
        role: 'user',
        content: contentBlocks as unknown as SDKUserMessage['message']['content'],
      },
      parent_tool_use_id: null,
      session_id: this.sessionManager.getSessionId() || '',
      uuid: randomUUID(),
    } as SDKUserMessage;
  }

  // ---- Response Consumer ----

  private startResponseConsumer(): void {
    if (this.responseConsumerRunning) {
      return;
    }

    debugLog('Starting response consumer');
    this.responseConsumerRunning = true;
    this.responseConsumerPromise = this.runResponseConsumer();
  }

  private async runResponseConsumer(): Promise<void> {
    // Track which query this consumer is for, to detect if we were replaced
    const queryForThisConsumer = this.persistentQuery;

    try {
      if (!this.persistentQuery) {
        return;
      }

      for await (const message of this.persistentQuery) {
        if (this.shuttingDown) {
          break;
        }

        await this.routeMessage(message as SDKMessage);
      }
    } catch (error) {
      if (this.shuttingDown) {
        return;
      }

      // Skip error handling if this consumer was replaced by a new one.
      if (this.persistentQuery !== queryForThisConsumer && this.persistentQuery !== null) {
        return;
      }

      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error('[CodebuddyChatRuntime] Response consumer error:', error);
      new Notice(`CodeBuddy: ${errorMessage}`);

      // Detect session expiration errors
      if (isSessionExpiredError(error)) {
        this.sessionManager.invalidateSession();
      }

      // Skip restart if cold-start is in progress (it will handle session capture)
      if (!this.shuttingDown && !this.coldStartInProgress) {
        const handler = this.responseHandlers[this.responseHandlers.length - 1];
        const errorInstance = error instanceof Error ? error : new Error(errorMessage);
        const messageToReplay = this.lastSentMessage;

        if (!this.crashRecoveryAttempted && messageToReplay && handler && !handler.sawAnyChunk) {
          this.crashRecoveryAttempted = true;
          try {
            await this.ensureReady({ force: true, preserveHandlers: true });
            if (!this.messageChannel) {
              throw new Error('Persistent query restart did not create message channel', {
                cause: error,
              });
            }
            await this.applyDynamicUpdates(this.lastSentQueryOptions ?? undefined, { preserveHandlers: true });
            this.messageChannel.enqueue(messageToReplay);
            return;
          } catch (restartError) {
            if (isSessionExpiredError(restartError)) {
              this.sessionManager.invalidateSession();
            }
            handler.onError(errorInstance);
            return;
          }
        }

        // Notify active handler of error
        if (handler) {
          handler.onError(errorInstance);
        }

        // Crash recovery: restart persistent query to prepare for next user message.
        if (!this.crashRecoveryAttempted) {
          this.crashRecoveryAttempted = true;
          try {
            await this.ensureReady({ force: true });
          } catch (restartError) {
            if (isSessionExpiredError(restartError)) {
              this.sessionManager.invalidateSession();
            }
          }
        }
      }
    } finally {
      // Only clear the flag if this consumer wasn't replaced by a new one
      if (this.persistentQuery === queryForThisConsumer || this.persistentQuery === null) {
        this.responseConsumerRunning = false;
      }
    }
  }

  private async routeMessage(message: SDKMessage): Promise<void> {
    // Use the last handler — design guarantees single active handler at a time
    const handler = this.responseHandlers[this.responseHandlers.length - 1] ?? null;

    const events = transformSDKMessage(message as SDKMessage, {
      intendedModel: this.getScopedSettings().model ?? 'kimi-k2.6-ioa',
      customContextLimits: this.getScopedSettings().customContextLimits,
      streamState: this.streamTransformState,
    });

    for (const event of events) {
      if (event.type === 'session_init') {
        this.handleSessionInit(event.sessionId);

        if (event.permissionMode && this.permissionModeSyncCallback) {
          try { this.permissionModeSyncCallback(event.permissionMode); } catch { /* non-critical */ }
        }

        // Eagerly fetch and cache SDK commands on session init (like Claude)
        if (this.persistentQuery) {
          this.fetchAndCacheCommands(this.persistentQuery);
        }

        continue;
      }

      if (event.type === 'context_window') {
        const usageChunk = this.updateBufferedUsageContextWindow(event.contextWindow);
        if (usageChunk) {
          if (handler) {
            handler.onChunk(usageChunk);
          } else {
            this._autoTurnBuffer.push(usageChunk);
          }
        }
        continue;
      }

      if (event.type === 'usage') {
        const buffered = this.bufferUsageChunk({ ...event, sessionId: this.sessionManager.getSessionId() });
        // Forward the buffered usage chunk to the handler (like Claude) so the UI
        // can display token usage in real-time during streaming.
        if (handler) {
          handler.onChunk(buffered);
        } else {
          this._autoTurnBuffer.push(buffered);
        }
        continue;
      }

      // Detect TOOL_ENTER_PLAN_MODE — SDK auto-approves it, so canUseTool
      // is never called. Fire the sync callback to update the UI.
      if (event.type === 'tool_use' && (event as { name?: string }).name === TOOL_ENTER_PLAN_MODE) {
        if (this.currentConfig) {
          this.currentConfig.permissionMode = 'plan';
          this.currentConfig.codebuddySdkPermissionMode = 'plan';
        }
        if (this.permissionModeSyncCallback) {
          try { this.permissionModeSyncCallback('plan'); } catch { /* non-critical */ }
        }
      }

      // Stream dedup: SDK delivers text via stream_events (incremental) AND
      // the assistant message (complete). Skip the assistant message text if
      // stream text was already seen.
      if ((message as { type?: string }).type === 'assistant' && event.type === 'text') {
        if (handler?.sawStreamText || (!handler && this._autoTurnSawStreamText)) {
          continue;
        }
      }
      if ((message as { type?: string }).type === 'assistant' && event.type === 'thinking') {
        if (handler?.sawStreamThinking || (!handler && this._autoTurnSawStreamThinking)) {
          continue;
        }
      }

      if (handler) {
        try {
          handler.onChunk(event);
          handler.markChunkSeen();

          // Only mark stream text/thinking seen from stream_event messages,
          // not from assistant messages (which carry the complete text).
          if ((message as { type?: string }).type === 'stream_event') {
            if (event.type === 'text') {
              handler.markStreamTextSeen();
            } else if (event.type === 'thinking') {
              handler.markStreamThinkingSeen();
            }
          }
        } catch (error) {
          console.error('[CodebuddyChatRuntime] Handler error:', error);
        }
      } else {
        // No handler — buffer for auto-triggered turn
        this._autoTurnBuffer.push(event as StreamChunk);
        // Only mark stream text/thinking seen from stream_event messages
        if ((message as { type?: string }).type === 'stream_event') {
          if (event.type === 'text') {
            this._autoTurnSawStreamText = true;
          } else if (event.type === 'thinking') {
            this._autoTurnSawStreamThinking = true;
          }
        }
      }
    }

    if ((message as { type?: string }).type === 'assistant' && (message as { uuid?: string }).uuid) {
      this.recordTurnMetadata({ assistantMessageId: (message as { uuid: string }).uuid });
    }

    if (isTurnCompleteMessage(message as SDKMessage)) {
      this.messageChannel?.onTurnComplete();

      if (handler) {
        try {
          handler.resetStreamText();
          handler.resetStreamThinking();
          handler.onDone();
        } catch (error) {
          console.error('[CodebuddyChatRuntime] Handler done error:', error);
        }
      } else {
        this._autoTurnSawStreamText = false;
        this._autoTurnSawStreamThinking = false;
        if (this._autoTurnBuffer.length === 0) {
          return;
        }

        // Flush buffered chunks from auto-triggered turn (no handler was registered)
        const chunks = [...this._autoTurnBuffer];
        const metadata = this.consumeTurnMetadata();
        this._autoTurnBuffer = [];
        try {
          this._autoTurnCallback?.({ chunks, metadata });
        } catch {
          // Auto-turn callback error is non-critical
        }
      }
    }
  }

  private handleSessionInit(sessionId: string): void {
    if (!sessionId) return;

    this.sessionManager.captureSession(sessionId, this.getScopedSettings().model);

    this.messageChannel?.setSessionId(sessionId);
    this.recordTurnMetadata({});
  }

  // ---- Cancellation ----

  cancel(): void {
    this.approvalDismisser?.();
    this.sessionManager.markInterrupted();

    this.abortController?.abort();
    this.abortController = null;

    if (this.persistentQuery) {
      void this.persistentQuery.interrupt().catch(() => {
        // Ignore interrupt errors
      });
    }

    if (this.queryAbortController) {
      this.queryAbortController.abort();
    }

    for (const handler of this.responseHandlers) {
      try {
        handler.onDone();
      } catch {
        // Ignore
      }
    }
  }

  // ---- Callback setters ----

  setApprovalCallback(callback: ApprovalCallback | null): void {
    this.approvalCallback = callback;
  }

  setApprovalDismisser(dismisser: (() => void) | null): void {
    this.approvalDismisser = dismisser;
  }

  setAskUserQuestionCallback(callback: AskUserQuestionCallback | null): void {
    this.askUserQuestionCallback = callback;
  }

  setExitPlanModeCallback(callback: ExitPlanModeCallback | null): void {
    this.exitPlanModeCallback = callback;
  }

  setPermissionModeSyncCallback(callback: ((sdkMode: string) => void) | null): void {
    this.permissionModeSyncCallback = callback;
  }

  setSubagentHookProvider(_getState: () => SubagentRuntimeState): void {
    // Not implemented for CodeBuddy provider
  }

  setAutoTurnCallback(callback: ((result: AutoTurnResult) => void) | null): void {
    this._autoTurnCallback = callback;
  }

  // ---- Rewind ----

  async rewind(userMessageId: string, assistantMessageId: string): Promise<ChatRewindResult> {
    debugLog(`rewind: userMessageId=${userMessageId}, assistantMessageId=${assistantMessageId}`);

    // Close persistent query — next query will use cold-start with history rebuild
    this.closePersistentQuery('rewind');

    // Invalidate session so it's not reused incorrectly
    this.sessionManager.invalidateSession();

    // Set resume point so the conversation can be continued from here
    this.pendingResumeAt = assistantMessageId;

    // CodeBuddy SDK has no rewindFiles API — no file rollback
    return { canRewind: true, filesChanged: [], insertions: 0, deletions: 0 };
  }

  // ---- Subagent ----

  async loadSubagentToolCalls(_agentId: string): Promise<ToolCallInfo[]> {
    // CodeBuddy SDK does not expose on-disk session history for subagent expansion
    return [];
  }

  async loadSubagentFinalResult(_agentId: string): Promise<string | null> {
    // CodeBuddy SDK does not expose on-disk session history for subagent expansion
    return null;
  }

  // ---- Commands ----

  async getSupportedCommands(): Promise<SlashCommand[]> {
    // Return cached commands if available (populated eagerly on session init)
    if (this.cachedSdkCommands.length > 0) {
      return this.cachedSdkCommands;
    }

    // Lazy fetch if cache is empty
    if (this.persistentQuery) {
      try {
        const commands = await this.persistentQuery.supportedCommands();
        this.cachedSdkCommands = (commands as SDKSlashCommand[]).map((cmd) => ({
          id: `codebuddy-${cmd.name}`,
          name: cmd.name,
          description: cmd.description ?? '',
          content: '',
          argumentHint: (cmd as { argumentHint?: string }).argumentHint,
          source: 'sdk' as const,
        }));
        return this.cachedSdkCommands;
      } catch {
        return this.cachedSdkCommands;
      }
    }
    return this.cachedSdkCommands;
  }

  /** Eagerly fetch and cache SDK commands (fire-and-forget on session init). */
  private fetchAndCacheCommands(query: Query): void {
    void query.supportedCommands()
      .then((commands) => {
        // Stale query protection: don't overwrite cache if query was replaced
        if (this.persistentQuery !== query) return;
        this.cachedSdkCommands = (commands as SDKSlashCommand[]).map((cmd) => ({
          id: `codebuddy-${cmd.name}`,
          name: cmd.name,
          description: cmd.description ?? '',
          content: '',
          argumentHint: (cmd as { argumentHint?: string }).argumentHint,
          source: 'sdk' as const,
        }));

        // Sync to command catalog
        const catalog = ProviderWorkspaceRegistry.getCommandCatalog('codebuddy');
        if (catalog) {
          catalog.setRuntimeCommands(this.cachedSdkCommands);
        }
      })
      .catch(() => {
        // Non-critical: cache remains empty, will lazy-fetch on demand
      });
  }
}

// Simple session manager
class SessionManager {
  private sessionId: string | null = null;
  private sessionModel: string | null = null;
  private pendingSessionModel: string | null = null;
  private wasInterrupted = false;
  private needsHistoryRebuild = false;
  private sessionInvalidated = false;

  getSessionId(): string | null {
    return this.sessionId;
  }

  setSessionId(sessionId: string | null, model: string | null): boolean {
    const changed = this.sessionId !== sessionId;
    this.sessionId = sessionId;
    if (model) {
      this.sessionModel = model;
    }
    // Clear rebuild flag when switching sessions to prevent carrying over
    if (changed && sessionId !== null) {
      this.needsHistoryRebuild = false;
    }
    // Clear invalidation flag when explicitly setting session
    if (sessionId !== null) {
      this.sessionInvalidated = false;
    }
    return changed;
  }

  reset(): void {
    this.sessionId = null;
    this.sessionModel = null;
    this.pendingSessionModel = null;
    this.wasInterrupted = false;
    this.needsHistoryRebuild = false;
    this.sessionInvalidated = false;
  }

  consumeSessionInvalidation(): boolean {
    const invalidated = this.sessionInvalidated;
    this.sessionInvalidated = false;
    return invalidated;
  }

  invalidateSession(): void {
    this.sessionId = null;
    this.sessionModel = null;
    this.sessionInvalidated = true;
  }

  markNeedsHistoryRebuild(): void {
    this.needsHistoryRebuild = true;
  }

  markInterrupted(): void {
    this.wasInterrupted = true;
  }

  clearInterrupted(): void {
    this.wasInterrupted = false;
  }

  wasSessionInterrupted(): boolean {
    return this.wasInterrupted;
  }

  needsHistoryRebuildFlag(): boolean {
    return this.needsHistoryRebuild;
  }

  clearNeedsHistoryRebuild(): void {
    this.needsHistoryRebuild = false;
  }

  captureSession(newSessionId: string, model?: string | null): void {
    if (this.sessionId && this.sessionId !== newSessionId) {
      this.needsHistoryRebuild = true;
    }
    this.sessionId = newSessionId;
    if (model) {
      this.sessionModel = model;
    } else if (this.pendingSessionModel) {
      this.sessionModel = this.pendingSessionModel;
    }
    this.pendingSessionModel = null;
  }

  setPendingModel(model: string | null): void {
    this.pendingSessionModel = model;
  }

  clearPendingModel(): void {
    this.pendingSessionModel = null;
  }

  getPendingModel(): string | null {
    return this.pendingSessionModel;
  }
}
