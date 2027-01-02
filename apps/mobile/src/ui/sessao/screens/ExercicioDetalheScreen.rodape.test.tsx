import { createElement, type ReactElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { translate } from '../../shared/i18n/core';

import { ExercicioDetalheScreen } from './ExercicioDetalheScreen';
import { SessaoAtivaScreen } from './SessaoAtivaScreen';

/** #315, fatia 4: "Registrar série N" fixo no rodapé, com os avisos acima dele. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), ScrollView: host('ScrollView'),
  KeyboardAvoidingView: host('KeyboardAvoidingView'), Pressable: host('Pressable'),
  Platform: { OS: 'android' }, StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('../components/PickerCarousel', () => ({ PickerCarousel: () => null }));
vi.mock('../components/RestTimerBanner', () => ({ RestTimerBanner: host('Descanso') }));
vi.mock('../components/SeriesRegistradasList', () => ({ SeriesRegistradasList: () => null }));
vi.mock('../components/AddExercicioSection', () => ({ AddExercicioSection: () => null }));
vi.mock('../components/ExercicioCard', () => ({ ExercicioCard: host('ExercicioCard') }));
vi.mock('../components/SubstituirExercicioModal', () => ({ SubstituirExercicioModal: () => null }));
vi.mock('./BiSetDetalheScreen', () => ({ BiSetDetalheScreen: () => null }));
vi.mock('../../exercises/components/ExerciseMediaViewer', () => ({ ExerciseMediaViewer: () => null }));
vi.mock('../../exercises/exerciseMetadataLabels', () => ({ metadataLabel: (_t: string, v: string) => v }));
vi.mock('../../shared/components/ConfirmDialog', () => ({ ConfirmDialog: host('ConfirmDialog') }));
vi.mock('../../shared/hooks/useAndroidBack', () => ({ useAndroidBack: vi.fn() }));
vi.mock('../../shared/exerciseMedia', () => ({ resolveThumbSource: () => null, resolveThumbSourceOrPlaceholder: () => ({ uri: 'x' }) }));
vi.mock('../../shared/theme', async () => {
  const react = await import('react');
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { ThemeContext: react.createContext(colors), useTheme: () => colors };
});
vi.mock('../../shared/i18n', async () => {
  const core = await import('../../shared/i18n/core');
  return {
    translate: core.translate,
    useT: () => (key: string, opts?: Record<string, unknown>) => core.translate('pt-BR', key, opts),
    useLocale: () => 'pt-BR',
  };
});

const exercicio = (over: Record<string, unknown> = {}) => ({
  id: 'se1', sessaoTreinoId: 's1', exercicioId: 'ex1', ordem: 0, nomeSnapshot: 'Supino', grupoMuscularSnapshot: 'Peito', categoriaSnapshot: '',
  equipamentoSnapshot: null, musculoAlvoSnapshot: [], movementPatternSnapshot: null, realizado: false, seriesRecomendadas: 3,
  execucoesRecomendadas: 8, cargaPadrao: 40, tempoDescansoSegundos: 60, metodo: 'normal', grupoId: null, trackingTypeSnapshot: 'reps_load',
  duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
  substituidoPorExercicioId: null, substituicaoMotivo: null, nomeOriginalSnapshot: null, ...over,
});
const serie = {
  id: 'b', sessaoExercicioId: 'se1', ordem: 1, tipoSerie: 'valida', cargaKg: 50, repeticoes: 8,
  observacao: null, duracaoSegundos: null, distanciaMetros: null, intensidade: null,
};

const props = (over: Record<string, unknown> = {}) => {
  const fn = () => vi.fn().mockResolvedValue(undefined);
  return {
    sessaoExercicio: exercicio(), series: [], sugestao: null, isLastExercicio: false, mediaOnline: null, mediaLocal: null,
    onRegistrarSerie: fn(), onRegistrarSeriesEmLote: fn(), onDeleteSerie: fn(), onUpdateSerie: fn(),
    onToggleRealizado: fn(), onAbrirSubstituicao: fn(), onAtualizarMetodo: fn(),
    onRegistrarSegmento: vi.fn().mockResolvedValue(true), onRemoverSegmento: fn(),
    onProximoExercicio: vi.fn(), onFinalizarSessao: vi.fn(), onBack: vi.fn(), ...over,
  };
};

async function render(no: ReactNode, createNodeMock?: (el: { type: unknown }) => unknown): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  // Os tipos do projeto declaram `create` sem as opções.
  const criar = TestRenderer.create as (arvore: ReactElement, opcoes?: object) => ReactTestRenderer;
  await act(async () => { r = criar(<>{no}</>, createNodeMock ? { createNodeMock } : undefined); });
  return r;
}
const tela = (over: Record<string, unknown> = {}, filhos?: ReactNode) =>
  createElement(ExercicioDetalheScreen, { ...props(over), children: filhos } as unknown as Parameters<typeof ExercicioDetalheScreen>[0]);

const eTipo = (nome: string) => (n: ReactTestInstance) => (n.type as unknown) === nome;
const textoDe = (n: ReactTestInstance) => n.findAll(eTipo('Text')).map((t) => [t.props.children].flat(3).join('')).join('|');
const botoes = (r: ReactTestRenderer | ReactTestInstance) => ('root' in r ? r.root : r).findAll(eTipo('Pressable'));
const botaoRegistrar = (r: ReactTestRenderer) => botoes(r).find((n) => /Registrar série|Registrando/.test(textoDe(n)));
const rolagem = (r: ReactTestRenderer) => r.root.find(eTipo('ScrollView'));
const rodape = (r: ReactTestRenderer) => r.root.find((n) => eTipo('View')(n) && n.props.testID === 'rodape-de-registro');
const digitarDescanso = async (r: ReactTestRenderer) => {
  await act(async () => { await botaoRegistrar(r)!.props.onPress(); });
};

describe('rodapé fixo de registro', () => {
  it('o botão fica fora da rolagem, no rodapé, com o número da próxima série', async () => {
    const r = await render(tela({ series: [serie] }));
    const botao = botaoRegistrar(r)!;
    expect(textoDe(botao)).toBe('Registrar série 2');
    expect(botoes(rolagem(r)).some((n) => textoDe(n).includes('Registrar série'))).toBe(false);
    expect(botoes(rodape(r))).toContain(botao);
    expect(translate('en-US', 'sessao.detalhe.registrarSerieBtn', { n: 2 })).toBe('Log set 2');
  });

  it('é a ação primária: laranja cheio, alvo de 48 ou mais, papel e rótulo', async () => {
    const r = await render(tela());
    const botao = botaoRegistrar(r)!;
    const estilo = Object.assign({}, ...[botao.props.style({ pressed: false })].flat().filter(Boolean));
    expect(estilo.backgroundColor).toBe('accent');
    expect(estilo.minHeight).toBeGreaterThanOrEqual(48);
    expect(botao.props.accessibilityRole).toBe('button');
    expect(botao.props.accessibilityLabel).toBe('Registrar série 1');
    expect(botao.props.accessibilityState).toEqual({ disabled: false, busy: false });
    expect(botao.findAll(eTipo('Text'))).toHaveLength(1);
  });

  it('durante a gravação fica desabilitado e diz que está registrando', async () => {
    let soltar!: () => void;
    const onRegistrarSerie = vi.fn(() => new Promise<void>((resolve) => { soltar = resolve; }));
    const r = await render(tela({ onRegistrarSerie }));
    await act(async () => { botaoRegistrar(r)!.props.onPress(); });
    const botao = botaoRegistrar(r)!;
    expect(textoDe(botao)).toBe(translate('pt-BR', 'sessao.common.registrando'));
    expect(botao.props.disabled).toBe(true);
    expect(botao.props.accessibilityState).toEqual({ disabled: true, busy: true });
    await act(async () => { soltar(); });
    expect(botaoRegistrar(r)!.props.disabled).toBe(false);
  });

  it('exercício concluído não mostra o botão de registrar, mas mantém os avisos', async () => {
    const r = await render(tela({ sessaoExercicio: exercicio({ realizado: true }) }, createElement('Text', null, 'aviso')));
    expect(botaoRegistrar(r)).toBeUndefined();
    expect(textoDe(rodape(r))).toBe('aviso');
  });

  it('os avisos e o erro do formulário vêm antes do botão, e nada vem depois dele', async () => {
    const onRegistrarSerie = vi.fn().mockResolvedValue({ erro: 'não gravou' });
    const r = await render(tela({ onRegistrarSerie }, createElement('Text', null, 'aviso')));
    await act(async () => { await botaoRegistrar(r)!.props.onPress(); });
    expect(textoDe(rodape(r))).toBe('aviso|não gravou|Registrar série 1');
    expect(textoDe(rolagem(r))).not.toContain('não gravou');
  });

  it('o erro do segundo degrau também aparece junto do botão', async () => {
    const r = await render(tela({ sessaoExercicio: exercicio({ metodo: 'drop_set' }) }));
    const carga = r.root.findAll(eTipo('TextInput')).find((n) => n.props.value === ''
      && n.props.placeholder !== translate('pt-BR', 'sessao.common.observacaoPlaceholder'))!;
    await act(async () => { carga.props.onChangeText('abc'); });
    await act(async () => { await botaoRegistrar(r)!.props.onPress(); });
    expect(textoDe(rodape(r))).toContain(translate('pt-BR', 'sessao.degrau.erroInvalido'));
  });

  it('a pílula do descanso fica na área da rolagem, antes do rodapé', async () => {
    const r = await render(tela());
    await digitarDescanso(r);
    const pilula = r.root.find(eTipo('Descanso'));
    const area = r.root.find((n) => eTipo('View')(n) && n.props.testID === 'area-da-rolagem');
    expect(area.findAll(eTipo('Descanso'))).toHaveLength(1);
    expect(area.findAll(eTipo('ScrollView'))).toHaveLength(1);
    expect(area.findAll((n) => n.props.testID === 'rodape-de-registro')).toHaveLength(0);
    const ordem = r.root.findAll((n) => n === pilula || (eTipo('View')(n) && n.props.testID === 'rodape-de-registro'));
    expect(ordem[0]).toBe(pilula);
  });

  it('repassa ao teclado a distância da tela até o topo da janela', async () => {
    const measureInWindow = vi.fn((cb: (x: number, y: number) => void) => cb(0, 96));
    const r = await render(tela(), (el) => (el.type === 'View' ? { measureInWindow } : null));
    const raiz = r.root.find((n) => eTipo('View')(n) && n.props.testID === 'tela-com-rodape');
    await act(async () => { raiz.props.onLayout(); });
    const area = r.root.find(eTipo('KeyboardAvoidingView'));
    expect(area.props).toMatchObject({ behavior: 'padding', keyboardVerticalOffset: 96 });
    expect(area.findAll((n) => n.props.testID === 'rodape-de-registro').length).toBeGreaterThan(0);
  });
});

describe('avisos da sessão no rodapé', () => {
  it('"Desfazer" chega acima do botão de registrar, com alvo de 48', async () => {
    const r = await render(createElement(SessaoAtivaScreen, {
      detalhe: {
        sessao: { id: 's1', dataHoraInicio: '2027-01-01T10:00:00.000Z' },
        exercicios: [{ sessaoExercicio: exercicio(), series: [], mediaOnline: null, mediaLocal: null }],
      },
      sugestoes: {}, candidatosSubstituicao: [], sessaoExercicioSubstituindo: null,
      exclusoesPendentes: [{ id: '1', series: [serie], falhou: false }], onDesfazerExclusao: vi.fn(),
    } as never));
    await act(async () => { r.root.find(eTipo('ExercicioCard')).props.onPress(); });
    const noRodape = botoes(rodape(r));
    expect(noRodape.map(textoDe)).toEqual([translate('pt-BR', 'sessao.desfazer.botao'), 'Registrar série 1']);
    const estilo = Object.assign({}, ...[noRodape[0].props.style({ pressed: false })].flat().filter(Boolean));
    expect(estilo.minHeight).toBeGreaterThanOrEqual(48);
  });
});
