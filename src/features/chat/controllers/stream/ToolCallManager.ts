import { parseTodoInput } from '../../../../core/tools/todo';
import {
  isWriteEditTool,
  TOOL_TODO_WRITE,
  TOOL_WRITE,
} from '../../../../core/tools/toolNames';
import type { ChatMessage, ToolCallInfo } from '../../../../core/types';
import type { ChatState } from '../../state/ChatState';
import {
  getToolName,
  getToolSummary,
  renderToolCall,
  updateToolCallResult,
} from '../../rendering/ToolCallRenderer';
import {
  createWriteEditBlock,
} from '../../rendering/WriteEditRenderer';

export interface ToolCallManagerDeps {
  state: ChatState;
  showThinkingIndicator: () => void;
}

export class ToolCallManager {
  private deps: ToolCallManagerDeps;

  constructor(deps: ToolCallManagerDeps) {
    this.deps = deps;
  }

  handleRegularToolUse(
    chunk: { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> },
    msg: ChatMessage,
    onCapturePlanFilePath: (input: Record<string, unknown>) => void,
  ): void {
    const { state } = this.deps;

    const existingToolCall = msg.toolCalls?.find(tc => tc.id === chunk.id);
    if (existingToolCall) {
      const newInput = chunk.input || {};
      if (Object.keys(newInput).length > 0) {
        existingToolCall.input = { ...existingToolCall.input, ...newInput };

        if (existingToolCall.name === TOOL_TODO_WRITE) {
          const todos = parseTodoInput(existingToolCall.input);
          if (todos) {
            state.currentTodos = todos;
          }
        }

        if (existingToolCall.name === TOOL_WRITE) {
          onCapturePlanFilePath(existingToolCall.input);
        }

        const toolEl = state.toolCallElements.get(chunk.id);
        if (toolEl) {
          const nameEl = toolEl.querySelector('.claudian-tool-name') as HTMLElement | null
            ?? toolEl.querySelector('.claudian-write-edit-name') as HTMLElement | null;
          if (nameEl) {
            nameEl.setText(getToolName(existingToolCall.name, existingToolCall.input));
          }
          const summaryEl = toolEl.querySelector('.claudian-tool-summary') as HTMLElement | null
            ?? toolEl.querySelector('.claudian-write-edit-summary') as HTMLElement | null;
          if (summaryEl) {
            summaryEl.setText(getToolSummary(existingToolCall.name, existingToolCall.input));
          }
        }
      }
      return;
    }

    const toolCall: ToolCallInfo = {
      id: chunk.id,
      name: chunk.name,
      input: chunk.input,
      status: 'running',
      isExpanded: false,
    };
    msg.toolCalls = msg.toolCalls || [];
    msg.toolCalls.push(toolCall);

    msg.contentBlocks = msg.contentBlocks || [];
    msg.contentBlocks.push({ type: 'tool_use', toolId: chunk.id });

    if (chunk.name === TOOL_TODO_WRITE) {
      const todos = parseTodoInput(chunk.input);
      if (todos) {
        state.currentTodos = todos;
      }
    }

    if (chunk.name === TOOL_WRITE) {
      onCapturePlanFilePath(chunk.input);
    }

    if (state.currentContentEl) {
      state.pendingTools.set(chunk.id, {
        toolCall,
        parentEl: state.currentContentEl,
      });
      this.deps.showThinkingIndicator();
    }
  }

  flushPendingTools(): void {
    const { state } = this.deps;

    if (state.pendingTools.size === 0) {
      return;
    }

    for (const toolId of state.pendingTools.keys()) {
      this.renderPendingTool(toolId);
    }

    state.pendingTools.clear();
  }

  renderPendingTool(toolId: string): void {
    const { state } = this.deps;
    const pending = state.pendingTools.get(toolId);
    if (!pending) return;

    const { toolCall, parentEl } = pending;
    if (!parentEl) return;
    if (isWriteEditTool(toolCall.name)) {
      const writeEditState = createWriteEditBlock(parentEl, toolCall);
      state.writeEditStates.set(toolId, writeEditState);
      state.toolCallElements.set(toolId, writeEditState.wrapperEl);
    } else {
      renderToolCall(parentEl, toolCall, state.toolCallElements);
    }
    state.pendingTools.delete(toolId);
  }

  handleToolOutput(
    chunk: { type: 'tool_output'; id: string; content: string },
    msg: ChatMessage,
  ): void {
    const { state } = this.deps;

    if (state.pendingTools.has(chunk.id)) {
      this.renderPendingTool(chunk.id);
    }

    const existingToolCall = msg.toolCalls?.find(tc => tc.id === chunk.id);
    if (!existingToolCall) {
      return;
    }

    existingToolCall.result = (existingToolCall.result ?? '') + chunk.content;
    updateToolCallResult(chunk.id, existingToolCall, state.toolCallElements);
    this.deps.showThinkingIndicator();
  }
}
