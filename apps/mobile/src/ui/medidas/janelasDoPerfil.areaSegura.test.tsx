import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { FotosCard, type FotosDependencies } from '../fotos/FotosCard';
import { AreaSeguraContext } from '../shared/areaSegura';

import { MedidasCard, type MedidasDependencies } from './MedidasCard';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  Modal: (props: { visible: boolean; children?: ReactNode }) => (props.visible ? createElement('Modal', props, props.children) : null),
  Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'), StyleSheet: { create: (s: unknown) => s },
  Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../shared/LineChart', () => ({ LineChart: () => null }));
vi.mock('../shared/components/ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../shared/i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));

const agora = () => new Date(2026, 11, 30, 10);
const medidas = {
  repository: { list: async () => [] }, perfil: { ler: async () => null }, idGenerator: () => 'm', now: agora, registrarErro: vi.fn(),
} as unknown as MedidasDependencies;
const fotos = {
  fotos: {
    listar: async () => ['2026-11-30', '2026-12-30'].map((data) => ({ data, pose: 'frente', uri: `file:///${data}.jpg` })),
    adicionar: async () => null, remover: async () => {},
  },
  now: agora, registrarErro: vi.fn(),
} as unknown as FotosDependencies;

const estilo = (estilos: unknown) => Object.assign({}, ...[estilos].flat(Infinity).filter(Boolean)) as Record<string, number>;

async function abrir(cartao: ReactElement, botao: string): Promise<ReactTestInstance> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = TestRenderer.create(<AreaSeguraContext.Provider value={{ top: 52, bottom: 48 }}>{cartao}</AreaSeguraContext.Provider>);
  });
  const alvo = r.root.findAll((n) => (n.type as unknown) === 'Pressable'
    && n.findAll((f) => (f.type as unknown) === 'Text' && f.props.children === botao).length > 0)[0];
  await act(async () => { alvo.props.onPress(); });
  return r.root.find((n) => (n.type as unknown) === 'Modal');
}

describe('janelas do Perfil entre as barras do sistema', () => {
  it.each([
    ['registrar medidas', () => abrir(<MedidasCard dependencies={medidas} />, 'medidas.registrar')],
    ['fotos do dia', () => abrir(<FotosCard dependencies={fotos} />, 'fotos.adicionar')],
    ['comparar fotos', () => abrir(<FotosCard dependencies={fotos} />, 'fotos.comparar')],
  ])('%s: o topo começa depois da barra de status e o fim passa dos botões do sistema', async (_nome, abrirJanela) => {
    const janela = await abrirJanela();
    const fundo = janela.findAll((n) => (n.type as unknown) === 'View')[0];
    expect(estilo(fundo.props.style).paddingTop).toBe(52);
    const rolagem = fundo.findAll((n) => (n.type as unknown) === 'ScrollView')[0];
    // A margem dos botões do sistema é aplicada uma vez só, pela janela.
    expect(estilo(fundo.props.style).paddingBottom).toBe(48 + 4);
    expect(estilo(rolagem.props.contentContainerStyle).paddingBottom).toBe(24);
    expect(janela.props).toMatchObject({ statusBarTranslucent: true, navigationBarTranslucent: true });
  });
});
