import { vi } from 'vitest';

process.env.TZ = 'UTC';

// Node cannot load these native bindings when a test imports the relationship card.
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null }));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: vi.fn(() => ({ remove: vi.fn() })),
}));

// React act() needs this flag to recognize the testing environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
