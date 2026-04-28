// Must run before any SDK imports to patch Electron/Node.js realm incompatibility
import { patchSetMaxListenersForElectron } from './utils/electronCompat';
patchSetMaxListenersForElectron();

import './providers';

import { Plugin } from 'obsidian';

import { DEFAULT_CLAUDIAN_SETTINGS } from './app/settings/defaultSettings';
import { SharedStorageService } from './app/storage/SharedStorageService';
import type { SharedAppStorage } from './core/bootstrap/storage';
import { ClaudianPluginAPIImpl, type ClaudianPluginAPI } from './core/api/ClaudianPluginAPI';
import { ProviderRegistry } from './core/providers/ProviderRegistry';
import { ProviderSettingsCoordinator } from './core/providers/ProviderSettingsCoordinator';
import { ProviderWorkspaceRegistry } from './core/providers/ProviderWorkspaceRegistry';
import type { ProviderId } from './core/providers/types';
import type { AppTabManagerState } from './core/providers/types';
import { DEFAULT_CHAT_PROVIDER_ID } from './core/providers/types';
import type {
  ClaudianSettings,
  Conversation,
  ConversationMeta,
} from './core/types';
import {
  VIEW_TYPE_CLAUDIAN,
} from './core/types';
import type { EnvironmentScope } from './core/types/settings';
import { toSettingsBag } from './core/providers/settings/SettingsBag';
import { ClaudianView } from './features/chat/ClaudianView';
import { ClaudianSettingTab } from './features/settings/ClaudianSettings';
import { setLocale } from './i18n/i18n';
import type { Locale } from './i18n/types';
import { CommandRegistry } from './app/plugin/CommandRegistry';
import { ConversationManager } from './app/plugin/ConversationManager';
import { EnvironmentManager } from './app/plugin/EnvironmentManager';
import { ViewManager } from './app/plugin/ViewManager';

export default class ClaudianPlugin extends Plugin {
  settings!: ClaudianSettings;
  storage!: SharedAppStorage;
  conversationManager!: ConversationManager;
  viewManager!: ViewManager;
  environmentManager!: EnvironmentManager;
  commandRegistry!: CommandRegistry;
  private _api: ClaudianPluginAPIImpl | null = null;

  get conversations() { return this.conversationManager?.getConversations() ?? []; }
  set conversations(value: Conversation[]) { this.conversationManager?.setConversations(value); }
  get lastKnownTabManagerState() { return this.viewManager?.getLastKnownTabManagerState() ?? null; }
  set lastKnownTabManagerState(state: AppTabManagerState | null) { this.viewManager?.setLastKnownTabManagerState(state); }

  /** @experimental Plugin API for external integrations. */
  get api(): ClaudianPluginAPI {
    if (!this._api) {
      this._api = new ClaudianPluginAPIImpl(this);
    }
    return this._api;
  }

  async onload() {
    this.conversationManager = new ConversationManager(this);
    this.viewManager = new ViewManager(this);
    this.environmentManager = new EnvironmentManager(this);
    this.commandRegistry = new CommandRegistry(this);

    await this.loadSettings();
    await ProviderWorkspaceRegistry.initializeAll(this);

    this.registerView(
      VIEW_TYPE_CLAUDIAN,
      (leaf) => new ClaudianView(leaf, this)
    );

    this.addRibbonIcon('bot', 'Open Claudian', () => {
      this.activateView();
    });

    this.commandRegistry.registerAll();

    this.addSettingTab(new ClaudianSettingTab(this.app, this));
  }

  async onunload() {
    // Ensures state is saved even if Obsidian quits without calling onClose()
    for (const view of this.getAllViews()) {
      const tabManager = view.getTabManager();
      if (tabManager) {
        const state = tabManager.getPersistedState();
        await this.persistTabManagerState(state);
      }
    }
  }

  async loadSettings() {
    // Ensure sub-managers are initialized (tests may call loadSettings directly)
    if (!this.conversationManager) this.conversationManager = new ConversationManager(this);
    if (!this.viewManager) this.viewManager = new ViewManager(this);
    if (!this.environmentManager) this.environmentManager = new EnvironmentManager(this);

    this.storage = new SharedStorageService(this);
    const { claudian } = await this.storage.initialize();
    this.lastKnownTabManagerState = await this.storage.getTabManagerState();

    this.settings = {
      ...DEFAULT_CLAUDIAN_SETTINGS,
      ...claudian,
    } as ClaudianSettings;

    // Plan mode is ephemeral — normalize back to normal on load so the app
    // doesn't start stuck in plan mode after a restart (prePlanPermissionMode is lost)
    if (this.settings.permissionMode === 'plan') {
      this.settings.permissionMode = 'normal';
    }

    const didNormalizeProviderSelection = ProviderSettingsCoordinator.normalizeProviderSelection(
      toSettingsBag(this.settings),
    );
    const didNormalizeModelVariants = this.normalizeModelVariantSettings();

    const allMetadata = await this.storage.sessions.listMetadata();
    this.conversations = allMetadata.map(meta => {
      const resumeSessionId = meta.sessionId !== undefined ? meta.sessionId : meta.id;

      return {
        id: meta.id,
        providerId: meta.providerId ?? DEFAULT_CHAT_PROVIDER_ID,
        title: meta.title,
        createdAt: meta.createdAt,
        updatedAt: meta.updatedAt,
        lastResponseAt: meta.lastResponseAt,
        sessionId: resumeSessionId,
        providerState: meta.providerState,
        messages: [],
        currentNote: meta.currentNote,
        externalContextPaths: meta.externalContextPaths,
        enabledMcpServers: meta.enabledMcpServers,
        usage: meta.usage,
        titleGenerationStatus: meta.titleGenerationStatus,
        resumeAtMessageId: meta.resumeAtMessageId,
      };
    }).sort(
      (a, b) => (b.lastResponseAt ?? b.updatedAt) - (a.lastResponseAt ?? a.updatedAt)
    );
    setLocale(this.settings.locale as Locale);

    const backfilledConversations = this.backfillConversationResponseTimestamps();

    const { changed, invalidatedConversations } = this.reconcileModelWithEnvironment();

    ProviderSettingsCoordinator.projectActiveProviderState(
      toSettingsBag(this.settings),
    );

    if (changed || didNormalizeModelVariants || didNormalizeProviderSelection) {
      await this.saveSettings();
    }

    const conversationsToSave = new Set([...backfilledConversations, ...invalidatedConversations]);
    for (const conv of conversationsToSave) {
      await this.storage.sessions.saveMetadata(
        this.storage.sessions.toSessionMetadata(conv)
      );
    }
  }

  private backfillConversationResponseTimestamps(): Conversation[] {
    return this.conversationManager.backfillConversationResponseTimestamps();
  }

  normalizeModelVariantSettings(): boolean {
    return ProviderSettingsCoordinator.normalizeAllModelVariants(
      toSettingsBag(this.settings),
    );
  }

  async saveSettings() {
    ProviderSettingsCoordinator.normalizeProviderSelection(
      toSettingsBag(this.settings),
    );
    ProviderSettingsCoordinator.persistProjectedProviderState(
      toSettingsBag(this.settings),
    );

    await this.storage.saveClaudianSettings(this.settings);
  }

  /** Updates and persists environment variables, restarting processes to apply changes. */
  applyEnvironmentVariables(scope: EnvironmentScope, envText: string): Promise<void> {
    return this.environmentManager.applyEnvironmentVariables(scope, envText);
  }

  applyEnvironmentVariablesBatch(
    updates: Array<{ scope: EnvironmentScope; envText: string }>,
  ): Promise<void> {
    return this.environmentManager.applyEnvironmentVariablesBatch(updates);
  }

  /** Returns the runtime environment variables (fixed at plugin load). */
  getActiveEnvironmentVariables(
    providerId: ProviderId = ProviderRegistry.resolveSettingsProviderId(
      toSettingsBag(this.settings),
    ),
  ): string {
    return this.environmentManager.getActiveEnvironmentVariables(providerId);
  }

  getEnvironmentVariablesForScope(scope: EnvironmentScope): string {
    return this.environmentManager.getEnvironmentVariablesForScope(scope);
  }

  getResolvedProviderCliPath(providerId: ProviderId): string | null {
    return this.environmentManager.getResolvedProviderCliPath(providerId);
  }

  reconcileModelWithEnvironment(providerIds: ProviderId[] = ProviderRegistry.getRegisteredProviderIds()): {
    changed: boolean;
    invalidatedConversations: Conversation[];
  } {
    return ProviderSettingsCoordinator.reconcileProviders(
      toSettingsBag(this.settings),
      this.conversations,
      providerIds,
    );
  }

  createConversation(options?: {
    providerId?: ProviderId;
    sessionId?: string;
  }): Promise<Conversation> {
    return this.conversationManager.createConversation(options);
  }

  switchConversation(id: string): Promise<Conversation | null> {
    return this.conversationManager.switchConversation(id);
  }

  deleteConversation(id: string): Promise<void> {
    return this.conversationManager.deleteConversation(id);
  }

  renameConversation(id: string, title: string): Promise<void> {
    return this.conversationManager.renameConversation(id, title);
  }

  updateConversation(id: string, updates: Partial<Conversation>): Promise<void> {
    return this.conversationManager.updateConversation(id, updates);
  }

  getConversationById(id: string): Promise<Conversation | null> {
    return this.conversationManager.getConversationById(id);
  }

  getConversationSync(id: string): Conversation | null {
    return this.conversationManager.getConversationSync(id);
  }

  findEmptyConversation(): Conversation | null {
    return this.conversationManager.findEmptyConversation();
  }

  exportConversationToMarkdown(conversationId: string): Promise<string | null> {
    return this.conversationManager.exportConversationToMarkdown(conversationId);
  }

  getConversationList(): ConversationMeta[] {
    return this.conversationManager.getConversationList();
  }

  persistTabManagerState(state: AppTabManagerState): Promise<void> {
    return this.viewManager.persistTabManagerState(state);
  }

  activateView() {
    return this.viewManager.activateView();
  }

  canCreateNewTab(): boolean {
    return this.viewManager.canCreateNewTab();
  }

  private ensureViewOpen(): Promise<ClaudianView | null> {
    return this.viewManager.ensureViewOpen();
  }

  openNewTab(): Promise<void> {
    return this.viewManager.openNewTab();
  }

  getView(): ClaudianView | null {
    return this.viewManager.getView();
  }

  getAllViews(): ClaudianView[] {
    return this.viewManager.getAllViews();
  }

  findConversationAcrossViews(conversationId: string): { view: ClaudianView; tabId: string } | null {
    return this.viewManager.findConversationAcrossViews(conversationId);
  }

  private getLastKnownOpenTabCount(): number {
    return this.viewManager.getLastKnownOpenTabCount();
  }

  private getMaxTabsLimit(): number {
    return this.viewManager.getMaxTabsLimit();
  }

}
