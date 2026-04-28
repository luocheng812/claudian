import { TFile } from 'obsidian';

import { getVaultPath, normalizePathForVault } from '../../../../utils/path';
import type ClaudianPlugin from '../../../../main';

export interface VaultNotifierDeps {
  plugin: ClaudianPlugin;
}

export class VaultNotifier {
  private deps: VaultNotifierDeps;

  constructor(deps: VaultNotifierDeps) {
    this.deps = deps;
  }

  /**
   * Nudges Obsidian's vault after a Write/Edit/NotebookEdit so the file tree
   * refreshes. Direct `fs` writes bypass the Vault API, and macOS + iCloud
   * FSWatcher often misses the event.
   */
  notifyVaultFileChange(input: Record<string, unknown>): void {
    const rawPath = (input.file_path ?? input.notebook_path) as string | undefined;
    const vaultPath = getVaultPath(this.deps.plugin.app);
    const relativePath = normalizePathForVault(rawPath, vaultPath);
    if (!relativePath || relativePath.startsWith('/')) return;

    setTimeout(() => {
      const { vault } = this.deps.plugin.app;
      const file = vault.getAbstractFileByPath(relativePath);
      if (file instanceof TFile) {
        vault.trigger('modify', file);
      } else {
        const parentDir = relativePath.includes('/')
          ? relativePath.substring(0, relativePath.lastIndexOf('/'))
          : '';
        vault.adapter.list(parentDir).catch(() => { /* ignore */ });
      }
    }, 200);
  }

  /** Refreshes vault for each file path in an apply_patch changes array or patch text. */
  notifyApplyPatchFileChanges(input: Record<string, unknown>): void {
    const notified = new Set<string>();

    const changes = input.changes;
    if (Array.isArray(changes)) {
      for (const change of changes) {
        if (change && typeof change === 'object' && typeof change.path === 'string') {
          notified.add(change.path);
          this.notifyVaultFileChange({ file_path: change.path });
        }
      }
    }

    const patchText = typeof input.patch === 'string' ? input.patch : '';
    if (patchText) {
      for (const match of patchText.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)) {
        const filePath = match[1]?.trim();
        if (filePath && !notified.has(filePath)) {
          this.notifyVaultFileChange({ file_path: filePath });
        }
      }
    }
  }
}
