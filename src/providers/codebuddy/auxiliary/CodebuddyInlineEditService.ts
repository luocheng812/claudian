import {
  buildInlineEditPrompt,
  getInlineEditSystemPrompt,
  parseInlineEditResponse,
} from '../../../core/prompt/inlineEdit';
import type {
  InlineEditRequest,
  InlineEditResult,
} from '../../../core/providers/types';
import { READ_ONLY_TOOLS } from '../../../core/tools/toolNames';
import type ClaudianPlugin from '../../../main';
import { runColdStartQuery } from '../runtime/codebuddyColdStartQuery';

export class CodebuddyInlineEditService {
  private plugin: ClaudianPlugin;
  private abortController: AbortController | null = null;
  private sessionId: string | null = null;

  constructor(plugin: ClaudianPlugin) {
    this.plugin = plugin;
  }

  resetConversation(): void {
    this.sessionId = null;
  }

  async editText(request: InlineEditRequest): Promise<InlineEditResult> {
    this.cancel();
    this.abortController = new AbortController();

    try {
      const prompt = buildInlineEditPrompt(request);
      const result = await runColdStartQuery({
        plugin: this.plugin,
        systemPrompt: getInlineEditSystemPrompt(),
        tools: [...READ_ONLY_TOOLS],
        resumeSessionId: this.sessionId ?? undefined,
        abortController: this.abortController,
      }, prompt);

      this.sessionId = result.sessionId;
      return parseInlineEditResponse(result.text);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, error: msg };
    } finally {
      this.abortController = null;
    }
  }

  async continueConversation(message: string, _contextFiles?: string[]): Promise<InlineEditResult> {
    if (!this.sessionId) {
      return { success: false, error: 'No active conversation to continue' };
    }

    this.abortController = new AbortController();

    try {
      const result = await runColdStartQuery({
        plugin: this.plugin,
        systemPrompt: getInlineEditSystemPrompt(),
        tools: [...READ_ONLY_TOOLS],
        resumeSessionId: this.sessionId,
        abortController: this.abortController,
      }, message);

      return parseInlineEditResponse(result.text);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      return { success: false, error: msg };
    } finally {
      this.abortController = null;
    }
  }

  cancel(): void {
    this.abortController?.abort();
    this.abortController = null;
  }
}
