import type { HttpException } from '@nestjs/common';

import type { CotaProfissionalIaService } from '../cota-profissional-ia/cota-profissional-ia.service';
import type { PrescricoesService } from '../prescricoes/prescricoes.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { VinculoAcompanhamentoPolicy } from '../vinculos-acompanhamento/vinculo-acompanhamento.policy';

import { AvaliacaoTreinoIaService } from './avaliacao-treino-ia.service';
import type { ClienteChatCompletions } from './cliente-chat-completions';
import { configuracaoIaDoAmbiente } from './configuracao-provedor-ia';
import { catalogoParaIa, contextoComFichas, contextoDoAluno } from './contexto-aluno-ia';
import { GeracaoTreinoIaService } from './geracao-treino-ia.service';
import {
  CodigosDeExercicio, MAXIMO_CARACTERES_DADOS_IA, MAXIMO_EXERCICIOS_PROPRIOS_IA, mensagensDaAvaliacao, mensagensDaGeracao,
} from './pedido-chat-ia';
import {
  type ExercicioDoCatalogoIa, type FichaDoContextoIa, type PedidoGeracaoTreinoIa, PedidoIaGrandeDemaisError, type SessaoDoContextoIa,
} from './provedor-ia-treino';
import { ProvedorIaTreinoChat } from './provedor-ia-treino-chat';

jest.mock('./contexto-aluno-ia');

const catalogo: ExercicioDoCatalogoIa[] = [{ id: 'supino', nome: 'Supino', tipo: 'reps_load', grupoMuscular: 'peito' }];
/** Sessão `i`, da mais recente (0) para a mais antiga, com `registros` séries. */
const sessao = (i: number, registros: number): SessaoDoContextoIa => ({
  concluidaEm: new Date(Date.UTC(2026, 11, 30 - i)).toISOString(), nomeFicha: `Sessão ${i}`, exercicios: [{ exercicioId: 'supino', nome: 'Supino' }],
  registros: Array.from({ length: registros }, () => ({ exercicioId: 'supino', repeticoes: 10, cargaKg: 40 })),
});
const fichas = (quantas: number): FichaDoContextoIa[] => Array.from({ length: quantas }, (_, i) => ({
  nome: `Ficha ${i}`, exercicios: [{ exercicioId: 'supino', nome: 'Supino', tipo: 'reps_load' }],
}));
const pedido = (contexto: Partial<PedidoGeracaoTreinoIa['contexto']>, itens = catalogo): PedidoGeracaoTreinoIa => ({
  tipo: 'ficha', preferencias: { respostas: [] }, catalogo: itens, maximoPerguntas: 20,
  contexto: { fichas: fichas(1), historico: [], avaliacoes: [], ...contexto },
});
interface Enviado { catalogo: { nome: string }[]; contexto: { fichas: object[]; historico: { nomeFicha: string }[]; sessoesOmitidas?: number; avaliacoes: object[] } }
const dados = (entrada: PedidoGeracaoTreinoIa) => {
  const texto = mensagensDaGeracao(entrada, new CodigosDeExercicio()).dados;
  return { texto, lido: JSON.parse(texto) as Enviado };
};

describe('tamanho do pedido à IA', () => {
  it('o que cabe vai inteiro, sem aviso de corte', () => {
    const { lido } = dados(pedido({ historico: Array.from({ length: 30 }, (_, i) => sessao(i, 30)) }));
    expect(lido.contexto.historico).toHaveLength(30);
    expect(lido.contexto).not.toHaveProperty('sessoesOmitidas');
  });

  it('acima do teto, saem só as sessões mais antigas, sempre as mesmas, e o pedido diz quantas', () => {
    const grande = pedido({ historico: Array.from({ length: 30 }, (_, i) => sessao(i, 300)), avaliacoes: [{ data: '2026-12-01', limitacoes: 'Joelho', circunferencias: [], testes: [] }] });
    const { texto, lido } = dados(grande);
    const { historico, sessoesOmitidas, avaliacoes } = lido.contexto;
    expect(texto.length).toBeLessThanOrEqual(MAXIMO_CARACTERES_DADOS_IA);
    expect(historico.length).toBeGreaterThan(5);
    expect(historico.length + sessoesOmitidas!).toBe(30);
    expect(historico.map(({ nomeFicha }) => nomeFicha)).toEqual(historico.map((_, i) => `Sessão ${i}`));
    expect(avaliacoes).toHaveLength(1);
    expect(dados(grande).texto).toBe(texto);
    expect(mensagensDaAvaliacao({ ...grande, preferencias: { respostas: [] } }, new CodigosDeExercicio()).dados.length).toBeLessThanOrEqual(MAXIMO_CARACTERES_DADOS_IA);
  });

  it('os exercícios próprios têm teto; os globais vão todos', () => {
    const proprios = Array.from({ length: MAXIMO_EXERCICIOS_PROPRIOS_IA + 50 }, (_, i) => ({ ...catalogo[0], id: `p${i}`, nome: `Próprio ${i}`, proprio: true }));
    const { lido } = dados(pedido({}, [...proprios, ...catalogo]));
    expect(lido.catalogo).toHaveLength(MAXIMO_EXERCICIOS_PROPRIOS_IA + 1);
    expect(lido.catalogo.at(-1)!.nome).toBe('Supino');
    expect(lido.catalogo[MAXIMO_EXERCICIOS_PROPRIOS_IA - 1].nome).toBe(`Próprio ${MAXIMO_EXERCICIOS_PROPRIOS_IA - 1}`);
  });

  it('quando nem sem o histórico cabe, falha em vez de cortar ficha', () => {
    expect(() => dados(pedido({ fichas: fichas(10_000) }))).toThrow(PedidoIaGrandeDemaisError);
  });

  it.each(['geração', 'avaliação'])('na %s: 422 com código próprio, sem chamar o provedor e com a reserva liberada', async (operacao) => {
    const contexto = { fichas: fichas(10_000), historico: [], avaliacoes: [] };
    jest.mocked(contextoDoAluno).mockResolvedValue(contexto);
    jest.mocked(contextoComFichas).mockResolvedValue({ contexto, fichas: contexto.fichas.map((_, i) => ({ prescricaoId: `p${i}`, versao: 1 })) });
    jest.mocked(catalogoParaIa).mockResolvedValue(catalogo);
    const tabela = { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn() };
    const tx = { geracaoTreinoIa: tabela, avaliacaoTreinoIa: tabela };
    const prisma = { ...tx, $transaction: (operar: (cliente: unknown) => unknown) => operar(tx) } as unknown as PrismaService;
    const vinculos = { exigirAcompanhamentoDoPersonal: jest.fn().mockResolvedValue({ alunoId: 'aluno' }) } as unknown as VinculoAcompanhamentoPolicy;
    const cota = { reservar: jest.fn().mockResolvedValue({ resultado: 'reservada' }), liberar: jest.fn().mockResolvedValue({}), confirmarVigente: jest.fn() };
    const cliente = { completar: jest.fn() };
    const ia = new ProvedorIaTreinoChat(cliente as unknown as ClienteChatCompletions);
    const servicoDaCota = cota as unknown as CotaProfissionalIaService;

    const chamada = operacao === 'geração'
      ? new GeracaoTreinoIaService(prisma, vinculos, servicoDaCota, ia, 1_000).gerar('personal', { id: 'pedido', vinculoId: 'vinculo', tipo: 'ficha' })
      : new AvaliacaoTreinoIaService(prisma, vinculos, servicoDaCota, {} as PrescricoesService, ia, 1_000).avaliar('personal', { id: 'pedido', vinculoId: 'vinculo' });
    const falha = await chamada.then(() => undefined, (erro: unknown) => erro) as HttpException;

    expect(falha.getStatus()).toBe(422);
    expect(falha.getResponse()).toMatchObject({ code: 'IA_PEDIDO_GRANDE_DEMAIS' });
    expect(cliente.completar).not.toHaveBeenCalled();
    expect(cota.liberar).toHaveBeenCalledWith('personal', 'pedido', 'FALHA');
    expect(cota.confirmarVigente).not.toHaveBeenCalled();
    expect(tabela.create).not.toHaveBeenCalled();
  });
});

describe('isolamento dos testes', () => {
  const completo = { IA_TREINO_API_URL: 'https://ia.example.test', IA_TREINO_API_KEY: 'chave-de-teste', IA_TREINO_MODELO: 'm' };

  it('dentro do jest não há provedor, qualquer que seja o NODE_ENV do shell', () => {
    expect(process.env.JEST_WORKER_ID).toBeDefined();
    expect(configuracaoIaDoAmbiente({ ...process.env, ...completo, NODE_ENV: 'production' })).toEqual({ estado: 'ausente' });
    expect(configuracaoIaDoAmbiente({ ...completo, NODE_ENV: 'production' }).estado).toBe('completa');
  });
});
