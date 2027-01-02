import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import { valoresDaSerieFeita } from '../edicaoDaSerieFeita';

import type { EdicaoDaSerie } from './CamposDaSerie';
import { ModoDeEntradaContext } from './ModoDeEntradaContext';
import { TabelaDeSeries, type TabelaDeSeriesProps } from './TabelaDeSeries';

/** #315, fatia 6: a tabela de séries e as ações da série feita, fora da tela. */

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
const voltar = vi.hoisted(() => ({ aberto: false, fechar: (() => {}) as () => void }));
vi.mock('../../shared/voltar', () => ({
  useFecharComVoltar: (aberto: boolean, fechar: () => void) => { voltar.aberto = aberto; voltar.fechar = fechar; },
}));

const serie = (ordem: number, over: Partial<SerieComSegmentos> = {}): SerieComSegmentos => ({
  id: `s${ordem}`, sessaoExercicioId: 'se', tipoSerie: 'valida', ordem, cargaKg: 42.5, repeticoes: 10,
  observacao: null, duracaoSegundos: null, distanciaMetros: null, intensidade: null, segmentos: [], ...over,
});
const HISTORICO: ExecucaoExercicio[] = [{
  sessaoTreinoId: 'antes', dataExecucao: '2026-12-20T10:00:00Z', nomeSnapshot: 'Supino',
  series: [1, 2, 3].map((ordem) => ({ id: `a${ordem}`, ordem, tipoSerie: 'valida' as const, cargaKg: 40, repeticoes: 10, observacao: null })),
}];

const edicao = (over: Partial<EdicaoDaSerie['valores']> = {}): EdicaoDaSerie => ({
  valores: { carga: '45', repeticoes: '8', minutos: '', segundos: '', intensidade: '', distancia: '', ...over },
  locale: 'pt-BR', onMudar: vi.fn(), onPasso: vi.fn(),
  seletor: {
    carga: { modo: 'text', indice: 0 }, reps: { modo: 'text', indice: 0 }, pediuDigitar: false,
    onRolar: vi.fn(), onTrocarModo: vi.fn(), onAjustarCarga: vi.fn(),
  },
  bloqueada: false, erro: null,
});
/** A edição da série 1, com os valores dela mais a mudança pedida. */
const editando = (mudanca: Partial<EdicaoDaSerie['valores']> = {}, feita = serie(1)) =>
  ({ serieId: feita.id, edicao: edicao({ ...valoresDaSerieFeita('reps_load', feita), ...mudanca }) });

function montar(over: Partial<TabelaDeSeriesProps> = {}) {
  const props: TabelaDeSeriesProps = {
    series: [serie(1), serie(2)], meta: 4, historico: HISTORICO, tipo: 'reps_load', cargaOpcional: false,
    locale: 'pt-BR', realizado: false, atual: edicao(), emEdicao: null,
    onEditar: vi.fn(), onApagar: vi.fn(), onSalvarEdicao: vi.fn(), onCancelarEdicao: vi.fn(), ...over,
  };
  const elemento = (p: TabelaDeSeriesProps) =>
    createElement(ModoDeEntradaContext.Provider, { value: 'passos' }, createElement(TabelaDeSeries, p));
  let r!: ReactTestRenderer;
  act(() => { r = TestRenderer.create(elemento(props)); });
  const atualizar = (mais: Partial<TabelaDeSeriesProps>) => act(() => { r.update(elemento({ ...props, ...mais })); });
  return { r, props, atualizar };
}

const todos = (r: ReactTestRenderer, tipo: string) => r.root.findAllByType(tipo as never);
const conteudo = (no: ReactTestInstance) => no.children.filter((c) => typeof c === 'string').join('');
const textos = (r: ReactTestRenderer) => todos(r, 'Text').map(conteudo).join(' · ');
const rotulos = (r: ReactTestRenderer) =>
  r.root.findAll((n) => typeof n.type === 'string' && typeof n.props.accessibilityLabel === 'string')
    .map((n) => n.props.accessibilityLabel as string);
const botao = (r: ReactTestRenderer, inicio: string) =>
  todos(r, 'Pressable').find((p) => String(p.props.accessibilityLabel).startsWith(inicio));
const tocar = (r: ReactTestRenderer, inicio: string) => act(() => { botao(r, inicio)!.props.onPress(); });
const estiloDe = (no: ReactTestInstance) => {
  const estilo = typeof no.props.style === 'function' ? no.props.style({ pressed: false }) : no.props.style;
  return Object.assign({}, ...[estilo].flat(3).filter(Boolean)) as Record<string, number | string>;
};
const alertas = (r: ReactTestRenderer) => todos(r, 'Text').filter((n) => n.props.accessibilityRole === 'alert').map(conteudo);
const AVISO = 'Salve ou cancele esta edição antes de abrir outra série.';

describe('TabelaDeSeries: desenho', () => {
  it('tem cabeçalho de colunas que não é botão', () => {
    const { r } = montar();
    const cabecalho = r.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'cabecalho-da-tabela')[0];
    expect(cabecalho.findAllByType('Text' as never).map(conteudo)).toEqual(['Série', 'Última vez', 'Hoje']);
    expect(cabecalho.findAllByType('Pressable' as never)).toHaveLength(0);
    expect(cabecalho.props.accessibilityRole).toBeUndefined();
  });

  it('uma linha por série, feitas, atual aberta e futuras até a meta', () => {
    const { r } = montar();
    for (const pedaco of ['Série 1', 'Série 2', 'Série 3', 'Série 4', '42,5 kg × 10', '40 kg × 10', '✓ feita', 'atual', 'a fazer', '—']) {
      expect(textos(r)).toContain(pedaco);
    }
    expect(todos(r, 'TextInput').map((n) => n.props.accessibilityLabel))
      .toEqual(['Carga (kg), série 3', 'Repetições, série 3']);
  });

  it('cada linha se lê com última vez, hoje e recorde; a não tocável não é botão', () => {
    const { r } = montar();
    expect(rotulos(r)).toContain('Série 1, última vez 40 kg × 10, hoje 42,5 kg × 10, recorde, feita, ↑ acima');
    expect(rotulos(r)).toContain('Série 4, a fazer');
    expect(botao(r, 'Série 4')).toBeUndefined();
    const futura = r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === 'Série 4, a fazer')[0];
    expect(futura.props.accessible).toBe(true);
    expect(futura.props.accessibilityRole).toBeUndefined();
  });

  it('todo alvo de toque tem 48 dp', () => {
    const { r } = montar({ emEdicao: editando() });
    const alvos = todos(r, 'Pressable');
    expect(alvos.length).toBeGreaterThan(5);
    for (const alvo of alvos) {
      const estilo = estiloDe(alvo);
      expect(Number(estilo.minHeight ?? estilo.height)).toBeGreaterThanOrEqual(48);
    }
  });

  it('nenhum botão da linha usa o laranja cheio do rodapé', () => {
    const { r } = montar({ emEdicao: editando() });
    for (const alvo of todos(r, 'Pressable')) expect(estiloDe(alvo).backgroundColor).not.toBe('accent');
  });

  it('concluído: só as feitas, sem nada tocável', () => {
    const { r } = montar({ realizado: true });
    expect(textos(r)).not.toContain('Série 3');
    expect(todos(r, 'Pressable')).toHaveLength(0);
    expect(todos(r, 'TextInput')).toHaveLength(0);
  });

  it('concluído sem séries não desenha nem o cabeçalho', () => {
    expect(montar({ realizado: true, series: [] }).r.toJSON()).toBeNull();
  });
});

describe('TabelaDeSeries: editar a série feita', () => {
  it('um toque na linha feita pede a edição daquela série', () => {
    const { r, props } = montar();
    expect(botao(r, 'Série 2')!.props.accessibilityHint).toBe('Toque para editar');
    tocar(r, 'Série 2');
    expect(props.onEditar).toHaveBeenCalledWith('s2');
  });

  it('a linha em edição abre com os valores dela e a atual fecha: uma aberta por vez', () => {
    const { r } = montar({ emEdicao: editando() });
    expect(todos(r, 'TextInput').map((n) => n.props.accessibilityLabel))
      .toEqual(['Carga (kg), série 1', 'Repetições, série 1']);
    expect(todos(r, 'TextInput').map((n) => n.props.value)).toEqual(['42,5', '10']);
    expect(textos(r)).toContain('editando');
    expect(rotulos(r)).toContain('Série 3, última vez 40 kg × 10, hoje 45 kg × 8, atual');
    expect(botao(r, 'Série 3')!.props.accessibilityHint).toBe('Toque para abrir');
  });

  it('salvar, cancelar e apagar só chamam o callback', () => {
    const { r, props } = montar({ emEdicao: editando() });
    tocar(r, 'Salvar série 1');
    tocar(r, 'Cancelar');
    tocar(r, 'Apagar série 1');
    expect(props.onSalvarEdicao).toHaveBeenCalledWith('s1');
    expect(props.onCancelarEdicao).toHaveBeenCalledTimes(1);
    expect(props.onApagar).toHaveBeenCalledWith('s1');
    expect(textos(r)).toContain('Apagar série');
  });

  it('apagar só aparece na linha aberta', () => {
    expect(botao(montar().r, 'Apagar')).toBeUndefined();
  });

  it.each([['salvando', true], ['apagando', false]])('%s: botões travados e toques em outra linha ignorados', (acao, diz) => {
    const { r, props } = montar({ emEdicao: { ...editando(), [acao]: true } });
    for (const inicio of ['Salvar', 'Cancelar', 'Apagar']) expect(botao(r, inicio)!.props.disabled).toBe(true);
    for (const campo of todos(r, 'TextInput')) expect(campo.props.editable).toBe(false);
    expect(textos(r).includes('Salvando')).toBe(diz);
    tocar(r, 'Série 2');
    tocar(r, 'Série 3');
    expect(props.onEditar).not.toHaveBeenCalled();
    expect(props.onCancelarEdicao).not.toHaveBeenCalled();
  });

  it('sem formulário (tipo que ainda não se edita): só apagar e cancelar', () => {
    const { r, props } = montar({ emEdicao: { serieId: 's1', edicao: null } });
    expect(todos(r, 'TextInput')).toHaveLength(0);
    expect(botao(r, 'Salvar')).toBeUndefined();
    expect(textos(r)).toContain('42,5 kg × 10');
    tocar(r, 'Apagar série 1');
    expect(props.onApagar).toHaveBeenCalledWith('s1');
    tocar(r, 'Série 2');
    expect(props.onEditar).toHaveBeenCalledWith('s2');
  });

  it('os extras (degraus) ficam na linha aberta e substituem o texto deles', () => {
    const segmentos = [{ id: 'g', serieId: 's1', ordem: 1, cargaKg: 30, repeticoes: 6, descansoSegundos: null }];
    const feita = serie(1, { segmentos });
    const extrasDaEdicao = vi.fn(() => createElement('Extras'));
    const { r } = montar({ series: [feita], emEdicao: editando({}, feita), extrasDaEdicao });
    expect(todos(r, 'Extras')).toHaveLength(1);
    expect(extrasDaEdicao).toHaveBeenCalledWith(feita);
    expect(textos(r)).not.toContain('30 kg × 6');
  });

  it('o voltar do Android cancela a edição', () => {
    const { props } = montar({ emEdicao: editando() });
    expect(voltar.aberto).toBe(true);
    act(() => { voltar.fechar(); });
    expect(props.onCancelarEdicao).toHaveBeenCalledTimes(1);
    montar();
    expect(voltar.aberto).toBe(false);
  });
});

describe('TabelaDeSeries: tocar em outra série com a edição aberta', () => {
  it('sem mudanças, troca direto (ou volta para a atual)', () => {
    const { r, props } = montar({ emEdicao: editando() });
    tocar(r, 'Série 2');
    expect(props.onEditar).toHaveBeenCalledWith('s2');
    tocar(r, 'Série 3');
    expect(props.onCancelarEdicao).toHaveBeenCalledTimes(1);
    expect(alertas(r)).toEqual([]);
  });

  it.each(['Série 2', 'Série 3'])('com mudanças, %s não descarta: mantém e pede para salvar ou cancelar', (linha) => {
    const onTrocaRecusada = vi.fn();
    const { r, props } = montar({ emEdicao: editando({ carga: '50' }), onTrocaRecusada });
    tocar(r, linha);
    expect(props.onEditar).not.toHaveBeenCalled();
    expect(props.onCancelarEdicao).not.toHaveBeenCalled();
    expect(onTrocaRecusada).toHaveBeenCalledTimes(1);
    expect(alertas(r)).toEqual([AVISO]);
  });

  it('o aviso some ao desfazer a mudança ou ao fechar a edição', () => {
    const { r, atualizar } = montar({ emEdicao: editando({ carga: '50' }) });
    tocar(r, 'Série 2');
    atualizar({ emEdicao: editando() });
    expect(alertas(r)).toEqual([]);
    atualizar({ emEdicao: null });
    atualizar({ emEdicao: editando({ carga: '50' }) });
    expect(alertas(r)).toEqual([]);
  });
});
