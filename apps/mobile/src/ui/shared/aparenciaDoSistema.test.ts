import { beforeEach, expect, it, vi } from 'vitest';

import { renderHook } from '../../test/renderHook';

import { useAparenciaDoSistema } from './aparenciaDoSistema.android';

const setColorScheme = vi.hoisted(() => vi.fn());
vi.mock('react-native', () => ({ Appearance: { setColorScheme } }));

beforeEach(() => { setColorScheme.mockClear(); });

it.each([
  ['light', 'light'], ['dark', 'dark'], ['system', 'unspecified'],
] as const)('com o tema "%s", o modo do Android vira "%s"', async (preferencia, esperado) => {
  await renderHook(() => useAparenciaDoSistema(preferencia));
  expect(setColorScheme).toHaveBeenCalledExactlyOnceWith(esperado);
});
