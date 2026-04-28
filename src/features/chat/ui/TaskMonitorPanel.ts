/**
 * Task/Subagent Monitor Panel — shows active/recent subagents with status indicators.
 * Auto-shows when subagents are running, auto-hides when all complete.
 */

import type { SubagentInfo } from '../../../core/types';

export class TaskMonitorPanel {
  private containerEl: HTMLElement;
  private panelEl: HTMLElement | null = null;
  private listEl: HTMLElement | null = null;
  private subagents: Map<string, SubagentInfo> = new Map();
  private isExpanded = true;
  private hideTimeout: ReturnType<typeof setTimeout> | null = null;
  private timerInterval: ReturnType<typeof setInterval> | null = null;
  private messagesEl: HTMLElement;

  constructor(containerEl: HTMLElement, messagesEl: HTMLElement) {
    this.containerEl = containerEl;
    this.messagesEl = messagesEl;
    this.panelEl = null;
  }

  mount(): void {
    this.panelEl = this.containerEl.createDiv({ cls: 'claudian-task-monitor' });
    this.panelEl.style.display = 'none';
    this.render();
  }

  onSubagentStateChange(subagent: SubagentInfo): void {
    this.subagents.set(subagent.id, subagent);

    // Cancel any pending auto-hide
    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
      this.hideTimeout = null;
    }

    this.render();
    this.updateVisibility();

    // Start timer interval if there are running subagents
    this.startTimerIfNeeded();
  }

  private render(): void {
    if (!this.panelEl) return;
    this.panelEl.empty();

    const activeCount = this.getActiveCount();
    const headerEl = this.panelEl.createDiv({ cls: 'claudian-task-monitor-header' });

    const labelEl = headerEl.createSpan({ cls: 'claudian-task-monitor-label' });
    labelEl.setText(`Tasks${activeCount > 0 ? ` (${activeCount} active)` : ''}`);

    const toggleEl = headerEl.createSpan({ cls: 'claudian-task-monitor-toggle' });
    toggleEl.setText(this.isExpanded ? '▾' : '▸');
    headerEl.addEventListener('click', () => {
      this.isExpanded = !this.isExpanded;
      this.render();
    });

    if (!this.isExpanded) return;

    this.listEl = this.panelEl.createDiv({ cls: 'claudian-task-monitor-list' });

    // Sort: running first, then by startedAt
    const sorted = [...this.subagents.values()].sort((a, b) => {
      if (a.status === 'running' && b.status !== 'running') return -1;
      if (a.status !== 'running' && b.status === 'running') return 1;
      return (b.startedAt ?? 0) - (a.startedAt ?? 0);
    });

    for (const subagent of sorted) {
      this.renderItem(subagent);
    }
  }

  private renderItem(subagent: SubagentInfo): void {
    if (!this.listEl) return;

    const itemEl = this.listEl.createDiv({ cls: 'claudian-task-monitor-item' });
    itemEl.addEventListener('click', () => this.scrollToSubagent(subagent.id));

    // Status dot
    const dotEl = itemEl.createSpan({ cls: `claudian-task-monitor-dot claudian-task-dot-${subagent.status}` });

    // Description
    const descEl = itemEl.createSpan({ cls: 'claudian-task-monitor-desc' });
    descEl.setText(subagent.description || 'Subagent');

    // Elapsed time
    if (subagent.startedAt) {
      const timeEl = itemEl.createSpan({ cls: 'claudian-task-monitor-time' });
      const end = subagent.completedAt ?? Date.now();
      const elapsed = Math.round((end - subagent.startedAt) / 1000);
      timeEl.setText(this.formatElapsed(elapsed));
    }
  }

  private formatElapsed(seconds: number): string {
    if (seconds < 60) return `${seconds}s`;
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}m ${secs}s`;
  }

  private getActiveCount(): number {
    let count = 0;
    for (const s of this.subagents.values()) {
      if (s.status === 'running') count++;
    }
    return count;
  }

  private updateVisibility(): void {
    if (!this.panelEl) return;

    const hasActive = this.getActiveCount() > 0;

    if (hasActive) {
      this.panelEl.style.display = '';
    } else {
      // Auto-hide after 5 seconds when all complete
      this.hideTimeout = setTimeout(() => {
        if (this.panelEl) {
          this.panelEl.style.display = 'none';
        }
        this.stopTimer();
      }, 5000);
    }
  }

  private scrollToSubagent(id: string): void {
    const el = this.messagesEl.querySelector(`[data-subagent-id="${id}"]`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // Briefly highlight
      (el as HTMLElement).addClass('claudian-task-monitor-highlight');
      setTimeout(() => {
        (el as HTMLElement).removeClass('claudian-task-monitor-highlight');
      }, 2000);
    }
  }

  private startTimerIfNeeded(): void {
    if (this.timerInterval) return;
    if (this.getActiveCount() === 0) return;

    // Update elapsed times every second
    this.timerInterval = setInterval(() => {
      if (this.getActiveCount() === 0) {
        this.stopTimer();
        return;
      }
      this.render();
    }, 5000); // Update every 5s to avoid excessive re-renders
  }

  private stopTimer(): void {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  destroy(): void {
    this.stopTimer();
    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
    }
    this.panelEl?.remove();
  }
}
