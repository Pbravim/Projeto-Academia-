import { inspect } from 'node:util';

import { ClienteChatCompletions, FalhaProvedorIaError, type MotivoFalhaIa } from './cliente-chat-completions';

const CHAVE = 'chave-secreta-de-teste';
const DADOS = 'dados-sigilosos-do-aluno';
const configuracao = { url: 'https://ia.example.test/chat/completions', modelo: 'modelo-x', chave: CHAVE, tempoLimiteMs: 2_000 };

const resposta = (content: unknown, finish_reason: unknown = 'stop') => Response.json({ choices: [{ message: { content }, finish_reason }] });
const recusa = (status: number, headers: Record<string, string> = {}) => new Response(`detalhe ${CHAVE} ${DADOS}`, { status, headers });

describe('ClienteChatCompletions', () => {
  const original = global.fetch;
  const fetchFn = jest.fn<Promise<Response>, [string, RequestInit]>();

  beforeEach(() => {
    fetchFn.mockReset();
    global.fetch = fetchFn as unknown as typeof fetch;
  });
  afterAll(() => { global.fetch = original; });

  const criar = (extra: object = {}) => new ClienteChatCompletions({ ...configuracao, ...extra }, 1);

  async function falhar(cliente = criar()): Promise<FalhaProvedorIaError> {
    const falha: unknown = await cliente.completar('instruções', DADOS).then(() => undefined, (erro: unknown) => erro);
    expect(falha).toBeInstanceOf(FalhaProvedorIaError);
    // Vale para toda falha: nem a chave, nem o que foi enviado, nem o corpo da resposta aparecem no erro.
    expect(inspect(falha, { depth: null, showHidden: true })).not.toMatch(new RegExp(`${CHAVE}|${DADOS}`));
    return falha as FalhaProvedorIaError;
  }

  it('envia as instruções separadas dos dados, pede JSON e devolve o texto', async () => {
    fetchFn.mockResolvedValue(resposta('{"a":1}'));
    await expect(criar().completar('instruções', DADOS)).resolves.toBe('{"a":1}');
    const [[url, init]] = fetchFn.mock.calls;
    expect(url).toBe(configuracao.url);
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual', headers: { Authorization: `Bearer ${CHAVE}` } });
    expect(JSON.parse(init.body as string)).toEqual({
      model: 'modelo-x', stream: false, response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: 'instruções' }, { role: 'user', content: DADOS }],
    });
  });

  it('envia o teto de tokens e o esforço de raciocínio só quando configurados', async () => {
    fetchFn.mockResolvedValue(resposta('{}'));
    await criar({ maximoTokens: 9_000, esforcoRaciocinio: 'none' }).completar('i', 'd');
    expect(JSON.parse(fetchFn.mock.calls[0][1].body as string)).toMatchObject({ max_tokens: 9_000, reasoning_effort: 'none' });
  });

  it.each<[number, MotivoFalhaIa]>([
    [401, 'chave-recusada'], [403, 'chave-recusada'], [402, 'sem-saldo'], [400, 'pedido-recusado'], [422, 'pedido-recusado'],
  ])('HTTP %i não é repetido', async (status, motivo) => {
    fetchFn.mockImplementation(async () => recusa(status));
    const falha = await falhar();
    expect(falha.motivo).toBe(motivo);
    expect(falha.message).toContain(String(status));
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it.each<[number, MotivoFalhaIa]>([[429, 'limite'], [500, 'indisponivel'], [503, 'indisponivel']])(
    'HTTP %i é repetido uma única vez', async (status, motivo) => {
      fetchFn.mockImplementation(async () => recusa(status));
      expect((await falhar()).motivo).toBe(motivo);
      expect(fetchFn).toHaveBeenCalledTimes(2);
    },
  );

  it('a nova tentativa que funciona entrega a resposta', async () => {
    fetchFn.mockResolvedValueOnce(recusa(503)).mockResolvedValueOnce(resposta('{"ok":true}'));
    await expect(criar().completar('i', 'd')).resolves.toBe('{"ok":true}');
  });

  it('falha de rede é repetida e o erro original não segue adiante', async () => {
    fetchFn.mockRejectedValue(new TypeError(`falha com Bearer ${CHAVE} em ${DADOS}`));
    expect((await falhar()).motivo).toBe('indisponivel');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('respeita o Retry-After: curto espera, longo desiste sem repetir', async () => {
    fetchFn.mockResolvedValueOnce(recusa(429, { 'Retry-After': '0' })).mockResolvedValueOnce(resposta('{}'));
    await expect(criar().completar('i', 'd')).resolves.toBe('{}');
    fetchFn.mockReset().mockImplementation(async () => recusa(429, { 'Retry-After': '60' }));
    expect((await falhar()).motivo).toBe('limite');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('no prazo esgotado, cancela o pedido e não repete', async () => {
    fetchFn.mockImplementation((_url, { signal }) => new Promise((_, rejeitar) => {
      signal!.addEventListener('abort', () => rejeitar(signal!.reason));
    }));
    expect((await falhar(criar({ tempoLimiteMs: 20 }))).motivo).toBe('tempo-esgotado');
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0][1].signal!.aborted).toBe(true);
  });

  it('o prazo também interrompe a espera entre tentativas', async () => {
    fetchFn.mockImplementation(async () => recusa(503, { 'Retry-After': '5' }));
    expect((await falhar(criar({ tempoLimiteMs: 30 }))).motivo).toBe('tempo-esgotado');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Response, MotivoFalhaIa]>([
    ['corpo que não é JSON', () => new Response(`<html>${DADOS}`), 'resposta-ilegivel'],
    ['corpo vazio', () => new Response(null), 'resposta-ilegivel'],
    ['corpo nulo em JSON', () => Response.json(null), 'resposta-ilegivel'],
    ['sem escolhas', () => Response.json({ choices: [] }), 'resposta-ilegivel'],
    ['conteúdo em branco', () => resposta('   '), 'resposta-ilegivel'],
    ['conteúdo que não é texto', () => resposta({ a: 1 }), 'resposta-ilegivel'],
    ['resposta grande demais', () => resposta('x'.repeat(1_000_001)), 'resposta-ilegivel'],
    ['resposta cortada', () => resposta('{"a":', 'length'), 'resposta-incompleta'],
    ['resposta filtrada', () => resposta('{}', 'content_filter'), 'resposta-incompleta'],
  ])('%s é falha sem nova tentativa', async (_caso, montar, motivo) => {
    fetchFn.mockImplementation(async () => montar());
    expect((await falhar()).motivo).toBe(motivo);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('interrupção por sobrecarga do provedor é repetida', async () => {
    fetchFn.mockResolvedValueOnce(resposta('', 'insufficient_system_resource')).mockResolvedValueOnce(resposta('{}'));
    await expect(criar().completar('i', 'd')).resolves.toBe('{}');
  });

  it('o cliente inspecionado ou serializado não mostra a chave', () => {
    const cliente = criar();
    expect(inspect(cliente, { depth: null, showHidden: true }) + JSON.stringify(cliente)).not.toContain(CHAVE);
  });
});
