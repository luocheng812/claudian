import type { Plugin } from 'obsidian';

import { CLAUDIAN_STORAGE_PATH } from '../../../core/bootstrap/StoragePaths';
import { VaultFileAdapter } from '../../../core/storage/VaultFileAdapter';
import { McpStorage } from './McpStorage';
import { SlashCommandStorage } from './SlashCommandStorage';

export const CODEBUDDY_PATH = '.codebuddy';

export class StorageService {
  readonly mcp: McpStorage;
  readonly commands: SlashCommandStorage;

  private adapter: VaultFileAdapter;

  constructor(_plugin: Plugin, adapter?: VaultFileAdapter) {
    this.adapter = adapter ?? new VaultFileAdapter(_plugin.app);
    this.mcp = new McpStorage(this.adapter);
    this.commands = new SlashCommandStorage(this.adapter);
  }

  async ensureDirectories(): Promise<void> {
    await this.adapter.ensureFolder(CODEBUDDY_PATH);
    await this.adapter.ensureFolder(CLAUDIAN_STORAGE_PATH);
    await this.adapter.ensureFolder(`${CODEBUDDY_PATH}/commands`);
  }

  getAdapter(): VaultFileAdapter {
    return this.adapter;
  }
}
