import { Notice } from 'obsidian';

import { ProviderRegistry } from '../../../core/providers/ProviderRegistry';
import type { ProviderCapabilities, ProviderId } from '../../../core/providers/types';
import type { ChatMessage, Conversation } from '../../../core/types';
import { t } from '../../../i18n/i18n';
import type ClaudianPlugin from '../../../main';
import { findRewindContext } from '../rewind';
import { getTabProviderId } from './providerResolution';
import { autoResizeTextarea } from './tabDOM';
import type { TabData, TabProviderContext } from './types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getTabCapabilities(
	tab: TabProviderContext,
	plugin: ClaudianPlugin,
	conversation?: Conversation | null,
): ProviderCapabilities {
	const providerId = getTabProviderId(tab, plugin, conversation);
	if (tab.service?.providerId === providerId) {
		return tab.service.getCapabilities();
	}
	return ProviderRegistry.getCapabilities(providerId);
}

function deepCloneMessages(messages: ChatMessage[]): ChatMessage[] {
	const sc = (globalThis as unknown as { structuredClone?: <T>(value: T) => T }).structuredClone;
	if (typeof sc === 'function') {
		return sc(messages);
	}
	return JSON.parse(JSON.stringify(messages)) as ChatMessage[];
}

function countUserMessagesForForkTitle(messages: ChatMessage[]): number {
	// Keep fork numbering stable by excluding non-semantic user messages.
	return messages.filter(m => m.role === 'user' && !m.isInterrupt && !m.isRebuiltContext).length;
}

// ---------------------------------------------------------------------------
// Fork types & helpers
// ---------------------------------------------------------------------------

export interface ForkContext {
	messages: ChatMessage[];
	providerId?: ProviderId;
	sourceSessionId: string;
	sourceProviderState?: Record<string, unknown>;
	resumeAt: string;
	sourceTitle?: string;
	/** 1-based index used for fork title suffix (counts only non-interrupt user messages). */
	forkAtUserMessage?: number;
	currentNote?: string;
}

interface ForkSource {
	providerId?: ProviderId;
	sourceSessionId: string;
	sourceProviderState?: Record<string, unknown>;
	sourceTitle?: string;
	currentNote?: string;
}

/**
 * Resolves session ID and conversation metadata needed for forking.
 * Prefers the live service session ID; falls back to persisted conversation metadata.
 * Shows a notice and returns null when no session can be resolved.
 */
function resolveForkSource(tab: TabData, plugin: ClaudianPlugin): ForkSource | null {
	const conversation = tab.conversationId
		? plugin.getConversationSync(tab.conversationId)
		: null;

	// Delegate session ID resolution to the runtime when available;
	// fall back to persisted conversation metadata when no runtime is active.
	const sourceSessionId = tab.service
		? tab.service.resolveSessionIdForFork(conversation ?? null)
		: ProviderRegistry
			.getConversationHistoryService(conversation?.providerId ?? tab.providerId)
			.resolveSessionIdForConversation(conversation);

	if (!sourceSessionId) {
		new Notice(t('chat.fork.failed', { error: t('chat.fork.errorNoSession') }));
		return null;
	}

	return {
		providerId: getTabProviderId(tab, plugin, conversation),
		sourceSessionId,
		sourceProviderState: conversation?.providerState,
		sourceTitle: conversation?.title,
		currentNote: conversation?.currentNote,
	};
}

// ---------------------------------------------------------------------------
// Fork handlers
// ---------------------------------------------------------------------------

export async function handleForkRequest(
	tab: TabData,
	plugin: ClaudianPlugin,
	userMessageId: string,
	forkRequestCallback: (forkContext: ForkContext) => Promise<void>,
): Promise<void> {
	const { state } = tab;

	if (!getTabCapabilities(tab, plugin).supportsFork) {
		new Notice('Fork is not supported by this provider.');
		return;
	}

	if (state.isStreaming) {
		new Notice(t('chat.fork.unavailableStreaming'));
		return;
	}

	const msgs = state.messages;
	const userIdx = msgs.findIndex(m => m.id === userMessageId);
	if (userIdx === -1) {
		new Notice(t('chat.fork.failed', { error: t('chat.fork.errorMessageNotFound') }));
		return;
	}

	if (!msgs[userIdx].userMessageId) {
		new Notice(t('chat.fork.unavailableNoUuid'));
		return;
	}

	const rewindCtx = findRewindContext(msgs, userIdx);
	if (!rewindCtx.hasResponse || !rewindCtx.prevAssistantUuid) {
		new Notice(t('chat.fork.unavailableNoResponse'));
		return;
	}

	const source = resolveForkSource(tab, plugin);
	if (!source) return;

	await forkRequestCallback({
		messages: deepCloneMessages(msgs.slice(0, userIdx)),
		providerId: source.providerId,
		sourceSessionId: source.sourceSessionId,
		sourceProviderState: source.sourceProviderState,
		resumeAt: rewindCtx.prevAssistantUuid,
		sourceTitle: source.sourceTitle,
		forkAtUserMessage: countUserMessagesForForkTitle(msgs.slice(0, userIdx + 1)),
		currentNote: source.currentNote,
	});
}

export async function handleForkAll(
	tab: TabData,
	plugin: ClaudianPlugin,
	forkRequestCallback: (forkContext: ForkContext) => Promise<void>,
): Promise<void> {
	const { state } = tab;

	if (!getTabCapabilities(tab, plugin).supportsFork) {
		new Notice('Fork is not supported by this provider.');
		return;
	}

	if (state.isStreaming) {
		new Notice(t('chat.fork.unavailableStreaming'));
		return;
	}

	const msgs = state.messages;
	if (msgs.length === 0) {
		new Notice(t('chat.fork.commandNoMessages'));
		return;
	}

	let lastAssistantUuid: string | undefined;
	for (let i = msgs.length - 1; i >= 0; i--) {
		if (msgs[i].role === 'assistant' && msgs[i].assistantMessageId) {
			lastAssistantUuid = msgs[i].assistantMessageId;
			break;
		}
	}

	if (!lastAssistantUuid) {
		new Notice(t('chat.fork.commandNoAssistantUuid'));
		return;
	}

	const source = resolveForkSource(tab, plugin);
	if (!source) return;

	await forkRequestCallback({
		messages: deepCloneMessages(msgs),
		providerId: source.providerId,
		sourceSessionId: source.sourceSessionId,
		sourceProviderState: source.sourceProviderState,
		resumeAt: lastAssistantUuid,
		sourceTitle: source.sourceTitle,
		forkAtUserMessage: countUserMessagesForForkTitle(msgs) + 1,
		currentNote: source.currentNote,
	});
}

// ---------------------------------------------------------------------------
// Edit & Regenerate handlers
// ---------------------------------------------------------------------------

export async function handleEditMessage(
	tab: TabData,
	plugin: ClaudianPlugin,
	userMessageId: string,
): Promise<void> {
	const { state, dom } = tab;

	if (state.isStreaming) {
		new Notice('Cannot edit while streaming.');
		return;
	}

	const msgs = state.messages;
	const userIdx = msgs.findIndex(m => m.id === userMessageId);
	if (userIdx === -1) return;

	const msg = msgs[userIdx];
	if (msg.role !== 'user') return;

	const content = msg.displayContent ?? msg.content;
	if (!content.trim()) return;

	// Truncate at this message (removes it and everything after)
	state.truncateAt(userMessageId);

	// Re-render messages
	const greeting = tab.controllers.conversationController?.getGreeting() ?? 'Hello';
	const welcomeEl = tab.renderer!.renderMessages(state.messages, () => greeting);
	dom.welcomeEl = welcomeEl;

	// Fill input with the edited content (user can modify before sending)
	dom.inputEl.value = content;
	dom.inputEl.focus();
	autoResizeTextarea(dom.inputEl);
}

export async function handleRegenerate(
	tab: TabData,
	plugin: ClaudianPlugin,
	assistantMessageId: string,
): Promise<void> {
	const { state, dom } = tab;

	if (state.isStreaming) {
		new Notice('Cannot regenerate while streaming.');
		return;
	}

	const msgs = state.messages;
	const assistantIdx = msgs.findIndex(m => m.id === assistantMessageId);
	if (assistantIdx === -1) return;

	const assistantMsg = msgs[assistantIdx];
	if (assistantMsg.role !== 'assistant') return;

	// Find the preceding user message
	const userIdx = assistantIdx - 1;
	if (userIdx < 0 || msgs[userIdx].role !== 'user') {
		new Notice('No user message found before this assistant response.');
		return;
	}

	const userMsg = msgs[userIdx];
	const content = userMsg.displayContent ?? userMsg.content;
	if (!content.trim()) return;

	// Truncate at the user message (removes it and the assistant response)
	state.truncateAt(userMsg.id);

	// Re-render messages
	const greeting = tab.controllers.conversationController?.getGreeting() ?? 'Hello';
	const welcomeEl = tab.renderer!.renderMessages(state.messages, () => greeting);
	dom.welcomeEl = welcomeEl;

	// Fill input and auto-send the same message
	dom.inputEl.value = content;
	autoResizeTextarea(dom.inputEl);
	await tab.controllers.inputController?.sendMessage();
}
