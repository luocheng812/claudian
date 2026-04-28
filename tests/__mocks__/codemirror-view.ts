// Mock for @codemirror/view

export class Decoration {
  static mark = () => ({
    range: () => ({}),
  });
  static widget = () => ({
    range: () => ({}),
  });
  static replace = () => ({
    range: () => ({}),
  });
  static set = () => ({
    update: () => this,
  });
  static none = {
    update: () => this,
  };
}

export class WidgetType {
  toDOM() { return document.createElement('div'); }
  eq() { return true; }
  updateDOM() { return true; }
}

export class EditorView {
  static theme = () => ({});
  static updateListener = () => ({});
  static decorations = {
    compute: () => ({}),
  };
  static baseTheme = () => ({});

  dom: HTMLElement;
  state: any;
  constructor(config?: any) {
    this.dom = document.createElement('div');
    this.state = config?.state || {};
  }
  dispatch() {}
  destroy() {}
  focus() {}
  hasFocus() { return false; }
  update() {}
  coordsAtPos() { return null; }
  lineBlockAt() { return { top: 0, height: 0 }; }
}

export const ViewPlugin = {
  fromClass: () => ({}),
  define: () => ({}),
};

export const ViewUpdate = class {
  state: any;
  constructor(state?: any) {
    this.state = state || {};
  }
  changes = {
    empty: true,
    iterChanges: () => ({ next: () => ({ done: true }) }),
  };
  viewport = { from: 0, to: 0 };
  docChanged = false;
};

export const MatchDecorator = class {
  constructor(_config: any) {}
  createDeco() { return Decoration.none; }
  updateDeco() { return Decoration.none; }
};

export const placeholder = () => ({});

export const keymap = () => ({});
export const Panel = class {};
export const showPanel = () => ({});
export const hoverTooltip = () => ({});
export const tooltips = () => ({});
export const scrollPastEnd = () => ({});
export const drawSelection = () => ({});
export const highlightSpecialChars = () => ({});
export const highlightActiveLine = () => ({});
export const dropCursor = () => ({});
export const rectangularSelection = () => ({});
export const crosshairCursor = () => ({});
export const lineNumbers = () => ({});
