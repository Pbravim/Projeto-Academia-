import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

import { ClienteChatCompletions } from './cliente-chat-completions';

/** O `fetch` de verdade contra um servidor desta máquina: o que o `fetch` simulado não prova. */
describe('ClienteChatCompletions com um servidor local', () => {
  let servidor: Server;
  let atender: (pedido: IncomingMessage, resposta: ServerResponse) => void;
  const recebidos: string[] = [];

  beforeAll(async () => {
    servidor = createServer((pedido, resposta) => {
      recebidos.push(pedido.url ?? '');
      pedido.resume();
      atender(pedido, resposta);
    });
    await new Promise<void>((pronto) => { servidor.listen(0, '127.0.0.1', pronto); });
  });
  beforeEach(() => { recebidos.length = 0; });
  afterAll(async () => {
    servidor.closeAllConnections();
    await new Promise((fechado) => { servidor.close(fechado); });
  });

  const completar = (tempoLimiteMs = 5_000) => new ClienteChatCompletions({
    url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/chat/completions`, modelo: 'm', chave: 'chave-de-teste', tempoLimiteMs,
  }, 1).completar('instruções', 'dados');

  it('lê a resposta, mesmo com as linhas em branco que o provedor manda para manter a conexão', async () => {
    atender = (_pedido, resposta) => { resposta.end(`\n\n${JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{}' } }] })}`); };
    await expect(completar()).resolves.toBe('{}');
  });

  it.each([301, 302, 307, 308])('redirecionamento %i é erro de configuração: não é seguido nem repetido', async (status) => {
    atender = (_pedido, resposta) => { resposta.writeHead(status, { Location: '/outro-destino' }).end(); };
    await expect(completar()).rejects.toMatchObject({ motivo: 'redirecionado', message: expect.stringContaining('IA_TREINO_API_URL') });
    expect(recebidos).toEqual(['/chat/completions']);
  });

  it('corpo que chega aos poucos e não termina é cortado no prazo, e a conexão é fechada', async () => {
    let fechada: Promise<void> | undefined;
    atender = (_pedido, resposta) => {
      resposta.writeHead(200);
      const gotejar = setInterval(() => { resposta.write('\n'); }, 10);
      fechada = new Promise((fechou) => { resposta.on('close', () => { clearInterval(gotejar); fechou(); }); });
    };
    await expect(completar(150)).rejects.toMatchObject({ motivo: 'tempo-esgotado' });
    await fechada;
    expect(recebidos).toHaveLength(1);
  });
});
