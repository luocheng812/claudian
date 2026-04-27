import type { InstructionRefineService, RefineProgressCallback } from '../../../core/providers/types';
import type { InstructionRefineResult } from '../../../core/types';
import type ClaudianPlugin from '../../../main';

export class CodebuddyInstructionRefineService implements InstructionRefineService {
  private plugin: ClaudianPlugin;
  private abortController: AbortController | null = null;

  constructor(plugin: ClaudianPlugin) {
    this.plugin = plugin;
  }

  resetConversation(): void {
    // Reset any conversation state
  }

  async refineInstruction(
    rawInstruction: string,
    _existingInstructions: string,
    onProgress?: RefineProgressCallback,
  ): Promise<InstructionRefineResult> {
    this.cancel();
    this.abortController = new AbortController();

    try {
      onProgress?.({
        success: true,
        refinedInstruction: rawInstruction,
      });

      return {
        success: true,
        refinedInstruction: rawInstruction,
      };
    } catch (error) {
      return {
        success: false,
        error: String(error),
      };
    }
  }

  async continueConversation(
    message: string,
    onProgress?: RefineProgressCallback,
  ): Promise<InstructionRefineResult> {
    onProgress?.({
      success: true,
      refinedInstruction: message,
    });

    return {
      success: true,
      refinedInstruction: message,
    };
  }

  cancel(): void {
    this.abortController?.abort();
    this.abortController = null;
  }
}
