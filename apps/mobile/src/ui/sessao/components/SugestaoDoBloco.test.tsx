import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import type { RegraProgressao } from '../../../domain/plano/entities/Plano';
import { RegraDoBlocoContext } from '../../shared/regraDoBloco';

import { SessaoProgressaoContext } from './SessaoProgressaoContext';
import { SugestaoDoBloco } from './SugestaoDoBloco';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);
vi.mock('react-native', () => ({ View: host('View'), Text: host('Text'), StyleSheet: { create: (s: unknown) => s } }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key),
}));
vi.mock('../../shared/i18n/formatters', () => ({ formatNumber: (n: number) => String(n).replace('.', ',') }));

function execucao(sessaoTreinoId: string, dataExecucao: string, cargaKg: number, reps: number[]): ExecucaoExercicio {
  return {
    sessaoTreinoId, dataExecucao,
    series: reps.map((repeticoes, ordem) => ({
      id: `${sessaoTreinoId}-${ordem}`, ordem, cargaKg, repeticoes, tipoSerie: 'valida',
    })),
  } as unknown as ExecucaoExercicio;
}

async function render(regra: RegraProgressao | null, historico: ExecucaoExercicio[] | null) {
  const mapa = historico ? new Map([['se1', historico]]) : null;
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      createElement(RegraDoBlocoContext.Provider, { value: regra },
        createElement(SessaoProgressaoContext.Provider, { value: mapa },
          createElement(SugestaoDoBloco, { sessaoExercicioId: 'se1', repeticoes: 8, repeticoesMax: 12, locale: 'pt-BR' }))),
    );
  });
  return renderer;
}
const textos = (r: ReactTestRenderer) => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children);

const noTeto = [execucao('s2', '2026-12-28T10:00:00.000Z', 20, [12, 12, 12]), execucao('s1', '2026-12-21T10:00:00.000Z', 17.5, [12, 12])];

describe('SugestaoDoBloco', () => {
  it('bateu o teto na última sessão: sugere a próxima carga no piso', async () => {
    expect(textos(await render('dupla', noTeto))).toEqual([
      'plano.sessao.sugestao',
      'plano.sessao.sugestaoValor:22,5,8',
      'plano.sessao.sugestaoMotivo.subir-carga:20,8',
    ]);
  });

  it('usa só a sessão mais recente', async () => {
    const r = await render('dupla', [execucao('s1', '2026-12-21T10:00:00.000Z', 20, [12, 12]), execucao('s2', '2026-12-28T10:00:00.000Z', 20, [10, 9])]);
    expect(textos(r).slice(1)).toEqual(['plano.sessao.sugestaoValor:20,10', 'plano.sessao.sugestaoMotivo.subir-reps:20,10']);
  });

  it('semana de deload: 60% da carga', async () => {
    expect(textos(await render('deload', noTeto)).slice(1)).toEqual([
      'plano.sessao.sugestaoValor:12,8',
      'plano.sessao.sugestaoMotivo.deload:20,8',
    ]);
  });

  it('não aparece sem regra, em bloco livre, sem histórico ou sem sessão anterior', async () => {
    expect((await render(null, noTeto)).toJSON()).toBeNull();
    expect((await render('livre', noTeto)).toJSON()).toBeNull();
    expect((await render('dupla', null)).toJSON()).toBeNull();
    expect((await render('dupla', [])).toJSON()).toBeNull();
  });
});
