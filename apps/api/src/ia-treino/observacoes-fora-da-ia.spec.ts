import { ClienteChatCompletions } from './cliente-chat-completions';
import type { ContextoAlunoIa, ExercicioDoCatalogoIa } from './provedor-ia-treino';
import { ProvedorIaTreinoChat } from './provedor-ia-treino-chat';

const SIGILOSO = 'OBSERVACAO-SIGILOSA';
const catalogo: ExercicioDoCatalogoIa[] = [{ id: 'supino', nome: 'Supino', tipo: 'reps_load', grupoMuscular: 'peito' }];
const contexto: ContextoAlunoIa = {
  fichas: [{ nome: 'Ficha A', exercicios: [{ exercicioId: 'supino', nome: 'Supino', tipo: 'reps_load' }] }],
  historico: [],
  avaliacoes: ['2026-12-10', '2026-11-10'].map((data) => ({
    data, objetivos: 'OBJETIVO-ENVIADO', limitacoes: 'LIMITACAO-ENVIADA', observacoes: `${SIGILOSO} de ${data}`, circunferencias: [], testes: [],
  })),
};

/** Decisão do dono (2027-01-01): o campo livre "observações" da avaliação não vai ao provedor de IA. */
describe('observações da avaliação', () => {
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

  it.each<[string, () => Promise<unknown>]>([
    ['geração de ficha', () => provedor.gerarTreino({ tipo: 'ficha', preferencias: { respostas: [] }, contexto, catalogo, maximoPerguntas: 20 })],
    ['geração de conjunto', () => provedor.gerarTreino({ tipo: 'conjunto', preferencias: { respostas: [] }, contexto, catalogo, maximoPerguntas: 20 })],
    ['avaliação', () => provedor.avaliarTreino({ preferencias: { respostas: [] }, contexto, catalogo, maximoPerguntas: 20 })],
  ])('não aparecem em nenhuma parte do que é enviado na %s', async (_caso, pedir) => {
    await pedir();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0];
    const enviado = url + JSON.stringify(init.headers) + String(init.body);
    expect(enviado).not.toContain(SIGILOSO);
    expect(enviado).not.toMatch(/observa[cç][oõ]es/i);
    // Os demais campos da mesma avaliação seguem indo: o teste não passa por a avaliação ter sumido.
    expect(enviado).toContain('OBJETIVO-ENVIADO');
    expect(enviado).toContain('LIMITACAO-ENVIADA');
  });
});
