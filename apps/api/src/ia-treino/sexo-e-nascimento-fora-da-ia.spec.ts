import type { Prisma } from '@prisma/client';

import { ClienteChatCompletions } from './cliente-chat-completions';
import { contextoDoAluno } from './contexto-aluno-ia';
import type { ContextoAlunoIa } from './provedor-ia-treino';
import { ProvedorIaTreinoChat } from './provedor-ia-treino-chat';

const publicadaEm = new Date('2026-11-02T10:00:00.000Z');
const linha = (objetivos: string, revisaoAtual: number) => ({
  id: 'av-1', data: new Date('2026-11-01T00:00:00.000Z'), objetivos, experiencia: null, limitacoes: null, observacoes: null,
  pesoKg: 71.5, alturaCm: null, circunferencias: [], testes: [], publicadaEm, revisaoAtual,
  composicao: { dobrasMm: { coxa: 23.4 }, sexo: 'feminino', nascimento: '1990-05-17' }, gordura: { percentual: 27.3, protocolo: 'jp3' },
});

function banco(revisao: number) {
  const vazio = { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null) };
  return {
    prescricao: vazio, sessaoPrescrita: vazio, compartilhamentoSessoes: vazio, retornoSessoes: vazio,
    avaliacao: { findMany: jest.fn(async () => [linha('PROPRIA', 1)]), findFirst: jest.fn(async () => linha('COMPARTILHADA-ATUAL', 2)) },
    revisaoAvaliacao: { findUnique: jest.fn(async () => linha('COMPARTILHADA-ANTIGA', 1)) },
    compartilhamentoAvaliacao: { findMany: jest.fn(async () => [{ avaliacaoId: 'av-1', revisao }]) },
  };
}
const contextoDe = (tx: ReturnType<typeof banco>) =>
  contextoDoAluno(tx as unknown as Prisma.TransactionClient, 'vinculo-1', { personalId: 'personal-1', alunoId: 'aluno-1' });

/** O personal passou a ler sexo e nascimento da avaliação compartilhada (#255); o provedor de IA, não. */
describe('sexo, nascimento, dobras e gordura da avaliação', () => {
  const original = global.fetch;
  const fetchFn = jest.fn<Promise<Response>, [string, RequestInit]>();
  beforeEach(() => {
    fetchFn.mockReset().mockImplementation(async () => Response.json({
      choices: [{ finish_reason: 'stop', message: { content: '{"tipo":"informacao-insuficiente","perguntas":["Qual a experiência?"]}' } }],
    }));
    global.fetch = fetchFn as unknown as typeof fetch;
  });
  afterAll(() => { global.fetch = original; });

  const provedor = new ProvedorIaTreinoChat(new ClienteChatCompletions({
    url: 'https://ia.example.test/chat/completions', modelo: 'm', chave: 'chave-de-teste', tempoLimiteMs: 5_000,
  }));
  const pedido = (contexto: ContextoAlunoIa) => ({ preferencias: { respostas: [] }, contexto, catalogo: [], maximoPerguntas: 20 });

  it.each([[1, 'COMPARTILHADA-ANTIGA'], [2, 'COMPARTILHADA-ATUAL']])('o contexto da revisão %i só tem os campos de antes', async (revisao, objetivos) => {
    const tx = banco(revisao);
    const { avaliacoes } = await contextoDe(tx);
    const campos = { data: '2026-11-01', pesoKg: 71.5, circunferencias: [], testes: [] };
    expect(avaliacoes).toStrictEqual([{ ...campos, objetivos: 'PROPRIA' }, { ...campos, objetivos }]);
    const [{ select }] = tx.avaliacao.findMany.mock.calls[0] as unknown as [{ select: object }];
    expect(select).not.toHaveProperty('composicao');
    expect(select).not.toHaveProperty('gordura');
  });

  it.each<[string, (contexto: ContextoAlunoIa) => Promise<unknown>]>([
    ['geração', (contexto) => provedor.gerarTreino({ tipo: 'ficha', ...pedido(contexto) })],
    ['avaliação', (contexto) => provedor.avaliarTreino(pedido(contexto))],
  ])('nada disso está no que é enviado na %s', async (_caso, pedir) => {
    await pedir(await contextoDe(banco(1)));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const enviado = String(fetchFn.mock.calls[0][1].body);
    expect(enviado).not.toMatch(/feminino|1990-05-17|nascimento|composicao|dobrasMm|23\.4|27\.3/i);
    // A avaliação compartilhada continua indo: o teste não passa por ela ter sumido.
    expect(enviado).toContain('COMPARTILHADA-ANTIGA');
    expect(enviado).toContain('71.5');
  });
});
