import { NormalizedVM, ProviderName } from './normalized-vm';

export interface CollectedVmRecord {
  raw: Record<string, unknown>;
  normalized: NormalizedVM;
}

export interface CollectOptions {
  scenario?: 'baseline' | 'decommission';
}

export interface PlatformCollector {
  readonly provider: ProviderName;
  readonly mode: 'mock' | 'live';
  collect(options?: CollectOptions): Promise<CollectedVmRecord[]>;
}
