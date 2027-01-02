import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import type { SessaoExercicioPrimitives } from '../../../domain/sessoes/entities/SessaoExercicio';
import { type TipoDeRegistro, validarSerie } from '../formularioDaSerie';
import { useFormularioDaSerie } from '../hooks/useFormularioDaSerie';

import { LinhaDeSerie } from './LinhaDeSerie';
import { type ModoDeEntrada, ModoDeEntradaContext } from './ModoDeEntradaContext';
import { SessaoProgressaoContext } from './SessaoProgressaoContext';

/** #315, pré-requisitos da fatia 7: a linha ligada ao estado real pelo hook. */

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) => createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), TextInput: host('TextInput'), ScrollView: host('ScrollView'),
  Pressable: host('Pressable'), StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('./PickerCarousel', () => ({ PickerCarousel: host('PickerCarousel') }));
vi.mock('../hooks/useHistoricoAnteriorDaSessao', () => ({ useHistoricoAnteriorDaSessao: () => ({ historico: null }) }));
vi.mock('../../shared/theme', () => {
  const colors = new Proxy({}, { get: (_t, prop) => String(prop) });
  return { useTheme: () => colors };
});
vi.mock('../../shared/i18n', async () => {
  const core = await import('../../shared/i18n/core');
  return { useT: () => (key: string, opts?: Record<string, unknown>) => core.translate('pt-BR', key, opts) };
});

const exercicio = (over: Record<string, unknown> = {}) => ({
  id: 'se1', exercicioId: 'ex1', trackingTypeSnapshot: 'reps_load', cargaPadrao: null, execucoesRecomendadas: null,
  duracaoRecomendadaSegundos: null, intensidadeRecomendada: null, distanciaRecomendadaMetros: null, ...over,
}) as unknown as SessaoExercicioPrimitives;

const opcional = { exercicioId: 'seed-ex-285', trackingTypeSnapshot: 'reps_only' };

const historico = (cargaKg: number, repeticoes: number): ExecucaoExercicio[] => [{
  sessaoTreinoId: 'x', dataExecucao: '2026-05-01', nomeSnapshot: 'Supino',
  series: [{ id: 'h', tipoSerie: 'valida', cargaKg, repeticoes, observacao: null, ordem: 1 }],
}];

interface Cena {
  ex: SessaoExercicioPrimitives;
  modo?: ModoDeEntrada;
  anteriores?: ExecucaoExercicio[];
  nome?: string;
}

let formulario: ReturnType<typeof useFormularioDaSerie>;
const SEM_SERIES: SerieComSegmentos[] = [];

function Harness({ ex, nome }: Pick<Cena, 'ex' | 'nome'>) {
  formulario = useFormularioDaSerie(ex, SEM_SERIES, 'pt-BR');
  const tipo = ex.trackingTypeSnapshot as TipoDeRegistro;
  const { estado } = formulario;
  return (
    <LinhaDeSerie
      numero={2} nome={nome} tipo={tipo} cargaOpcional={formulario.cargaEhOpcional} estado="atual" formato="aberto"
      anterior={null} hoje={null}
      edicao={{
        valores: formulario.valoresDigitados(), locale: 'pt-BR', onMudar: formulario.mudar, onPasso: formulario.passo,
        seletor: {
          carga: { modo: estado.cargaModo, indice: estado.cargaIndice },
          reps: { modo: estado.repsModo, indice: estado.repsIndice },
          pediuDigitar: estado.pediuDigitar,
          onRolar: () => {}, onTrocarModo: () => {}, onAjustarCarga: formulario.passo,
        },
        bloqueada: false,
        erro: estado.cargaErro ? { campo: 'carga', texto: estado.cargaErro } : null,
      }}
    />
  );
}

const arvore = ({ ex, nome, modo = 'passos', anteriores }: Cena) => (
  <ModoDeEntradaContext.Provider value={modo}>
    <SessaoProgressaoContext.Provider value={anteriores ? new Map([[ex.id, anteriores]]) : null}>
      <Harness ex={ex} nome={nome} />
    </SessaoProgressaoContext.Provider>
  </ModoDeEntradaContext.Provider>
);

function abrir(cena: Cena) {
  let r!: ReactTestRenderer;
  act(() => { r = TestRenderer.create(arvore(cena)); });
  return r;
}
const trocar = (r: ReactTestRenderer, cena: Cena) => act(() => { r.update(arvore(cena)); });

const porRotulo = (r: ReactTestRenderer, rotulo: string) =>
  r.root.findAll((n) => typeof n.type === 'string' && n.props.accessibilityLabel === rotulo)[0];
const campos = (r: ReactTestRenderer) => r.root.findAllByType('TextInput' as never);
const valorDe = (r: ReactTestRenderer, rotulo: string) => porRotulo(r, rotulo).props.value as string;
const tocar = (r: ReactTestRenderer, rotulo: string) => act(() => { porRotulo(r, rotulo).props.onPress(); });
const digitar = (r: ReactTestRenderer, rotulo: string, texto: string) =>
  act(() => { porRotulo(r, rotulo).props.onChangeText(texto); });
const validado = (tipo: TipoDeRegistro = 'reps_load') =>
  validarSerie(tipo, formulario.cargaEhOpcional, formulario.valoresDigitados());

const CARGA = 'Carga (kg), série 2';
const REPS = 'Repetições, série 2';

describe('linha de série ligada ao estado, no modo "passos"', () => {
  it('sem carga prescrita nem histórico mostra "0" e grava 0 kg', () => {
    const r = abrir({ ex: exercicio() });
    expect([valorDe(r, CARGA), valorDe(r, REPS)]).toEqual(['0', '8']);
    expect(validado()).toEqual({ ok: true, valores: { cargaKg: 0, repeticoes: 8 } });
  });

  it('digitar muda o valor exibido e o validado', () => {
    const r = abrir({ ex: exercicio() });
    digitar(r, CARGA, '42,5');
    digitar(r, REPS, '12');
    expect([valorDe(r, CARGA), valorDe(r, REPS)]).toEqual(['42,5', '12']);
    expect(validado()).toEqual({ ok: true, valores: { cargaKg: 42.5, repeticoes: 12 } });
  });

  it('+ e − seguem o passo: 19 → 20 → 22,5 → 20', () => {
    const r = abrir({ ex: exercicio({ cargaPadrao: 19 }) });
    const vistos = ['Aumentar', 'Aumentar', 'Diminuir'].map((acao) => {
      tocar(r, `${acao} carga, série 2`);
      return valorDe(r, CARGA);
    });
    expect(vistos).toEqual(['20', '22,5', '20']);
    tocar(r, 'Aumentar repetições, série 2');
    expect(validado()).toEqual({ ok: true, valores: { cargaKg: 20, repeticoes: 9 } });
  });

  it('o histórico que chega depois preenche o não mexido e respeita o mexido', () => {
    const ex = exercicio();
    const r = abrir({ ex });
    tocar(r, 'Aumentar repetições, série 2');
    trocar(r, { ex, anteriores: historico(41.3, 5) });
    expect([valorDe(r, CARGA), valorDe(r, REPS)]).toEqual(['41,3', '9']);
  });

  it('trocar de exercício reinicia no modo "passos"', () => {
    const r = abrir({ ex: exercicio() });
    tocar(r, 'Aumentar carga, série 2');
    trocar(r, { ex: exercicio({ id: 'se2', cargaPadrao: 22.5, execucoesRecomendadas: 12 }) });
    expect([valorDe(r, CARGA), valorDe(r, REPS)]).toEqual(['22,5', '12']);
    expect(formulario.estado).toMatchObject({ cargaModo: 'text', repsModo: 'text', cargaMexida: false });
  });

  it('o modo que muda com a tela aberta converte o estado, ida e volta', () => {
    const ex = exercicio();
    const r = abrir({ ex, modo: 'seletor' });
    expect(campos(r)).toHaveLength(0);
    trocar(r, { ex, modo: 'passos' });
    expect(valorDe(r, CARGA)).toBe('0');
    tocar(r, 'Aumentar carga, série 2');
    trocar(r, { ex, modo: 'seletor' });
    expect(formulario.estado).toMatchObject({ cargaModo: 'carousel', repsModo: 'carousel' });
    expect(formulario.valoresDigitados().carga).toBe(1);
  });

  it('sem provedor "passos" o + e − não existem e o estado segue no seletor', () => {
    abrir({ ex: exercicio(), modo: 'seletor' });
    expect(formulario.estado).toMatchObject({ cargaModo: 'carousel', cargaTexto: '', repsModo: 'carousel' });
    expect(formulario.estado.passos).toBeUndefined();
  });

  it('"só repetições": o + altera o campo visível', () => {
    const r = abrir({ ex: exercicio({ trackingTypeSnapshot: 'reps_only', execucoesRecomendadas: 10 }) });
    tocar(r, 'Aumentar repetições, série 2');
    expect(valorDe(r, REPS)).toBe('11');
    expect(validado('reps_only')).toEqual({ ok: true, valores: { repeticoes: 11, cargaKg: undefined } });
  });

  it('carga opcional: − e + com vazio valendo "sem carga", e o campo diz a série', () => {
    const r = abrir({ ex: exercicio(opcional) });
    const carga = () => porRotulo(r, 'Carga (kg), opcional');
    expect(carga().props.accessibilityHint).toBe('Carga opcional, série 2');
    tocar(r, 'Diminuir carga opcional, série 2');
    expect(carga().props.value).toBe('');
    tocar(r, 'Aumentar carga opcional, série 2');
    expect(carga().props.value).toBe('1');
    tocar(r, 'Diminuir carga opcional, série 2');
    expect(carga().props.value).toBe('');
  });

  it('carga opcional no grupo diz o exercício', () => {
    const r = abrir({ ex: exercicio(opcional), nome: 'Supino' });
    expect(porRotulo(r, 'Carga (kg), opcional').props.accessibilityHint).toBe('Carga opcional, Supino, série 2');
    expect(porRotulo(r, 'Aumentar carga opcional, Supino, série 2')).toBeDefined();
  });
});

describe('erro no modo "passos"', () => {
  it.each([['carga', 'reps_load'], ['carga', 'reps_only']])('o texto fica abaixo da linha de campos (%s, %s)', (_campo, tipo) => {
    const r = abrir({ ex: exercicio({ trackingTypeSnapshot: tipo, ...(tipo === 'reps_only' ? opcional : {}) }) });
    act(() => { formulario.mostrarCargaInvalida('Uma mensagem de erro bem longa sobre a carga digitada'); });
    const alertas = r.root.findAll((n) => n.type === ('Text' as never) && n.props.accessibilityRole === 'alert');
    expect(alertas).toHaveLength(1);
    const linha = r.root.findAll((n) => typeof n.type === 'string' && n.props.testID === 'campos-da-serie')[0];
    if (linha) expect(linha.findAll((n) => n.props.accessibilityRole === 'alert')).toHaveLength(0);
  });

  it('o campo mantém borda, ícone e a mensagem na dica', () => {
    const r = abrir({ ex: exercicio() });
    act(() => { formulario.mostrarCargaInvalida('Carga inválida'); });
    const campo = porRotulo(r, CARGA);
    expect(campo.props.accessibilityHint).toBe('Carga inválida');
    expect(Object.assign({}, ...[campo.props.style].flat(3).filter(Boolean)).borderColor).toBe('error');
    expect(r.root.findAll((n) => n.type === ('Text' as never) && n.props.children === '!')).toHaveLength(1);
    tocar(r, 'Aumentar carga, série 2');
    expect(r.root.findAll((n) => n.props.accessibilityRole === 'alert')).toHaveLength(0);
  });
});
