import type { PlanoPrescritoRecebido, RelatoriosCicloDoVinculo } from '@academia/contracts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ErroDaApi } from '../../api/cliente';
import { type ApiDePrescricoes, criarApiDePrescricoes } from '../../api/prescricoes';
import type { EstadoDaConsulta } from '../alunos/consulta';
import { Rascunhos } from '../fichas/rascunhos';

import { FormularioDoPlano } from './EditorDoPlano';
import { type EscolhaDaPosicao, posicaoEscolhida, posicaoSugerida, type SituacaoDoAluno, situacaoDoAluno } from './posicao';
import { PublicacaoDoPlano } from './publicacao';
import { alterarBloco, moverBloco, rascunhoDoPlano, removerBloco } from './rascunho';

const bloco = (nome: string, semanas: number | null = 4) => ({ nome, objetivo: 'livre', semanas, regra: 'livre', dias: [] });
const publicado = {
  id: 'p', nome: 'C', versao: 2, blocos: [bloco('A'), bloco('B'), bloco('C')],
} as unknown as PlanoPrescritoRecebido;
const faixa = (nome: string, de: number, ate: number | null = de + 3) => ({ nome, objetivo: 'livre', semanaInicial: de, semanaFinal: ate });
const relatorios = (over: object = {}) => ({
  compartilhando: true,
  relatorios: [{ planoId: 'p', inicio: '2027-01-04', atualizadoEm: '2027-02-09T12:00:00.000Z', blocos: [faixa('A', 1), faixa('B', 5), faixa('C', 9)], ...over }],
}) as unknown as RelatoriosCicloDoVinculo;
const HOJE = new Date(2027, 1, 10, 12);
const consulta = <T>(dados: T | null, falha: string | null = null): EstadoDaConsulta<T> => ({ dados, carregando: false, falha });
const situacao = (over: object = {}) => situacaoDoAluno(consulta(relatorios(over)), 'p', HOJE);
const igual = rascunhoDoPlano(publicado);
const semA = removerBloco(igual, 'b1');

describe('situação do aluno', () => {
  it('conta a posição de hoje pela data de início do relatório', () => {
    expect(situacao()).toMatchObject({ tipo: 'posicao', indice: 1, nome: 'B', semana: 2 });
    expect(situacao({ blocos: [faixa('A', 1), faixa('B', 5, null)], inicio: '2026-01-05' })).toMatchObject({ nome: 'B', semana: 54 });
  });

  it('diz por que a posição não é conhecida', () => {
    const tipo = (estado: EstadoDaConsulta<RelatoriosCicloDoVinculo>) => situacaoDoAluno(estado, 'p', HOJE).tipo;
    expect(tipo(consulta<RelatoriosCicloDoVinculo>(null))).toBe('consultando');
    expect(tipo(consulta<RelatoriosCicloDoVinculo>(null, 'x'))).toBe('falha');
    expect(tipo(consulta({ compartilhando: false, relatorios: [] }))).toBe('nao-compartilha');
    expect(tipo(consulta({ compartilhando: true, relatorios: [] }))).toBe('sem-relatorio');
    expect(situacao({ inicio: '2027-03-01' }).tipo).toBe('nao-iniciado');
    expect(situacao({ inicio: '2026-01-05' }).tipo).toBe('encerrado');
  });

  it('sugere o mesmo bloco e semana só quando ainda fazem sentido', () => {
    expect(posicaoEscolhida(posicaoSugerida(situacao(), publicado, semA), semA)).toEqual({ bloco: 0, semana: 2 });
    expect(posicaoSugerida(situacao(), publicado, removerBloco(igual, 'b2'))).toBeNull();
    expect(posicaoSugerida(situacao(), publicado, alterarBloco(igual, 'b2', { semanas: '1' }))).toBeNull();
    expect(posicaoSugerida(situacao({ blocos: [faixa('Z', 1), faixa('B', 5), faixa('C', 9)] }), publicado, semA)).toBeNull();
    expect(posicaoSugerida({ tipo: 'encerrado' }, publicado, semA)).toBeNull();
  });

  it('só aceita semana que existe no bloco', () => {
    for (const semana of ['', '0', '5', '1.5']) expect(posicaoEscolhida({ chave: 'b2', semana }, semA)).toBeNull();
    expect(posicaoEscolhida({ chave: 'b1', semana: '1' }, semA)).toBeNull();
    expect(posicaoEscolhida({ chave: 'b2', semana: '99' }, alterarBloco(semA, 'b2', { semanas: '' }))).toEqual({ bloco: 0, semana: 99 });
  });
});

function publicacaoDe() {
  const itens = new Map<string, string>();
  const armazem = {
    get length() { return itens.size; }, key: () => null, getItem: (c: string) => itens.get(c) ?? null,
    setItem: (c: string, v: string) => { itens.set(c, v); }, removeItem: (c: string) => { itens.delete(c); },
  };
  const atualizarPlano = vi.fn().mockResolvedValue({});
  const publicacao = new PublicacaoDoPlano(
    { api: { atualizarPlano } as unknown as ApiDePrescricoes, rascunhos: new Rascunhos(armazem, 'c') }, 'v', publicado,
  );
  publicacao.disponiveis = [];
  return { publicacao, atualizarPlano };
}

describe('publicar a versão nova', () => {
  it('com blocos mexidos, só envia depois da escolha', async () => {
    const { publicacao, atualizarPlano } = publicacaoDe();
    publicacao.alterar((plano) => removerBloco(plano, 'b1'));
    await publicacao.publicar();
    await publicacao.confirmar();
    expect(atualizarPlano).not.toHaveBeenCalled();
    publicacao.posicao = { bloco: 0, semana: 2 };
    await publicacao.confirmar();
    expect(atualizarPlano.mock.calls[0][1]).toMatchObject({ versaoBase: 2, posicaoDoAluno: { bloco: 0, semana: 2 } });
  });

  it('reordenar também pede; escolha fora dos blocos não vale', async () => {
    const { publicacao, atualizarPlano } = publicacaoDe();
    publicacao.alterar((plano) => moverBloco(plano, 'b1', 1));
    publicacao.posicao = { bloco: 3, semana: 1 };
    await publicacao.publicar();
    await publicacao.confirmar();
    expect(atualizarPlano).not.toHaveBeenCalled();
  });

  it('sem mexer nos blocos, não envia posição mesmo que uma tenha ficado escolhida', async () => {
    const { publicacao, atualizarPlano } = publicacaoDe();
    publicacao.posicao = { bloco: 0, semana: 1 };
    publicacao.alterar((plano) => ({ ...plano, nome: 'Outro' }));
    await publicacao.publicar();
    await publicacao.confirmar();
    expect(atualizarPlano.mock.calls[0][1]).not.toHaveProperty('posicaoDoAluno');
  });
});

describe('a API pede a posição que a tela não pediu', () => {
  const recusa = new ErroDaApi(400, 'Os blocos mudaram.', 'POSICAO_DO_ALUNO_OBRIGATORIA');

  it('reabre a confirmação, exige a escolha e reenvia com ela', async () => {
    const { publicacao, atualizarPlano } = publicacaoDe();
    atualizarPlano.mockRejectedValueOnce(recusa);
    // Só nomes: a tela não vê mudança nos blocos.
    publicacao.alterar((plano) => alterarBloco(alterarBloco(plano, 'b1', { nome: 'Adaptação' }), 'b2', { nome: 'A' }));
    await publicacao.publicar();
    await publicacao.confirmar();
    expect(publicacao.estado).toMatchObject({ fase: 'confirmando', falha: 'Os blocos mudaram.' });
    expect(publicacao.servidorPediuPosicao).toBe(true);
    await publicacao.confirmar();
    expect(atualizarPlano).toHaveBeenCalledTimes(1);
    publicacao.posicao = { bloco: 1, semana: 3 };
    await publicacao.confirmar();
    expect(atualizarPlano.mock.calls[1][1]).toMatchObject({ posicaoDoAluno: { bloco: 1, semana: 3 } });
    expect(publicacao.estado.fase).toBe('publicada');
  });

  it('outra recusa volta para a edição', async () => {
    const { publicacao, atualizarPlano } = publicacaoDe();
    atualizarPlano.mockRejectedValueOnce(new ErroDaApi(400, 'Ficha indisponível.'));
    await publicacao.publicar();
    await publicacao.confirmar();
    expect(publicacao.estado.fase).toBe('editando');
    expect(publicacao.servidorPediuPosicao).toBe(false);
  });

  it('a tela mostra a escolha com o motivo e trava até escolher', () => {
    const saida = renderToStaticMarkup(createElement(FormularioDoPlano, {
      estado: { rascunho: igual, fase: 'confirmando', falha: null, guardado: 'guardado' }, consulta: consulta([]), publicado,
      situacao: { tipo: 'nao-compartilha' }, exigida: true,
      onTentar: vi.fn(), onAlterar: vi.fn(), onPublicar: vi.fn(), onConfirmar: vi.fn(), onCancelar: vi.fn(),
    }));
    expect(saida).toContain('Onde o aluno continua');
    expect(saida).toContain('O servidor pediu a posição do aluno para esta mudança.');
    expect(saida).toMatch(/<button type="button" class="acao" disabled="">Confirmar nova versão/);
  });

  it('o erro da API traz o código da recusa', async () => {
    const api = criarApiDePrescricoes('/api/v1', async () => new Response(JSON.stringify({ code: 'X', message: 'm' }), { status: 400 }));
    await expect(api.atualizarPlano('p', { nome: 'n', blocos: [], versaoBase: 1 })).rejects.toMatchObject({ status: 400, message: 'm', code: 'X' });
  });
});

describe('confirmação no painel', () => {
  const ver = (rascunho = semA, situacaoDaTela: SituacaoDoAluno = { tipo: 'nao-compartilha' }, escolha: EscolhaDaPosicao | null = null) =>
    renderToStaticMarkup(createElement(FormularioDoPlano, {
      estado: { rascunho, fase: 'confirmando', falha: null, guardado: 'guardado' }, consulta: consulta([]), publicado,
      situacao: situacaoDaTela, escolha, onTentar: vi.fn(), onAlterar: vi.fn(), onPublicar: vi.fn(), onConfirmar: vi.fn(), onCancelar: vi.fn(),
    }));
  const travado = /<button type="button" class="acao" disabled="">Confirmar nova versão/;

  it('sem relatório, explica, não pré-seleciona e trava a confirmação', () => {
    const saida = ver();
    expect(saida).toContain('Onde o aluno continua');
    expect(saida).toContain('Posição atual desconhecida: o aluno não compartilha o relatório do ciclo.');
    expect(saida).toContain('Vale no dia em que ele aplicar a versão nova');
    expect(saida).toContain('<option value="" disabled="" selected="">Escolha o bloco');
    expect(saida).toMatch(travado);
  });

  it('com a posição conhecida, mostra e já escolhe o mesmo bloco e semana', () => {
    const saida = ver(semA, situacao());
    expect(saida).toContain('Posição atual do aluno: bloco B, semana 2');
    expect(saida).toContain('<option value="b2" selected="">Bloco 1: B</option>');
    expect(saida).toMatch(/id="posicao-semana"[^>]*value="2"/);
    expect(saida).not.toMatch(travado);
  });

  it('a escolha do personal vale sobre a sugestão', () => {
    expect(ver(semA, situacao(), { chave: 'b3', semana: '' })).toMatch(travado);
    expect(ver(semA, situacao(), { chave: 'b3', semana: '4' })).not.toMatch(travado);
  });

  it('sem mexer nos blocos, não pergunta', () => {
    const saida = ver(igual, situacao());
    expect(saida).not.toContain('Onde o aluno continua');
    expect(saida).not.toMatch(travado);
  });
});

describe('relatório de quem já teve a posição mudada', () => {
  // Posição adiantada: o primeiro bloco ficou antes do começo do aluno e vem espremido na primeira semana.
  const linha = (nome: string, semanaInicial: number, semanaFinal: number) => ({ nome, objetivo: 'livre', semanaInicial, semanaFinal });
  const relatorio = {
    planoId: 'p', inicio: '2027-01-04', atualizadoEm: '2027-02-08T10:00:00.000Z',
    blocos: [linha('X', 1, 1), linha('Y', 2, 5), linha('Z', 6, 9), linha('X ↩', 1, 5)],
  };
  const situacao = (hoje: string) => situacaoDoAluno(
    consulta({ compartilhando: true, relatorios: [relatorio] } as unknown as RelatoriosCicloDoVinculo), 'p', new Date(`${hoje}T12:00:00`));

  it('ignora as linhas antigas e fica com o bloco de verdade da semana', () => {
    expect(situacao('2027-02-08')).toMatchObject({ tipo: 'posicao', indice: 2, nome: 'Z', semana: 1 });
    expect(situacao('2027-01-04')).toMatchObject({ tipo: 'posicao', indice: 0, nome: 'X' });
    expect((situacao('2027-02-08') as { blocos: unknown[] }).blocos).toHaveLength(3);
  });

  it('depois do último bloco atual, o ciclo está encerrado', () => {
    expect(situacao('2027-03-15')).toEqual({ tipo: 'encerrado' });
  });
});

describe('semana atual de quem foi adiantado dentro do bloco', () => {
  // Aluno na 2ª semana; o personal alongou o A para 6 semanas e o pôs na 4ª: o A começou antes dele.
  const versaoSeis = { ...publicado, versao: 3, blocos: [bloco('A', 6), bloco('B')] } as unknown as PlanoPrescritoRecebido;
  const lido = (blocos: unknown[], versao = 3) => consulta(relatorios({ versao, inicio: '2027-02-01', blocos }));
  const hoje = new Date(2027, 1, 10, 12);
  const cortado = { ...faixa('A ⇤2', 1, 4) };
  const depois = faixa('B', 5);

  it('soma as semanas que a marca diz que ficaram antes', () => {
    const situacao = situacaoDoAluno(lido([cortado, depois]), 'p', hoje);
    expect(situacao).toMatchObject({ tipo: 'posicao', indice: 0, nome: 'A', semana: 4, blocos: [{ nome: 'A', semanas: 6 }, { nome: 'B', semanas: 4 }] });
    const rascunho = rascunhoDoPlano(versaoSeis);
    expect(posicaoSugerida(situacao, versaoSeis, rascunho)).toEqual({ chave: rascunho.blocos[0].chave, semana: '4' });
  });

  it('a duração que o aluno mudou no aparelho não desloca a semana nem deixa sugerir', () => {
    // Bloco publicado com 6 semanas; no aparelho do aluno passou a 10 (8 à frente do começo dele).
    const situacao = situacaoDoAluno(lido([faixa('A ⇤2', 1, 8), faixa('B', 9)]), 'p', hoje);
    expect(situacao).toMatchObject({ tipo: 'posicao', nome: 'A', semana: 4, blocos: [{ nome: 'A', semanas: 10 }, { nome: 'B', semanas: 4 }] });
    expect(posicaoSugerida(situacao, versaoSeis, rascunhoDoPlano(versaoSeis))).toBeNull();
  });

  it('num bloco sem fim a semana é conhecida e a duração não', () => {
    const situacao = situacaoDoAluno(lido([{ ...cortado, semanaFinal: null }]), 'p', hoje);
    expect(situacao).toMatchObject({ semana: 4, blocos: [{ nome: 'A', semanas: null }] });
  });

  it('marca sem número: semana desconhecida, nada sugerido e a tela diz isso', () => {
    const situacao = situacaoDoAluno(lido([faixa('A ⇤', 1, 4), depois]), 'p', hoje);
    expect(situacao).toMatchObject({ tipo: 'posicao', nome: 'A', semana: null, blocos: [{ semanas: null }, { semanas: 4 }] });
    expect(posicaoSugerida(situacao, versaoSeis, rascunhoDoPlano(versaoSeis))).toBeNull();
    const saida = renderToStaticMarkup(createElement(FormularioDoPlano, {
      estado: { rascunho: igual, fase: 'confirmando', falha: null, guardado: 'guardado' }, consulta: consulta([]), publicado,
      situacao, exigida: true, onTentar: vi.fn(), onAlterar: vi.fn(), onPublicar: vi.fn(), onConfirmar: vi.fn(), onCancelar: vi.fn(),
    }));
    expect(saida).toContain('semana desconhecida');
  });

  it('nome publicado terminado como marca é reconhecido sem ela', () => {
    const comSimbolo = { ...publicado, versao: 3, blocos: [bloco('A ↩'), bloco('B')] } as unknown as PlanoPrescritoRecebido;
    const situacao = situacaoDoAluno(lido([faixa('A', 1), depois]), 'p', hoje);
    expect(posicaoSugerida(situacao, comSimbolo, rascunhoDoPlano(comSimbolo))).toMatchObject({ semana: '2' });
  });
});

describe('o pedido do servidor vale para os blocos recusados', () => {
  it('mexer nos blocos tira a escolha obrigatória', async () => {
    const { publicacao, atualizarPlano } = publicacaoDe();
    atualizarPlano.mockRejectedValueOnce(new ErroDaApi(400, 'Os blocos mudaram.', 'POSICAO_DO_ALUNO_OBRIGATORIA'));
    publicacao.alterar((plano) => alterarBloco(plano, 'b1', { nome: 'Adaptação' }));
    await publicacao.publicar();
    await publicacao.confirmar();
    expect(publicacao.servidorPediuPosicao).toBe(true);
    publicacao.alterar((plano) => ({ ...plano, nome: 'Outro nome' }));
    expect(publicacao.servidorPediuPosicao).toBe(true);
    publicacao.alterar((plano) => alterarBloco(plano, 'b1', { nome: 'A' }));
    expect(publicacao.servidorPediuPosicao).toBe(false);
    publicacao.posicao = { bloco: 0, semana: 1 };
    await publicacao.publicar();
    await publicacao.confirmar();
    expect(atualizarPlano.mock.calls[1][1]).not.toHaveProperty('posicaoDoAluno');
  });
});
