/**
 * Transcript density toggle — controls visibility of tool calls, thinking blocks, and subagents.
 * Three modes: Normal (default), Verbose (all expanded), Summary (only text).
 */

export type DensityMode = 'normal' | 'verbose' | 'summary';

export class DensityToggle {
  private container: HTMLElement;
  private buttonEl: HTMLElement | null = null;
  private labelEl: HTMLElement | null = null;
  private mode: DensityMode = 'normal';
  private onDensityChange: (mode: DensityMode) => void;

  constructor(
    parentEl: HTMLElement,
    onDensityChange: (mode: DensityMode) => void,
  ) {
    this.onDensityChange = onDensityChange;
    this.container = parentEl.createDiv({ cls: 'claudian-density-toggle' });
    this.render();
  }

  private render(): void {
    this.container.empty();

    this.labelEl = this.container.createSpan({ cls: 'claudian-density-label' });
    this.buttonEl = this.container.createDiv({ cls: 'claudian-density-btn' });

    this.updateDisplay();

    this.buttonEl.addEventListener('click', () => this.cycle());
  }

  private cycle(): void {
    const modes: DensityMode[] = ['normal', 'verbose', 'summary'];
    const currentIdx = modes.indexOf(this.mode);
    this.mode = modes[(currentIdx + 1) % modes.length];
    this.updateDisplay();
    this.onDensityChange(this.mode);
  }

  updateDisplay(): void {
    if (!this.buttonEl || !this.labelEl) return;

    this.container.removeClass('claudian-density-normal', 'claudian-density-verbose', 'claudian-density-summary');
    this.container.addClass(`claudian-density-${this.mode}`);

    switch (this.mode) {
      case 'normal':
        this.labelEl.setText('NORMAL');
        this.buttonEl.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>`;
        break;
      case 'verbose':
        this.labelEl.setText('VERBOSE');
        this.buttonEl.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>`;
        break;
      case 'summary':
        this.labelEl.setText('SUMMARY');
        this.buttonEl.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v20l6-4 6 4V2z"/></svg>`;
        break;
    }
  }

  getMode(): DensityMode {
    return this.mode;
  }

  setMode(mode: DensityMode): void {
    this.mode = mode;
    this.updateDisplay();
  }

  destroy(): void {
    this.container.remove();
  }
}
