import type { ForkSource } from '../../../core/types';

export interface CodebuddyProviderState {
  sessionId: string | null;
  providerSessionId?: string | null;
  previousProviderSessionIds?: string[];
  forkSource?: ForkSource;
}

export function getCodebuddyState(providerState?: Record<string, unknown>): CodebuddyProviderState {
  return {
    sessionId: (providerState?.sessionId as string | undefined) ?? null,
    providerSessionId: (providerState?.providerSessionId as string | undefined) ?? null,
    previousProviderSessionIds: (providerState?.previousProviderSessionIds as string[] | undefined) ?? [],
    forkSource: (providerState?.forkSource as ForkSource | undefined) ?? undefined,
  };
}
