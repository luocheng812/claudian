import type { ForkSource } from '../../../core/types';

export interface CodebuddyProviderState {
  providerSessionId?: string | null;
  previousProviderSessionIds?: string[];
  forkSource?: ForkSource;
}

export function getCodebuddyState(providerState?: Record<string, unknown>): CodebuddyProviderState {
  return {
    providerSessionId: (providerState?.providerSessionId as string | undefined) ?? null,
    previousProviderSessionIds: (providerState?.previousProviderSessionIds as string[] | undefined) ?? [],
    forkSource: (providerState?.forkSource as ForkSource | undefined) ?? undefined,
  };
}
