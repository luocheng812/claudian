import type { TabDOMElements } from './types';
import { TEXTAREA_MAX_HEIGHT_PERCENT, TEXTAREA_MIN_MAX_HEIGHT } from './types';

export function autoResizeTextarea(textarea: HTMLTextAreaElement): void {
	// Clear inline min-height to let flexbox compute natural allocation
	textarea.style.minHeight = '';

	// Calculate max height: 55% of view height, minimum 150px
	const viewHeight = textarea.closest('.claudian-container')?.clientHeight ?? window.innerHeight;
	const maxHeight = Math.max(TEXTAREA_MIN_MAX_HEIGHT, viewHeight * TEXTAREA_MAX_HEIGHT_PERCENT);

	// Get flex-allocated height (what flexbox gives the textarea)
	const flexAllocatedHeight = textarea.offsetHeight;

	// Get content height (what the content actually needs), capped at max
	const contentHeight = Math.min(textarea.scrollHeight, maxHeight);

	// Only set min-height if content exceeds flex allocation
	// This forces the wrapper to grow while letting it shrink when content reduces
	if (contentHeight > flexAllocatedHeight) {
		textarea.style.minHeight = `${contentHeight}px`;
	}

	// Always set max-height to enforce the cap
	textarea.style.maxHeight = `${maxHeight}px`;
}

/**
 * Builds the DOM structure for a tab.
 */
export function buildTabDOM(contentEl: HTMLElement): TabDOMElements {
	const messagesWrapperEl = contentEl.createDiv({ cls: 'claudian-messages-wrapper' });
	const messagesEl = messagesWrapperEl.createDiv({ cls: 'claudian-messages' });
	const welcomeEl = messagesEl.createDiv({ cls: 'claudian-welcome' });
	const statusPanelContainerEl = contentEl.createDiv({ cls: 'claudian-status-panel-container' });
	const inputContainerEl = contentEl.createDiv({ cls: 'claudian-input-container' });
	const queueIndicatorEl = inputContainerEl.createDiv({ cls: 'claudian-input-queue-row' });
	const navRowEl = inputContainerEl.createDiv({ cls: 'claudian-input-nav-row' });
	const inputWrapper = inputContainerEl.createDiv({ cls: 'claudian-input-wrapper' });
	const contextRowEl = inputWrapper.createDiv({ cls: 'claudian-context-row' });
	const inputEl = inputWrapper.createEl('textarea', {
		cls: 'claudian-input',
		attr: {
			placeholder: 'How can I help you today?',
			rows: '3',
			dir: 'auto',
		},
	});

	return {
		contentEl,
		messagesEl,
		welcomeEl,
		statusPanelContainerEl,
		inputContainerEl,
		queueIndicatorEl,
		inputWrapper,
		inputEl,
		navRowEl,
		contextRowEl,
		selectionIndicatorEl: null,
		browserIndicatorEl: null,
		canvasIndicatorEl: null,
		eventCleanups: [],
	};
}
