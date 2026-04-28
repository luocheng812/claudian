// Mock for @codemirror/state

export class RangeSetBuilder<T> {
  add(from: number, to: number, value: T) {}
  finish() {
    return {
      update() {},
      map() { return this; },
    };
  }
}

export const StateEffect = {
  define: () => ({
    of: (value: any) => ({ value }),
    map: (value: any) => value,
  }),
  appendConfig: {
    of: (value: any) => ({ value, isAppendConfig: true }),
  },
};

export const StateField = {
  define: (config: any) => ({
    create: config.create || (() => null),
    update: config.update || ((_value: any) => _value),
  }),
};

export const Facet = {
  define: () => ({
    of: (value: any) => value,
  }),
};

export const EditorState = {
  create: () => ({
    field: () => null,
    facet: () => null,
  }),
};

export const Transaction = {
  userEvent: 'input.type',
};

export const ChangeSet = {
  empty: {
    iterChanges: () => ({ next: () => ({ done: true }) }),
  },
};

export const Text = {
  empty: '',
};

export const Compartment = class {
  of() { return {}; }
  reconfigure() { return {}; }
};
