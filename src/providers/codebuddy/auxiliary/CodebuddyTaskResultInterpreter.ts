import type { ProviderTaskResultInterpreter, ProviderTaskTerminalStatus } from '../../../core/providers/types';

export class CodebuddyTaskResultInterpreter implements ProviderTaskResultInterpreter {
  hasAsyncLaunchMarker(toolUseResult: unknown): boolean {
    if (typeof toolUseResult !== 'string') return false;
    return toolUseResult.includes('Task started in background');
  }

  extractAgentId(toolUseResult: unknown): string | null {
    if (typeof toolUseResult !== 'string') return null;
    const match = toolUseResult.match(/agentId[:\s]+([a-zA-Z0-9_-]+)/);
    return match?.[1] ?? null;
  }

  extractStructuredResult(toolUseResult: unknown): string | null {
    if (typeof toolUseResult !== 'string') return null;
    const match = toolUseResult.match(/<result>([\s\S]*?)<\/result>/);
    return match?.[1]?.trim() ?? null;
  }

  resolveTerminalStatus(
    toolUseResult: unknown,
    fallbackStatus: ProviderTaskTerminalStatus,
  ): ProviderTaskTerminalStatus {
    if (typeof toolUseResult !== 'string') return fallbackStatus;
    if (toolUseResult.includes('error') || toolUseResult.includes('failed')) {
      return 'error';
    }
    return 'completed';
  }

  extractTagValue(payload: string, tagName: string): string | null {
    const regex = new RegExp(`<${tagName}>([\\s\\S]*?)</${tagName}>`);
    const match = payload.match(regex);
    return match?.[1]?.trim() ?? null;
  }
}
