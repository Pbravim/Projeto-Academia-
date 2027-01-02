import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { KG_VALUES, kgToIndex } from '../cargaValues';
import type { TipoDeRegistro } from '../formularioDaSerie';

import type { EdicaoDaSerie } from './CamposDaSerie';
import { type EstadoDaLinha, LinhaDeSerie, type LinhaDeSerieProps } from './LinhaDeSerie';
import { ModoDeEntradaContext } from './ModoDeEntradaContext';

/** #315, fatia 5: a linha de uma série, fora da tela. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), ScrollView: host('ScrollView'),
  Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('./PickerCarousel', () => ({ PickerCarousel: host('PickerCarousel') }));
vi.mock('../../shared/theme', () => {
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { useTheme: () => colors };
});
vi.mock('../../shared/i18n', async () => {
  const core = await import('../../shared/i18n/core');
  return { useT: () => (key: string, opts?: Record<string, unknown>) => core.translate('pt-BR', key, opts) };
});

const edicao = (over: Partial<EdicaoDaSerie> = {}): EdicaoDaSerie => ({
  valores: { carga: '40', repeticoes: '8', minutos: '10', segundos: '30', intensidade: '5', distancia: '800' },
  locale: 'pt-BR',
  onMudar: vi.fn(),
  onPasso: vi.fn(),
  seletor: {
    carga: { modo: 'carousel', indice: kgToIndex(40) },
    reps: { modo: 'carousel', indice: 7 },
    pediuDigitar: false,
    onRolar: vi.fn(),
    onTrocarModo: vi.fn(),
    onAjustarCarga: vi.fn(),
  },
  bloqueada: false,
  erro: null,
  ...over,
});

const base: LinhaDeSerieProps = {
  numero: 2, tipo: 'reps_load', cargaOpcional: false, estado: 'atual', formato: 'aberto',
  anterior: '37,5 kg × 8', hoje: '40 kg × 8',
};

function render(props: Partial<LinhaDeSerieProps>, modo?: 'passos' | 'seletor'): ReactTestRenderer {
  const linha = createElement(LinhaDeSerie, { ...base, ...props });
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(modo ? createElement(ModoDeEntradaContext.Provider, { value: modo }, linha) : linha);
  });
  return renderer;
}

const todos = (r: ReactTestRenderer, tipo: string) => r.root.findAllByType(tipo as never);
const conteudo = (no: ReactTestInstance) => no.children.filter((c) => typeof c === 'string').join('');
const textos = (r: ReactTestRenderer) => todos(r, 'Text').map(conteudo).join(' · ');
const porRotulo = (r: ReactTestRenderer, rotulo: string) =>
  r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === rotulo)[0];
const estiloDe = (no: ReactTestInstance) => {
  const estilo = typeof no.props.style === 'function' ? no.props.style({ pressed: false }) : no.props.style;
  return Object.assign({}, ...[estilo].flat(3).filter(Boolean)) as Record<string, number | string>;
};
const campo = (r: ReactTestRenderer, rotulo: string) => todos(r, 'TextInput').find((n) => n.props.accessibilityLabel === rotulo)!;
const medirCampos = (r: ReactTestRenderer, width: number) => {
  const alvo = r.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'campos-da-serie')[0];
  act(() => { alvo.props.onLayout({ nativeEvent: { layout: { width, height: 100 } } }); });
};
const direcaoDosCampos = (r: ReactTestRenderer) =>
  estiloDe(r.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'campos-da-serie')[0]).flexDirection;

describe('LinhaDeSerie: estados no formato aberto', () => {
  it.each<[EstadoDaLinha, string, boolean, boolean]>([
    ['feita', '✓ feita', true, false],
    ['atual', 'atual', false, true],
    ['gravada', '✓ gravada', true, false],
    ['erro', 'não gravou', false, true],
    ['futura', 'a fazer', false, false],
  ])('%s diz o estado em texto', (estado, marca, mostraHoje, editavel) => {
    const r = render({ estado, edicao: edicao() }, 'passos');
    const t = textos(r);
    expect(t).toContain('Série 2');
    expect(t).toContain(marca);
    expect(t).toContain('Última vez: 37,5 kg × 8');
    expect(t.includes('40 kg × 8')).toBe(mostraHoje);
    expect(todos(r, 'TextInput').length > 0).toBe(editavel);
  });

  it('a futura mostra um traço no lugar do valor de hoje', () => {
    const r = render({ estado: 'futura', hoje: null });
    expect(todos(r, 'Text').map(conteudo)).toContain('—');
  });

  it('sem histórico não mostra "Última vez"', () => {
    expect(textos(render({ anterior: null, edicao: edicao() }))).not.toContain('Última vez');
  });

  it('no grupo o título é o nome do exercício e os rótulos o dizem', () => {
    const r = render({ nome: 'A Supino', edicao: edicao() }, 'passos');
    expect(textos(r)).toContain('A Supino');
    expect(porRotulo(r, 'Aumentar carga, A Supino, série 2')).toBeDefined();
  });

  it('mostra recorde, comparação, observação e degraus recebidos prontos', () => {
    const r = render({
      estado: 'feita',
      detalhe: { recorde: true, comparacao: { tendencia: 'acima', texto: '↑ última vez: 37,5 kg × 8' }, observacao: 'leve', degraus: ['30 × 6'] },
    });
    const t = textos(r);
    for (const pedaco of ['★ recorde', '↑ última vez: 37,5 kg × 8', 'leve', '30 × 6']) expect(t).toContain(pedaco);
  });

  it('os filhos aparecem abaixo da linha', () => {
    const r = render({ estado: 'feita', children: createElement('Acoes') });
    expect(todos(r, 'Acoes')).toHaveLength(1);
  });

  it('a feita tocável é um botão com rótulo, dica e 48 dp', () => {
    const onTocar = vi.fn();
    const r = render({ estado: 'feita', onTocar });
    const botao = todos(r, 'Pressable')[0];
    expect(botao.props.accessibilityRole).toBe('button');
    expect(botao.props.accessibilityLabel).toContain('Série 2, feita, 40 kg × 8');
    expect(botao.props.accessibilityHint).toBe('Toque para editar');
    expect(estiloDe(botao).minHeight).toBeGreaterThanOrEqual(48);
    act(() => { botao.props.onPress(); });
    expect(onTocar).toHaveBeenCalledTimes(1);
  });

  it('a feita sem ação não é botão', () => {
    expect(todos(render({ estado: 'feita' }), 'Pressable')).toHaveLength(0);
  });
});

describe('LinhaDeSerie: formato compacto', () => {
  it.each<[EstadoDaLinha, string]>([
    ['feita', '✓ feita'], ['atual', 'atual'], ['gravada', '✓ gravada'], ['erro', 'não gravou'], ['futura', 'a fazer'],
  ])('%s: uma linha com nome, valor e estado, sem campos', (estado, marca) => {
    const r = render({ estado, formato: 'compacto', nome: 'B Remada', edicao: edicao(), onTocar: vi.fn() });
    const t = textos(r);
    for (const pedaco of ['B Remada', '40 kg × 8', marca]) expect(t).toContain(pedaco);
    expect(t).not.toContain('Última vez');
    expect(todos(r, 'TextInput')).toHaveLength(0);
    const botao = todos(r, 'Pressable')[0];
    expect(botao.props.accessibilityRole).toBe('button');
    expect(botao.props.accessibilityHint).toBe('Toque para abrir');
    expect(estiloDe(botao).minHeight).toBeGreaterThanOrEqual(48);
  });

  it('tocar abre', () => {
    const onTocar = vi.fn();
    const r = render({ formato: 'compacto', onTocar });
    act(() => { todos(r, 'Pressable')[0].props.onPress(); });
    expect(onTocar).toHaveBeenCalledTimes(1);
  });
});

describe('campos com − e + (com provedor "passos")', () => {
  it('carga e repetições têm − e + de 48 dp com rótulos próprios', () => {
    const e = edicao();
    const r = render({ edicao: e }, 'passos');
    for (const [rotulo, nome, direcao] of [
      ['Diminuir carga, série 2', 'carga', -1], ['Aumentar carga, série 2', 'carga', 1],
      ['Diminuir repetições, série 2', 'reps', -1], ['Aumentar repetições, série 2', 'reps', 1],
    ] as const) {
      const botao = porRotulo(r, rotulo);
      expect(botao.props.accessibilityRole).toBe('button');
      expect(estiloDe(botao).width).toBe(48);
      expect(estiloDe(botao).height).toBe(48);
      act(() => { botao.props.onPress(); });
      expect(e.onPasso).toHaveBeenLastCalledWith(nome, direcao);
    }
    expect(todos(r, 'PickerCarousel')).toHaveLength(0);
    expect(textos(r)).toContain('Carga (kg)');
  });

  it('o campo central seleciona tudo ao focar, com o teclado certo, e digitar chama onMudar', () => {
    const e = edicao();
    const r = render({ edicao: e }, 'passos');
    const carga = campo(r, 'Carga (kg), série 2');
    const reps = campo(r, 'Repetições, série 2');
    expect([carga.props.keyboardType, reps.props.keyboardType]).toEqual(['decimal-pad', 'number-pad']);
    expect([carga.props.selectTextOnFocus, reps.props.selectTextOnFocus]).toEqual([true, true]);
    act(() => { carga.props.onChangeText('42,5'); });
    expect(e.onMudar).toHaveBeenLastCalledWith('carga', '42,5');
    act(() => { reps.props.onChangeText('9'); });
    expect(e.onMudar).toHaveBeenLastCalledWith('reps', '9');
  });

  it.each([['41.3', '41,3'], [41.3, '41,3'], ['', '']])('em pt-BR a carga %s aparece como "%s"', (carga, esperado) => {
    const e = edicao();
    const r = render({ edicao: { ...e, valores: { ...e.valores, carga } } }, 'passos');
    expect(campo(r, 'Carga (kg), série 2').props.value).toBe(esperado);
  });

  it('só repetições: um campo', () => {
    const e = edicao();
    const r = render({ tipo: 'reps_only', edicao: e }, 'passos');
    expect(todos(r, 'TextInput')).toHaveLength(1);
    act(() => { campo(r, 'Repetições, série 2').props.onChangeText('12'); });
    expect(e.onMudar).toHaveBeenLastCalledWith('repsSo', '12');
    act(() => { porRotulo(r, 'Aumentar repetições, série 2').props.onPress(); });
    expect(e.onPasso).toHaveBeenLastCalledWith('reps', 1);
  });
});

describe('seletor rolante (sem provedor)', () => {
  it('mostra os seletores com "Digitar" e sem − e +', () => {
    const e = edicao();
    const r = render({ edicao: e });
    const [carga, reps] = todos(r, 'PickerCarousel');
    expect(carga.props.count).toBe(KG_VALUES.length);
    expect(carga.props.selectedIndex).toBe(kgToIndex(40));
    expect(reps.props.count).toBe(30);
    expect(porRotulo(r, 'Aumentar carga, série 2')).toBeUndefined();
    act(() => { carga.props.onChangeIndex(3); });
    expect(e.seletor.onRolar).toHaveBeenLastCalledWith('carga', 3);
    act(() => { porRotulo(r, 'Digitar: Carga (kg), série 2').props.onPress(); });
    expect(e.seletor.onTrocarModo).toHaveBeenLastCalledWith('carga');
  });

  it('em modo digitado tem "Rolar" e os ajustes de ±kg', () => {
    const e = edicao();
    e.seletor = { ...e.seletor, carga: { modo: 'text', indice: 0 }, reps: { modo: 'text', indice: 0 } };
    const r = render({ edicao: e });
    expect(todos(r, 'PickerCarousel')).toHaveLength(0);
    expect(todos(r, 'TextInput')).toHaveLength(2);
    expect(textos(r)).toContain('Rolar');
    const mais = todos(r, 'Pressable').find((p) => p.findAllByType('Text' as never).some((n) => conteudo(n) === '+2,5'))!;
    act(() => { mais.props.onPress(); });
    expect(e.seletor.onAjustarCarga).toHaveBeenLastCalledWith(2.5);
  });
});

describe('tipos sem carga × repetições', () => {
  it.each<['passos' | 'seletor']>([['passos'], ['seletor']])('tempo (%s): um campo de segundos', (modo) => {
    const e = edicao();
    const r = render({ tipo: 'hold', edicao: e }, modo);
    expect(todos(r, 'TextInput')).toHaveLength(1);
    expect(textos(r)).toContain('Duração (segundos)');
    act(() => { todos(r, 'TextInput')[0].props.onChangeText('45'); });
    expect(e.onMudar).toHaveBeenLastCalledWith('hold', '45');
  });

  it('cardio: minutos, segundos, intensidade e distância, nessa ordem', () => {
    const e = edicao();
    const r = render({ tipo: 'cardio', edicao: e }, 'passos');
    const campos = todos(r, 'TextInput');
    expect(campos.map((n) => n.props.value)).toEqual(['10', '30', '5', '800']);
    campos.forEach((n) => act(() => { n.props.onChangeText('1'); }));
    expect((e.onMudar as ReturnType<typeof vi.fn>).mock.calls.map(([nome]) => nome))
      .toEqual(['duracaoMin', 'duracaoSeg', 'intensidade', 'distancia']);
  });

  it.each<[TipoDeRegistro, number]>([['reps_only', 2], ['hold', 2]])('%s com carga opcional soma o campo de carga', (tipo, quantos) => {
    const e = edicao();
    const r = render({ tipo, cargaOpcional: true, edicao: { ...e, valores: { ...e.valores, carga: '' } } }, 'passos');
    expect(todos(r, 'TextInput')).toHaveLength(quantos);
    const carga = campo(r, 'Carga (kg), opcional');
    expect(carga.props.placeholder).toBe('Sem carga');
    act(() => { carga.props.onChangeText('5'); });
    expect(e.onMudar).toHaveBeenLastCalledWith('carga', '5');
  });
});

describe('bloqueada e erro', () => {
  it.each<[TipoDeRegistro, boolean, 'passos' | 'seletor']>([
    ['reps_load', false, 'passos'], ['reps_load', false, 'seletor'], ['reps_only', true, 'passos'],
    ['hold', true, 'seletor'], ['cardio', false, 'passos'],
  ])('%s (carga opcional %s, %s): bloqueada desabilita tudo', (tipo, cargaOpcional, modo) => {
    const r = render({ tipo, cargaOpcional, edicao: edicao({ bloqueada: true }) }, modo);
    for (const entrada of todos(r, 'TextInput')) expect(entrada.props.editable).toBe(false);
    for (const botao of todos(r, 'Pressable')) expect(botao.props.disabled).toBe(true);
    for (const seletor of todos(r, 'PickerCarousel')) expect(seletor.parent!.parent!.props.pointerEvents).toBe('none');
  });

  it.each<[TipoDeRegistro, EdicaoDaSerie['erro'] & object, string]>([
    ['reps_load', { campo: 'carga', texto: 'Carga inválida' }, 'Carga (kg), série 2'],
    ['reps_load', { campo: 'repeticoes', texto: 'Reps inválidas' }, 'Repetições, série 2'],
    ['hold', { campo: 'duracao', texto: 'Duração inválida' }, 'Duração (segundos), série 2'],
    ['cardio', { campo: 'intensidade', texto: 'Intensidade inválida' }, 'Intensidade, série 2'],
    ['cardio', { campo: 'distancia', texto: 'Distância inválida' }, 'Distância (m), série 2'],
  ])('%s: o erro de %j fica no campo certo', (tipo, erro, rotulo) => {
    const r = render({ tipo, estado: 'erro', edicao: edicao({ erro }) }, 'passos');
    const alertas = todos(r, 'Text').filter((n) => n.props.accessibilityRole === 'alert');
    expect(alertas.map(conteudo)).toEqual([erro.texto]);
    expect(estiloDe(campo(r, rotulo)).borderColor).toBe('error');
    expect(todos(r, 'TextInput').filter((n) => estiloDe(n).borderColor === 'error')).toHaveLength(1);
  });
});

describe('empilhamento pela largura medida', () => {
  it('lado a lado a partir de 296 dp, empilhados abaixo', () => {
    const r = render({ edicao: edicao() }, 'passos');
    medirCampos(r, 296);
    expect(direcaoDosCampos(r)).toBe('row');
    medirCampos(r, 280);
    expect(direcaoDosCampos(r)).toBe('column');
  });

  it('com fonte grande (rótulo mais alto) empilha mesmo com largura de sobra', () => {
    const r = render({ edicao: edicao() }, 'passos');
    medirCampos(r, 340);
    const rotulo = todos(r, 'Text').find((n) => conteudo(n) === 'Carga (kg)')!;
    act(() => { rotulo.props.onLayout({ nativeEvent: { layout: { width: 80, height: 21 } } }); });
    expect(direcaoDosCampos(r)).toBe('column');
  });
});
