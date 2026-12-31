import type {
  Avaliacao, PaginaItensCompartilhados, PaginaSessoesCompartilhadas, PlanoPrescritoRecebido, PrescricaoRecebida,
  RelatorioCicloRecebido, RelatoriosCicloDoVinculo,
} from '@academia/contracts';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ApiDeAlunos } from '../../api/alunos';

import { AvaliacoesCompartilhadas, AvaliacoesRegistradas } from './BlocoAvaliacoes';
import { FichasPublicadas, PlanosPublicados } from './BlocoPlano';
import { ConteudoDosRelatorios } from './BlocoRelatorio';
import { ConteudoSessoes } from './BlocoSessoes';
import type { EstadoDaConsulta } from './consulta';
import { ResumoDoAluno } from './ResumoDoAluno';

const pronto = <T>(dados: T): EstadoDaConsulta<T> => ({ dados, carregando: false, falha: null });
const carregando = { dados: null, carregando: true, falha: null };
const comFalha = { dados: null, carregando: false, falha: 'Sem acesso.' };
const nada = () => {};
function html<P extends object>(componente: FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(componente, props));
}

const sessoes = (over: Partial<PaginaSessoesCompartilhadas> = {}): PaginaSessoesCompartilhadas =>
  ({ autorizado: true, periodo: null, retorno: null, sessoes: [], proximoCursor: null, ...over });
const sessao = (n: number) => ({
  id: `s${n}`, concluidaEm: '2026-12-02T12:00:00.000Z', nomeFicha: `Ficha ${n}`, exercicios: [{ exercicioId: 'e', nome: 'Supino' }],
  registros: [{ exercicioId: 'e', repeticoes: 10, cargaKg: 40, duracaoSegundos: null }],
});
const verSessoes = (estado: EstadoDaConsulta<PaginaSessoesCompartilhadas>, visiveis = 1) =>
  html(ConteudoSessoes, { estado, visiveis, onTentar: nada, onMais: nada });

const relatorio: RelatorioCicloRecebido = {
  planoId: 'p', versao: 1, nomePlano: 'Base', atualizadoEm: '2026-12-20T12:00:00.000Z', estado: 'em-andamento',
  inicio: '2026-12-01', fim: null, ate: '2026-12-20', semanasDecorridas: 3, totalSemanas: null,
  aderencia: { feitos: 4, previstos: 5, cumpridos: 4, percentual: 80 }, semanas: [], blocos: [], totalSeries: 36,
  volume: [{ grupo: 'Biceps', series: 9 }], cargas: [{ nome: 'Supino', primeiraKg: 40, melhorKg: 45, sessoes: 3 }],
  medidas: [{ chave: 'peso', inicial: { valor: 70, data: '2026-12-01' }, final: null }],
};
const verRelatorios = (estado: EstadoDaConsulta<RelatoriosCicloDoVinculo>) => html(ConteudoDosRelatorios, { estado, onTentar: nada });

describe('bloco de sessões', () => {
  it('não compartilhado, vazio, carregando e falha', () => {
    expect(verSessoes(pronto(sessoes({ autorizado: false })))).toContain('O aluno não compartilhou sessões');
    expect(verSessoes(pronto(sessoes()))).toContain('Nenhuma sessão concluída no período.');
    expect(verSessoes(carregando)).toContain('Carregando…');
    const falha = verSessoes(comFalha);
    expect(falha).toContain('Sem acesso.');
    expect(falha).toContain('Tentar novamente');
    expect(falha).not.toContain('não compartilhou');
  });

  it('mostra só as visíveis e oferece carregar mais', () => {
    const duas = pronto(sessoes({ sessoes: [sessao(1), sessao(2)] }));
    expect(verSessoes(duas)).toContain('Supino: 10 reps · 40 kg');
    expect(verSessoes(duas)).not.toContain('Ficha 2');
    expect(verSessoes(duas)).toContain('Carregar mais');
    expect(verSessoes(duas, 10)).toContain('Ficha 2');
    expect(verSessoes(duas, 10)).not.toContain('Carregar mais');
  });
});

describe('bloco do relatório do ciclo', () => {
  it('distingue não compartilhado, sem relatório e falha', () => {
    expect(verRelatorios(pronto({ compartilhando: false, relatorios: [] }))).toContain('O aluno não compartilha o relatório do ciclo.');
    expect(verRelatorios(pronto({ compartilhando: true, relatorios: [] }))).toContain('nenhum relatório chegou ainda');
    expect(verRelatorios(comFalha)).toContain('Tentar novamente');
  });

  it('mostra a data da última atualização e os números', () => {
    const saida = verRelatorios(pronto({ compartilhando: true, relatorios: [relatorio] }));
    expect(saida).toContain('Atualizado em 20/12/2026');
    expect(saida).toContain('80% (4 de 5 dias previstos)');
    expect(saida).toContain('Bíceps: 9 séries');
    expect(saida).toContain('Peso: 70 kg (01/12/2026) → sem medição');
  });
});

describe('bloco de avaliações', () => {
  const itens = (pagina: PaginaItensCompartilhados, over: Partial<EstadoDaConsulta<PaginaItensCompartilhados>> = {}) =>
    html(AvaliacoesCompartilhadas, {
      estado: { ...pronto(pagina), ...over }, onTentar: nada, onMais: nada, detalhe: (item) => `item-${item.id}`,
    });
  const item = { tipo: 'avaliacao' as const, id: 'a1', concedidoEm: '', data: '2026-12-01', revisao: 1, formato: null, tamanho: null };

  it('registradas: números, rascunho, vazio e falha', () => {
    const avaliacao = { id: 'a', data: '2026-12-01', publicadaEm: null, pesoKg: 70, objetivos: 'texto livre' } as Avaliacao;
    const ver = (estado: EstadoDaConsulta<Avaliacao[]>) => html(AvaliacoesRegistradas, { estado, onTentar: nada });
    const saida = ver(pronto([avaliacao]));
    expect(saida).toContain('Avaliação de 01/12/2026 · Rascunho');
    expect(saida).toContain('70 kg');
    expect(saida).not.toContain('texto livre');
    expect(ver(pronto<Avaliacao[]>([]))).toContain('Nenhuma avaliação registrada.');
    expect(ver(comFalha)).toContain('Tentar novamente');
  });

  it('compartilhadas: vazio, paginação, fotos fora e falha', () => {
    expect(itens({ itens: [], proximoCursor: null })).toContain('O aluno não compartilhou avaliações');
    const soFotos = itens({ itens: [{ ...item, id: 'f1', tipo: 'foto' }], proximoCursor: 'c' });
    expect(soFotos).not.toContain('item-f1');
    expect(soFotos).toContain('Carregar mais');
    expect(itens({ itens: [item], proximoCursor: null })).toContain('item-a1');
    const falhaNaSegunda = itens({ itens: [item], proximoCursor: 'c' }, { falha: 'Sem resposta.' });
    expect(falhaNaSegunda).toContain('item-a1');
    expect(falhaNaSegunda).toContain('Tentar novamente');
    expect(falhaNaSegunda).not.toContain('Carregar mais');
  });
});

describe('bloco de plano e fichas', () => {
  it('plano com blocos e ficha indisponível; vazio e falha', () => {
    const plano: PlanoPrescritoRecebido = {
      id: 'p', vinculoId: 'v', nomePersonal: 'P', versao: 3, publicadoEm: '2026-12-10T12:00:00.000Z', nome: 'Periodização',
      blocos: [{ nome: 'Base', objetivo: 'forca', semanas: 4, regra: 'linear', dias: [{ dia: 'seg', prescricaoId: 'f', nome: 'Treino A', indisponivel: true }] }],
    };
    const ver = (estado: EstadoDaConsulta<PlanoPrescritoRecebido[]>) => html(PlanosPublicados, { estado, onTentar: nada });
    const saida = ver(pronto([plano]));
    expect(saida).toContain('Base · Força · 4 sem. · Carga linear');
    expect(saida).toContain('Seg: Treino A (indisponível)');
    expect(ver(pronto<PlanoPrescritoRecebido[]>([]))).toContain('Nenhum plano publicado');
    expect(ver(comFalha)).toContain('Tentar novamente');
  });

  it('fichas com recomendação e situação; vazio e falha', () => {
    const ficha = {
      id: 'f', nome: 'Treino A', versao: 2, publicadaEm: '2026-12-10T12:00:00.000Z', retiradaEm: '2026-12-11T12:00:00.000Z',
      exercicios: [{ id: 'e', nome: 'Supino', tipo: 'reps_load', recomendacao: { series: 3 }, instrucoes: 'Devagar' }],
    } as PrescricaoRecebida;
    const ver = (estado: EstadoDaConsulta<PrescricaoRecebida[]>) => html(FichasPublicadas, { estado, onTentar: nada });
    const saida = ver(pronto([ficha]));
    expect(saida).toContain('Ficha retirada');
    expect(saida).toContain('Supino: 3 séries');
    expect(saida).toContain('Devagar');
    expect(ver(pronto<PrescricaoRecebida[]>([]))).toContain('Nenhuma ficha publicada');
    expect(ver(comFalha)).toContain('Tentar novamente');
  });
});

describe('página do aluno', () => {
  it('tem os quatro blocos e nenhuma ação de escrita', () => {
    const saida = html(ResumoDoAluno, {
      api: { sessoes: vi.fn() } as unknown as ApiDeAlunos, onVoltar: nada,
      vinculo: {
        id: 'v', papel: 'personal', nome: 'Ana', estado: 'ativo', iniciadoEm: '2026-10-02T12:00:00.000Z', encerradoEm: null, encerradoPor: null,
      },
    });
    for (const titulo of ['Sessões recentes', 'Relatório do ciclo', 'Avaliações e medidas', 'Plano e fichas']) {
      expect(saida).toContain(`<h3>${titulo}</h3>`);
    }
    expect(saida.match(/<button/g)).toHaveLength(1);
  });
});
