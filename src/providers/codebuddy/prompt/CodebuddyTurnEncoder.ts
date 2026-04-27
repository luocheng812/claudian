import type { McpServerManager } from '../../../core/mcp/McpServerManager';
import type { ChatTurnRequest, PreparedChatTurn } from '../../../core/runtime/types';

function isCompactCommand(text: string): boolean {
  return /^\/compact(\s|$)/i.test(text);
}

export function encodeCodebuddyTurn(
  request: ChatTurnRequest,
  mcpManager: Pick<McpServerManager, 'extractMentions' | 'transformMentions'>,
): PreparedChatTurn {
  const isCompact = isCompactCommand(request.text);

  let persistedContent = request.text;
  if (!isCompact) {
    const contextSections: string[] = [];

    if (request.currentNotePath) {
      contextSections.push(`<current_note>\n${request.currentNotePath}\n</current_note>`);
    }

    if (request.editorSelection) {
      const sel = request.editorSelection;
      if (sel.selectedText) {
        const lineAttr = sel.startLine && sel.lineCount
          ? ` lines="${sel.startLine}-${sel.startLine + sel.lineCount - 1}"`
          : '';
        contextSections.push(`<editor_selection path="${sel.notePath ?? request.currentNotePath ?? 'current note'}"${lineAttr}>\n${sel.selectedText}\n</editor_selection>`);
      } else if (sel.cursorContext) {
        const ctx = sel.cursorContext;
        let content: string;
        if (ctx.isInbetween) {
          const parts = [];
          if (ctx.beforeCursor) parts.push(ctx.beforeCursor);
          parts.push('| #inbetween');
          if (ctx.afterCursor) parts.push(ctx.afterCursor);
          content = parts.join('\n');
        } else {
          content = `${ctx.beforeCursor}|${ctx.afterCursor} #inline`;
        }
        contextSections.push(`<editor_cursor path="${sel.notePath ?? request.currentNotePath ?? 'current note'}">\n${content}\n</editor_cursor>`);
      }
    }

    if (request.browserSelection) {
      const sel = request.browserSelection;
      contextSections.push(`<browser_selection source="browser:${sel.url ?? 'active tab'}" title="${sel.title ?? ''}" url="${sel.url ?? ''}">\n${sel.selectedText ?? ''}\n</browser_selection>`);
    }

    if (request.canvasSelection) {
      const sel = request.canvasSelection;
      contextSections.push(`<canvas_selection path="${request.currentNotePath ?? 'current note'}">\n${sel.nodeIds?.join(', ') ?? ''}\n</canvas_selection>`);
    }

    const contextBlock = contextSections.join('\n\n');
    if (contextBlock) {
      persistedContent = `${persistedContent}\n\n${contextBlock}`;
    }
  }

  const mcpMentions = mcpManager.extractMentions(persistedContent);

  return {
    request,
    persistedContent,
    prompt: mcpManager.transformMentions(persistedContent),
    isCompact,
    mcpMentions,
  };
}
