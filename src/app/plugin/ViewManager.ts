import { VIEW_TYPE_CLAUDIAN } from '../../core/types';
import type { AppTabManagerState } from '../../core/providers/types';
import { ClaudianView } from '../../features/chat/ClaudianView';
import type ClaudianPlugin from '../../main';

export class ViewManager {
  private plugin: ClaudianPlugin;
  private lastKnownTabManagerState: AppTabManagerState | null = null;

  constructor(plugin: ClaudianPlugin) {
    this.plugin = plugin;
  }

  getLastKnownTabManagerState(): AppTabManagerState | null {
    return this.lastKnownTabManagerState;
  }

  setLastKnownTabManagerState(state: AppTabManagerState | null): void {
    this.lastKnownTabManagerState = state;
  }

  async activateView(): Promise<void> {
    const { workspace } = this.plugin.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE_CLAUDIAN)[0];

    if (!leaf) {
      const newLeaf = this.plugin.settings.openInMainTab
        ? workspace.getLeaf('tab')
        : workspace.getRightLeaf(false);
      if (newLeaf) {
        await newLeaf.setViewState({
          type: VIEW_TYPE_CLAUDIAN,
          active: true,
        });
        leaf = newLeaf;
      }
    }

    if (leaf) {
      workspace.revealLeaf(leaf);
    }
  }

  getView(): ClaudianView | null {
    const leaves = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE_CLAUDIAN);
    if (leaves.length > 0) {
      return leaves[0].view as ClaudianView;
    }
    return null;
  }

  getAllViews(): ClaudianView[] {
    const leaves = this.plugin.app.workspace.getLeavesOfType(VIEW_TYPE_CLAUDIAN);
    return leaves.map(leaf => leaf.view as ClaudianView);
  }

  findConversationAcrossViews(conversationId: string): { view: ClaudianView; tabId: string } | null {
    for (const view of this.getAllViews()) {
      const tabManager = view.getTabManager();
      if (!tabManager) continue;

      const tabs = tabManager.getAllTabs();
      for (const tab of tabs) {
        if (tab.conversationId === conversationId) {
          return { view, tabId: tab.id };
        }
      }
    }
    return null;
  }

  canCreateNewTab(): boolean {
    const view = this.getView();
    const tabManager = view?.getTabManager();

    if (tabManager) {
      return tabManager.canCreateTab();
    }

    if (view) {
      return false;
    }

    return this.getLastKnownOpenTabCount() < this.getMaxTabsLimit();
  }

  async openNewTab(): Promise<void> {
    const existingView = this.getView();
    if (existingView) {
      await existingView.createNewTab();
      return;
    }

    const restoredTabCount = this.getLastKnownOpenTabCount();
    const view = await this.ensureViewOpen();
    if (!view) {
      return;
    }

    if (restoredTabCount === 0) {
      return;
    }

    await view.createNewTab();
  }

  async ensureViewOpen(): Promise<ClaudianView | null> {
    const existingView = this.getView();
    if (existingView) {
      return existingView;
    }

    await this.plugin.activateView();
    return this.getView();
  }

  async persistTabManagerState(state: AppTabManagerState): Promise<void> {
    this.lastKnownTabManagerState = state;
    await this.plugin.storage.setTabManagerState(state);
  }

  getLastKnownOpenTabCount(): number {
    return this.lastKnownTabManagerState?.openTabs.length ?? 0;
  }

  getMaxTabsLimit(): number {
    const maxTabs = this.plugin.settings.maxTabs ?? 3;
    return Math.max(3, Math.min(10, maxTabs));
  }
}
