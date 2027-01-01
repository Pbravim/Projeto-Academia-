import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CompartilhamentoItensVinculo, type ItensClient } from './CompartilhamentoItensVinculo';

const host = vi.hoisted(() => (name: string) => (props: { children?: ReactNode }) => createElement(name, props, props.children));
const idioma = vi.hoisted(() => ({ locale: 'pt-BR' }));

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), Modal: host('Modal'),
  AppState: { currentState: 'active', addEventListener: () => ({ remove: vi.fn() }) },
  Platform: { OS: 'ios' }, StyleSheet: { create: (value: unknown) => value, hairlineWidth: 1 },
}));
vi.mock('expo-network', () => ({
  getNetworkStateAsync: vi.fn(async () => ({ isConnected: true, isInternetReachable: true })),
  addNetworkStateListener: () => ({ remove: vi.fn() }),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('react-native-safe-area-context', () => ({ SafeAreaView: host('SafeAreaView') }));
vi.mock('expo-file-system', () => ({ Paths: { cache: {} }, File: class {} }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({ pressedOpacity: 0.7 }) }));
vi.mock('../shared/i18n', () => ({ useLocale: () => idioma.locale }));

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => renderer?.unmount()); renderer = undefined;
  idioma.locale = 'pt-BR';
});

async function textos(papel: 'aluno' | 'personal') {
  const vazia = vi.fn().mockResolvedValue({ itens: [], proximoCursor: null });
  const api = { listarItensCompartilhaveis: vazia, listarItensCompartilhados: vazia } as unknown as ItensClient;
  await act(async () => {
    renderer = TestRenderer.create(<CompartilhamentoItensVinculo api={api} vinculoId="v-1" nome="Bia" papel={papel} />);
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
  return renderer!.root.findAllByType('Text').flatMap((node) => node.props.children).filter((t) => typeof t === 'string').join('\n');
}

describe('aviso do que a avaliação compartilhada leva (#255)', () => {
  it.each([
    ['pt-BR', 'A avaliação vai inteira: sexo, data de nascimento, medidas,', 'A foto informa também a pose e a data da avaliação.'],
    ['en-US', 'The whole assessment is shared: sex, date of birth, measurements,', 'A photo also shows its pose and assessment date.'],
  ])('em %s o aluno lê que sexo e nascimento vão com a avaliação, e não com a foto', async (locale, avaliacao, foto) => {
    idioma.locale = locale;
    const saida = await textos('aluno');
    expect(saida).toContain(avaliacao);
    expect(saida).toContain(foto);
  });

  it('o personal não recebe o aviso', async () => {
    expect(await textos('personal')).not.toContain('data de nascimento');
  });
});
