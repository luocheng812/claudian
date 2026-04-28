import type { UsageInfo } from '../../../core/types';
import { createStreamingDomState } from './StreamingDomState';
import type {
  ChatMessage,
  ChatStateCallbacks,
  ChatStateData,
  PendingToolCall,
  QueuedMessage,
  TodoItem,
} from './types';

function createInitialState(): ChatStateData {
  return {
    messages: [],
    isStreaming: false,
    cancelRequested: false,
    streamGeneration: 0,
    isCreatingConversation: false,
    isSwitchingConversation: false,
    hasPendingConversationSave: false,
    currentConversationId: null,
    queuedMessage: null,
    streamingDom: createStreamingDomState(),
    currentTextContent: '',
    usage: null,
    ignoreUsageUpdates: false,
    currentTodos: null,
    needsAttention: false,
    autoScrollEnabled: true, // Default; controllers will override based on settings
    responseStartTime: null,
    pendingNewSessionPlan: null,
    planFilePath: null,
    prePlanPermissionMode: null,
    inputHistory: [],
    inputHistoryIndex: -1,
    inputHistoryDraft: '',
  };
}

export class ChatState {
  private state: ChatStateData;
  private _callbacks: ChatStateCallbacks;

  constructor(callbacks: ChatStateCallbacks = {}) {
    this.state = createInitialState();
    this._callbacks = callbacks;
  }

  get callbacks(): ChatStateCallbacks {
    return this._callbacks;
  }

  set callbacks(value: ChatStateCallbacks) {
    this._callbacks = value;
  }

  get streamingDom(): import('./StreamingDomState').StreamingDomState {
    return this.state.streamingDom;
  }

  // ============================================
  // Messages
  // ============================================

  get messages(): ChatMessage[] {
    return [...this.state.messages];
  }

  set messages(value: ChatMessage[]) {
    this.state.messages = value;
    this._callbacks.onMessagesChanged?.();
  }

  addMessage(msg: ChatMessage): void {
    this.state.messages.push(msg);
    this._callbacks.onMessagesChanged?.();
    this._callbacks.onMessageAdded?.(msg);
  }

  clearMessages(): void {
    this.state.messages = [];
    this._callbacks.onMessagesChanged?.();
  }

  truncateAt(messageId: string): number {
    const idx = this.state.messages.findIndex(m => m.id === messageId);
    if (idx === -1) return 0;
    const removed = this.state.messages.length - idx;
    this.state.messages = this.state.messages.slice(0, idx);
    this._callbacks.onMessagesChanged?.();
    return removed;
  }

  // ============================================
  // Streaming Control
  // ============================================

  get isStreaming(): boolean {
    return this.state.isStreaming;
  }

  set isStreaming(value: boolean) {
    this.state.isStreaming = value;
    this._callbacks.onStreamingStateChanged?.(value);
  }

  get cancelRequested(): boolean {
    return this.state.cancelRequested;
  }

  set cancelRequested(value: boolean) {
    this.state.cancelRequested = value;
  }

  get streamGeneration(): number {
    return this.state.streamGeneration;
  }

  bumpStreamGeneration(): number {
    this.state.streamGeneration += 1;
    return this.state.streamGeneration;
  }

  get isCreatingConversation(): boolean {
    return this.state.isCreatingConversation;
  }

  set isCreatingConversation(value: boolean) {
    this.state.isCreatingConversation = value;
  }

  get isSwitchingConversation(): boolean {
    return this.state.isSwitchingConversation;
  }

  set isSwitchingConversation(value: boolean) {
    this.state.isSwitchingConversation = value;
  }

  get hasPendingConversationSave(): boolean {
    return this.state.hasPendingConversationSave;
  }

  set hasPendingConversationSave(value: boolean) {
    this.state.hasPendingConversationSave = value;
  }

  // ============================================
  // Conversation
  // ============================================

  get currentConversationId(): string | null {
    return this.state.currentConversationId;
  }

  set currentConversationId(value: string | null) {
    this.state.currentConversationId = value;
    this._callbacks.onConversationChanged?.(value);
  }

  // ============================================
  // Queued Message
  // ============================================

  get queuedMessage(): QueuedMessage | null {
    return this.state.queuedMessage;
  }

  set queuedMessage(value: QueuedMessage | null) {
    this.state.queuedMessage = value;
  }

  // ============================================
  // Streaming DOM State (delegated to streamingDom)
  // ============================================

  get currentContentEl(): HTMLElement | null {
    return this.state.streamingDom.currentContentEl;
  }

  set currentContentEl(value: HTMLElement | null) {
    this.state.streamingDom.currentContentEl = value;
  }

  get currentTextEl(): HTMLElement | null {
    return this.state.streamingDom.currentTextEl;
  }

  set currentTextEl(value: HTMLElement | null) {
    this.state.streamingDom.currentTextEl = value;
  }

  get currentTextContent(): string {
    return this.state.currentTextContent;
  }

  set currentTextContent(value: string) {
    this.state.currentTextContent = value;
  }

  get currentThinkingState(): import('./types').ThinkingBlockState | null {
    return this.state.streamingDom.currentThinkingState;
  }

  set currentThinkingState(value: import('./types').ThinkingBlockState | null) {
    this.state.streamingDom.currentThinkingState = value;
  }

  get thinkingEl(): HTMLElement | null {
    return this.state.streamingDom.thinkingEl;
  }

  set thinkingEl(value: HTMLElement | null) {
    this.state.streamingDom.thinkingEl = value;
  }

  get queueIndicatorEl(): HTMLElement | null {
    return this.state.streamingDom.queueIndicatorEl;
  }

  set queueIndicatorEl(value: HTMLElement | null) {
    this.state.streamingDom.queueIndicatorEl = value;
  }

  get thinkingIndicatorTimeout(): ReturnType<typeof setTimeout> | null {
    return this.state.streamingDom.thinkingIndicatorTimeout;
  }

  set thinkingIndicatorTimeout(value: ReturnType<typeof setTimeout> | null) {
    this.state.streamingDom.thinkingIndicatorTimeout = value;
  }

  get flavorTimerInterval(): ReturnType<typeof setInterval> | null {
    return this.state.streamingDom.flavorTimerInterval;
  }

  set flavorTimerInterval(value: ReturnType<typeof setInterval> | null) {
    this.state.streamingDom.flavorTimerInterval = value;
  }

  // ============================================
  // Tool Tracking Maps (delegated to streamingDom)
  // ============================================

  get toolCallElements(): Map<string, HTMLElement> {
    return this.state.streamingDom.toolCallElements;
  }

  get writeEditStates(): Map<string, import('./types').WriteEditState> {
    return this.state.streamingDom.writeEditStates;
  }

  get pendingTools(): Map<string, PendingToolCall> {
    return this.state.streamingDom.pendingTools;
  }

  // ============================================
  // Usage State
  // ============================================

  get usage(): UsageInfo | null {
    return this.state.usage;
  }

  set usage(value: UsageInfo | null) {
    this.state.usage = value;
    this._callbacks.onUsageChanged?.(value);
  }

  get ignoreUsageUpdates(): boolean {
    return this.state.ignoreUsageUpdates;
  }

  set ignoreUsageUpdates(value: boolean) {
    this.state.ignoreUsageUpdates = value;
  }

  // ============================================
  // Current Todos (for persistent bottom panel)
  // ============================================

  get currentTodos(): TodoItem[] | null {
    return this.state.currentTodos ? [...this.state.currentTodos] : null;
  }

  set currentTodos(value: TodoItem[] | null) {
    // Normalize empty arrays to null for consistency
    const normalizedValue = (value && value.length > 0) ? value : null;
    this.state.currentTodos = normalizedValue;
    this._callbacks.onTodosChanged?.(normalizedValue);
  }

  // ============================================
  // Attention State (approval pending, error, etc.)
  // ============================================

  get needsAttention(): boolean {
    return this.state.needsAttention;
  }

  set needsAttention(value: boolean) {
    this.state.needsAttention = value;
    this._callbacks.onAttentionChanged?.(value);
  }

  // ============================================
  // Auto-Scroll Control
  // ============================================

  get autoScrollEnabled(): boolean {
    return this.state.autoScrollEnabled;
  }

  set autoScrollEnabled(value: boolean) {
    const changed = this.state.autoScrollEnabled !== value;
    this.state.autoScrollEnabled = value;
    if (changed) {
      this._callbacks.onAutoScrollChanged?.(value);
    }
  }

  // ============================================
  // Response Timer State
  // ============================================

  get responseStartTime(): number | null {
    return this.state.responseStartTime;
  }

  set responseStartTime(value: number | null) {
    this.state.responseStartTime = value;
  }

  get pendingNewSessionPlan(): string | null {
    return this.state.pendingNewSessionPlan;
  }

  set pendingNewSessionPlan(value: string | null) {
    this.state.pendingNewSessionPlan = value;
  }

  get planFilePath(): string | null {
    return this.state.planFilePath;
  }

  set planFilePath(value: string | null) {
    this.state.planFilePath = value;
  }

  get prePlanPermissionMode(): string | null {
    return this.state.prePlanPermissionMode;
  }

  set prePlanPermissionMode(value: string | null) {
    this.state.prePlanPermissionMode = value;
  }

  // ============================================
  // Input History Navigation
  // ============================================

  pushInputHistory(text: string): void {
    if (!text.trim()) return;
    // Avoid consecutive duplicates
    const last = this.state.inputHistory[this.state.inputHistory.length - 1];
    if (last === text) return;
    this.state.inputHistory.push(text);
    this.state.inputHistoryIndex = -1;
    this.state.inputHistoryDraft = '';
  }

  navigateHistory(direction: 'up' | 'down', currentInput: string): string | null {
    const history = this.state.inputHistory;
    if (history.length === 0) return null;

    if (direction === 'up') {
      // Save current input as draft when starting navigation
      if (this.state.inputHistoryIndex === -1) {
        this.state.inputHistoryDraft = currentInput;
      }
      const nextIndex = this.state.inputHistoryIndex + 1;
      if (nextIndex >= history.length) return null; // At oldest entry
      this.state.inputHistoryIndex = nextIndex;
      return history[history.length - 1 - nextIndex]; // Newest first
    }

    if (direction === 'down') {
      if (this.state.inputHistoryIndex <= 0) {
        // Return to draft
        this.state.inputHistoryIndex = -1;
        return this.state.inputHistoryDraft;
      }
      this.state.inputHistoryIndex -= 1;
      return history[history.length - 1 - this.state.inputHistoryIndex];
    }

    return null;
  }

  // ============================================
  // Reset Methods
  // ============================================

  clearFlavorTimerInterval(): void {
    if (this.state.streamingDom.flavorTimerInterval) {
      clearInterval(this.state.streamingDom.flavorTimerInterval);
      this.state.streamingDom.flavorTimerInterval = null;
    }
  }

  resetStreamingState(): void {
    this.state.streamingDom.currentContentEl = null;
    this.state.streamingDom.currentTextEl = null;
    this.state.currentTextContent = '';
    this.state.streamingDom.currentThinkingState = null;
    this.state.isStreaming = false;
    this.state.cancelRequested = false;
    // Clear thinking indicator timeout
    if (this.state.streamingDom.thinkingIndicatorTimeout) {
      clearTimeout(this.state.streamingDom.thinkingIndicatorTimeout);
      this.state.streamingDom.thinkingIndicatorTimeout = null;
    }
    // Clear response timer
    this.clearFlavorTimerInterval();
    this.state.responseStartTime = null;
  }

  clearMaps(): void {
    this.state.streamingDom.toolCallElements.clear();
    this.state.streamingDom.writeEditStates.clear();
    this.state.streamingDom.pendingTools.clear();
  }

  resetForNewConversation(): void {
    this.clearMessages();
    this.resetStreamingState();
    this.clearMaps();
    this.state.queuedMessage = null;
    this.usage = null;
    this.currentTodos = null;
    this.autoScrollEnabled = true;
    this.state.inputHistory = [];
    this.state.inputHistoryIndex = -1;
    this.state.inputHistoryDraft = '';
  }

  getPersistedMessages(): ChatMessage[] {
    // Return messages as-is - image data is single source of truth
    return this.state.messages;
  }
}

export { createInitialState };
