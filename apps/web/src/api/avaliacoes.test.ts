import { describe, expect, it, vi } from 'vitest';

import { criarApiDeAvaliacoes } from './avaliacoes';

const ok = () => new Response('{}');

describe('API de avaliações', () => {
  it('monta as rotas, sem token no endereço', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => ok());
    const api = criarApiDeAvaliacoes('/api/v1/', buscar);
    await api.listar('v');
    await api.historico('v', 'a/b');
    await api.salvar('v', 'a', { data: '2026-11-01' });
    await api.publicar('v', 'a');
    await api.corrigir('v', 'a', { revisaoBase: 1, tentativaId: 't' });
    await api.abrirFoto('v', 'a', 'f');
    const base = '/api/v1/avaliacoes/vinculos/v';
    expect(buscar.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET'])).toEqual([
      [`${base}/consulta/personal`, 'GET'], [`${base}/consulta/personal/a%2Fb/historico`, 'GET'], [`${base}/a`, 'PUT'],
      [`${base}/a/publicar`, 'POST'], [`${base}/a/corrigir`, 'POST'], [`${base}/consulta/personal/a/fotos/f`, 'GET'],
    ]);
    expect(JSON.parse(buscar.mock.calls[2][1]?.body as string)).toEqual({ data: '2026-11-01' });
    expect(buscar.mock.calls[3][1]?.body).toBeUndefined();
  });

  it('publica só a versão informada e põe prazo nas leituras', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => ok());
    const api = criarApiDeAvaliacoes('/api/v1', buscar);
    await api.publicar('v', 'a', 3);
    await api.listar('v');
    await api.historico('v', 'a');
    expect(buscar.mock.calls[0][0]).toBe('/api/v1/avaliacoes/vinculos/v/a/publicar?versaoDoRascunho=3');
    expect(buscar.mock.calls[1][1]?.signal).toBeInstanceOf(AbortSignal);
    expect(buscar.mock.calls[2][1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('explica o limite de pedidos e o de transferências, com a espera', async () => {
    const responder = (status: number, corpo: object, espera?: string) => criarApiDeAvaliacoes('/api/v1', async () =>
      new Response(JSON.stringify(corpo), { status, headers: espera ? { 'Retry-After': espera } : {} }));
    const foto = new Blob(['x']);
    await expect(responder(429, { message: 'ThrottlerException: Too Many Requests' }, '42').anexarFoto('v', 'a', foto)).rejects
      .toMatchObject({ status: 429, message: 'Muitos pedidos em pouco tempo (o limite é de 20 fotos enviadas por minuto). Aguarde 42 segundos e tente de novo.' });
    await expect(responder(503, { code: 'ANEXOS_OCUPADOS', message: 'Muitos anexos em transferência.' }, '5').abrirFoto('v', 'a', 'f')).rejects
      .toMatchObject({ status: 429, message: 'Muitos anexos em transferência. Aguarde 5 segundos e tente de novo.' });
    await expect(responder(503, {}).listar('v')).rejects.toMatchObject({ status: 503 });
  });

  it('envia a pose antes do arquivo e não fixa o Content-Type', async () => {
    const buscar = vi.fn(async (_url: string, _init?: RequestInit) => ok());
    await criarApiDeAvaliacoes('/api/v1', buscar).anexarFoto('v', 'a', new Blob(['x'], { type: 'image/jpeg' }), 'costas');
    const [url, init] = buscar.mock.calls[0];
    expect(url).toBe('/api/v1/avaliacoes/vinculos/v/a/fotos');
    expect([...(init?.body as FormData).keys()]).toEqual(['pose', 'foto']);
    expect(init?.headers).toBeUndefined();
  });

  it('transfere um arquivo por vez, e a falha de um não trava a fila', async () => {
    let emCurso = 0;
    let maximo = 0;
    let n = 0;
    const api = criarApiDeAvaliacoes('/api/v1', async () => {
      maximo = Math.max(maximo, ++emCurso);
      await new Promise((resolver) => setTimeout(resolver, 1));
      emCurso -= 1;
      return ++n === 1 ? new Response('{"message":"x"}', { status: 429 }) : ok();
    });
    const foto = new Blob(['x']);
    const resultados = await Promise.allSettled([api.anexarFoto('v', 'a', foto), api.abrirFoto('v', 'a', 'f'), api.anexarFoto('v', 'a', foto)]);
    expect(maximo).toBe(1);
    expect(resultados.map((resultado) => resultado.status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
  });
});
