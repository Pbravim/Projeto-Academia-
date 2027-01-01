import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { ChipPicker, MultiChipPicker } from '../../exercises/components/ExerciseFormFields';
import { MedidasCard, type MedidasDependencies } from '../../medidas/MedidasCard';
import { SubstituirExercicioModal } from '../../sessao/components/SubstituirExercicioModal';
import { EscolherExercicioModal } from '../../treinos/components/EscolherExercicioModal';
import { ObjetivoInlineField } from '../../treinos/components/ObjetivoInlineField';
import { SubstitutosPickerModal } from '../../treinos/components/SubstitutosPickerModal';
import { TreinoListScreen } from '../../treinos/screens/TreinoListScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  AccessibilityInfo: {}, ActivityIndicator: host('ActivityIndicator'), KeyboardAvoidingView: host('KeyboardAvoidingView'),
  Modal: (props: { visible?: boolean; children?: ReactNode }) => (props.visible === false ? null : createElement('Modal', props, props.children)),
  Platform: { OS: 'android' }, Pressable: host('Pressable'), ScrollView: host('ScrollView'), StyleSheet: { create: (s: unknown) => s },
  Text: host('Text'), TextInput: 'TextInput', View: host('View'),
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('expo-file-system', () => ({ Directory: class {}, File: class {}, Paths: {} }));
vi.mock('expo-image-picker', () => ({}));
vi.mock('../exerciseMedia', () => ({
  resolveFullMediaSource: () => null, resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => null,
}));
vi.mock('@react-native-community/datetimepicker', () => ({ default: host('DateTimePicker') }));
vi.mock('../LineChart', () => ({ LineChart: () => null }));
vi.mock('./ConfirmDialog', () => ({ ConfirmDialog: () => null }));
vi.mock('../../treinos/components/PlanoPickerModal', () => ({ PlanoPickerModal: () => null }));
vi.mock('../../treinos/components/PlanoSemanalCard', () => ({ PlanoSemanalCard: () => null }));
vi.mock('../../prescricoes/SubstituirFichaPlanejada', () => ({ SubstituirFichaPlanejada: () => null }));
vi.mock('../i18n', () => ({ useT: () => (chave: string) => chave, useLocale: () => 'pt-BR' }));
vi.mock('../theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
// No aparelho, é o Metro que troca o arquivo pelo `.android`.
vi.mock('./AreaComTecladoSoAndroid', () => import('./AreaComTecladoSoAndroid.android'));

const nada = vi.fn();
const nos = (raiz: ReactTestInstance, tipo: string) => raiz.findAll((n) => (n.type as unknown) === tipo);
const textos = (no: ReactTestInstance) => nos(no, 'Text').map((n) => [n.props.children].flat().join(''));

async function abrir(elemento: ReactElement, botao?: string): Promise<ReactTestInstance> {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(elemento); });
  if (botao) {
    const alvo = nos(r.root, 'Pressable').find((n) => textos(n).some((texto) => texto.includes(botao)))!;
    await act(async () => { alvo.props.onPress(); });
  }
  return nos(r.root, 'Modal')[0];
}

const listaDeTreinos = {
  draft: { name: '', objetivo: '' }, treinos: [], treinosVazios: new Set(), errorMessage: null, feedbackMessage: null,
  isLoading: false, isSubmitting: false, deletingId: null, duplicandoId: null, arquivandoId: null, feedbackArquivo: null,
  onChangeField: nada, plano: { plano: {}, diaSelecionado: null, errorMessage: null, isLoading: false }, onImportar: nada,
} as unknown as Parameters<typeof TreinoListScreen>[0];
const medidas = {
  repository: { list: async () => [] }, perfil: { ler: async () => null }, idGenerator: () => 'm', now: () => new Date(), registrarErro: nada,
} as unknown as MedidasDependencies;

const janelas: [string, () => Promise<ReactTestInstance>][] = [
  ['trocar o exercício na sessão', () => abrir(<SubstituirExercicioModal visible candidatos={[]} onConfirmar={nada} onFechar={nada} />)],
  ['escolher o exercício ao importar', () => abrir(
    <EscolherExercicioModal visible nomeSugerido="" candidatos={[]} catalogo={[]} onSelect={nada} onCriarCustom={nada} onClose={nada} />,
  )],
  ['substitutos do exercício', () => abrir(
    <SubstitutosPickerModal visible excludeExercicioId="" currentAlternativaIds={new Set()} allExercises={[]} onAdd={nada} onClose={nada} />,
  )],
  ['objetivo do treino', () => abrir(<ObjetivoInlineField value="" onChange={nada} />, 'objetivoField.placeholder')],
  ['registro de medidas', () => abrir(<MedidasCard dependencies={medidas} />, 'medidas.registrar')],
  ['grupos musculares', () => abrir(<MultiChipPicker value="" onChange={nada} />, 'selecionarGrupos')],
  ['opção única do exercício', () => abrir(<ChipPicker label="Categoria" value="" onChange={nada} />, 'selecionarPrefix')],
];

describe('janelas com campo de texto', () => {
  it.each(janelas)('%s: abre espaço para o teclado e o toque nos botões não se perde', async (_nome, abrirJanela) => {
    const janela = await abrirJanela();
    const area = nos(janela, 'KeyboardAvoidingView');
    expect(area).toHaveLength(1);
    expect(area[0].props.behavior).toBe('padding');
    expect(nos(area[0], 'TextInput').length).toBeGreaterThan(0);
    for (const rolagem of nos(area[0], 'ScrollView')) expect(rolagem.props.keyboardShouldPersistTaps).toBe('handled');
  });

  it('lista de treinos: o formulário na página e a janela do objetivo abrem espaço', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<TreinoListScreen {...listaDeTreinos} draft={{ name: 'Peito', objetivo: '' }} />); });
    expect(nos(r.root, 'KeyboardAvoidingView')).toHaveLength(1);
    const seletor = nos(r.root, 'Pressable').find((n) => textos(n).includes('treinos.list.objetivoPicker.selecionar'))!;
    await act(async () => { seletor.props.onPress(); });
    const area = nos(nos(r.root, 'Modal')[0], 'KeyboardAvoidingView');
    expect(nos(area[0], 'TextInput')).toHaveLength(1);
    expect(nos(area[0], 'ScrollView')[0].props.keyboardShouldPersistTaps).toBe('handled');
  });
});
