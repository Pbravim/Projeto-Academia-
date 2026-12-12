import { vi } from 'vitest';

process.env.TZ = 'UTC';

// Node cannot load these native bindings when a test imports the relationship card.
vi.mock('@react-native-community/datetimepicker', () => ({ default: () => null }));
// The relationship card also reaches the protected photo viewer (#95), which writes a temporary cache file.
vi.mock('expo-file-system', () => ({
  Paths: { cache: {} },
  File: class {
    uri = 'cache://test';
    exists = false;
    create() {}
    write() {}
    delete() {}
  },
}));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: vi.fn(() => ({ remove: vi.fn() })),
}));

// React act() needs this flag to recognize the testing environment.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
